import { expect, test } from "@playwright/test";

test.describe("follows the device", () => {
  test.use({ colorScheme: "dark" });
  test("dark device gets dark mode, and the button cycles Auto, Light, Dark and remembers it", async ({ page }) => {
    await page.goto("/signin");
    const html = page.locator("html");
    await expect(html).toHaveClass(/dark/);
    const toggle = page.getByTestId("theme-toggle");
    await expect(toggle).toHaveAttribute("aria-label", /Auto/);

    await toggle.click(); // Light
    await expect(html).not.toHaveClass(/dark/);
    await expect(toggle).toHaveAttribute("aria-label", /Light/);
    await page.reload();
    await expect(html).not.toHaveClass(/dark/); // remembered, and no flash of dark on load

    await page.getByTestId("theme-toggle").click(); // Dark
    await expect(html).toHaveClass(/dark/);
    await page.getByTestId("theme-toggle").click(); // back to Auto
    await expect(page.getByTestId("theme-toggle")).toHaveAttribute("aria-label", /Auto/);
  });
});

test("works on a phone: no sideways scrolling on the main pages", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  for (const route of ["/", "/signin", "/signup", "/sports", "/tournaments"]) {
    await page.goto(route);
    await page.waitForTimeout(400);
    const { sw, iw } = (await page.evaluate("({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")) as { sw: number; iw: number };
    expect(sw, `${route} is wider than the screen`).toBeLessThanOrEqual(iw + 1);
  }
  // Toasts sit at the top on phones, clear of bottom-sheet dialogs and their buttons.
  const box = await page.getByTestId("toasts").boundingBox();
  expect(box && box.y).toBeLessThan(60);
  await context.close();
});

test("toasts sit bottom-right on larger screens", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/signin");
  const box = await page.getByTestId("toasts").boundingBox();
  expect(box!.y).toBeGreaterThan(700);
  expect(box!.x).toBeGreaterThan(800);
});
