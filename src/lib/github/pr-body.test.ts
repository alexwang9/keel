import { describe, expect, it } from "vitest";
import { prTitle, renderPrBody } from "@/lib/github/pr-body";
import { planFolderPaths, ROOT_PATHS } from "@/lib/github/repo-context/schema";
import { SpecSchema } from "@/lib/spec/schema";
import { completeDraft } from "@/test/fixtures/spec";
import { shelfTickets } from "@/test/fixtures/tickets";

const numbers = new Map(shelfTickets.map((ticket, index) => [ticket.id, index + 11]));

describe("renderPrBody", () => {
  it("names the two new files and links every issue in order", () => {
    const body = renderPrBody(ROOT_PATHS, shelfTickets, numbers);
    expect(body).toContain("Nothing else in the repo changes.");
    expect(body).toContain("- `SPEC.md`: the spec\n- `docs/interview.md`: the interview");
    const links = body.split("\n").filter((line) => /^- #\d+ /.test(line));
    expect(links).toEqual(
      shelfTickets.map((ticket, index) => `- #${String(index + 11)} ${ticket.title}`),
    );
  });

  it("uses the plan's folder paths and says None. without issues", () => {
    const body = renderPrBody(planFolderPaths("1a2b3c4d"), shelfTickets, new Map());
    expect(body).toContain("`docs/keel/1a2b3c4d/SPEC.md`");
    expect(body).toContain(
      "## Issues\n\nCreated from the spec's planned features, in dependency order:\n\nNone.",
    );
  });
});

describe("prTitle", () => {
  it("names the spec", () => {
    expect(prTitle(SpecSchema.parse(completeDraft))).toBe("Add the Keel spec: Shelf");
  });
});
