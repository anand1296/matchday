import { expect, test } from "@playwright/test";
import { PASSWORD, signIn, signOut, signUp } from "./helpers.ts";

test("sign-in needs the password; a date of birth is not enough; passwords can be changed", async ({ page }) => {
  await signUp(page, "Wen Walker", "wen_auth");
  await signOut(page);

  // The sign-in page has a short pitch, and the password can be revealed.
  await page.goto("/#/signin");
  await expect(page.getByTestId("pitch")).toContainText("Matchday");
  await page.getByLabel("Password", { exact: true }).fill("peek-a-boo-1");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();

  // Wrong password: refused.
  await page.getByLabel("Username").fill("wen_auth");
  await page.getByLabel("Password", { exact: true }).fill("not the password");
  await page.locator("form").getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByText("couldn't sign you in")).toBeVisible();

  // The date of birth alone doesn't open an account that has a password.
  await page.getByLabel("I don't have a password yet").check();
  await page.getByLabel("Date of birth").fill("1996-12-25");
  await page.locator("form").getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);

  await page.getByLabel("I don't have a password yet").uncheck();
  await signIn(page, "wen_auth");
  await page.goto("/#/profile");
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByLabel("New password").fill("a different password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed")).toBeVisible();
  await signOut(page);
  await signIn(page, "wen_auth", "a different password");
});
