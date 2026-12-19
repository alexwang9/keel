import "server-only";
import { z } from "zod";
import type { GitHubClient } from "@/lib/github/client";
import type { PullRef } from "@/lib/github/events";
import type { GitHubRepo } from "@/lib/github/repo";

// The plan's pull request. Like `repo.ts`, these throw unexpected Octokit errors to the run.

const PullSchema = z.object({
  number: z.int().positive(),
  html_url: z.url(),
  state: z.enum(["open", "closed"]),
  merged_at: z.string().nullish(),
});

export type PlanPull = PullRef & { state: "open" | "merged" | "closed" };

/**
 * The PR from `branch`, if there is one: an open one first, then a merged one, then one closed
 * without merging. GitHub filters by `owner:branch`.
 */
export async function findPlanPull(
  client: GitHubClient,
  repo: GitHubRepo,
  branch: string,
): Promise<PlanPull | null> {
  const pulls = await client.paginate(client.pulls.list, {
    owner: repo.owner,
    repo: repo.name,
    head: `${repo.owner}:${branch}`,
    state: "all",
    per_page: 100,
  });
  const found: PlanPull[] = pulls.map((raw) => {
    const pull = PullSchema.parse(raw);
    const state = pull.state === "open" ? "open" : pull.merged_at ? "merged" : "closed";
    return { number: pull.number, url: pull.html_url, state };
  });
  const rank = { open: 0, merged: 1, closed: 2 } as const;
  return found.sort((a, b) => rank[a.state] - rank[b.state] || b.number - a.number)[0] ?? null;
}

/** Opens the plan's PR from `branch` into the default branch. */
export async function createPlanPull(
  client: GitHubClient,
  repo: GitHubRepo,
  branch: string,
  title: string,
  body: string,
): Promise<PullRef> {
  const { data } = await client.pulls.create({
    owner: repo.owner,
    repo: repo.name,
    head: branch,
    base: repo.defaultBranch,
    title,
    body,
  });
  const pull = PullSchema.parse(data);
  return { number: pull.number, url: pull.html_url };
}
