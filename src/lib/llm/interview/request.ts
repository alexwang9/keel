import { z } from "zod";
import { RepoContextSchema } from "@/lib/github/repo-context/schema";
import { HistorySchema } from "@/lib/llm/interview/history";
import { parseJsonBody, type RequestProblem } from "@/lib/request-body";
import type { Result } from "@/lib/result";
import { SpecDraftSchema } from "@/lib/spec/schema";

/**
 * Largest request body accepted, in bytes. A long interview with thinking stays well below 2 MB;
 * the rest leaves room for an existing repo's context (capped at ~200 KB, more once JSON-escaped).
 */
export const MAX_INTERVIEW_BODY_BYTES = 2_500_000;

/** `repoContext` is set for an existing repo, and switches to that interview's prompt. */
export const InterviewRequestSchema = z.object({
  history: HistorySchema,
  draft: SpecDraftSchema,
  repoContext: RepoContextSchema.optional(),
});

export type InterviewRequest = z.infer<typeof InterviewRequestSchema>;

/** Parses and validates a raw request body. Never throws. */
export const parseInterviewRequest = (body: string): Result<InterviewRequest, RequestProblem> =>
  parseJsonBody(body, InterviewRequestSchema, MAX_INTERVIEW_BODY_BYTES);
