import {
  REPO_ACCESS_COPY,
  REPO_ACCESS_ERROR_CODES,
  RepoContextResponseSchema,
  type RepoContextResponse,
} from "@/lib/github/repo-context/schema";
import { formatRepoRef, type RepoRef } from "@/lib/github/repo-ref";
import type { PlanId } from "@/lib/plan-id";
import { err, ok, type Result } from "@/lib/result";
import { isAbort } from "@/lib/sse-client";

// The browser side of `GET /api/github/repo-context`.

const FAILED = "Keel couldn't read that repo from GitHub. Try again.";
const SIGNED_OUT = "Your session has ended. Sign in again to continue.";

/** The friendly copy for a failed response: the route's own code where it sent one. */
async function problemFor(response: Response): Promise<string> {
  if (response.status === 401) return SIGNED_OUT;
  const body: unknown = await response.json().catch(() => null);
  const code = typeof body === "object" && body !== null && "error" in body ? body.error : null;
  const known = REPO_ACCESS_ERROR_CODES.find((entry) => entry === code);
  return known ? REPO_ACCESS_COPY[known] : FAILED;
}

/**
 * Checks that Keel may plan into `ref` and reads its context. Failures, refusals included, come
 * back as friendly text; aborts rethrow.
 */
export async function loadRepoContext(
  ref: RepoRef,
  plan: PlanId,
  signal?: AbortSignal,
): Promise<Result<RepoContextResponse, string>> {
  try {
    const repo = encodeURIComponent(formatRepoRef(ref));
    const response = await fetch(`/api/github/repo-context?repo=${repo}&plan=${plan}`, { signal });
    if (!response.ok) return err(await problemFor(response));
    const parsed = RepoContextResponseSchema.safeParse(await response.json());
    return parsed.success ? ok(parsed.data) : err(FAILED);
  } catch (error) {
    if (isAbort(error, signal)) throw error;
    return err(FAILED);
  }
}
