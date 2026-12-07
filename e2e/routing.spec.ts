import { expect, test } from "@playwright/test";
import { signUp } from "./helpers.ts";

test("clean URLs: deep links, refresh, back/forward, old # links, page titles, 404", async ({ page }) => {
  // No # in the address, and the tab title follows the page.
  await page.goto("/signin");
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page).toHaveTitle("Sign in · Matchday");

  // Clicking an in-app link changes the path without a full reload.
  await page.evaluate("window.__sameDocument = true");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  expect(await page.evaluate("window.__sameDocument")).toBe(true);

  // Back and forward work.
  await page.goBack();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/signup$/);

  // A deep link survives a refresh.
  await signUp(page, "Route Tester", "route_tester");
  await page.goto("/tournaments");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tournaments" })).toBeVisible();

  // Links shared before clean URLs still open the right page, rewritten to the clean form.
  await page.goto("/#/sports");
  await expect(page).toHaveURL(/\/sports$/);
  await expect(page).toHaveTitle("Sports · Matchday");

  // Unknown paths show the app's own not-found page.
  await page.goto("/no/such/page");
  await expect(page.getByText("That page doesn't exist.")).toBeVisible();
});

test("signing in returns you to where you were going", async ({ page }) => {
  await signUp(page, "Next Tester", "next_tester");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/signin?next=/sports");
  await page.getByLabel("Username").fill("next_tester");
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.locator("form").getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/sports$/);
});
