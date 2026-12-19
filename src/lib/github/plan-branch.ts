import type { PlanId } from "@/lib/plan-id";

/** The plan's own branch in an existing repo, so two plans in one repo never share one. */
export const planBranch = (plan: PlanId): string => `keel/spec-${plan}`;
