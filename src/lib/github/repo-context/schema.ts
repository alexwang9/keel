import { z } from "zod";
import { RepoRefSchema } from "@/lib/github/events";
import { type PlanId } from "@/lib/plan-id";

// Shared by the repo-context route and the browser, so no server-only imports here.

/** Caps on what Keel reads from an existing repo; the context goes into every LLM request. */
export const CONTEXT_LIMITS = {
  treePaths: 2000,
  treeBytes: 40_000,
  pathChars: 1024,
  fileBytes: 40_000,
  filesTotalBytes: 120_000,
  issueTitles: 100,
  issueTitleChars: 256,
} as const;

const encoder = new TextEncoder();
export const utf8Bytes = (text: string): number => encoder.encode(text).length;

export const ContextFileSchema = z.object({
  path: z.string().min(1).max(CONTEXT_LIMITS.pathChars),
  content: z
    .string()
    .refine((content) => utf8Bytes(content) <= CONTEXT_LIMITS.fileBytes, "file is too large"),
  // True when the file was cut to fit the caps.
  truncated: z.boolean(),
});

/**
 * What Keel knows about an existing repo, read once at project start. Repo content is untrusted:
 * prompts carry it as data, and no write decision is ever made from it.
 */
export const RepoContextSchema = z.object({
  repo: RepoRefSchema,
  defaultBranch: z.string().min(1).max(255),
  headSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
  fetchedAt: z.iso.datetime(),
  // File paths after filtering, in GitHub's order.
  tree: z
    .array(z.string().min(1).max(CONTEXT_LIMITS.pathChars))
    .max(CONTEXT_LIMITS.treePaths)
    .refine(
      (paths) => utf8Bytes(paths.join("\n")) <= CONTEXT_LIMITS.treeBytes,
      "tree is too large",
    ),
  // True when GitHub or Keel's caps left paths out.
  treeTruncated: z.boolean(),
  files: z
    .array(ContextFileSchema)
    .refine(
      (files) =>
        files.reduce((total, file) => total + utf8Bytes(file.content), 0) <=
        CONTEXT_LIMITS.filesTotalBytes,
      "files are too large in total",
    ),
  openIssueTitles: z
    .array(z.string().max(CONTEXT_LIMITS.issueTitleChars))
    .max(CONTEXT_LIMITS.issueTitles),
});

export type RepoContext = z.infer<typeof RepoContextSchema>;
export type ContextFile = z.infer<typeof ContextFileSchema>;

/**
 * Where a plan's two files go. At the root when the repo has neither file yet; otherwise in the
 * plan's own folder, so an existing SPEC.md or transcript is never touched.
 */
export const PlanPathsSchema = z.union([
  z.object({ spec: z.literal("SPEC.md"), transcript: z.literal("docs/interview.md") }),
  z.object({
    spec: z.string().regex(/^docs\/keel\/[0-9a-f]{8}\/SPEC\.md$/),
    transcript: z.string().regex(/^docs\/keel\/[0-9a-f]{8}\/interview\.md$/),
  }),
]);

export type PlanPaths = z.infer<typeof PlanPathsSchema>;

export const ROOT_PATHS = { spec: "SPEC.md", transcript: "docs/interview.md" } as const;

export const planFolderPaths = (planId: PlanId): PlanPaths => ({
  spec: `docs/keel/${planId}/SPEC.md`,
  transcript: `docs/keel/${planId}/interview.md`,
});

/** Why Keel won't plan into a repo, or couldn't read it. */
export const REPO_ACCESS_ERROR_CODES = [
  "not_found_or_private",
  "private",
  "no_push",
  "archived",
  "issues_disabled",
  "org_restricted",
  "unauthorized",
  "rate_limited",
  "connection",
  "github_error",
] as const;

export type RepoAccessErrorCode = (typeof REPO_ACCESS_ERROR_CODES)[number];

export const REPO_ACCESS_COPY: Record<RepoAccessErrorCode, string> = {
  not_found_or_private:
    "Keel couldn't find that repo. It may not exist, or it may be private, which Keel can't use yet.",
  private: "That repo is private. Keel only works with public repos for now.",
  no_push: "You don't have push access to that repo, so Keel can't open a PR or add issues there.",
  archived: "That repo is archived. Unarchive it on GitHub first.",
  issues_disabled: "That repo has issues turned off. Turn them on in its settings first.",
  org_restricted:
    "That repo's organization restricts OAuth apps, so Keel can't write to it. An org owner can approve Keel in the organization's settings.",
  unauthorized: "Your GitHub sign-in has expired. Sign in again.",
  rate_limited: "GitHub is limiting requests right now. Wait a few minutes and try again.",
  connection: "Couldn't reach GitHub. Check your connection and try again.",
  github_error: "GitHub had a problem. Try again.",
};

/** `GET /api/github/repo-context`'s answer. */
export const RepoContextResponseSchema = z.object({
  context: RepoContextSchema,
  paths: PlanPathsSchema,
});

export type RepoContextResponse = z.infer<typeof RepoContextResponseSchema>;
