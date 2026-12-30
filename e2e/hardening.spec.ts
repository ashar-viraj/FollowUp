import { expect, test, type Page } from "@playwright/test";

const run = Date.now().toString(36).slice(-5);

async function apiSignUp(page: Page, username: string) {
  for (let i = 0; i < 4; i++) {
    const r = await page.request.post("/api/auth/sign-up/email", {
      data: { name: username, username, email: `${username}@example.com`, password: "password123" },
      headers: { Origin: new URL(page.url() === "about:blank" ? "http://localhost:3100" : page.url()).origin },
    });
    if (r.ok()) return;
    await page.waitForTimeout(11_000); // sign-up rate limit window
  }
  throw new Error("sign-up failed");
}

test("a chat attachment stays out of the Files tab until the message is sent", async ({ page }) => {
  await apiSignUp(page, `files_${run}`);
  await page.goto("/tasks/new");
  await page.getByLabel("Title").fill("Files test");
  await page.getByRole("button", { name: "Create task" }).click();
  await page.waitForURL(/\/tasks\/(?!new$)[^/]+$/);

  const chat = page.getByRole("complementary", { name: "Task chat" });
  await chat.locator('input[type="file"]').setInputFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(chat.getByText("draft.txt")).toBeVisible();
  await expect(chat.getByRole("button", { name: "Send message" })).toBeEnabled();

  await page.getByRole("tab", { name: /files/i }).click();
  await page.reload();
  await page.getByRole("tab", { name: /files/i }).click();
  await expect(page.getByText("No files yet.")).toBeVisible();

  // Upload again (the reload dropped the unsent draft) and send it.
  await chat.locator('input[type="file"]').setInputFiles({ name: "sent.txt", mimeType: "text/plain", buffer: Buffer.from("bye") });
  await chat.getByRole("textbox", { name: "Message" }).fill("here you go");
  await expect(chat.getByRole("button", { name: "Send message" })).toBeEnabled();
  await chat.getByRole("button", { name: "Send message" }).click();
  await expect(chat.getByText("here you go")).toBeVisible();
  await expect(page.getByRole("tabpanel").getByText("sent.txt")).toBeVisible();
  await expect(page.getByText("draft.txt")).toHaveCount(0);
});

test("a stale session cookie lands on the login form instead of looping", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "better-auth.session_token", value: "stale.token", url: "http://localhost:3100" }]);
  const page = await ctx.newPage();
  const res = await page.goto("/");
  expect(res?.ok()).toBe(true);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("login ignores an off-site ?next= target", async ({ page }) => {
  await apiSignUp(page, `nxt_${run}`);
  await page.context().clearCookies();
  await page.goto("/login?next=/%5Cevil.example");
  await page.getByLabel("Email", { exact: true }).fill(`nxt_${run}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("password123");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your tasks" })).toBeVisible();
  expect(new URL(page.url()).host).toBe("localhost:3100");
});
