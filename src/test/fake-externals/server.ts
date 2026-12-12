import { getResponse, type RequestHandler } from "msw";
import { externalFetch, installExternalFetch } from "@/lib/external-fetch";
import { fakeAnthropic } from "@/test/fake-externals/anthropic";
import { fakeGitHub, type FakeGitHub } from "@/test/msw/github";
import { githubOAuth } from "@/test/msw/github-oauth";

/** The login the fake OAuth flow signs in as. `ALLOWED_GITHUB_LOGINS` must include it. */
export const FAKE_LOGIN = "octocat";

/** An existing repo the fake user can push to, for the existing-repo path. */
export const FAKE_EXISTING_REPO = "bookshelf";

function seedExistingRepo(github: FakeGitHub): void {
  github.addRepo({
    name: FAKE_EXISTING_REPO,
    files: new Map([
      ["README.md", "# Bookshelf\n\nA reading list for a book club. Members add books."],
      ["package.json", '{ "name": "bookshelf", "private": true }'],
      ["src/app/page.tsx", "export default function Page() { return null; }"],
      [".env", "SECRET=never-read"],
    ]),
    issues: [{ number: 1, title: "Covers load slowly", body: "They do.", labels: [] }],
  });
}

/** Handlers for every external call Keel's server makes: Anthropic, GitHub API and OAuth. */
export function fakeHandlers(): RequestHandler[] {
  const github = fakeGitHub(FAKE_LOGIN);
  seedExistingRepo(github);
  return [fakeAnthropic, ...githubOAuth({ login: FAKE_LOGIN }).handlers, ...github.handlers];
}

/**
 * A fetch that answers from `handlers` and never touches the network: a request with no
 * handler fails like a network error, naming the URL.
 */
export function createFakeFetch(handlers: RequestHandler[]): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const response = await getResponse(handlers, request);
    if (!response) {
      throw new TypeError(`Fake externals: no fake for ${request.method} ${request.url}`);
    }
    return response;
  };
}

/**
 * Installs in-process fakes for `KEEL_FAKE_EXTERNALS=1`. Every external client (Anthropic,
 * GitHub, OAuth) is built with this fetch, so the real SDKs run against the fakes. Once per
 * process: the in-memory GitHub keeps its repos across dev-server recompiles.
 */
export function startFakeExternals(): void {
  if (externalFetch()) return;
  installExternalFetch(createFakeFetch(fakeHandlers()));
}
