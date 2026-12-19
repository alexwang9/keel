# V0 Plan

Each phase is one session and leaves the app running with `pnpm check` green. Status: `[ ]` todo · `[~]` in progress · `[x]` done. When a phase finishes, tick its box, add the commit hash, and log new decisions in `DECISIONS.md`.

Flow being built: sign in with GitHub → chat interview → spec review/edit → approve → ticket generation → ticket review/edit → create repo + issues → dependency graph.

---

## [x] Phase 0: Scaffold and tooling (`df00f00`)

Set up the project skeleton so every later phase only adds features.

Done when:

- [x] Next.js App Router + TS strict + Tailwind app, created with pnpm, runs with `pnpm dev`, and shows a placeholder landing page
- [x] ESLint (flat config) + Prettier configured; `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check` scripts exist and pass
- [x] Vitest + Testing Library + MSW wired up, with one sample component test and one sample MSW-backed test
- [x] `src/lib/env.ts` validates env with Zod; `.env.example` lists every variable; `.gitignore` excludes `.env*` except the example
- [x] Directory layout from CLAUDE.md created (empty modules where needed)
- [x] Current versions of Next.js, `@anthropic-ai/sdk`, Octokit, Zod, iron-session checked and pinned (`arctic` turned out to be deprecated on npm and was replaced by `@octokit/oauth-methods`, see DECISIONS.md)
- [x] Committed

## [x] Phase 1: Spec domain core (pure, no UI) (`14f91bb`, `4be86c2`)

Done when:

- [x] `src/lib/spec/schema.ts`: full spec Zod schema (all template fields, stable ids on list items, explicit `none` for integrations and auth), plus a `SpecDraft` (partial) schema for mid-interview state
- [x] `applySpecPatch(draft, patch)`: merges a typed patch (set field, upsert or remove a list item by id); tested, including invalid patches
- [x] `isSpecComplete(draft)` returns `{ complete: true, spec } | { complete: false, missing: string[] }`; tested per field
- [x] `renderSpecMarkdown(spec)`: deterministic SPEC.md, snapshot-tested
- [x] `renderTranscriptMarkdown(messages)` for `docs/interview.md`; tested
- [x] Committed

## [x] Phase 2: Ticket domain core (pure, no UI) (`0422fba`, `3e43648`, `8600c48`, `711d5a3`)

Done when:

- [x] `src/lib/tickets/schema.ts`: ticket schema (local id, title, description, acceptance checks, `S|M|L`, dependency ids)
- [x] `validateDag(tickets)` reports unknown references, self-references and cycles (with the cycle path); tested, including large and edge cases
- [x] `topoSort(tickets)`: stable, deterministic order; tested
- [x] Edit-proposal op schema + `applyProposalOps(tickets, acceptedOps)` that re-validates the DAG; tested
- [x] `renderIssueBody(ticket, idToIssueNumber)` / `parseIssueBody(body)` round-trip (`Depends on #N`, acceptance checklist, `<!-- keel:ticket=Tn -->` marker); tested
- [x] Committed

## [x] Phase 3: GitHub sign-in (`aeeae44`, `c41da4a`, `294f7ca`, `6d7379e`)

Done when:

- [x] OAuth App flow with `@octokit/oauth-methods`: `/api/auth/login` (crypto-random state; PKCE `S256`, which GitHub supports for OAuth Apps), `/api/auth/callback`, `/api/auth/logout`
- [x] Scope requested is exactly what DECISIONS.md says (`public_repo`)
- [x] Session in an `iron-session` cookie (httpOnly, secure, sameSite=lax) holding token + login; `getSession()` is `server-only`
- [x] Allowlist enforced (`ALLOWED_GITHUB_LOGINS`); non-allowlisted users see a friendly page, get no session, and have their grant deleted
- [x] Protected app routes redirect to sign-in; the header shows avatar, login and sign-out
- [x] Tests: callback happy path, state mismatch, allowlist rejection (GitHub mocked with MSW), and an assertion that no response body or client prop contains the token
- [x] Committed

