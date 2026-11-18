import { webCookies } from "iron-session";
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/github/repo-context/route";
import { writeSession } from "@/lib/auth/session";
import {
  CONTEXT_LIMITS,
  REPO_ACCESS_COPY,
  RepoContextResponseSchema,
} from "@/lib/github/repo-context/schema";
import { cookieHeader } from "@/test/cookies";
import { stubTestEnv, testEnv } from "@/test/fixtures/env";
import { fakeGitHub, type FakeGitHub, type FakeRepo } from "@/test/msw/github";
import { FAKE_AVATAR, FAKE_TOKEN } from "@/test/msw/github-oauth";
import { server } from "@/test/msw/server";

vi.mock("@/lib/github/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/client")>();
  return {
    ...actual,
    createGitHubClient: (token: string) =>
      actual.createGitHubClient(token, { throttle: false, retries: 0 }),
  };
});

beforeAll(() => {
  stubTestEnv();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const PLAN = "1a2b3c4d";

let github: FakeGitHub;
beforeEach(() => {
  github = fakeGitHub();
  server.use(...github.handlers);
});

async function sessionCookie(login = "octocat"): Promise<string> {
  const response = new Response();
  await writeSession(webCookies(new Request(testEnv.APP_URL), response.headers), {
    token: FAKE_TOKEN,
    login,
    avatarUrl: FAKE_AVATAR,
  });
  return cookieHeader(response);
}

const contextRequest = (repo: string, cookie = "", plan = PLAN): Request =>
  new Request(
    `${testEnv.APP_URL}/api/github/repo-context?repo=${encodeURIComponent(repo)}&plan=${plan}`,
    { headers: { cookie } },
  );

async function fetchContext(repo = "octocat/app") {
  const response = await GET(contextRequest(repo, await sessionCookie()));
  expect(response.status).toBe(200);
  return RepoContextResponseSchema.parse(await response.json());
}

/** A small Node project with things Keel must skip. */
function appRepo(files: Record<string, string> = {}): FakeRepo {
  return github.addRepo({
    name: "app",
    files: new Map(
      Object.entries({
        "README.md": "# App\n\nA todo app.",
        "package.json": '{ "name": "app" }',
        "pnpm-lock.yaml": "lockfileVersion: 9",
        ".env": "API_KEY=sk-live-secret",
        ".env.example": "API_KEY=",
        "config/credentials.json": "{}",
        "node_modules/react/index.js": "module.exports = {}",
        "public/logo.png": "png",
        "src/index.ts": "export {};",
        ...files,
      }),
    ),
  });
}

const contentReads = (): string[] =>
  github.calls
    .filter((call) => call.includes("/contents/"))
    .map((call) => call.split("/contents/")[1] ?? "");

describe("GET /api/github/repo-context", () => {
  it("rejects a request without a session, or from a login off the allowlist", async () => {
    expect((await GET(contextRequest("octocat/app"))).status).toBe(401);
    const mallory = await sessionCookie("mallory");
    expect((await GET(contextRequest("octocat/app", mallory))).status).toBe(401);
    expect(github.calls).toEqual([]);
  });

  it("rejects a bad repo or plan id", async () => {
    const cookie = await sessionCookie();
    expect((await GET(contextRequest("not a repo", cookie))).status).toBe(400);
    expect((await GET(contextRequest("octocat/app", cookie, "../x"))).status).toBe(400);
    expect(github.calls).toEqual([]);
  });

  it("reads the tree, the context files and open issue titles, and only reads", async () => {
    const repo = appRepo();
    repo.issues.push(
      { number: 1, title: "Add dark mode", body: null, labels: [] },
      { number: 2, title: "Old bug", body: null, labels: [], state: "closed" },
      { number: 3, title: "A PR", body: null, labels: [], pullRequest: true },
    );

    const { context, paths } = await fetchContext("https://github.com/octocat/app");
    expect(context.repo).toEqual({
      fullName: "octocat/app",
      htmlUrl: "https://github.com/octocat/app",
    });
    expect(context.defaultBranch).toBe("main");
    expect(context.tree).toEqual(["README.md", "package.json", "src/index.ts"]);
    expect(context.treeTruncated).toBe(false);
    expect(context.files).toEqual([
      { path: "README.md", content: "# App\n\nA todo app.", truncated: false },
      { path: "package.json", content: '{ "name": "app" }', truncated: false },
    ]);
    expect(context.openIssueTitles).toEqual(["Add dark mode"]);
    expect(paths).toEqual({ spec: "SPEC.md", transcript: "docs/interview.md" });
    expect(github.calls.every((call) => call.startsWith("GET "))).toBe(true);
  });

  it("never reads or lists secrets, whatever the repo's docs are called", async () => {
    appRepo({ "docs/secrets.md": "token: abc", "docs/setup.md": "Run pnpm dev." });
    const { context } = await fetchContext();
    expect(contentReads()).not.toContain(".env");
    expect(contentReads().some((path) => /env|credential|secret/.test(path))).toBe(false);
    expect(JSON.stringify(context)).not.toMatch(/sk-live-secret|credentials|secrets\.md/);
    expect(context.files.map((file) => file.path)).toContain("docs/setup.md");
  });

  it("reads CLAUDE.md, AGENTS.md, SPEC.md and top-level docs in priority order", async () => {
    appRepo({
      "AGENTS.md": "agents",
      "CLAUDE.md": "claude",
      "SPEC.md": "# A spec someone wrote",
      "docs/PLAN.md": "plan",
      "docs/DECISIONS.md": "decisions",
      "docs/deep/notes.md": "deep",
    });
    const { context } = await fetchContext();
    expect(context.files.map((file) => file.path)).toEqual([
      "README.md",
      "CLAUDE.md",
      "AGENTS.md",
      "package.json",
      "SPEC.md",
      "docs/DECISIONS.md",
      "docs/PLAN.md",
    ]);
  });

  it("caps each file and the total, cutting the last file to fit", async () => {
    const big = "x".repeat(CONTEXT_LIMITS.fileBytes + 100);
    appRepo({
      "README.md": big,
      "docs/a.md": big,
      "docs/b.md": big,
      "docs/c.md": big,
      "docs/d.md": big,
    });
    const { context } = await fetchContext();
    const sizes = context.files.map((file) => file.content.length);
    expect(sizes[0]).toBe(CONTEXT_LIMITS.fileBytes);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(CONTEXT_LIMITS.filesTotalBytes);
    expect(context.files.at(-1)?.truncated).toBe(true);
    // README, package.json, docs/a.md and the cut docs/b.md fill the budget; c and d aren't read.
    expect(contentReads()).not.toContain("docs/c.md");
  });

  it.each([
    ["a SPEC.md", { "SPEC.md": "<!-- keel:spec v1 -->\n# V1" }],
    ["a docs/interview.md", { "docs/interview.md": "# Interview" }],
  ])("puts the plan's files in their own folder when the repo has %s", async (_, files) => {
    appRepo(files);
    const { paths } = await fetchContext();
    expect(paths).toEqual({
      spec: `docs/keel/${PLAN}/SPEC.md`,
      transcript: `docs/keel/${PLAN}/interview.md`,
    });
  });

  it("checks the two paths directly when GitHub cut the tree short", async () => {
    const repo = appRepo();
    repo.treeTruncated = true;
    const { context, paths } = await fetchContext();
    expect(context.treeTruncated).toBe(true);
    expect(contentReads()).toEqual(expect.arrayContaining(["SPEC.md", "docs/interview.md"]));
    expect(paths.spec).toBe("SPEC.md");
  });

  it("has no issue titles when the repo's issues list is gone (410)", async () => {
    appRepo();
    github.failOn("listIssues", { status: 410 });
    expect((await fetchContext()).context.openIssueTitles).toEqual([]);
  });

  describe("refusals", () => {
    async function refusal(repo = "octocat/app") {
      const response = await GET(contextRequest(repo, await sessionCookie()));
      return { status: response.status, body: (await response.json()) as unknown };
    }

    it("reads a missing repo, or a private one, as not found or private", async () => {
      github.addRepo({ name: "hidden", private: true });
      for (const repo of ["octocat/missing", "octocat/hidden"]) {
        expect(await refusal(repo)).toEqual({
          status: 404,
          body: {
            error: "not_found_or_private",
            message: REPO_ACCESS_COPY.not_found_or_private,
          },
        });
      }
      expect(REPO_ACCESS_COPY.not_found_or_private).toMatch(/private/);
    });

    it.each([
      ["archived", { archived: true }],
      ["no_push", { push: false }],
      ["issues_disabled", { hasIssues: false }],
    ] as const)("refuses %s before reading anything else", async (code, flags) => {
      github.addRepo({ name: "app", ...flags });
      expect(await refusal()).toEqual({
        status: 422,
        body: { error: code, message: REPO_ACCESS_COPY[code] },
      });
      expect(github.calls).toEqual(["GET /repos/octocat/app"]);
    });

    it("says so when an organization restricts OAuth apps", async () => {
      appRepo();
      server.use(
        http.get("https://api.github.com/repos/:owner/:repo/git/trees/:sha", () =>
          HttpResponse.json(
            {
              message:
                "Although you appear to have the correct authorization credentials, the `acme` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited.",
            },
            { status: 403 },
          ),
        ),
      );
      expect(await refusal()).toMatchObject({ status: 422, body: { error: "org_restricted" } });
    });

    it("maps an expired token and other GitHub failures", async () => {
      appRepo();
      github.failOn("getTree", { status: 401 });
      expect(await refusal()).toMatchObject({ status: 401, body: { error: "unauthorized" } });
      github.failOn("getTree", { status: 502 });
      expect(await refusal()).toMatchObject({ status: 502, body: { error: "github_error" } });
    });
  });
});
