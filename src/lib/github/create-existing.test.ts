import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitHubClient } from "@/lib/github/client";
import { runCreateExisting, type ExistingCreateOptions } from "@/lib/github/create-existing";
import type { CreateEvent } from "@/lib/github/events";
import { planBranch } from "@/lib/github/plan-branch";
import type { CreateRequest } from "@/lib/github/request";
import { commitNewFiles, type GitHubRepo } from "@/lib/github/repo";
import { renderSpecMarkdown } from "@/lib/spec/render";
import { SpecSchema } from "@/lib/spec/schema";
import { renderTranscriptMarkdown } from "@/lib/spec/transcript";
import { parseIssueBody } from "@/lib/tickets/issue-body";
import { completeDraft } from "@/test/fixtures/spec";
import { shelfTickets } from "@/test/fixtures/tickets";
import { fakeGitHub, type FakeGitHub, type FakeRepo } from "@/test/msw/github";
import { FAKE_TOKEN } from "@/test/msw/github-oauth";
import { server } from "@/test/msw/server";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const PLAN = "1a2b3c4d";
const BRANCH = planBranch(PLAN);
const spec = SpecSchema.parse(completeDraft);
const transcript = [{ role: "user" as const, text: "What should Shelf do next?" }];
const target = { kind: "existing" as const, owner: "octocat", name: "shelf" };
const request: CreateRequest = {
  repoName: "shelf",
  planId: PLAN,
  resume: false,
  spec,
  transcript,
  tickets: shelfTickets,
  target,
};
const specFile = renderSpecMarkdown(spec, PLAN);
const transcriptFile = renderTranscriptMarkdown(transcript);

const client = createGitHubClient(FAKE_TOKEN, { throttle: false, retries: 0 });
const options = (overrides: Partial<ExistingCreateOptions> = {}): ExistingCreateOptions => ({
  login: "octocat",
  deadlineMs: 60_000,
  now: () => 0,
  ...overrides,
});

async function run(overrides?: Partial<ExistingCreateOptions>): Promise<CreateEvent[]> {
  const events: CreateEvent[] = [];
  for await (const event of runCreateExisting(client, request, target, options(overrides))) {
    events.push(event);
  }
  return events;
}

let github: FakeGitHub;
beforeEach(() => {
  github = fakeGitHub();
  server.use(...github.handlers);
});

const ORIGINAL = {
  "README.md": "# Shelf\n",
  "CLAUDE.md": "Keep it small.",
  "src/index.ts": "export {};",
};

const existingRepo = (files: Record<string, string> = {}): FakeRepo =>
  github.addRepo({ name: "shelf", files: new Map(Object.entries({ ...ORIGINAL, ...files })) });

/** Files on the plan's branch, read through the API like Keel does. */
async function branchFiles(paths: string[]): Promise<(string | null)[]> {
  const repo = { owner: "octocat", name: "shelf" };
  return Promise.all(
    paths.map(async (path) => {
      const response = await fetch(
        `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${path}?ref=${BRANCH}`,
        { headers: { authorization: `token ${FAKE_TOKEN}` } },
      );
      if (!response.ok) return null;
      const body = (await response.json()) as { content: string };
      return Buffer.from(body.content, "base64").toString("utf8");
    }),
  );
}

const writes = (): string[] => github.calls.filter((call) => !call.startsWith("GET "));
const errorOf = (events: CreateEvent[]) => {
  const last = events.at(-1);
  return last?.type === "error" ? last.error : null;
};

