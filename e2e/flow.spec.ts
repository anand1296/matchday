import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, next, signIn, signOut, signUp, startWizard } from "./helpers.ts";

// The whole doubles flow on a phone, the way it's used: organiser invites, friends join from the
// link, the organiser pairs people up and draws, players see their next match.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Kolkata", locale: "en-US" });

async function joinAs(page: Page, url: string, name: string, username: string) {
  await signUp(page, name, username);
  await page.goto(url);
}

test("doubles from invite to first match, for the organiser and the players", async ({ page }) => {
  test.setTimeout(180_000);

  // The organiser creates a doubles league and is told what to do first.
  await signUp(page, "Anand Organiser", "anand_flow");
  await startWizard(page, "Table tennis");
  await page.getByRole("radio", { name: /Doubles/ }).click();
  await next(page);
  await next(page);
  await page.getByLabel("Tournament name").fill("Friday Doubles");
  await next(page);
  await page.getByRole("button", { name: /Create tournament/ }).click();
  const steps = page.getByTestId("next-steps");
  await expect(steps.getByTestId("step-invite")).toHaveAttribute("data-state", "current");
  await expect(steps.getByTestId("step-invite").getByTestId("share-invite")).toBeVisible();
  const url = page.url();
  await signOut(page);

  // A friend opens the link signed out, creates an account and comes straight back to join.
  await page.goto(url);
  await page.getByRole("link", { name: "Create account & join" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Abhinay Rao");
  await page.getByLabel("Username").fill("abhinay_flow");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Date of birth").fill("1995-01-01");
  await page.getByRole("button", { name: /Next: your games/ }).click();
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page).toHaveURL(url);

  // "Find me a partner" is the default: one tap to join, no pair name needed.
  await expect(page.getByTestId("join-pool").getByRole("radio")).toBeChecked();
  await expect(page.getByTestId("join-existing")).toHaveCount(0); // no pairs yet, so no dead option
  await page.getByTestId("join-button").click();
  await expect(page.getByTestId("my-entry")).toContainText("You're in, waiting for a pair");
  await expect(page.getByTestId("my-entry")).toContainText("The organiser will pair you");
  await signOut(page);

  // A second one, same way.
  await joinAs(page, url, "Chitra", "chitra_flow");
  await page.getByTestId("join-button").click();
  await expect(page.getByTestId("my-entry")).toContainText("waiting for a pair");
  await signOut(page);

  // A third brings a partner and doesn't bother naming the pair.
  await joinAs(page, url, "Dev Kumar", "dev_flow");
  await page.getByTestId("join-new").click();
  await page.getByTestId("join-button").click();
  await expect(page.getByTestId("my-entry")).toContainText("You're in Dev's pair. It needs a partner");
  await expect(page.getByTestId("my-entry").getByTestId("share-invite")).toBeVisible();
  await signOut(page);

  // Their partner joins that pair, and sees who they're playing with.
  await joinAs(page, url, "Esha", "esha_flow");
  await page.getByTestId("join-existing").click();
  const choose = page.getByLabel("Choose a pair");
  await choose.selectOption((await choose.locator("option", { hasText: "Dev's pair" }).getAttribute("value"))!);
  await expect(choose.locator("option", { hasText: "Dev's pair" })).toContainText("with Dev Kumar");
  await page.getByTestId("join-button").click();
  await expect(page.getByTestId("my-entry")).toContainText("You're in, playing with Dev Kumar");
  await signOut(page);

  // The organiser: next step is pairing the two who are waiting. Pair them by hand.
  await signIn(page, "anand_flow");
  await page.goto(url);
  await expect(steps.getByTestId("step-group")).toHaveAttribute("data-state", "current");
  await expect(steps.getByTestId("step-group")).toContainText("2 players are waiting for a pair");
  await expect(page.getByTestId("entered")).toHaveText("4 players · 1 pair");
  await steps.getByRole("link", { name: "Pair by hand" }).click();
  const pairWith = page.getByLabel("Pair Abhinay Rao with");
  await pairWith.selectOption((await pairWith.locator("option", { hasText: "Chitra" }).getAttribute("value"))!);
  await expect(page.getByText("Abhinay Rao and Chitra are a pair")).toBeVisible();
  await expect(page.getByTestId("pool-player")).toHaveCount(0);

  // Back on the overview, the draw is the next step, with its button right there.
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(steps.getByTestId("step-group")).toHaveAttribute("data-state", "done");
  await expect(steps.getByTestId("step-draw")).toHaveAttribute("data-state", "current");
  await steps.getByTestId("draw-now").click();
  await expect(page.getByText("Draw made")).toBeVisible();
  await expect(steps.getByTestId("step-play")).toHaveAttribute("data-state", "current");
  await expect(steps.getByTestId("step-play")).toContainText("0 of 1 matches played");
  await signOut(page);

  // A player sees their next match on the overview.
  await signIn(page, "chitra_flow");
  await page.goto(url);
  const mine = page.getByTestId("my-matches");
  await expect(mine).toContainText("Your next match");
  await expect(mine).toContainText("Abhinay Rao / Chitra");
  await expect(mine.getByTestId("match-card")).toContainText("Dev's pair");
  await expect(page.getByTestId("next-steps")).toHaveCount(0); // that's for organisers
});

test("teams: a waiting player can start a new team from their row", async ({ page }) => {
  await signUp(page, "Team Org", "teamorg_flow");
  await startWizard(page, "Football");
  await page.getByRole("radio", { name: /Teams/ }).click();
  await next(page);
  await next(page);
  await page.getByLabel("Tournament name").fill("Five a side");
  await next(page);
  await page.getByRole("button", { name: /Create tournament/ }).click();
  await page.getByTestId("join-button").click(); // the organiser plays too: "Put me in a team"
  await page.getByRole("tab", { name: /^Teams/ }).click();
  const place = page.getByLabel("Place Team Org");
  await place.selectOption("__new");
  await expect(page.getByTestId("entry")).toHaveCount(1);
  await expect(page.getByTestId("entry")).toContainText("Team Org");
});
