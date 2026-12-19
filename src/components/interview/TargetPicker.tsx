"use client";

import { useId, useState } from "react";
import { buttonClass, inputClass, primaryButtonClass } from "@/components/review/inputs";
import { loadRepoContext } from "@/lib/github/repo-context/browser";
import { parseRepoRef } from "@/lib/github/repo-ref";
import { planIdOf } from "@/lib/plan-id";
import type { Target } from "@/lib/state/schema";

/** The project a first message starts: its id (which names the plan) and where it goes. */
export interface FirstMessage {
  id: string;
  target: Target;
}

interface TargetPickerProps {
  // `null` while an existing repo is chosen but not read yet: the interview can't start.
  onChange: (first: FirstMessage | null) => void;
}

type Existing = Extract<Target, { kind: "existing" }>;

/** What Keel read, and what it will add, so the user knows before the interview starts. */
function ContextSummary({ target, onChange }: { target: Existing; onChange: () => void }) {
  const { context, paths } = target;
  const files = context.files.map((file) => file.path).join(", ") || "no key files";
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p>
        <a
          href={context.repo.htmlUrl}
          target="_blank"
          rel="noreferrer"
          className="font-medium underline"
        >
          {context.repo.fullName}
        </a>{" "}
        · {context.tree.length.toLocaleString("en")} files listed
        {context.treeTruncated ? " (more not shown)" : ""} · read {files}
      </p>
      <p className="text-zinc-600 dark:text-zinc-400">
        Keel will add <code>{paths.spec}</code> and <code>{paths.transcript}</code> through a pull
        request, and nothing else.
      </p>
      <div>
        <button type="button" onClick={onChange} className={buttonClass}>
          Change repo
        </button>
      </div>
    </div>
  );
}

/**
 * Before the interview: plan a new repo, or point Keel at an existing one it then reads. The
 * project id is fixed here, since the plan id inside it decides where the files go.
 */
export function TargetPicker({ onChange }: TargetPickerProps) {
  const name = useId();
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<Target["kind"]>("new");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [existing, setExisting] = useState<Existing | null>(null);

  const choose = (next: Target["kind"]) => {
    setKind(next);
    setProblem(null);
    onChange(
      next === "new" ? { id, target: { kind: "new" } } : existing && { id, target: existing },
    );
  };

  const read = async () => {
    const ref = parseRepoRef(input);
    if (!ref.ok) {
      setProblem(ref.error);
      return;
    }
    setLoading(true);
    setProblem(null);
    const result = await loadRepoContext(ref.value, planIdOf(id));
    setLoading(false);
    if (!result.ok) {
      setProblem(result.error);
      return;
    }
    const target: Existing = { kind: "existing", ...ref.value, ...result.value };
    setExisting(target);
    onChange({ id, target });
  };

  return (
    <section
      aria-label="Where the plan goes"
      className="flex flex-col gap-3 border-b border-zinc-200 px-6 py-4 dark:border-zinc-800"
    >
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="sr-only">Where the plan goes</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name={name}
            checked={kind === "new"}
            onChange={() => {
              choose("new");
            }}
          />
          New repo
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name={name}
            checked={kind === "existing"}
            onChange={() => {
              choose("existing");
            }}
          />
          Existing repo
        </label>
      </fieldset>
      {kind === "existing" &&
        (existing ? (
          <ContextSummary
            target={existing}
            onChange={() => {
              setExisting(null);
              onChange(null);
            }}
          />
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void read();
            }}
          >
            <label className="flex flex-1 flex-col gap-1 text-sm">
              <span>GitHub repo</span>
              <input
                className={inputClass}
                value={input}
                placeholder="owner/name or a github.com link"
                onChange={(event) => {
                  setInput(event.target.value);
                }}
              />
            </label>
            <button
              type="submit"
              disabled={loading || input.trim() === ""}
              className={primaryButtonClass}
            >
              {loading ? "Reading…" : "Read repo"}
            </button>
            {problem && (
              <p role="alert" className="w-full text-sm text-red-700 dark:text-red-400">
                {problem}
              </p>
            )}
          </form>
        ))}
    </section>
  );
}
