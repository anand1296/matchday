import { expect, test, type Locator } from "@playwright/test";
import { next, signUp, startWizard, addingGuests } from "./helpers.ts";

/**
 * Saving results, pairing rounds and switching tabs update the tournament page in place:
 * it must never blank to the full-page "Loading tournament…" spinner while you work.
 */
for (const phone of [false, true]) {
  test(`tournament page stays on screen while you work${phone ? " (phone, taps)" : ""}`, async ({ browser }) => {
    const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
    const page = await context.newPage();
    const press = (l: Locator) => (phone ? l.tap() : l.click());

    await signUp(page, "Flash Tester", "flash_tester");
    await startWizard(page, "Chess");
    await page.getByRole("radio", { name: /Individual|Singles/ }).first().click();
    await next(page);
    await page.getByRole("radio", { name: /Swiss/ }).click();
    await page.getByLabel("Number of rounds").fill("2");
    await next(page);
    await page.getByLabel("Tournament name").fill("No Flash Open");
    await next(page);
    await page.getByRole("button", { name: /Create tournament/ }).click();
    await page.getByRole("tab", { name: "Players" }).click();
    await addingGuests(page);
    for (const name of ["Ann", "Ben", "Cat", "Dan"]) {
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByText(name).first()).toBeVisible();
    }
    await page.getByRole("button", { name: /Close registration and draw/ }).click();
    await page.getByRole("tab", { name: "Fixtures" }).click();
    await expect(page.getByTestId("match-card")).toHaveCount(2);

    // From here on, record whether the full-page spinner ever appears.
    await page.evaluate(`(() => {
      window.__spinnerSeen = 0;
      new MutationObserver(() => {
        if (document.body.innerText.includes("Loading tournament")) window.__spinnerSeen++;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    })()`);
    const spinnerSeen = () => page.evaluate("window.__spinnerSeen");

    for (let i = 0; i < 2; i++) {
      await press(page.getByTestId("match-card").nth(i));
      await press(page.getByRole("dialog").getByRole("radio").first());
      await press(page.getByRole("button", { name: "Save result" }));
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    expect(await spinnerSeen(), "spinner after saving a result").toBe(0);

    await press(page.getByRole("button", { name: /Pair round 2/ }));
    await expect(page.getByRole("heading", { name: "Round 2", exact: true })).toBeVisible();
    expect(await spinnerSeen(), "spinner after pairing a round").toBe(0);

    for (const tab of ["Standings", "Overview", "Players", "Fixtures"]) {
      await press(page.getByRole("tab", { name: tab }));
      await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    }
    expect(await spinnerSeen(), "spinner after switching tabs").toBe(0);
    await context.close();
  });
}
