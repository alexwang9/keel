import { bullet, bullets, document, normalize, oneLine } from "@/lib/markdown";
import type { PlanId } from "@/lib/plan-id";
import type { DataModel, Feature, ProjectType, Spec } from "@/lib/spec/schema";

/**
 * First line of a SPEC.md without a plan: what Keel wrote before Phase 13, and what prompts and
 * previews still render, so their bytes don't change.
 */
export const SPEC_MARKER = "<!-- keel:spec v1 -->";

/** First line of every SPEC.md Keel writes into a repo. Lets a later run recognise its plan. */
export const specMarker = (plan: PlanId | null): string =>
  plan === null ? SPEC_MARKER : `<!-- keel:spec v2 plan=${plan} -->`;

const MARKER_LINE = /^<!--\s*keel:spec\s+(?:v1|v2\s+plan=([0-9a-f]{8}))\s*-->$/;

/**
 * The plan a Keel SPEC.md belongs to (`null` for a v1 file, which has none), or `undefined` when
 * the text doesn't start with a Keel marker.
 */
export function parseSpecMarker(text: string): { plan: PlanId | null } | undefined {
  const match = MARKER_LINE.exec(text.split("\n", 1)[0]?.trim() ?? "");
  if (!match) return undefined;
  return { plan: match[1] ?? null };
}

/**
 * True when `file` is this spec as Keel writes it for `plan`: the same text below the marker,
 * and a marker naming this plan, or none (a v1 file from before plans existed).
 */
export function isSameSpecFile(file: string, spec: Spec, plan: PlanId): boolean {
  const marker = parseSpecMarker(file);
  if (!marker || (marker.plan !== null && marker.plan !== plan)) return false;
  const body = (text: string): string => text.slice(text.indexOf("\n"));
  return body(file) === body(renderSpecMarkdown(spec, plan));
}

export const PROJECT_KIND_LABELS: Record<ProjectType["kind"], string> = {
  "web-app": "Web app",
  "mobile-app": "Mobile app",
  cli: "CLI",
  library: "Library",
  "api-service": "API service",
  "desktop-app": "Desktop app",
  other: "Other",
};

const section = (heading: string, body: string): string => `## ${heading}\n\n${body}`;

const noneLine = (reason: string): string => `None: ${oneLine(reason)}`;

const labelled = (label: string, text: string): string =>
  bullet(`**${oneLine(label)}**: ${normalize(text)}`);

function renderFeature(feature: Feature): string {
  return [
    `### ${feature.id}. ${oneLine(feature.title)}`,
    normalize(feature.description),
    "Acceptance checks:",
    bullets(feature.acceptanceChecks),
  ].join("\n\n");
}

function renderDataModel(model: DataModel): string {
  if (model.none) return noneLine(model.reason);

  const names = new Map(model.entities.map((entity) => [entity.id, oneLine(entity.name)]));
  const nameOf = (id: string): string => names.get(id) ?? id;
  const entities = model.entities.map((entity) => {
    const item = labelled(entity.name, entity.description);
    return entity.fields.length === 0 ? item : `${item}\n  Fields: ${entity.fields.join(", ")}`;
  });
  const relationships = model.relationships.map(({ from, to, kind, description }) =>
    bullet(`${nameOf(from)} → ${nameOf(to)} (${kind}): ${normalize(description)}`),
  );

  return [
    "### Entities",
    entities.join("\n"),
    "### Relationships",
    relationships.length === 0 ? "None." : relationships.join("\n"),
  ].join("\n\n");
}

function renderIntegrations(integrations: Spec["integrations"]): string {
  if (integrations.none) return noneLine(integrations.reason);
  return integrations.items.map((item) => labelled(item.name, item.purpose)).join("\n");
}

function renderAuth(auth: Spec["auth"]): string {
  return auth.none ? noneLine(auth.reason) : normalize(auth.description);
}

/**
 * One "Core features" section, or Existing and Planned sections once anything is built. A spec
 * with every feature planned renders exactly as it did before features had a status.
 */
function renderFeatures(features: readonly Feature[]): string[] {
  const built = features.filter((feature) => feature.status === "built");
  const list = (items: readonly Feature[]): string => items.map(renderFeature).join("\n\n");
  if (built.length === 0) return [section("Core features", list(features))];
  return [
    section("Existing features", list(built)),
    section("Planned features", list(features.filter((feature) => feature.status !== "built"))),
  ];
}

/**
 * Renders the approved spec as SPEC.md. Pure and deterministic: lists keep their order, and the
 * same spec always produces the same bytes. Open questions are omitted because a complete spec
 * has none. `plan` goes into the marker; without one (prompts, previews) it's the v1 marker.
 */
export function renderSpecMarkdown(spec: Spec, plan: PlanId | null = null): string {
  const { kind, detail } = spec.projectType;
  return document([
    specMarker(plan),
    `# ${oneLine(spec.name)}`,
    section("Problem", normalize(spec.problem)),
    section("Goal", normalize(spec.goal)),
    section("Target users", normalize(spec.targetUsers)),
    section("Project type", `${PROJECT_KIND_LABELS[kind]}: ${normalize(detail)}`),
    ...renderFeatures(spec.features),
    section("Out of scope", bullets(spec.outOfScope)),
    section("Data model", renderDataModel(spec.dataModel)),
    section("Integrations", renderIntegrations(spec.integrations)),
    section("Auth", renderAuth(spec.auth)),
    section("Deployment target", normalize(spec.deploymentTarget)),
    section("Constraints and preferences", bullets(spec.constraints)),
  ]);
}
