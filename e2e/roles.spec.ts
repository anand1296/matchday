import { expect, test } from "@playwright/test";
import { signIn, signOut, signUp } from "./helpers.ts";

/** Only the super admin and admins create tournaments; everyone else views and joins. */
test("roles: players can't create tournaments until the super admin makes them an admin", async ({ page }) => {
  test.setTimeout(90_000);
  const create = page.getByRole("button", { name: /Create a .*tournament/ });

  // The first account in demo mode is the super admin.
  await signUp(page, "Site Boss", "boss_roles");
  await page.goto("/#/tournaments");
  await expect(create).toBeVisible();
  await expect(page.getByRole("link", { name: "People" })).toBeVisible();
  await expect(page.getByTestId("role-badge")).toHaveText("Super admin");
  await signOut(page);

  // A regular player sees tournaments but has no way to create one.
  await signUp(page, "Pat Player", "pat_roles");
  await page.goto("/#/tournaments");
  await expect(page.getByRole("heading", { name: "Tournaments" })).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(page.getByTestId("role-badge")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "People" })).toHaveCount(0);
  await page.goto("/#/");
  await expect(create).toHaveCount(0);
  await page.goto("/#/t/new");
  await expect(page.getByRole("heading", { name: "Only admins create tournaments" })).toBeVisible();
  await page.goto("/#/people");
  await expect(page.getByText("Only the super admin can see this")).toBeVisible();
  await signOut(page);

  // The super admin promotes Pat.
  await signIn(page, "boss_roles");
  await page.goto("/#/people");
  await expect(page.getByTestId("people").locator("li")).toHaveCount(2);
  await page.getByRole("button", { name: "Make Pat Player an admin" }).click();
  await expect(page.getByRole("button", { name: "Remove admin from Pat Player" })).toBeVisible();
  await signOut(page);

  // Now Pat can create.
  await signIn(page, "pat_roles");
  await expect(page.getByTestId("role-badge")).toHaveText("Admin");
  await page.goto("/#/tournaments");
  await expect(create).toBeVisible();
  await page.goto("/#/t/new");
  await expect(page.getByRole("heading", { name: "Create a tournament" })).toBeVisible();
});
