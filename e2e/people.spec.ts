import { expect, test } from "@playwright/test";
import { signIn, signOut, signUp } from "./helpers.ts";

test("the super admin adds, renames, resets and deletes people", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, "Site Boss", "boss_people");
  await page.goto("/#/people");

  // Add a person.
  await page.getByLabel("Name", { exact: true }).fill("Zed Zimmer");
  await page.getByLabel("Username").first().fill("zed_people");
  await page.getByLabel("Date of birth").fill("1992-02-02");
  await page.getByLabel("Temporary password").fill("temporary pass");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByTestId("people").getByText("@zed_people")).toBeVisible();

  // Reset their password, rename them.
  await page.getByRole("button", { name: "Reset password for Zed Zimmer" }).click();
  await page.getByLabel("New password").fill("boss chose this");
  await page.getByRole("button", { name: "Set password", exact: true }).click();
  await page.getByRole("button", { name: "Change username for Zed Zimmer" }).click();
  await page.getByLabel("New username").fill("zed_renamed");
  await page.getByRole("button", { name: "Change username", exact: true }).click();
  await expect(page.getByTestId("people").getByText("@zed_renamed")).toBeVisible();

  // The super admin's own row can't be deleted, but can be reset.
  await expect(page.getByRole("button", { name: "Delete Site Boss" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reset password for Site Boss" })).toBeVisible();
  await signOut(page);

  // Zed signs in with the new username and the password the boss chose.
  await signIn(page, "zed_renamed", "boss chose this");
  await signOut(page);

  // Delete them.
  await signIn(page, "boss_people");
  await page.goto("/#/people");
  await page.getByRole("button", { name: "Delete Zed Zimmer" }).click();
  await page.getByRole("button", { name: "Delete account", exact: true }).click();
  await expect(page.getByTestId("people").getByText("@zed_renamed")).toHaveCount(0);
});
