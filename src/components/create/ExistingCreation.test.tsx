import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CreationScreen } from "@/components/create/CreationScreen";
import { CreateGate } from "@/components/tickets/CreateGate";
import type { Creation } from "@/lib/state/schema";
import { shelfTickets } from "@/test/fixtures/tickets";

const repo = { fullName: "octocat/shelf", htmlUrl: "https://github.com/octocat/shelf" };

describe("CreateGate: existing repo", () => {
  it("adds the plan to the repo directly, with no name to pick", async () => {
    const onStart = vi.fn();
    render(
      <CreateGate
        blockers={[]}
        projectName="Shelf"
        existingRepo={{ fullName: "octocat/shelf", name: "shelf" }}
        onStart={onStart}
      />,
    );
    expect(screen.getByText(/adds only the spec and the interview transcript/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add to octocat/shelf" }));
    expect(onStart).toHaveBeenCalledWith("shelf", false);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});

describe("CreationScreen: existing repo", () => {
  const creation: Creation = {
    repoName: "shelf",
    existing: false,
    repo,
    committed: true,
    labelled: true,
    issues: { T1: 1, T2: 2, T3: 3, T4: 4 },
    pr: { number: 5, url: "https://github.com/octocat/shelf/pull/5" },
    startedAt: "2026-12-01T00:00:00.000Z",
    completedAt: null,
  };
  const existing = {
    branch: "keel/spec-1a2b3c4d",
    paths: { spec: "SPEC.md", transcript: "docs/interview.md" } as const,
  };

  it("shows the branch, the files it adds and the PR", () => {
    render(
      <CreationScreen
        creation={creation}
        tickets={shelfTickets}
        done={false}
        run={{ status: "running" }}
        onResume={vi.fn()}
        onChangeName={vi.fn()}
        existing={existing}
      />,
    );
    expect(screen.getByRole("heading", { name: "Adding the plan" })).toBeInTheDocument();
    expect(
      screen.getByRole("listitem", {
        name: "Branch keel/spec-1a2b3c4d adding SPEC.md and docs/interview.md",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "#5" })).toHaveAttribute(
      "href",
      "https://github.com/octocat/shelf/pull/5",
    );
  });

  it("offers no name change when a run fails before the repo is confirmed", () => {
    render(
      <CreationScreen
        creation={{
          ...creation,
          repo: null,
          committed: false,
          labelled: false,
          issues: {},
          pr: null,
        }}
        tickets={shelfTickets}
        done={false}
        run={{
          status: "error",
          error: { code: "no_push", message: "No push.", retryable: false },
        }}
        onResume={vi.fn()}
        onChangeName={vi.fn()}
        existing={existing}
      />,
    );
    expect(screen.queryByRole("button", { name: "Change name" })).not.toBeInTheDocument();
  });
});
