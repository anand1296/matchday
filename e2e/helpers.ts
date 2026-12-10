import { expect, type Page } from "@playwright/test";

export const PASSWORD = "correct horse battery";

export async function signUp(page: Page, name: string, username: string, dob = "1996-12-25") {
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Date of birth").fill(dob);
  await page.getByRole("button", { name: /Next: your games/ }).click();
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
}

export async function signIn(page: Page, username: string, password = PASSWORD) {
  await page.goto("/signin");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form").getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

/** Opens the Create wizard on a given game and returns after step "Who plays". */
export async function startWizard(page: Page, game: string) {
  await page.goto("/t/new");
  await page.getByRole("radio", { name: new RegExp(game, "i") }).click();
  await page.getByRole("button", { name: /Next/ }).click();
}

export const next = (page: Page) => page.getByRole("button", { name: /Next →/ }).click();

/** On the Players tab: switch the "Add players" card to adding people without an account. */
export async function addingGuests(page: Page) {
  await page.getByRole("radio", { name: "No account" }).click();
}
