import { describe, expect, it } from "vitest";
import {
  isSameSpecFile,
  parseSpecMarker,
  renderSpecMarkdown,
  SPEC_MARKER,
  specMarker,
} from "@/lib/spec/render";
import { SpecSchema, type SpecDraft } from "@/lib/spec/schema";
import { completeDraft } from "@/test/fixtures/spec";

const spec = (overrides: SpecDraft = {}) => SpecSchema.parse({ ...completeDraft, ...overrides });

describe("renderSpecMarkdown", () => {
  it("renders the full template", async () => {
    await expect(renderSpecMarkdown(spec())).toMatchFileSnapshot("__snapshots__/SPEC.md");
  });

  it("is deterministic", () => {
    expect(renderSpecMarkdown(spec())).toBe(renderSpecMarkdown(spec()));
  });

  it("starts with the Keel marker and ends with exactly one newline", () => {
    const markdown = renderSpecMarkdown(spec());

    expect(markdown.split("\n")[0]).toBe(SPEC_MARKER);
    expect(markdown).toMatch(/[^\n]\n$/);
  });

  it("renders explicit none values with their reasons", () => {
    const markdown = renderSpecMarkdown(
      spec({
        dataModel: { none: true, reason: "Stateless CLI." },
        integrations: { none: true, reason: "Works offline." },
        auth: { none: false, description: "GitHub sign-in." },
      }),
    );

    expect(markdown).toContain("## Data model\n\nNone: Stateless CLI.\n");
    expect(markdown).toContain("## Integrations\n\nNone: Works offline.\n");
    expect(markdown).toContain("## Auth\n\nGitHub sign-in.\n");
  });

  it("renders empty optional lists as None", () => {
    const markdown = renderSpecMarkdown(spec({ outOfScope: [], constraints: [] }));

    expect(markdown).toContain("## Out of scope\n\nNone.\n");
    expect(markdown).toContain("## Constraints and preferences\n\nNone.\n");
  });

  it("keeps multi-line text inside its list item and headings on one line", () => {
    const markdown = renderSpecMarkdown(
      spec({
        name: "Shelf\r\nApp",
        outOfScope: ["Buying books\nor selling them"],
      }),
    );

    expect(markdown).toContain("# Shelf App\n");
    expect(markdown).toContain("- Buying books\n  or selling them\n");
    expect(markdown).not.toContain("\r");
  });

  it("names relationship ends by entity name", () => {
    expect(renderSpecMarkdown(spec())).toContain(
      "- Club → Book (one-to-many): A club has many books.",
    );
  });
});

describe("renderSpecMarkdown: sparse data model", () => {
  it("omits the fields line for an entity without fields and shows no relationships as None", () => {
    const markdown = renderSpecMarkdown(
      spec({
        dataModel: {
          none: false,
          entities: [{ id: "E1", name: "Note", description: "A note.", fields: [] }],
          relationships: [],
        },
      }),
    );

    expect(markdown).toContain(
      "### Entities\n\n- **Note**: A note.\n\n### Relationships\n\nNone.\n",
    );
  });
});

describe("renderSpecMarkdown: built and planned features", () => {
  const [f1, f2] = completeDraft.features;
  if (!f1 || !f2) throw new Error("fixture needs two features");

  it("renders one Core features section when nothing is built (unchanged bytes)", () => {
    const markdown = renderSpecMarkdown(spec());
    expect(markdown).toContain("## Core features\n\n### F1. Shared reading list");
    expect(markdown).not.toContain("## Existing features");
  });

  it("splits Existing and Planned features once anything is built, keeping ids", () => {
    const markdown = renderSpecMarkdown(spec({ features: [{ ...f1, status: "built" }, f2] }));
    expect(markdown).not.toContain("## Core features");
    expect(markdown).toContain("## Existing features\n\n### F1. Shared reading list");
    expect(markdown).toContain("## Planned features\n\n### F2. Vote on the next book");
    expect(markdown.indexOf("## Planned features")).toBeLessThan(
      markdown.indexOf("## Out of scope"),
    );
  });
});

describe("SPEC.md markers", () => {
  const plan = "1a2b3c4d";

  it("writes a v2 marker naming the plan, and v1 without one", () => {
    expect(renderSpecMarkdown(spec(), plan).split("\n")[0]).toBe(
      "<!-- keel:spec v2 plan=1a2b3c4d -->",
    );
    expect(specMarker(null)).toBe(SPEC_MARKER);
  });

  it.each([
    ["<!-- keel:spec v1 -->\n# X", { plan: null }],
    ["<!-- keel:spec v2 plan=1a2b3c4d -->\n# X", { plan }],
    ["<!--keel:spec v2 plan=1a2b3c4d-->", { plan }],
    ["# A SPEC.md someone wrote", undefined],
    ["<!-- keel:spec v3 plan=1a2b3c4d -->", undefined],
    ["<!-- keel:spec v2 -->", undefined],
    ["\n<!-- keel:spec v1 -->", undefined],
  ])("reads %j", (text, expected) => {
    expect(parseSpecMarker(text)).toEqual(expected);
  });

  it("matches the same spec for the same plan, or a v1 file of it", () => {
    expect(isSameSpecFile(renderSpecMarkdown(spec(), plan), spec(), plan)).toBe(true);
    expect(isSameSpecFile(renderSpecMarkdown(spec()), spec(), plan)).toBe(true);
  });

  it("rejects another plan, another spec, or a file without a marker", () => {
    expect(isSameSpecFile(renderSpecMarkdown(spec(), "ffffffff"), spec(), plan)).toBe(false);
    expect(isSameSpecFile(renderSpecMarkdown(spec({ name: "Other" }), plan), spec(), plan)).toBe(
      false,
    );
    const unmarked = renderSpecMarkdown(spec(), plan).split("\n").slice(1).join("\n");
    expect(isSameSpecFile(unmarked, spec(), plan)).toBe(false);
  });
});
