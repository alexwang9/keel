import { describe, expect, it } from "vitest";
import { MAX_INTERVIEW_BODY_BYTES, parseInterviewRequest } from "@/lib/llm/interview/request";
import { CONTEXT_LIMITS } from "@/lib/github/repo-context/schema";
import { shelfContext } from "@/test/fixtures/repo-context";

const valid = { history: [{ role: "user", content: "Hi" }], draft: { name: "Shelf" } };

describe("parseInterviewRequest", () => {
  it("accepts an existing repo's context", () => {
    const body = { ...valid, repoContext: shelfContext };
    expect(parseInterviewRequest(JSON.stringify(body))).toEqual({ ok: true, value: body });
  });

  it("rejects a repo context over its caps or with a bad commit", () => {
    const big = "x".repeat(CONTEXT_LIMITS.fileBytes + 1);
    for (const repoContext of [
      { ...shelfContext, files: [{ path: "README.md", content: big, truncated: false }] },
      { ...shelfContext, headSha: "not-a-sha" },
    ]) {
      const result = parseInterviewRequest(JSON.stringify({ ...valid, repoContext }));
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error.errors.join("\n")).toMatch(/^repoContext\./m);
    }
  });

  it("accepts a history and a draft", () => {
    expect(parseInterviewRequest(JSON.stringify(valid))).toEqual({ ok: true, value: valid });
  });

  it("rejects a body that isn't JSON", () => {
    expect(parseInterviewRequest("{nope")).toEqual({
      ok: false,
      error: { status: 400, errors: ["request body is not valid JSON"] },
    });
  });

  it("rejects an invalid draft or history with the paths at fault", () => {
    const result = parseInterviewRequest(
      JSON.stringify({ history: [], draft: { projectType: { kind: "game" } } }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.status).toBe(400);
    expect(result.error.errors.some((error) => error.startsWith("history"))).toBe(true);
    expect(result.error.errors.some((error) => error.startsWith("draft.projectType"))).toBe(true);
  });

  it("rejects a missing draft", () => {
    const result = parseInterviewRequest(JSON.stringify({ history: valid.history }));
    expect(result).toMatchObject({ ok: false, error: { status: 400 } });
  });

  it("rejects an oversized body before parsing it", () => {
    const body = JSON.stringify({ ...valid, padding: "x".repeat(MAX_INTERVIEW_BODY_BYTES) });
    expect(parseInterviewRequest(body)).toMatchObject({ ok: false, error: { status: 413 } });
  });
});