## [x] Phase 4: Interview backend (`2524280`, `0ae4f6e`)

Done when:

- [x] `src/lib/llm/config.ts` holds models, effort and max tokens per task (`claude-sonnet-5-5` for the interview); `src/lib/llm/client.ts` is the single Anthropic client factory
- [x] Interview system prompt + `update_spec` and `finish_interview` tool definitions generated from the Zod schemas (`finish_interview` is strict; `update_spec` isn't, because the API rejected its strict grammar as too large; see DECISIONS.md)
- [x] `POST /api/interview` (auth required): validates `{ history, draft }`, streams SSE events (`text`, `specPatch`, `turn`, `complete`, `error`), and runs the tool loop server-side within one request
- [x] `finish_interview` is rejected with an error `tool_result` when `isSpecComplete` fails
- [x] Refusal, `max_tokens`, rate-limit and connection errors map to typed error events
- [x] Prompt caching set on the stable prefix (live check: 4,777 tokens written to the cache on the first call)
- [x] Tests with MSW SSE fixtures: patch applied, invalid tool input rejected, premature finish rejected, refusal path, API error path
- [x] Committed

Carried to Phase 5: a billing failure ("credit balance is too low") arrives as a 400 and currently shows the `bad_request` copy; review it with the other UI error copy.

## [x] Phase 5: Interview UI + client state (`a793070`, `3ba2b1d`, `b511185`, `cf7069b`)

Done when:

- [x] Versioned client state store (`keel:project:v1`) with a reducer, Zod-validated on load; corrupt state shows an export-and-reset prompt
- [x] Chat screen: user describes the idea; streamed assistant replies; live spec panel showing filled and missing fields and open questions
- [x] A refresh mid-interview restores the conversation and draft
- [x] When the interview completes, the UI moves to spec review
- [x] Error states shown with retry
- [x] Component tests for the chat and spec panel; reducer tests
- [x] Manual check: one real interview run against the live API (owner ran a full interview to the review screen, including a refresh mid-reply; everything worked)
- [x] Committed

Carried from Phase 4 and done: the billing failure now has its own `billing` copy.

Carried to Phase 12: the UI works but looks rough. Give every screen a visual design pass alongside the empty, loading and error state review.

## [x] Phase 6: Spec review, edit and approve (`4eb35cd`, `5d0380f`)

Split into 6a and 6b on one branch (Rule 3: ~1,700 and ~930 inserted lines, tests included; the owner chose a single PR).

Done when:

- [x] Structured form editor for every spec field (add, edit and remove features, acceptance checks, entities, relationships, integrations, etc.)
- [x] Live validation; Approve is disabled until `isSpecComplete` passes
- [x] Markdown preview using `renderSpecMarkdown`
- [x] "Back to interview" sends an append-only message describing the edits
- [x] Editing an approved spec reopens review and needs re-approval; the last approval is kept as `approved`. The visible "tickets are stale" part moved to Phase 7, since no tickets exist yet
- [x] Component tests for editing, validation and the approve gate
- [x] Manual check: owner ran an interview through review, editing and approval against the live API (6a)
- [x] Committed

Carried to Phase 12: the chat shows the model's Markdown raw (e.g. `**Name:**`); render it, or tell the model to write plain text.

## [x] Phase 7: Ticket generation (`6724814`, `03ef8d3`)

Split into 7a (backend) and 7b (client state and UI) on one branch (Rule 3; the owner chose one PR, as for Phase 6).

Done when:

- [x] `POST /api/tickets/generate` (auth required): Opus via structured outputs on a streamed request; progress events over SSE
- [x] Output Zod-parsed + `validateDag`; on failure, one repair retry with the errors, then a clear error. The retry is a second request sent by the client, so each call fits Vercel Hobby's 300s (see DECISIONS.md)
- [x] Prompt encodes the ticket rules (one user-visible behavior, ~3–8 files, 200–500 line diff, S/M/L, plain-English acceptance checks)
- [x] Generated tickets saved to client state; the UI moves to the ticket list
- [x] Tickets record the approved spec they came from; when `approved` differs, they show as stale with a "Regenerate" offer (moved from Phase 6)
- [x] Tests: valid generation, cyclic output → repair → success, repair fails → error, refusal (plus timeout, abort, HTTP and stream errors)
- [x] Manual check: one real generation against the live API (owner), confirming the API accepts the output grammar and a realistic spec finishes within the 280s deadline at `high` effort. The owner's run produced 7 tickets with sensible dependencies in under a minute, so effort stays `high`
- [x] Committed

Carried to Phase 12: ticket descriptions show the model's Markdown raw in the app (e.g. `**User**`), like the chat. GitHub will render it in issue bodies, so render it in the ticket list too.

## [x] Phase 8: Ticket review and edit (`57b09f3`, `e0781ca`)

Split into 8a (lib + state) and 8b (UI) on one branch (Rule 3). Phases 8 and 9 stay separate: the owner agreed that together they'd be about twice the review limit.

Done when:

- [x] Ticket list in topological order: view, add, edit (all fields, dependency picker) and delete
- [x] DAG validation runs after every edit; errors appear inline on the affected tickets
- [x] Edited tickets are tracked as "unchecked"; Create is blocked while the DAG is invalid or edits are unchecked (impact check arrives in Phase 9). Stale tickets and an empty list block it too. The Create button stays disabled until Phase 10
- [x] Component + reducer tests for edit flows and validation display
- [x] Committed

Carried to Phase 10: enable the Create repo button in `CreateGate` once `createBlockers` is empty.

## [x] Phase 9: Edit-impact proposals (`1a88562`, `087a81a`)

Split into 9a (backend) and 9b (UI) on one branch (Rule 3), one PR as for Phases 6–8.

Done when:

- [x] `POST /api/tickets/impact`: sends the spec, the current tickets and a summary of the edits; Opus returns typed proposal ops with reasons. The server builds the summary from the checked and current lists (`describeTicketEdits`), and validates the proposal as a whole, with one client-driven repair like generation
- [x] Proposal review UI: accept or reject each op; the resulting DAG is previewed and validated before applying
- [x] Applying clears the "unchecked" state; "No changes needed" is a valid outcome
- [x] Nothing changes without explicit acceptance (tested)
- [x] Tests: proposal parse, apply subset, invalid combination blocked, API error (plus repair, reused ids, refusal, timeout, stale basis, dismiss)
- [x] Manual check: one real impact check against the live API (owner), confirming the API accepts the proposal grammar and the proposal makes sense. The owner's run passed
- [x] Committed

## [x] Phase 10: Create repo, commit and issues (resumable) (`5c4139e`, `c22aa20`)

Split into 10a (backend) and 10b (client state and UI) on one branch (Rule 3), one PR as for Phases 6–9.

Done when:

- [x] Repo name step with an availability check and a suggested alternative (and "Continue in" for a Keel repo with the same spec)
- [x] `POST /api/github/create` streams per-step progress: create repo → single commit (SPEC.md, docs/interview.md, README.md) → labels → issues in topological order with real `Depends on #N`. Each request pauses at 270s and the client continues it
- [x] Creation log persisted client-side after each step; reconcile-by-marker makes retries idempotent
- [x] Failure at any step shows exactly what was created and offers Resume; resume never duplicates issues (tested)
- [x] Tests (GitHub mocked): happy path, failure mid-issues then resume, label already exists, name collision (plus private-name collision, resume refusals, pause and continue, refresh mid-creation, expired token)
- [x] Manual check: one real run into a throwaway repo (owner). The run created `alexwang9/keel-test` with 7 issues, and a reload partway through resumed without duplicates: one issue per ticket marker, every `Depends on #N` pointing at an earlier issue, one Keel commit and the four labels
- [x] Committed

Carried from Phase 8 and done: the Create repo button is enabled once `createBlockers` is empty.

## [x] Phase 11: Dependency graph view (`a5c2466`, `3ff94d3`)

Split into 11a (backend) and 11b (UI) on one branch (Rule 3), one PR as for Phases 6–10.

Done when:

- [x] `GET /api/github/graph?repo=owner/name` fetches issues and builds nodes and edges from `parseIssueBody`
- [x] React Flow + dagre top-to-bottom layout; nodes show number, title and size, and link to the issue
- [x] Shown automatically after creation and reachable later by repo URL (`/app/graph/owner/name`, or any github.com link on `/app/graph`); links to the repo and its issues list
- [x] Handles issues edited on GitHub (unknown `#N`, removed dependencies) gracefully: undrawable dependencies, self-references, cycles, label-only issues and truncation are listed as notes above the graph
- [x] Tests: graph building from fixtures, layout is deterministic, component renders (plus the route against `fakeGitHub`, repo URL parsing, the form, and loading, empty and error states)
- [x] Committed

Checked in a real browser (owner): `alexwang9/keel-test` drew all 7 issues with the right arrows and sizes. It also showed React Flow's controls in its light theme on a dark page, fixed with `colorMode="system"`.

Carried to Phase 12: jsdom can't lay out React Flow edges, so edges are tested through `toFlow`, not the DOM. The Playwright smoke test should assert that the graph draws its arrows.

## [x] Phase 12: End-to-end smoke + polish (`9812a65`, `6b1a28d`, `1a40daf`)

Split into 12a (fake externals + smoke test), 12b (polish) and 12c (README) on one branch (Rule 3), one PR as for Phases 6–11.

Done when:

- [x] `KEEL_FAKE_EXTERNALS=1` mode with in-process fakes, refused in production (and left out of production bundles)
- [x] Playwright smoke test covers sign in → interview → approve → tickets → create → graph (plus a ticket edit and impact check, and the graph's arrows, carried from Phase 11)
- [x] Empty, loading and error states reviewed on every screen, plus a visual design pass (carried from Phase 5): Markdown rendered in chat, tickets and the SPEC.md preview (carried from Phases 6 and 7), a step indicator, header navigation, loading fallbacks on signed-in pages, app-level error and not-found pages, and the Geist font actually applied
- [x] README: what Keel is, screenshots (`pnpm screenshots`, taken in fake mode), setup (OAuth App, env), architecture sketch, deploy checklist
- [x] Deployed to Vercel with production env; one real end-to-end run (owner). The run created `alexwang9/docsmith`: one Keel commit (SPEC.md with the `keel:spec v1` marker, `docs/interview.md`, README.md), the four Keel labels, and six issues, one per ticket marker `T1`–`T6`, each labelled `status:backlog` and one `size:*`, with every `Depends on #N` pointing at an earlier issue
- [x] Committed

Found during 12b: after a `next dev` recompile, fake mode's OAuth exchange reached the real github.com, because Next restores its own `fetch` and dropped MSW's patch. Fixed in `6b1a28d` by handing the fakes to each client explicitly (see DECISIONS.md).

## [~] Phase 13: Add Keel to an existing repo

Besides creating a repo, a user can point Keel at an existing public repo they can push to. Keel reads it for context, interviews about what exists and what comes next, generates tickets only for unbuilt work, adds the spec and transcript through a PR, and creates the issues. Split into 13a–13e on one branch (Rule 3), one PR as for Phases 6–12 (`ebe731d`, `0e20e1b`, `7d5cf8e`, `56c0bf8`, then 13e).

### 13a: Repo access and context (backend)

- [x] `checkExistingRepo(ref)`: refuses `no_push`, `archived`, `issues_disabled`, `not_found_or_private`, `org_restricted` with typed errors and friendly copy
- [x] `fetchRepoContext`: recursive tree (filtered, ≤2,000 paths, GitHub truncation noted), README / CLAUDE.md / AGENTS.md / manifest / SPEC.md (Keel's or not), then top-level `docs/*.md` with the leftover budget (≤40 KB each, ≤120 KB total), ≤100 open issue titles; denylisted files never read or listed
- [x] `RepoContextSchema` (Zod) and `GET /api/github/repo-context?repo=` (auth + allowlist), choosing the target paths (`SPEC.md` + `docs/interview.md`, or `docs/keel/<planId>/…`)
- [x] MSW tests: each refusal, caps and filters, denylist, private repo message, path choice when SPEC.md exists (Keel and non-Keel)

Found during 13a: org OAuth App restrictions block writes, not reads of public repos, so `org_restricted` usually first shows up at creation (13d maps the same 403).

### 13b: Plan ids, markers and spec status (pure + graph)

- [x] Feature `status: built | planned` (default planned); completeness needs ≥1 planned feature; SPEC.md splits Existing/Planned features only when any are built (byte-identical otherwise, snapshot)
- [x] `keel:ticket=Tn plan=<id> v2` and `keel:spec v2 plan=<id>` markers; parsers read v1 and v2 (round-trip tests)
- [x] Reconcile matches `(plan, ticketId)` over the user's own issues (`creator`); v1 issues count only for a new-repo resume
- [x] Graph: marked issues only when any exist, unmarked `status:backlog` issues as a warning
- [x] Review UI: Built/Planned toggle per feature

Also in 13b: the approve gate's status line says "Needs at least one planned feature" when every feature is built, and new repos write v2 markers too (the create request carries `planId`).

### 13c: Existing-repo interview and tickets (LLM)

- [x] Existing-repo system prompt variant: summarise the product from the context, confirm or correct, then interview about what's next, marking features built or planned
- [x] Repo context as a delimited, cached second system block on the interview and ticket routes; request schemas accept it with size caps
- [x] Ticket prompt: no tickets for built features
- [x] Prompt-injection fixture: an instruction planted in README doesn't change tool calls or the request the model receives beyond the data block
- [x] Tests for both prompts (snapshots), request caps, and the new-repo prompts unchanged

What the injection test proves: a mock can't show what a real model does, so the test pins what Keel controls. With a README that tries to close the data block and give orders, the request differs from a clean one only inside the data block (tools, tool choice, the fixed prompt and the messages are identical), the planted closing tags are defused, and a `finish_interview` the model might make anyway still has to pass the server's completeness check. The client still needs to send `repoContext`; that's wired in 13e.

### 13d: Existing-repo creation (backend, resumable)

- [x] `runCreate` for `target: existing`: branch `keel/spec-<planId>` from the default branch head → one commit adding only the two new files (new-file guard) → labels (existing reused) → reconcile → issues in topological order → PR whose body links every issue
- [x] Server re-checks push, archived, issues and paths; never writes to the default branch, never force-pushes, never deletes
- [x] Resume and reconcile: branch exists (same / different files), PR open / merged / closed, issues partly created; pause at 270s and continue
- [x] MSW tests for every new GitHub call, refusal and resume case, with a call log proving no existing path is written and nothing is duplicated

13d came to about 1,000 changed lines, tests included, over Rule 3's ~800. It wasn't split after the fact; the new run lives in its own module (`create-existing.ts`), next to `create.ts` rather than inside it.

### 13e: Client flow, fake mode and smoke test

- [x] Project start: "New repo" or "Existing repo" (URL or owner/name via `parseRepoRef`), with refusals shown before the interview and a short context summary
- [x] State: additive `target` and `creation.branch` / `creation.pr` under `keel:project:v1`, defaulted so saved states load (reducer and storage tests)
- [x] Creation screen for existing repos: branch, commit, labels, issues, PR link; then the graph
- [x] Fake mode: a seeded existing repo in `fakeGitHub` and an existing-repo path in the fake Anthropic; Playwright covers the existing-repo path through to the graph. The fake Anthropic needed no change: it tells tasks apart by tools and output schema, which the existing-repo prompts share
- [ ] Manual check (owner): one real run on `alexwang9/keel`, confirming no existing file changed, the PR contains only the two new files, and the issues and graph are correct
- [x] Committed

As built: the project id is fixed when the user picks an existing repo, since its plan id decides where the files go. The chat appears only once the repo is read. The branch is derived from the project id rather than stored. Fake mode seeds `octocat/bookshelf`, and `e2e/existing-repo.spec.ts` runs it through to a PR and the graph, which shows the four plan issues but not the repo's own.