describe("runCreateExisting: happy path", () => {
  it("adds a branch with only the two new files, the issues, then a PR", async () => {
    const repo = existingRepo();
    const before = new Map(repo.files);

    const events = await run();
    expect(events).toEqual([
      {
        type: "repo",
        repo: { fullName: "octocat/shelf", htmlUrl: "https://github.com/octocat/shelf" },
        created: false,
      },
      { type: "step", step: "commit", status: "done" },
      { type: "step", step: "labels", status: "done" },
      { type: "issue", ticketId: "T1", number: 1, existed: false },
      { type: "issue", ticketId: "T2", number: 2, existed: false },
      { type: "issue", ticketId: "T3", number: 3, existed: false },
      { type: "issue", ticketId: "T4", number: 4, existed: false },
      {
        type: "pr",
        pr: { number: 5, url: "https://github.com/octocat/shelf/pull/5" },
        existed: false,
      },
      { type: "complete" },
    ]);

    // The default branch is untouched: same files, same single commit, no ref moved.
    expect(repo.files).toEqual(before);
    expect(repo.commits).toHaveLength(1);
    expect(writes().some((call) => call.startsWith("PATCH "))).toBe(false);
    expect(await branchFiles(["SPEC.md", "docs/interview.md", ...Object.keys(ORIGINAL)])).toEqual([
      specFile,
      transcriptFile,
      ...Object.values(ORIGINAL),
    ]);

    const [pull] = repo.pulls;
    expect(pull).toMatchObject({ head: BRANCH, base: "main", title: "Add the Keel spec: Shelf" });
    for (const number of [1, 2, 3, 4]) expect(pull?.body).toContain(`- #${String(number)} `);
    const plans = repo.issues
      .filter((issue) => !issue.pullRequest)
      .map((issue) => parseIssueBody(issue.body ?? ""))
      .map((parsed) => (parsed.ok ? parsed.value.plan : null));
    expect(plans).toEqual([PLAN, PLAN, PLAN, PLAN]);
  });

  it("puts the files in the plan's folder when the repo already has a SPEC.md", async () => {
    const repo = existingRepo({ "SPEC.md": "# Someone else's spec" });
    expect((await run()).at(-1)).toEqual({ type: "complete" });
    expect(repo.files.get("SPEC.md")).toBe("# Someone else's spec");
    expect(
      await branchFiles([`docs/keel/${PLAN}/SPEC.md`, `docs/keel/${PLAN}/interview.md`, "SPEC.md"]),
    ).toEqual([specFile, transcriptFile, "# Someone else's spec"]);
    expect(repo.pulls[0]?.body).toContain(`\`docs/keel/${PLAN}/SPEC.md\``);
  });

  it("reuses labels that already exist", async () => {
    const repo = existingRepo();
    repo.labels.add("status:backlog");
    expect((await run()).at(-1)).toEqual({ type: "complete" });
  });
});

describe("runCreateExisting: refusals", () => {
  it.each([
    ["no_push", { push: false }],
    ["archived", { archived: true }],
    ["issues_disabled", { hasIssues: false }],
    ["not_found", { private: true }],
  ] as const)("refuses %s before writing anything", async (code, flags) => {
    github.addRepo({ name: "shelf", ...flags });
    const events = await run();
    expect(events).toEqual([
      { type: "error", error: expect.objectContaining({ step: "repo", code }) as unknown },
    ]);
    expect(writes()).toEqual([]);
  });

  it("reports an org that restricts OAuth apps when the first write is refused", async () => {
    existingRepo();
    server.use(
      http.post("https://api.github.com/repos/:owner/:repo/git/trees", () =>
        HttpResponse.json(
          { message: "the `acme` organization has enabled OAuth App access restrictions" },
          { status: 403 },
        ),
      ),
    );
    expect(errorOf(await run())).toMatchObject({ step: "commit", code: "org_restricted" });
    expect(github.repos.get("octocat/shelf")?.branches.size).toBe(0);
  });
});

