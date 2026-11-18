import { describe, expect, it } from "vitest";
import { PlanIdSchema, planIdOf } from "@/lib/plan-id";

describe("planIdOf", () => {
  it("takes the first 8 hex digits of the project id", () => {
    expect(planIdOf("1A2B3C4D-5e6f-4a7b-8c9d-0e1f2a3b4c5d")).toBe("1a2b3c4d");
  });

  it("rejects an id that doesn't start with 8 hex digits", () => {
    expect(() => planIdOf("not-a-uuid")).toThrow();
  });
});

describe("PlanIdSchema", () => {
  it.each(["1a2b3c4d", "00000000"])("accepts %s", (id) => {
    expect(PlanIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(["1A2B3C4D", "1a2b3c4", "1a2b3c4d5", "../../x"])("rejects %s", (id) => {
    expect(PlanIdSchema.safeParse(id).success).toBe(false);
  });
});
