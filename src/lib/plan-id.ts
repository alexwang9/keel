import { z } from "zod";

// A plan is one Keel project's spec and tickets. Its id namespaces what Keel writes into a repo
// (issue markers, file paths, the branch), so two plans in one repo never collide.

export const PlanIdSchema = z.string().regex(/^[0-9a-f]{8}$/, "must be 8 lowercase hex digits");

export type PlanId = z.infer<typeof PlanIdSchema>;

/** The plan id of a project: the first 8 hex digits of its UUID. */
export const planIdOf = (projectId: string): PlanId =>
  PlanIdSchema.parse(projectId.replaceAll("-", "").slice(0, 8).toLowerCase());
