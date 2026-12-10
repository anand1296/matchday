import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { next, signUp, startWizard } from "./helpers.ts";

// Organiser in Bengaluru, so times read the way the user sees them.
test.use({ timezoneId: "Asia/Kolkata", locale: "en-US" });

/** "YYYY-MM-DD" for a day `days` from now, in the page's time zone. */
const dayFromNow = (page: Page, days: number) =>
  page.evaluate((d) => {
    const t = new Date(Date.now() + d * 24 * 3600_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  }, days);

async function createTimedTournament(page: Page) {
  await signUp(page, "Anand Organiser", "anand_sched");
  await startWizard(page, "Table tennis");
  await page.getByRole("radio", { name: /Doubles/ }).click();
  await next(page);
  await next(page);
  await page.getByLabel("Tournament name").fill("Friday TT Doubles");
  const day = await dayFromNow(page, 2); // the default deadline is 3 days out, so it must move
  await page.getByLabel("Day", { exact: true }).fill(day);
  await page.getByLabel("Starts").fill("16:00");
  await page.getByLabel("Ends").fill("17:00");
  await page.getByLabel("Venue").fill("Koramangala Club, Table 3");
  // Registration was left at its default, so it now closes an hour before the start.
  await expect(page.getByLabel("Registration closes")).toHaveValue(`${day}T15:00`);
  await next(page);
  await expect(page.getByText(/4:00\s?–\s?5:00\sPM/).first()).toBeVisible();
  await page.getByRole("button", { name: /Create tournament/ }).click();
  await expect(page.getByTestId("tournament-title")).toHaveText("Friday TT Doubles");
  return day;
}

test("when & where: set in the wizard, shown on the page and list, added to calendars, edited later", async ({ page }) => {
  await createTimedTournament(page);
  const when = page.getByTestId("tournament-when");
  await expect(when).toContainText(/4:00\s?–\s?5:00\sPM/);
  await expect(when).toContainText("📍 Koramangala Club, Table 3");

  // Overview and the tournament list show it too.
  await expect(page.getByText("Where", { exact: true })).toBeVisible();
  const url = page.url();
  await page.goto("/tournaments");
  await expect(page.getByTestId("tournament-card").first()).toContainText(/4:00\s?–\s?5:00\sPM/);
  await page.goto(url);

  // Add to calendar: an .ics file with the event in UTC (16:00 IST is 10:30 UTC), or Google Calendar.
  await page.getByTestId("add-to-calendar").click();
  const google = page.getByRole("link", { name: "Google Calendar" });
  expect(new URL((await google.getAttribute("href"))!).searchParams.get("location")).toBe("Koramangala Club, Table 3");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Apple Calendar, Outlook/ }).click();
  const ics = readFileSync((await (await download).path())!, "utf8");
  expect(ics).toMatch(/DTSTART:\d{8}T103000Z/);
  expect(ics).toMatch(/DTEND:\d{8}T113000Z/);
  expect(ics).toContain("LOCATION:Koramangala Club\\, Table 3");
  expect((await download).suggestedFilename()).toBe("Friday-TT-Doubles.ics");

  // Change it in Manage (ending after midnight is fine), then clear it.
  await page.getByRole("tab", { name: "Manage" }).click();
  await page.getByLabel("Starts").fill("22:00");
  await page.getByLabel("Ends").fill("01:00");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(when).toContainText(/10:00\sPM/);
  await page.getByLabel("Day", { exact: true }).fill("");
  await page.getByLabel("Starts").fill("");
  await page.getByLabel("Ends").fill("");
  await page.getByLabel("Venue").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(when).toHaveCount(0);
  await expect(page.getByTestId("add-to-calendar")).toHaveCount(0);
});

test("a start before registration closes is caught in Manage", async ({ page }) => {
  const day = await createTimedTournament(page);
  await page.getByRole("tab", { name: "Manage" }).click();
  await page.getByLabel("Registration deadline").fill(`${day}T18:00`);
  await expect(page.getByRole("alert").filter({ hasText: "Registration must close by the time the tournament starts" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
});

test("invite on a phone opens the share sheet with the time, place and link", async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: "Asia/Kolkata", locale: "en-US", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // Stand-in for the phone's share sheet: record what would be shared.
  await context.addInitScript(`Object.defineProperty(navigator, "share", { configurable: true, value: (data) => { window.__shared = data; return Promise.resolve(); } });`);
  const page = await context.newPage();
  await createTimedTournament(page);
  await page.getByTestId("share-invite").first().tap();
  const shared = (await page.evaluate("window.__shared")) as { title: string; text: string; url: string };
  expect(shared.title).toBe("Friday TT Doubles");
  expect(shared.url).toMatch(/\/t\/[a-z0-9]+$/);
  expect(shared.text).toContain('Join "Friday TT Doubles" on Matchday');
  expect(shared.text).toMatch(/🗓 .*4:00\s?–\s?5:00\sPM/);
  expect(shared.text).toContain("📍 Koramangala Club, Table 3");
  expect(shared.text).toMatch(/Doubles · sign up by/);
  await context.close();
});

test("invite on a computer copies the message and link", async ({ browser }) => {
  const context = await browser.newContext({ timezoneId: "Asia/Kolkata", locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });
  await context.addInitScript(`Object.defineProperty(navigator, "share", { configurable: true, value: undefined });`);
  const page = await context.newPage();
  await createTimedTournament(page);
  await expect(page.getByTestId("share-invite").first()).toHaveText(/Invite players/);
  await page.getByTestId("share-invite").first().click();
  await expect(page.getByText("Invite copied")).toBeVisible();
  const copied = (await page.evaluate("navigator.clipboard.readText()")) as string;
  expect(copied).toContain('Join "Friday TT Doubles" on Matchday');
  expect(copied.trim().split("\n").at(-1)).toBe(page.url());
  await context.close();
});
