import { expect, test, type Page } from "@playwright/test";

// Runs against `next dev` with KEEL_FAKE_EXTERNALS=1, like the smoke test. The fake GitHub has an
// existing repo, octocat/bookshelf, that the fake user can push to; the fake interview and
// generation answer as they do for a new repo.

async function send(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

test("existing repo: read → interview → approve → tickets → PR and issues → graph", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await expect(page).toHaveURL(/\/app$/);

  // Point Keel at the repo; it reads the context before the interview can start.
  await page.getByRole("radio", { name: "Existing repo" }).check();
  await page.getByRole("textbox", { name: "GitHub repo" }).fill("octocat/bookshelf");
  await page.getByRole("button", { name: "Read repo" }).click();
  await expect(page.getByText(/files listed/)).toBeVisible();
  await expect(page.getByText(/read README\.md, package\.json/)).toBeVisible();
  await expect(page.getByText(".env")).toHaveCount(0);

  await send(page, "Members should vote on the next book.");
  await expect(page.getByText("What's out of scope, and where should it run?")).toBeVisible();
  await expect(page.getByText("Planning into octocat/bookshelf")).toBeVisible();
  await send(page, "No buying books. Deploy on Vercel, Open Library for covers, invite links.");
  await expect(page.getByRole("heading", { name: "Review your spec" })).toBeVisible();

  await page.getByRole("button", { name: "Approve spec" }).click();
  await page.getByRole("button", { name: "Generate tickets" }).click();
  await expect(page.getByRole("heading", { name: "Tickets (4)" })).toBeVisible();

  // No name step: the plan goes into the repo through a branch and a PR.
  await page.getByRole("button", { name: "Add to octocat/bookshelf" }).click();
  await expect(page.getByRole("heading", { name: "Plan added" })).toBeVisible({ timeout: 60_000 });
  await expect(
    page.getByRole("listitem", { name: /^Branch keel\/spec-[0-9a-f]{8} adding SPEC\.md/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem", { name: "Pull request" }).getByRole("link"),
  ).toHaveAttribute("href", /\/octocat\/bookshelf\/pull\/\d+$/);

  // The graph shows the plan's four issues, not the repo's own issue.
  const graph = page.getByRole("region", { name: "Dependencies" });
  await expect(graph.locator(".react-flow__node")).toHaveCount(4);
  await expect(graph.locator(".react-flow__edge")).toHaveCount(4);
  await expect(graph.getByText("Covers load slowly")).toHaveCount(0);
});
