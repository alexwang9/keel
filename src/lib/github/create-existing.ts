import "server-only";
import type { GitHubClient } from "@/lib/github/client";
import { guard, issueSteps, type StepResult } from "@/lib/github/create";
import { createError } from "@/lib/github/errors";
import type { CreateErrorCode, CreateEvent } from "@/lib/github/events";
import { ensureLabels } from "@/lib/github/issues";
import { prTitle, renderPrBody } from "@/lib/github/pr-body";
import { createPlanPull, findPlanPull } from "@/lib/github/pulls";
import {
  branchHead,
  commitNewFiles,
  createBranch,
  findBranch,
  readFile,
  type GitHubRepo,
  type RepoFile,
} from "@/lib/github/repo";
import { checkExistingRepo } from "@/lib/github/repo-context/access";
import {
  planFolderPaths,
  ROOT_PATHS,
  type PlanPaths,
  type RepoAccessErrorCode,
} from "@/lib/github/repo-context/schema";
import type { CreateRequest } from "@/lib/github/request";
import { logWarn } from "@/lib/log";
import type { PlanId } from "@/lib/plan-id";
import { err, ok } from "@/lib/result";
import { isSameSpecFile, renderSpecMarkdown } from "@/lib/spec/render";
import { renderTranscriptMarkdown } from "@/lib/spec/transcript";
import { topoSort } from "@/lib/tickets/dag";

// Adding a plan to an existing repo: a branch with one commit that adds only the spec and the
// transcript, the labels, the issues, then a PR. Never writes to the default branch, never
// changes or deletes a file, never force-pushes. Every step is idempotent, so a resumed run
// reconciles against the repo and continues.

export const EXISTING_COMMIT_MESSAGE = "Add the Keel spec and interview transcript";

/** The plan's own branch, so two plans in one repo never share one. */
export const planBranch = (plan: PlanId): string => `keel/spec-${plan}`;

export interface ExistingCreateOptions {
  login: string;
  deadlineMs: number;
  now: () => number;
  signal?: AbortSignal;
}

type Target = Extract<CreateRequest["target"], { kind: "existing" }>;

const NO_WAIT = { attempts: 1, delayMs: 0, sleep: () => Promise.resolve() };

const ACCESS_CODES: Record<RepoAccessErrorCode, CreateErrorCode> = {
  not_found_or_private: "not_found",
  private: "not_found",
  no_push: "no_push",
  archived: "archived",
  issues_disabled: "issues_disabled",
  org_restricted: "org_restricted",
  unauthorized: "unauthorized",
  rate_limited: "rate_limited",
  connection: "connection",
  github_error: "github_error",
};

const planFiles = (request: CreateRequest, paths: PlanPaths): RepoFile[] => [
  { path: paths.spec, content: renderSpecMarkdown(request.spec, request.planId) },
  { path: paths.transcript, content: renderTranscriptMarkdown(request.transcript) },
];

interface Placement {
  paths: PlanPaths;
  // The plan's files are already on the default branch (its PR was merged).
  merged: boolean;
}

/**
 * Where the plan's files go, worked out from the default branch every run (the client's choice
 * is never trusted): wherever this plan's SPEC.md already is, else the root when it has neither
 * file, else the plan's own folder. A folder already holding other files isn't safe to use.
 */
async function placeFiles(
  client: GitHubClient,
  repo: GitHubRepo,
  head: string,
  request: CreateRequest,
): Promise<StepResult<Placement>> {
  const read = (path: string): Promise<string | null> => readFile(client, repo, path, head);
  const ours = (file: string | null): boolean =>
    file !== null && isSameSpecFile(file, request.spec, request.planId);
  const folder = planFolderPaths(request.planId);
  const [rootSpec, rootTranscript, folderSpec] = await Promise.all([
    read(ROOT_PATHS.spec),
    read(ROOT_PATHS.transcript),
    read(folder.spec),
  ]);
  if (ours(rootSpec)) return ok({ paths: ROOT_PATHS, merged: true });
  if (ours(folderSpec)) return ok({ paths: folder, merged: true });
  if (rootSpec === null && rootTranscript === null) return ok({ paths: ROOT_PATHS, merged: false });
  if (folderSpec !== null || (await read(folder.transcript)) !== null) {
    logWarn("github.resume_refused", { reason: "plan_folder_taken" });
    return err(createError("commit", "not_resumable"));
  }
  return ok({ paths: folder, merged: false });
}

/** True when the branch holds exactly this plan's files at `paths`. */
async function branchHoldsPlan(
  client: GitHubClient,
  repo: GitHubRepo,
  branch: string,
  files: readonly RepoFile[],
): Promise<boolean> {
  const found = await Promise.all(files.map((file) => readFile(client, repo, file.path, branch)));
  return files.every((file, index) => found[index] === file.content);
}

