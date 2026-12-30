import { expect, test, type Browser, type Page } from "@playwright/test";

const run = Date.now().toString(36).slice(-5);
const ann = { name: "Ann Lee", username: `ann_${run}`, email: `ann_${run}@example.com` };
const bob = { name: "Bob Ray", username: `bob_${run}`, email: `bob_${run}@example.com` };

async function signUp(browser: Browser, u: typeof ann): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill(u.name);
  await page.getByLabel("Username", { exact: true }).fill(u.username);
  await page.getByLabel("Email", { exact: true }).fill(u.email);
  await page.getByLabel("Password", { exact: true }).fill("password123");
  // Better Auth throttles sign-ups per IP (a few per 10 s); wait out the window and retry.
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole("button", { name: "Create account" }).click();
    const heading = page.getByRole("heading", { name: "Your tasks" });
    const limited = page.getByText(/too many requests/i);
    await expect(heading.or(limited)).toBeVisible();
    if (await heading.isVisible()) return page;
    await page.waitForTimeout(11_000);
  }
  throw new Error("sign-up kept being rate limited");
}

test("two friends share a task, tick parts and follow up in chat", async ({ browser }) => {
  const a = await signUp(browser, ann);
  const b = await signUp(browser, bob);

  // ── Friends ───────────────────────────────────────────
  await a.goto("/friends");
  await a.getByLabel(/search/i).first().fill(bob.username);
  const results = a.getByRole("list", { name: "Search results" });
  await results.getByRole("button", { name: /add friend/i }).click();
  await expect(results.getByText(/request sent/i)).toBeVisible();

  await b.goto("/friends");
  await b.getByRole("button", { name: /^accept$/i }).first().click();
  await expect(b.getByText(ann.name).first()).toBeVisible();

  // ── Task with two parts ───────────────────────────────
  await a.goto("/tasks/new");
  await a.getByLabel("Title").fill("Plan trip");
  await a.getByRole("button", { name: "Create task" }).click();
  await a.waitForURL(/\/tasks\/(?!new$)[^/]+$/);
  const taskUrl = a.url();

  await a.getByRole("tab", { name: /members/i }).click();
  await a.getByRole("button", { name: /add friend/i }).click();
  await a.getByRole("option", { name: new RegExp(bob.name) }).click();
  await expect(a.getByRole("button", { name: `Remove ${bob.name} from the task` })).toBeVisible();

  await a.getByRole("tab", { name: /parts/i }).click();
  for (const [who, what] of [
    [ann.name, "Book hotel"],
    [bob.name, "Book train"],
  ] as const) {
    await a.getByRole("button", { name: "Assign part" }).first().click();
    const dialog = a.getByRole("dialog");
    await dialog.getByLabel("Assignee").click();
    await a.getByRole("option", { name: new RegExp(who) }).click();
    await dialog.getByLabel("What should they do?").fill(what);
    await dialog.getByRole("button", { name: "Assign part" }).click();
    await expect(dialog).toBeHidden();
    await expect(a.getByText(what, { exact: true })).toBeVisible();
  }
  await expect(a.getByText("0/2 parts done")).toBeVisible();

  // ── Bob sees it on his dashboard and ticks his part ───
  await b.goto("/");
  await expect(b.getByRole("link", { name: /plan trip/i })).toBeVisible();
  await b.goto(taskUrl);
  await b.getByRole("checkbox", { name: "Mark your part as done" }).click();
  // Ann's page updates live, without a reload.
  await expect(a.getByText("1/2 parts done")).toBeVisible();

  // ── Follow-up through chat ────────────────────────────
  const aChat = a.getByRole("complementary", { name: "Task chat" });
  await aChat.getByRole("textbox", { name: "Message" }).fill(`@${bob.username} send tickets?`);
  await aChat.getByRole("textbox", { name: "Message" }).press("Escape"); // close the mention picker if open
  await aChat.getByRole("button", { name: "Send message" }).click();
  await expect(aChat.getByText("send tickets?")).toBeVisible();

  // Bob gets it live, plus a notification.
  const bChat = b.getByRole("complementary", { name: "Task chat" });
  await expect(bChat.getByText("send tickets?")).toBeVisible();
  await expect(b.getByRole("button", { name: /Notifications, \d+ unread/ })).toBeVisible();

  await b.goto("/follow-ups");
  await expect(b.getByText("send tickets?")).toBeVisible();

  // Bob replies in the task → follow-up resolves.
  await b.goto(taskUrl);
  await bChat.getByRole("textbox", { name: "Message" }).fill("sent");
  await bChat.getByRole("button", { name: "Send message" }).click();
  await expect(aChat.getByText(/^sent$/)).toBeVisible();

  await b.goto("/follow-ups?tab=received&status=open");
  await expect(b.getByText("send tickets?")).toHaveCount(0);
  await b.goto("/follow-ups?tab=received&status=resolved");
  await expect(b.getByText("send tickets?")).toBeVisible();

  // ── Ann finishes → task is Done ──────────────────────
  await a.getByRole("checkbox", { name: "Mark your part as done" }).click();
  await expect(a.getByText("2/2 parts done")).toBeVisible();
  await expect(a.getByText("Done", { exact: true }).first()).toBeVisible();
});

test("non-members get a not-found page for someone else's task", async ({ browser }) => {
  const owner = await signUp(browser, { name: "Olga", username: `olga_${run}`, email: `olga_${run}@example.com` });
  const stranger = await signUp(browser, { name: "Sam", username: `sam_${run}`, email: `sam_${run}@example.com` });
  await owner.goto("/tasks/new");
  await owner.getByLabel("Title").fill("Secret");
  await owner.getByRole("button", { name: "Create task" }).click();
  await owner.waitForURL(/\/tasks\/(?!new$)[^/]+$/);
  await stranger.goto(owner.url());
  await expect(stranger.getByText("Task not found")).toBeVisible();
  await expect(stranger.getByText("Secret")).toHaveCount(0);
});
