import { expect, test, type Page } from "@playwright/test";
import { next, signIn, signOut, signUp, startWizard, addingGuests } from "./helpers.ts";

/** Use case 2a: an individual Swiss chess tournament, with a withdrawal before the deadline. */
test("chess Swiss: join, withdraw, pair rounds, enter results, final standings", async ({ page }) => {
  test.setTimeout(150_000);

  await signUp(page, "Magnus Org", "org_chess");
  await startWizard(page, "Chess");
  await page.getByRole("radio", { name: /Individual|Singles/ }).first().click();
  await next(page);
  // Swiss is the standard chess format.
  await expect(page.getByText("Standard")).toBeVisible();
  await page.getByRole("radio", { name: /Swiss/ }).click();
  await page.getByLabel("Number of rounds").fill("3");
  await next(page);
  await page.getByLabel("Tournament name").fill("Club Championship");
  await next(page);
  await page.getByRole("button", { name: /Create tournament/ }).click();
  await expect(page.getByTestId("tournament-title")).toHaveText("Club Championship");
  const url = page.url();
  await signOut(page);

  for (const [name, username] of [["Ana", "ana_ch"], ["Bo", "bo_chs"], ["Cy", "cy_chs"], ["Di", "di_chs"], ["Ed", "ed_chs"]]) {
    await signUp(page, name, username);
    await page.goto(url);
    await page.getByRole("button", { name: /^Join/ }).click();
    await expect(page.getByText(/You're in/).first()).toBeVisible();
    if (username === "ed_chs") {
      // Changed his mind before the deadline.
      await page.getByRole("button", { name: "Withdraw" }).click();
      await expect(page.getByRole("button", { name: /^Join/ })).toBeVisible();
    }
    await signOut(page);
  }

  await signIn(page, "org_chess");
  await page.goto(`${url}/players`);
  await expect(page.getByTestId("entry")).toHaveCount(4);
  await page.getByRole("button", { name: /Close registration and draw/ }).click();
  await page.goto(`${url}/fixtures`);
  await expect(page.getByTestId("match-card")).toHaveCount(2);

  const playRound = async (round: number) => {
    await expect(page.getByRole("heading", { name: new RegExp(`Round ${round}`) }).first()).toBeVisible();
    const cards = page.getByTestId("match-card");
    const count = await cards.count();
    for (let i = 0; i < count; i++) {
      const card = cards.nth(count - 1 - i);
      if ((await card.textContent())?.includes("Won by")) continue;
      await card.click();
      await page.getByRole("radio", { name: /wins/ }).first().click();
      await page.getByRole("button", { name: "Save result" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  };
  await playRound(1);
  await page.getByRole("button", { name: /Pair round 2/ }).click();
  await playRound(2);
  await page.getByRole("button", { name: /Pair round 3/ }).click();
  await playRound(3);

  await page.goto(`${url}/standings`);
  const rows = page.getByTestId("standings-swiss").locator("tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(page.getByText("Buch.")).toBeVisible();
  await page.goto(url);
  await expect(page.getByTestId("champion")).toBeVisible();
  await page.screenshot({ path: "test-results/chess-final.png", fullPage: true });
});

/** Use case 2b: chess teams play four boards with alternating colours. */
test("chess teams: four boards, colours alternate, board points decide the match", async ({ page }) => {
  test.setTimeout(150_000);
  await signUp(page, "Team Org", "org_team");
  await startWizard(page, "Chess");
  await page.getByRole("radio", { name: /Teams/ }).click();
  await expect(page.getByText(/4-board team matches/)).toBeVisible();
  await expect(page.getByText(/colours alternate down the line/)).toBeVisible();
  await next(page);
  await page.getByRole("radio", { name: /League Everyone/ }).click();
  await next(page);
  await page.getByLabel("Tournament name").fill("Olympiad");
  await next(page);
  await page.getByRole("button", { name: /Create tournament/ }).click();
  await expect(page.getByTestId("tournament-title")).toHaveText("Olympiad");
  const url = page.url();

  // Organiser adds 8 guest players and balances them into two teams.
  await page.goto(`${url}/players`);
  await addingGuests(page);
  for (let i = 1; i <= 8; i++) {
    await page.getByLabel("Name", { exact: true }).fill(`Player ${i}`);
    await page.getByLabel(/Rating/).fill(String(i));
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText(`Player ${i}`).first()).toBeVisible();
  }
  await page.getByLabel(/Number of teams/).fill("2");
  await page.getByRole("button", { name: /Auto-balance/ }).click();
  await expect(page.getByTestId("entry")).toHaveCount(2);
  await page.getByRole("button", { name: /Close registration and draw/ }).click();

  await page.goto(`${url}/fixtures`);
  await page.getByTestId("match-card").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Board 1/)).toBeVisible();
  await expect(dialog.getByText(/Board 4/)).toBeVisible();
  // Colours alternate: both a white and a black marker are present on the boards.
  await expect(dialog.getByLabel("white").first()).toBeVisible();
  await expect(dialog.getByLabel("black").first()).toBeVisible();
  await bookResults(page, ["a", "a", "draw", "b"]);
  await expect(dialog.getByText(/Now:\s*2\.5 – 1\.5/)).toBeVisible();
  await dialog.getByRole("button", { name: "Save result" }).click();
  await expect(page.getByTestId("match-card").first()).toContainText("Won by");
  await page.screenshot({ path: "test-results/chess-team.png", fullPage: true });
});

async function bookResults(page: Page, outcomes: ("a" | "b" | "draw")[]) {
  const dialog = page.getByRole("dialog");
  for (let i = 0; i < outcomes.length; i++) {
    const box = dialog.locator("details").nth(i);
    if (!(await box.evaluate((el) => el.hasAttribute("open")))) await box.locator("summary").click();
    const radios = box.getByRole("radio");
    // Order: [a wins, draw, b wins]
    await radios.nth(outcomes[i] === "a" ? 0 : outcomes[i] === "draw" ? 1 : 2).click();
  }
}