/** The plan's branch with its one commit: created, or found holding exactly these files. */
async function branchStep(
  client: GitHubClient,
  repo: GitHubRepo,
  head: string,
  request: CreateRequest,
  paths: PlanPaths,
): Promise<StepResult<"done" | "skipped">> {
  const branch = planBranch(request.planId);
  const files = planFiles(request, paths);
  const sameOnBranch = async (): Promise<StepResult<"skipped">> => {
    if (await branchHoldsPlan(client, repo, branch, files)) return ok("skipped");
    logWarn("github.resume_refused", { reason: "branch_differs" });
    return err(createError("commit", "not_resumable"));
  };
  if ((await findBranch(client, repo, branch)) !== null) return sameOnBranch();
  const commit = await commitNewFiles(client, repo, head, files, EXISTING_COMMIT_MESSAGE);
  if (!commit.ok) return err(createError("commit", commit.error));
  const created = await createBranch(client, repo, branch, commit.value);
  // Another run made the branch first: fine if it holds the same files.
  return created.ok ? ok("done") : sameOnBranch();
}

/** The plan's PR: found, or opened with every issue linked. */
async function prStep(
  client: GitHubClient,
  repo: GitHubRepo,
  request: CreateRequest,
  placement: Placement,
  numbers: ReadonlyMap<string, number>,
): Promise<StepResult<CreateEvent>> {
  const branch = planBranch(request.planId);
  const found = await findPlanPull(client, repo, branch);
  if (found && found.state !== "closed") {
    return ok({ type: "pr", pr: { number: found.number, url: found.url }, existed: true });
  }
  if (placement.merged) return ok({ type: "pr", pr: null, existed: true });
  if (found) return err(createError("pr", "pr_closed"));
  const sorted = topoSort(request.tickets);
  const tickets = sorted.ok ? sorted.value : request.tickets;
  const body = renderPrBody(placement.paths, tickets, numbers);
  const pr = await createPlanPull(client, repo, branch, prTitle(request.spec), body);
  return ok({ type: "pr", pr, existed: false });
}

/** The repo, if Keel may still plan into it, and its default branch head. */
async function repoStep(
  client: GitHubClient,
  target: Target,
): Promise<StepResult<{ repo: GitHubRepo; head: string }>> {
  const access = await checkExistingRepo(client, target);
  if (!access.ok) return err(createError("repo", ACCESS_CODES[access.error]));
  return ok({ repo: access.value, head: await branchHead(client, access.value, NO_WAIT) });
}

/**
 * Adds the plan to an existing repo, streaming progress: `repo`, `step` commit (the branch and
 * its commit) and labels, one `issue` per ticket, `pr`, then `complete`. Re-checks access and
 * file placement itself on every run.
 */
export async function* runCreateExisting(
  client: GitHubClient,
  request: CreateRequest,
  target: Target,
  options: ExistingCreateOptions,
): AsyncGenerator<CreateEvent> {
  const started = options.now();
  const stopped = (): boolean =>
    options.now() - started >= options.deadlineMs || options.signal?.aborted === true;

  const found = await guard("repo", () => repoStep(client, target));
  if (!found.ok) {
    yield { type: "error", error: found.error };
    return;
  }
  const { repo, head } = found.value;
  yield { type: "repo", repo: { fullName: repo.fullName, htmlUrl: repo.htmlUrl }, created: false };

  const placed = await guard("commit", () => placeFiles(client, repo, head, request));
  if (!placed.ok) {
    yield { type: "error", error: placed.error };
    return;
  }
  const placement = placed.value;
  const commit = placement.merged
    ? ok("skipped" as const)
    : await guard("commit", () => branchStep(client, repo, head, request, placement.paths));
  if (!commit.ok) {
    yield { type: "error", error: commit.error };
    return;
  }
  yield { type: "step", step: "commit", status: commit.value };
  if (options.signal?.aborted) return;

  const labels = await guard("labels", async () => {
    await ensureLabels(client, repo);
    return ok(undefined);
  });
  if (!labels.ok) {
    yield { type: "error", error: labels.error };
    return;
  }
  yield { type: "step", step: "labels", status: "done" };

  // Another plan may share the repo, so only this plan's v2 issues count.
  const scope = { plan: request.planId, acceptUnplanned: false, creator: options.login };
  const numbers = yield* issueSteps(client, repo, request, scope, stopped);
  if (!numbers) return;

  const pr = await guard("pr", () => prStep(client, repo, request, placement, numbers));
  if (!pr.ok) {
    yield { type: "error", error: pr.error };
    return;
  }
  yield pr.value;
  yield { type: "complete" };
}
