import { expect, test } from "@playwright/test";
import { next, signIn, signOut, signUp, startWizard } from "./helpers.ts";

/**
 * Use case 1: a Davis Cup style table-tennis tournament, from creation to champion.
 * Runs against local mode, so the browser's storage is the "database".
 */
test("table tennis team tournament: create, join, draw, score, crown a champion", async ({ page }) => {
  test.setTimeout(120_000);

  // 1. The organiser creates the tournament.
  await signUp(page, "Asha Rao", "asha_tt");
  await startWizard(page, "Table tennis");
  await page.getByRole("radio", { name: /Teams/ }).click();
  // Classic Davis-style preset: 2 singles + 1 doubles.
  await page.getByRole("radio", { name: /Classic/i }).click();
  await expect(page.getByText(/2 singles \+ 1 doubles · first to 2/)).toBeVisible();
  await next(page);
  await page.getByRole("radio", { name: /Knockout/ }).click();
  await next(page);
  await page.getByLabel("Tournament name").fill("Office Cup");
  await next(page);
  await page.getByRole("button", { name: /Create tournament/ }).click();
  await expect(page.getByTestId("tournament-title")).toHaveText("Office Cup");
  const tournamentUrl = page.url();
  await signOut(page);

  // 2. Four players join: two start teams, two join them.
  const players = [
    ["Ben", "ben_tt", "new", "Smashers"],
    ["Cara", "cara_tt", "new", "Spinners"],
    ["Dev", "dev_tt", "existing", "Smashers"],
    ["Eli", "eli_tt", "existing", "Spinners"],
  ] as const;
  for (const [name, username, mode, team] of players) {
    await signUp(page, name, username);
    await page.goto(tournamentUrl);
    if (mode === "new") {
      await page.getByTestId("join-new").click();
      await page.getByLabel(/Team name/).fill(team);
    } else {
      await page.getByTestId("join-existing").click();
      const option = page.getByLabel("Choose a team").locator("option", { hasText: `${team} (1/3)` });
      await page.getByLabel("Choose a team").selectOption((await option.getAttribute("value"))!);
    }
    await page.getByRole("button", { name: /^Join/ }).click();
    await expect(page.getByText(/You're in/).first()).toBeVisible();
    await signOut(page);
  }

  // 3. The organiser draws the tournament.
  await signIn(page, "asha_tt");
  await page.goto(`${tournamentUrl}/players`);
  await expect(page.getByTestId("entry")).toHaveCount(2);
  await page.getByRole("button", { name: /Close registration and draw/ }).click();
  await page.goto(`${tournamentUrl}/fixtures`);
  await expect(page.getByTestId("match-card")).toHaveCount(1);
  await signOut(page);

  // 4. A player can see fixtures but has no way to score.
  await signIn(page, "ben_tt");
  await page.goto(`${tournamentUrl}/fixtures`);
  await page.getByTestId("match-card").click();
  await expect(page.getByRole("button", { name: "Save result" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await signOut(page);

  // 5. The organiser scores the final.
  await signIn(page, "asha_tt");
  await page.goto(`${tournamentUrl}/fixtures`);
  await page.getByTestId("match-card").click();

  // The first-listed team (the draw is random) wins the first two rubbers: the tie is decided 2-0
  // and the doubles is a dead rubber.
  const firstTeam = ((await page.getByRole("dialog").locator("p").first().innerText()).replace(/[♔♚]/g, "")).trim();
  expect(["Smashers", "Spinners"]).toContain(firstTeam);
  const rubber = (label: string) => page.locator("details").filter({ hasText: label }).first();
  const playRubber = async (label: string, games: [number, number][]) => {
    const box = rubber(label);
    if (!(await box.evaluate((el) => el.hasAttribute("open")))) await box.locator("summary").click();
    for (let i = 0; i < games.length; i++) {
      if (i > 0) await box.getByRole("button", { name: /Add game/ }).click();
      await box.locator('input[type="number"]').nth(i * 2).fill(String(games[i][0]));
      await box.locator('input[type="number"]').nth(i * 2 + 1).fill(String(games[i][1]));
    }
  };
  await playRubber("Singles 1", [[11, 5], [11, 7], [11, 4]]);
  await playRubber("Singles 2", [[11, 9], [11, 3], [11, 6]]);
  await expect(page.getByText(/Now:\s*2 – 0/)).toBeVisible();
  await page.getByRole("button", { name: "Save result" }).click();

  // 6. The champion is crowned, and everyone sees the podium and table.
  await page.goto(`${tournamentUrl}`);
  await expect(page.getByTestId("champion")).toHaveText(firstTeam);
  await page.goto(`${tournamentUrl}/standings`);
  await expect(page.getByText("Final result")).toBeVisible();
  await page.goto(`${tournamentUrl}/rules`);
  await expect(page.getByText(/Table tennis|Rules/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/tt-final.png" });
});
