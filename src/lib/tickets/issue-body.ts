import { document, normalize, oneLine } from "@/lib/markdown";
import type { PlanId } from "@/lib/plan-id";
import { err, ok, type Result } from "@/lib/result";
import type { Ticket } from "@/lib/tickets/schema";

/**
 * What `parseIssueBody` recovers from an issue. Title and size live on the issue itself (title
 * and `size:*` label), so they aren't part of the body.
 */
export interface ParsedIssueBody {
  ticketId: string;
  /** The plan the ticket belongs to; `null` for a v1 issue, written before plans existed. */
  plan: PlanId | null;
  description: string;
  acceptanceChecks: string[];
  /** Issue numbers, in body order, without repeats. */
  dependsOn: number[];
}

// v2 adds the plan id. v1 (and the unversioned form, written before versions or by hand) has none.
const FORMAT_VERSION = 2;
const CHECKS_HEADING = "## Acceptance checks";
const DEPENDENCIES_HEADING = "## Dependencies";

const MARKER = /<!--\s*keel:ticket=(T[1-9]\d{0,3})(?:\s+plan=([0-9a-f]{8}))?(?:\s+v(\d+))?\s*-->/;
const CHECK_LINE = /^[-*]\s+(?:\[[ xX]\]\s+)?(.+)$/;
const DEPENDENCY_LINE = /^(?:[-*]\s+)?depends on #([1-9]\d*)$/i;

export const ticketMarker = (id: string, plan: PlanId): string =>
  `<!-- keel:ticket=${id} plan=${plan} v${String(FORMAT_VERSION)} -->`;

/** The plan a marker names, if its version and plan agree: v2 needs one, v1 has none. */
function markerPlan(
  plan: string | undefined,
  version: string | undefined,
): Result<PlanId | null, string> {
  if (version === "2") return plan === undefined ? err("Keel issue v2 without a plan") : ok(plan);
  if (version !== undefined && version !== "1")
    return err(`unsupported Keel issue format v${version}`);
  return plan === undefined ? ok(null) : err("Keel issue v1 with a plan");
}

/**
 * Renders a ticket as a GitHub issue body. Every dependency must already have an issue number,
 * which holds when issues are created in topological order.
 */
export function renderIssueBody(
  ticket: Ticket,
  issueNumbers: ReadonlyMap<string, number>,
  plan: PlanId,
): Result<string, string> {
  const numbers: number[] = [];
  for (const dependency of ticket.dependsOn) {
    const number = issueNumbers.get(dependency);
    if (number === undefined)
      return err(`no issue number for ${dependency}, which ${ticket.id} depends on`);
    numbers.push(number);
  }

  return ok(
    document([
      ticketMarker(ticket.id, plan),
      normalize(ticket.description),
      CHECKS_HEADING,
      ticket.acceptanceChecks.map((check) => `- [ ] ${oneLine(check)}`).join("\n"),
      DEPENDENCIES_HEADING,
      numbers.length === 0
        ? "None."
        : numbers.map((number) => `Depends on #${String(number)}`).join("\n"),
    ]),
  );
}

const lastIndexOf = (lines: readonly string[], heading: string, before: number): number =>
  lines.slice(0, before).findLastIndex((line) => line.toLowerCase() === heading.toLowerCase());

const matches = (lines: readonly string[], pattern: RegExp): string[] =>
  lines.flatMap((line) => {
    const captured = pattern.exec(line)?.[1];
    return captured === undefined ? [] : [captured.trim()];
  });

/**
 * Reads a Keel issue body back, tolerating edits made on GitHub: ticked checks, CRLF, extra
 * whitespace, a missing section (read as empty) and text added around the sections. The last
 * `## Dependencies` heading, and the last `## Acceptance checks` heading before it, mark the
 * sections, so a description that contains those headings or `Depends on #N` still round-trips.
 */
export function parseIssueBody(body: string): Result<ParsedIssueBody, string> {
  const text = normalize(body);
  const marker = MARKER.exec(text);
  if (!marker?.[1]) return err("not a Keel issue: no keel:ticket marker");
  const plan = markerPlan(marker[2], marker[3]);
  if (!plan.ok) return plan;

  // Drop the marker and the blank lines around it; any text the user put above it is kept.
  const lines = [text.slice(0, marker.index), text.slice(marker.index + marker[0].length)]
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join("\n\n")
    .split("\n");
  const trimmed = lines.map((line) => line.trim());
  const dependencies = lastIndexOf(trimmed, DEPENDENCIES_HEADING, trimmed.length);
  const dependenciesAt = dependencies === -1 ? trimmed.length : dependencies;
  const checks = lastIndexOf(trimmed, CHECKS_HEADING, dependenciesAt);
  const descriptionEnd = checks === -1 ? dependenciesAt : checks;

  return ok({
    ticketId: marker[1],
    plan: plan.value,
    description: normalize(lines.slice(0, descriptionEnd).join("\n")),
    acceptanceChecks:
      checks === -1 ? [] : matches(trimmed.slice(checks + 1, dependenciesAt), CHECK_LINE),
    dependsOn: [
      ...new Set(
        dependencies === -1
          ? []
          : matches(trimmed.slice(dependencies + 1), DEPENDENCY_LINE).map(Number),
      ),
    ],
  });
}
