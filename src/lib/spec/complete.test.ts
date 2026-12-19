import { describe, expect, it } from "vitest";
import { isSpecComplete } from "@/lib/spec/complete";
import { FeatureSchema, type SpecDraft } from "@/lib/spec/schema";
import { completeDraft } from "@/test/fixtures/spec";

function without(draft: SpecDraft, ...fields: (keyof SpecDraft)[]): SpecDraft {
  return Object.fromEntries(
    Object.entries(draft).filter(([key]) => !fields.includes(key as keyof SpecDraft)),
  );
}

function missingFor(draft: SpecDraft): string[] {
  const result = isSpecComplete(draft);
  if (result.complete) throw new Error("expected the draft to be incomplete");
  return result.missing;
}

describe("isSpecComplete", () => {
  it("accepts a complete draft and returns the spec", () => {
    const result = isSpecComplete(completeDraft);

    expect(result).toEqual({ complete: true, spec: completeDraft });
  });

  it("lists every unanswered field of an empty draft, in template order", () => {
    expect(missingFor({})).toEqual([
      "name",
      "problem",
      "goal",
      "targetUsers",
      "projectType",
      "features (none yet)",
      "dataModel",
      "integrations",
      "auth",
      "deploymentTarget",
    ]);
  });

  it.each([
    "name",
    "problem",
    "goal",
    "targetUsers",
    "projectType",
    "dataModel",
    "integrations",
    "auth",
    "deploymentTarget",
  ] as const)("reports %s when unanswered", (field) => {
    expect(missingFor(without(completeDraft, field))).toEqual([field]);
  });

  it("requires at least one feature", () => {
    expect(missingFor({ ...completeDraft, features: [] })).toEqual(["features (none yet)"]);
  });

  it("requires an acceptance check on every feature", () => {
    const [first, second] = completeDraft.features;
    if (!first || !second) throw new Error("fixture needs two features");
    const draft = { ...completeDraft, features: [first, { ...second, acceptanceChecks: [] }] };

    expect(missingFor(draft)).toEqual([`features[${second.id}].acceptanceChecks`]);
  });

  it("requires at least one planned feature, since built ones get no tickets", () => {
    const built = completeDraft.features.map((feature) => ({
      ...feature,
      status: "built" as const,
    }));
    expect(missingFor({ ...completeDraft, features: built })).toEqual(["features (none planned)"]);
    const [first, second] = built;
    if (!first || !second) throw new Error("fixture needs two features");
    expect(
      isSpecComplete({ ...completeDraft, features: [first, { ...second, status: "planned" }] })
        .complete,
    ).toBe(true);
  });

  it("reads a feature saved without a status as planned", () => {
    const [first] = completeDraft.features;
    if (!first) throw new Error("fixture needs a feature");
    const legacy: Record<string, unknown> = { ...first };
    delete legacy.status;
    expect(FeatureSchema.parse(legacy).status).toBe("planned");
  });

  it("requires entities unless the data model is explicitly none", () => {
    const empty: SpecDraft["dataModel"] = { none: false, entities: [], relationships: [] };

    expect(missingFor({ ...completeDraft, dataModel: empty })).toEqual([
      "dataModel.entities (none yet)",
    ]);
    expect(
      isSpecComplete({ ...completeDraft, dataModel: { none: true, reason: "Stateless CLI" } })
        .complete,
    ).toBe(true);
  });

  it("requires integration items unless integrations are explicitly none", () => {
    const draft: SpecDraft = { ...completeDraft, integrations: { none: false, items: [] } };

    expect(missingFor(draft)).toEqual(["integrations.items (none yet)"]);
  });

  it("accepts auth either described or explicitly none", () => {
    const described: SpecDraft["auth"] = { none: false, description: "GitHub sign-in" };

    expect(isSpecComplete({ ...completeDraft, auth: described }).complete).toBe(true);
  });

  it("requires open questions to be resolved", () => {
    const draft = {
      ...completeDraft,
      openQuestions: [
        { id: "Q1", question: "Which regions?" },
        { id: "Q2", question: "Offline support?" },
      ],
    };

    expect(missingFor(draft)).toEqual(["openQuestions (2 unresolved)"]);
  });

  it("treats unanswered outOfScope, constraints and openQuestions as empty", () => {
    const result = isSpecComplete(
      without(completeDraft, "outOfScope", "constraints", "openQuestions"),
    );

    expect(result.complete && result.spec).toMatchObject({
      outOfScope: [],
      constraints: [],
      openQuestions: [],
    });
  });
});

describe("isSpecComplete on unvalidated input", () => {
  it("reports structural errors instead of throwing", () => {
    // A draft read without going through SpecDraftSchema, e.g. a hand-edited localStorage value.
    const draft = { ...completeDraft, deploymentTarget: "   " };

    expect(missingFor(draft)).toEqual(["deploymentTarget must not be empty"]);
  });
});
