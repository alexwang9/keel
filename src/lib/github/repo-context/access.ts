import "server-only";
import { z } from "zod";
import type { GitHubClient } from "@/lib/github/client";
import { githubErrorCode, githubStatus, isOrgRestricted } from "@/lib/github/errors";
import { toRepo, type GitHubRepo } from "@/lib/github/repo";
import type { RepoAccessErrorCode } from "@/lib/github/repo-context/schema";
import type { RepoRef } from "@/lib/github/repo-ref";
import { err, ok, type Result } from "@/lib/result";

const AccessSchema = z.object({
  private: z.boolean(),
  archived: z.boolean(),
  has_issues: z.boolean(),
  // Missing when the token can't write; GitHub sends it for repos the user can access.
  permissions: z.object({ push: z.boolean() }).optional(),
});

/**
 * The repo, if Keel may plan into it: public, not archived, issues on, and the user can push.
 * A 404 under `public_repo` may be a private repo, so it reads as `not_found_or_private`. Throws
 * other Octokit errors; `accessErrorCode` maps them.
 */
export async function checkExistingRepo(
  client: GitHubClient,
  ref: RepoRef,
): Promise<Result<GitHubRepo, RepoAccessErrorCode>> {
  let data: unknown;
  try {
    ({ data } = await client.repos.get({ owner: ref.owner, repo: ref.name }));
  } catch (error) {
    if (githubStatus(error) === 404) return err("not_found_or_private");
    throw error;
  }
  const access = AccessSchema.parse(data);
  if (access.private) return err("private");
  if (access.archived) return err("archived");
  if (access.permissions?.push !== true) return err("no_push");
  if (!access.has_issues) return err("issues_disabled");
  return ok(toRepo(data));
}

/** Maps an unexpected Octokit error from reading an existing repo to an access error code. */
export function accessErrorCode(error: unknown): RepoAccessErrorCode {
  if (isOrgRestricted(error)) return "org_restricted";
  const code = githubErrorCode(error);
  if (code === "unauthorized" || code === "rate_limited" || code === "connection") return code;
  if (code === "not_found") return "not_found_or_private";
  return "github_error";
}
