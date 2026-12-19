import { document, oneLine } from "@/lib/markdown";
import type { PlanPaths } from "@/lib/github/repo-context/schema";
import type { Spec } from "@/lib/spec/schema";
import type { Ticket } from "@/lib/tickets/schema";

/** GitHub's limit on PR titles is generous; this keeps them readable in lists. */
const TITLE_CHARS = 200;

export const prTitle = (spec: Spec): string =>
  `Add the Keel spec: ${oneLine(spec.name)}`.slice(0, TITLE_CHARS);

/**
 * The plan's PR description: what it adds (only the two new files), and every issue made from
 * the spec, in dependency order. Deterministic for the same inputs.
 */
export function renderPrBody(
  paths: PlanPaths,
  tickets: readonly Ticket[],
  numbers: ReadonlyMap<string, number>,
): string {
  const issues = tickets.flatMap((ticket) => {
    const number = numbers.get(ticket.id);
    return number === undefined ? [] : [`- #${String(number)} ${oneLine(ticket.title)}`];
  });
  return document([
    "Adds the Keel plan for this repo. Nothing else in the repo changes.",
    [`- \`${paths.spec}\`: the spec`, `- \`${paths.transcript}\`: the interview it came from`].join(
      "\n",
    ),
    "## Issues",
    "Created from the spec's planned features, in dependency order:",
    issues.length === 0 ? "None." : issues.join("\n"),
    "Planned with Keel.",
  ]);
}