describe("runCreateExisting: resume", () => {
  it("continues after a failed issue without duplicating the branch, issues or PR", async () => {
    const repo = existingRepo();
    github.failOn("createIssue", { status: 502, after: 2, times: 1 });
    expect(errorOf(await run())).toMatchObject({ step: "issues", code: "github_error" });

    const second = await run();
    expect(second).toContainEqual({ type: "step", step: "commit", status: "skipped" });
    expect(second.filter((event) => event.type === "issue")).toEqual([
      { type: "issue", ticketId: "T1", number: 1, existed: true },
      { type: "issue", ticketId: "T2", number: 2, existed: true },
      { type: "issue", ticketId: "T3", number: 3, existed: false },
      { type: "issue", ticketId: "T4", number: 4, existed: false },
    ]);
    expect(second.at(-1)).toEqual({ type: "complete" });

    const third = await run();
    expect(third).toContainEqual({
      type: "pr",
      pr: { number: 5, url: "https://github.com/octocat/shelf/pull/5" },
      existed: true,
    });
    expect(github.count("POST /repos/octocat/shelf/git/refs")).toBe(1);
    expect(github.count("POST /repos/octocat/shelf/pulls")).toBe(1);
    expect(repo.issues.filter((issue) => !issue.pullRequest)).toHaveLength(4);
  });

  it("refuses a plan branch holding different files", async () => {
    const repo = existingRepo();
    await run();
    repo.pulls = [];
    // Someone pushed their own spec to the branch: point it at a commit with other files.
    const other = github.repos.get("octocat/shelf");
    if (!other) throw new Error("no repo");
    other.branches.set(BRANCH, other.commits[0] ?? "");
    expect(errorOf(await run())).toMatchObject({ step: "commit", code: "not_resumable" });
  });

  it("is done when the PR was merged, without opening another", async () => {
    const repo = existingRepo();
    await run();
    const [pull] = repo.pulls;
    if (!pull) throw new Error("no PR");
    Object.assign(pull, { state: "closed", merged: true });
    repo.files.set("SPEC.md", specFile);
    repo.files.set("docs/interview.md", transcriptFile);

    const events = await run();
    expect(events).toContainEqual({ type: "step", step: "commit", status: "skipped" });
    expect(events).toContainEqual({
      type: "pr",
      pr: { number: pull.number, url: expect.stringContaining("/pull/") as string },
      existed: true,
    });
    expect(events.at(-1)).toEqual({ type: "complete" });
    expect(github.count("POST /repos/octocat/shelf/pulls")).toBe(1);
  });

  it("stops with pr_closed when the PR was closed without merging", async () => {
    const repo = existingRepo();
    await run();
    const [pull] = repo.pulls;
    if (pull) pull.state = "closed";
    expect(errorOf(await run())).toMatchObject({ step: "pr", code: "pr_closed", retryable: true });
  });

  it("ignores another plan's issues and v1 issues in the same repo", async () => {
    const repo = existingRepo();
    repo.issues.push(
      { number: 1, title: "V1 T1", body: "<!-- keel:ticket=T1 v1 -->\n\nx", labels: [] },
      {
        number: 2,
        title: "Other plan's T1",
        body: "<!-- keel:ticket=T1 plan=ffffffff v2 -->\n\nx",
        labels: [],
      },
    );
    const events = await run();
    expect(events).toContainEqual({ type: "issue", ticketId: "T1", number: 3, existed: false });
  });

  it("pauses before the deadline and carries on when sent again", async () => {
    existingRepo();
    let clock = 0;
    const first = await run({ deadlineMs: 25, now: () => (clock += 10) });
    expect(first.at(-1)).toEqual({ type: "paused" });
    expect((await run()).at(-1)).toEqual({ type: "complete" });
    expect(github.count("POST /repos/octocat/shelf/pulls")).toBe(1);
  });
});

describe("commitNewFiles", () => {
  it("refuses a path that already exists, before writing anything", async () => {
    const fake = existingRepo();
    const repo: GitHubRepo = {
      owner: "octocat",
      name: "shelf",
      fullName: "octocat/shelf",
      htmlUrl: "https://github.com/octocat/shelf",
      defaultBranch: "main",
    };
    const head = fake.commits.at(-1) ?? "";
    const files = [
      { path: "NEW.md", content: "new" },
      { path: "README.md", content: "overwritten" },
    ];
    expect(await commitNewFiles(client, repo, head, files, "x")).toEqual({
      ok: false,
      error: "path_taken",
    });
    expect(writes()).toEqual([]);
    expect(fake.files.get("README.md")).toBe(ORIGINAL["README.md"]);
  });
});
