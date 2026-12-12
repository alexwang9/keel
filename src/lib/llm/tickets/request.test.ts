import { describe, expect, it } from "vitest";
import { MAX_TICKET_BODY_BYTES, parseTicketRequest } from "@/lib/llm/tickets/request";
import { SpecSchema } from "@/lib/spec/schema";
import { completeDraft } from "@/test/fixtures/spec";
import { shelfContext } from "@/test/fixtures/repo-context";

const spec = SpecSchema.parse(completeDraft);

describe("parseTicketRequest", () => {
  it("accepts an existing repo's context, with a repair too", () => {
    const repair = { output: "{}", errors: ["tickets is required"] };
    const body = { spec, repair, repoContext: shelfContext };
    expect(parseTicketRequest(JSON.stringify(body))).toEqual({ ok: true, value: body });
  });

  it("accepts a complete spec, with or without a repair", () => {
    expect(parseTicketRequest(JSON.stringify({ spec }))).toEqual({ ok: true, value: { spec } });
    const repair = { output: "{}", errors: ["tickets is required"] };
    expect(parseTicketRequest(JSON.stringify({ spec, repair }))).toEqual({
      ok: true,
      value: { spec, repair },
    });
  });

  it("rejects an incomplete spec", () => {
    const result = parseTicketRequest(JSON.stringify({ spec: { ...completeDraft, features: [] } }));
    expect(result).toMatchObject({ ok: false, error: { status: 400 } });
    expect(!result.ok && result.error.errors.join("\n")).toMatch(/features/);
  });

  it("rejects a repair without errors", () => {
    const result = parseTicketRequest(
      JSON.stringify({ spec, repair: { output: "{}", errors: [] } }),
    );
    expect(!result.ok && result.error.errors[0]).toMatch(/^repair\.errors/);
  });

  it("rejects a body over the size limit", () => {
    const body = JSON.stringify({ spec, padding: "x".repeat(MAX_TICKET_BODY_BYTES) });
    expect(parseTicketRequest(body)).toMatchObject({ ok: false, error: { status: 413 } });
  });
});
