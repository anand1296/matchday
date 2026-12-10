import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, next, signIn, signOut, signUp, startWizard, addingGuests } from "./helpers.ts";

type Role = "Batsman" | "Bowler" | "All-rounder" | "Wicket-keeper";

/** Signs up a cricketer who rates their batting and bowling and picks a role. */
async function signUpCricketer(page: Page, name: string, username: string, role: Role, batting: number, bowling: number) {
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Date of birth").fill("1995-05-05");
  await page.getByRole("button", { name: /Next: your games/ }).click();
  await page.getByLabel("I play Cricket").check();
  await page.getByRole("radio", { name: role }).click();
  await page.getByLabel("Batting rating").fill(String(batting));
  await page.getByLabel("Bowling rating").fill(String(bowling));
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await signOut(page);
}

/**
 * The 5-a-side case: 20 players (4 with accounts, 16 added as guests) into 4 equal, well-balanced
 * teams, with a keeper in every team.
 */
test("5-a-side cricket: add registered players and guests, balance 20 into 4 teams by role", async ({ page }) => {
  test.setTimeout(240_000);
  await signUp(page, "Organiser", "organiser_cr");
  await signOut(page);

  const registered: [string, string, Role, number, number][] = [
    ["Rohit Kumar", "rohit_k5", "Wicket-keeper", 8, 2],
    ["Sanju Varma", "sanju_v5", "Wicket-keeper", 6, 3],
    ["Jasprit Rao", "jasprit_r5", "Bowler", 3, 9],
    ["Hardik Iyer", "hardik_i5", "All-rounder", 7, 7],
  ];
  for (const [name, username, role, bat, bowl] of registered) await signUpCricketer(page, name, username, role, bat, bowl);

  // The organiser creates a 5-a-side league.
  await signIn(page, "organiser_cr");
  await startWizard(page, "Cricket");
  await page.getByRole("radio", { name: /Teams/ }).click();
  await page.getByLabel(/Largest team/).fill("5");
  await next(page);
  await page.getByRole("radio", { name: /League/ }).first().click();
  await next(page);
  await page.getByLabel("Tournament name").fill("Sunday Box Cricket");
  await next(page);
  await page.getByRole("button", { name: /Create tournament/ }).click();
  await expect(page.getByTestId("tournament-title")).toHaveText("Sunday Box Cricket");
  const url = page.url();
  await page.getByRole("tab", { name: /^Teams/ }).click();

  // Find and add the registered players in one go; their roles come from their profiles.
  const finder = page.getByTestId("add-registered"); // "Has an account" is the default
  await finder.getByLabel("Search by name or username").fill("5");
  for (const [name] of registered) await finder.getByLabel(`Select ${name}`).check();
  await finder.getByRole("button", { name: "Add 4 players" }).click();
  const pool = page.getByTestId("pool-player");
  await expect(pool).toHaveCount(4);
  await expect(pool.filter({ hasText: "Rohit Kumar" })).toContainText("Wicket-keeper");
  await expect(finder.getByLabel("Select Rohit Kumar")).toHaveCount(0); // already in: not offered again

  await addingGuests(page);
  // 16 guests with roles and skills: 2 more keepers, 5 bowlers, 5 all-rounders, 4 batsmen.
  const guests: [Role, number, number][] = [
    ["Wicket-keeper", 5, 2], ["Wicket-keeper", 7, 1],
    ["Bowler", 2, 8], ["Bowler", 4, 7], ["Bowler", 3, 6], ["Bowler", 5, 8], ["Bowler", 2, 5],
    ["All-rounder", 6, 6], ["All-rounder", 5, 7], ["All-rounder", 8, 5], ["All-rounder", 4, 4], ["All-rounder", 6, 8],
    ["Batsman", 9, 1], ["Batsman", 7, 2], ["Batsman", 5, 3], ["Batsman", 6, 1],
  ];
  for (const [i, [role, bat, bowl]] of guests.entries()) {
    await page.getByLabel("Name", { exact: true }).fill(`Guest ${i + 1}`);
    await page.getByLabel("Role (optional)").selectOption({ label: role });
    await page.getByLabel("Batting 1–10").fill(String(bat));
    await page.getByLabel("Bowling 1–10").fill(String(bowl));
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(pool).toHaveCount(5 + i);
  }
  await expect(page.getByText("20 players", { exact: true })).toBeVisible();

  // Too few teams for 5-a-side is caught before anything changes.
  await page.getByLabel(/Number of teams/).fill("3");
  await page.getByRole("button", { name: /Auto-balance/ }).click();
  await expect(page.getByText(/makes teams of 7, but the limit is 5/)).toBeVisible();
  await expect(pool).toHaveCount(20);

  // Four teams of five, a keeper in each, strength close.
  await page.getByLabel(/Number of teams/).fill("4");
  await page.getByRole("button", { name: /Auto-balance/ }).click();
  const teams = page.getByTestId("entry");
  await expect(teams).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await expect(teams.nth(i)).toContainText("5/5");
    await expect(teams.nth(i).getByTestId("team-summary")).toContainText("1 Wicket-keeper");
  }
  await expect(page.getByTestId("balance-verdict")).toContainText(/Evenly matched|Fairly close/);

  // Rebalance keeps the team names and the balance.
  const names = await teams.locator("input[aria-label^='Name of']").evaluateAll((els) => els.map((e) => (e as unknown as { value: string }).value));
  await page.getByRole("button", { name: /Rebalance all teams/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rebalance" }).click();
  await expect(page.getByText("Teams rebalanced")).toBeVisible();
  await expect(teams).toHaveCount(4);
  expect(await teams.locator("input[aria-label^='Name of']").evaluateAll((els) => els.map((e) => (e as unknown as { value: string }).value))).toEqual(names);
  for (let i = 0; i < 4; i++) await expect(teams.nth(i).getByTestId("team-summary")).toContainText("1 Wicket-keeper");
  await page.screenshot({ path: "test-results/cricket-teams.png", fullPage: true });
  await signOut(page);

  // A registered player sees they're in, and which team, without having joined themselves.
  await signIn(page, "jasprit_r5");
  await page.goto(url);
  await expect(page.getByTestId("my-entry")).toContainText(/You're in, playing with/);
});
