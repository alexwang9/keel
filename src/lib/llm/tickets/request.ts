import { z } from "zod";
import { RepoContextSchema } from "@/lib/github/repo-context/schema";
import { RepairSchema } from "@/lib/llm/repair";
import { parseJsonBody, type RequestProblem } from "@/lib/request-body";
import type { Result } from "@/lib/result";
import { SpecSchema } from "@/lib/spec/schema";

/**
 * Largest request body accepted, in bytes: a large spec plus a failed output to repair, plus an
 * existing repo's context.
 */
export const MAX_TICKET_BODY_BYTES = 1_500_000;

/**
 * `repair` is set on the one automatic retry after `invalid`. `repoContext` is set for an existing
 * repo, on the repair too.
 */
export const TicketRequestSchema = z.object({
  spec: SpecSchema,
  repair: RepairSchema.optional(),
  repoContext: RepoContextSchema.optional(),
});

export type TicketRequest = z.infer<typeof TicketRequestSchema>;

/** Parses and validates a raw request body. Never throws. */
export const parseTicketRequest = (body: string): Result<TicketRequest, RequestProblem> =>
  parseJsonBody(body, TicketRequestSchema, MAX_TICKET_BODY_BYTES);
