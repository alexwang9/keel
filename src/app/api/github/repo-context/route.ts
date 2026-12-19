import { webCookies } from "iron-session";
import { NextResponse } from "next/server";
import { isAllowed } from "@/lib/auth/allowlist";
import { readSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { createGitHubClient } from "@/lib/github/client";
import { accessErrorCode, checkExistingRepo } from "@/lib/github/repo-context/access";
import { fetchRepoContext } from "@/lib/github/repo-context/fetch";
import { REPO_ACCESS_COPY, type RepoAccessErrorCode } from "@/lib/github/repo-context/schema";
import { formatRepoRef, parseRepoRef } from "@/lib/github/repo-ref";
import { logError, logWarn } from "@/lib/log";
import { PlanIdSchema } from "@/lib/plan-id";

const problem = (status: number, error: string, errors?: string[]): Response =>
  NextResponse.json({ error, ...(errors ? { errors } : {}) }, { status });

const STATUS: Partial<Record<RepoAccessErrorCode, number>> = {
  not_found_or_private: 404,
  private: 422,
  no_push: 422,
  archived: 422,
  issues_disabled: 422,
  org_restricted: 422,
  unauthorized: 401,
};

const refused = (code: RepoAccessErrorCode): Response =>
  NextResponse.json(
    { error: code, message: REPO_ACCESS_COPY[code] },
    { status: STATUS[code] ?? 502 },
  );

/**
 * `GET /api/github/repo-context?repo=owner/name&plan=<planId>`: checks that Keel may plan into an
 * existing repo, then reads its context and picks where the plan's files will go.
 */
export async function GET(request: Request): Promise<Response> {
  const env = getEnv();
  const session = await readSession(webCookies(request, new Headers()));
  if (!session || !isAllowed(session.login, env.ALLOWED_GITHUB_LOGINS)) {
    return problem(401, "unauthorized");
  }

  const params = new URL(request.url).searchParams;
  const ref = parseRepoRef(params.get("repo") ?? "");
  const plan = PlanIdSchema.safeParse(params.get("plan"));
  if (!ref.ok) return problem(400, "invalid_request", [ref.error]);
  if (!plan.success) return problem(400, "invalid_request", ["plan must be a plan id"]);

  const repo = formatRepoRef(ref.value);
  try {
    const client = createGitHubClient(session.token);
    const access = await checkExistingRepo(client, ref.value);
    if (!access.ok) {
      logWarn("github.repo_refused", { repo, code: access.error });
      return refused(access.error);
    }
    const body = await fetchRepoContext(client, access.value, plan.data, () => new Date());
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const code = accessErrorCode(error);
    logError("github.repo_context_failed", error, { code, repo });
    return refused(code);
  }
}
