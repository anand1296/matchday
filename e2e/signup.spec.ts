import { expect, test } from "@playwright/test";
import { PASSWORD } from "./helpers.ts";

test("sign-up: picking a cricket role (or pressing Enter early) doesn't create the account", async ({ page }) => {
  await page.goto("/#/signup");
  await page.getByLabel("Name", { exact: true }).fill("Cricket Fan");
  await page.getByLabel("Username").fill("fan_signup");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Date of birth").fill("1994-04-04");

  // Enter on the first step moves to the games step instead of submitting.
  await page.getByLabel("Date of birth").press("Enter");
  await expect(page.getByText("Which games do you play?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);

  // Choosing cricket and a specialization must not submit the form.
  await page.getByLabel("I play Cricket").check();
  await page.getByRole("radio", { name: "All-rounder" }).click();
  await expect(page.getByRole("radio", { name: "All-rounder" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Bowler" }).click();
  await expect(page.getByText("Which games do you play?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);

  // Only the button creates the account.
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});
