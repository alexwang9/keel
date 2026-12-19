import "server-only";
import { z } from "zod";
import type { GitHubClient } from "@/lib/github/client";
import { githubStatus } from "@/lib/github/errors";
import { branchHead, readFile, type GitHubRepo } from "@/lib/github/repo";
import {
  CONTEXT_LIMITS,
  planFolderPaths,
  ROOT_PATHS,
  utf8Bytes,
  type ContextFile,
  type PlanPaths,
  type RepoContextResponse,
} from "@/lib/github/repo-context/schema";
import {
  capTree,
  contextFilePaths,
  fileBudget,
  MIN_FILE_BUDGET,
  truncateUtf8,
} from "@/lib/github/repo-context/select";
import type { PlanId } from "@/lib/plan-id";

// Reads an existing repo once, at project start. Every read is capped; nothing is written.

const TreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.string() })),
});

const IssueTitleSchema = z.object({ title: z.string(), pull_request: z.unknown().optional() });

const NO_WAIT = { attempts: 1, delayMs: 0, sleep: () => Promise.resolve() };

/** Every file path at `sha`, and whether GitHub cut the listing short. */
async function listFiles(
  client: GitHubClient,
  repo: GitHubRepo,
  sha: string,
): Promise<{ paths: string[]; truncated: boolean }> {
  const { data } = await client.git.getTree({
    owner: repo.owner,
    repo: repo.name,
    tree_sha: sha,
    recursive: "true",
  });
  const tree = TreeSchema.parse(data);
  return {
    paths: tree.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path),
    truncated: tree.truncated,
  };
}

/** The context files, in priority order, until the byte budget runs out. */
async function readContextFiles(
  client: GitHubClient,
  repo: GitHubRepo,
  sha: string,
  paths: readonly string[],
): Promise<ContextFile[]> {
  const files: ContextFile[] = [];
  let used = 0;
  for (const path of contextFilePaths(paths)) {
    const budget = fileBudget(used);
    if (budget < MIN_FILE_BUDGET) break;
    const text = await readFile(client, repo, path, sha);
    // Missing, a folder, or too large for the contents API (which then sends no content).
    if (!text) continue;
    const content = truncateUtf8(text, budget);
    files.push({ path, content, truncated: content !== text });
    used += utf8Bytes(content);
  }
  return files;
}

/** Titles of the most recent open issues. A repo with issues turned off (410) has none. */
async function openIssueTitles(client: GitHubClient, repo: GitHubRepo): Promise<string[]> {
  try {
    const { data } = await client.issues.listForRepo({
      owner: repo.owner,
      repo: repo.name,
      state: "open",
      per_page: CONTEXT_LIMITS.issueTitles,
    });
    return z
      .array(IssueTitleSchema)
      .parse(data)
      .filter((issue) => issue.pull_request === undefined)
      .map((issue) => issue.title.slice(0, CONTEXT_LIMITS.issueTitleChars));
  } catch (error) {
    if (githubStatus(error) === 410) return [];
    throw error;
  }
}

/**
 * Root paths when the repo has neither file, otherwise the plan's own folder. A cut-short
 * listing can't prove a file is absent, so then the two paths are checked directly.
 */
async function choosePaths(
  client: GitHubClient,
  repo: GitHubRepo,
  sha: string,
  listing: { paths: string[]; truncated: boolean },
  planId: PlanId,
): Promise<PlanPaths> {
  const roots = [ROOT_PATHS.spec, ROOT_PATHS.transcript];
  const taken = listing.truncated
    ? (await Promise.all(roots.map((path) => readFile(client, repo, path, sha)))).some(
        (text) => text !== null,
      )
    : roots.some((path) => listing.paths.includes(path));
  return taken ? planFolderPaths(planId) : ROOT_PATHS;
}

/** Reads the repo's context at its default branch head, and picks where the plan's files go. */
export async function fetchRepoContext(
  client: GitHubClient,
  repo: GitHubRepo,
  planId: PlanId,
  now: () => Date,
): Promise<RepoContextResponse> {
  const headSha = await branchHead(client, repo, NO_WAIT);
  const listing = await listFiles(client, repo, headSha);
  const { tree, truncated } = capTree(listing.paths);
  return {
    context: {
      repo: { fullName: repo.fullName, htmlUrl: repo.htmlUrl },
      defaultBranch: repo.defaultBranch,
      headSha,
      fetchedAt: now().toISOString(),
      tree,
      treeTruncated: truncated || listing.truncated,
      files: await readContextFiles(client, repo, headSha, listing.paths),
      openIssueTitles: await openIssueTitles(client, repo),
    },
    paths: await choosePaths(client, repo, headSha, listing, planId),
  };
}
