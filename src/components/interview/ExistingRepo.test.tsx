import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "@/components/interview/Workspace";
import { REPO_ACCESS_COPY } from "@/lib/github/repo-context/schema";
import type { HistoryMessage } from "@/lib/llm/interview/history";
import { planIdOf } from "@/lib/plan-id";
import { PersistedStateSchema, STORAGE_KEY } from "@/lib/state/schema";
import { shelfContext } from "@/test/fixtures/repo-context";
import { server } from "@/test/msw/server";
import { events, interviewApi } from "@/test/msw/sse-routes";

const reply: HistoryMessage = {
  role: "assistant",
  content: [{ type: "text", text: "Shelf is a reading list. What next?" }],
};

/** Scripts the repo-context route; records the URLs it was asked for. */
function contextApi(answer: () => Response): URL[] {
  const urls: URL[] = [];
  server.use(
    http.get("*/api/github/repo-context", ({ request }) => {
      urls.push(new URL(request.url));
      return answer();
    }),
  );
  return urls;
}

const pathsFor = (plan: string) => ({
  spec: `docs/keel/${plan}/SPEC.md`,
  transcript: `docs/keel/${plan}/interview.md`,
});

async function readRepo(input = "octocat/shelf") {
  await userEvent.click(screen.getByRole("radio", { name: "Existing repo" }));
  await userEvent.type(screen.getByRole("textbox", { name: "GitHub repo" }), input);
  await userEvent.click(screen.getByRole("button", { name: "Read repo" }));
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("Workspace: existing repo", () => {
  it("reads the repo first, then sends its context with the interview", async () => {
    const urls = contextApi(() => {
      const plan = urls.at(-1)?.searchParams.get("plan") ?? "";
      return HttpResponse.json({ context: shelfContext, paths: pathsFor(plan) });
    });
    const api = interviewApi([events({ type: "turn", messages: [reply] })]);
    render(<Workspace />);

    await readRepo();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeInTheDocument();
    expect(screen.getByText(/4 files listed/)).toBeInTheDocument();
    const plan = urls[0]?.searchParams.get("plan") ?? "";
    expect(urls[0]?.searchParams.get("repo")).toBe("octocat/shelf");
    expect(screen.getByText(`docs/keel/${plan}/SPEC.md`)).toBeInTheDocument();
    expect(screen.getByText(/build next in octocat\/shelf/)).toBeInTheDocument();

    await userEvent.type(screen.getByRole("textbox", { name: "Message" }), "Add votes{Enter}");
    expect(await screen.findByText("Shelf is a reading list. What next?")).toBeInTheDocument();
    expect(api.bodies).toEqual([
      { history: [{ role: "user", content: "Add votes" }], draft: {}, repoContext: shelfContext },
    ]);

    const state = PersistedStateSchema.parse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? ""));
    const project = Object.values(state.projects)[0];
    expect(project && planIdOf(project.id)).toBe(plan);
    expect(project?.target).toEqual({
      kind: "existing",
      owner: "octocat",
      name: "shelf",
      context: shelfContext,
      paths: pathsFor(plan),
    });
    expect(screen.getByText("Planning into octocat/shelf")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Existing repo" })).not.toBeInTheDocument();
  });

  it("hides the chat until the repo is read, and shows a refusal", async () => {
    contextApi(() =>
      HttpResponse.json({ error: "no_push", message: REPO_ACCESS_COPY.no_push }, { status: 422 }),
    );
    render(<Workspace />);

    await userEvent.click(screen.getByRole("radio", { name: "Existing repo" }));
    expect(screen.queryByRole("textbox", { name: "Message" })).not.toBeInTheDocument();
    await readRepo("https://github.com/octocat/shelf");
    expect(await screen.findByRole("alert")).toHaveTextContent(REPO_ACCESS_COPY.no_push);
    expect(screen.queryByRole("textbox", { name: "Message" })).not.toBeInTheDocument();
  });

  it("rejects input that isn't a repo without calling Keel", async () => {
    const urls = contextApi(() => HttpResponse.json({}));
    render(<Workspace />);
    await readRepo("not a repo");
    expect(screen.getByRole("alert")).toHaveTextContent(/owner\/name/);
    expect(urls).toEqual([]);
  });

  it("goes back to the repo field with Change repo, and back to a new repo", async () => {
    contextApi(() => HttpResponse.json({ context: shelfContext, paths: pathsFor("00000000") }));
    render(<Workspace />);
    await readRepo();
    await userEvent.click(await screen.findByRole("button", { name: "Change repo" }));
    expect(screen.getByRole("textbox", { name: "GitHub repo" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Message" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "New repo" }));
    expect(screen.getByRole("textbox", { name: "Message" })).toBeInTheDocument();
  });
});
