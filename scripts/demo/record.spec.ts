/**
 * Films the product demo against a local build (demo mode, so no real accounts are created).
 * Run: npm run demo:record   → demo-output/Matchday demo desktop.mp4 and …phone.mp4
 */
import { chromium, expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const MODE = (process.env.DEMO ?? "desktop") as "desktop" | "phone";
const touch = MODE === "phone";
const OUT = new URL(`../../demo-output/${MODE}`, import.meta.url).pathname;
const overlay = readFileSync(new URL("./overlay.js", import.meta.url), "utf8");

class Director {
  constructor(private page: Page) {}
  wait = (ms: number) => this.page.waitForTimeout(ms);
  async caption(text: string, hold = 1400) {
    await this.page.evaluate((t) => (window as unknown as { __demoCaption: (s: string) => void }).__demoCaption(t), text);
    await this.wait(hold);
  }
  async reveal(loc: Locator) {
    await loc.waitFor();
    const moved = await loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.top >= 70 && r.bottom <= window.innerHeight - 90) return false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    });
    if (moved) await this.wait(700);
  }
  async click(loc: Locator, after = 350) {
    await this.reveal(loc);
    if (touch) {
      await this.wait(250);
      await loc.tap();
    } else {
      const box = (await loc.boundingBox())!;
      await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
      await this.wait(110);
      await this.page.mouse.down();
      await this.page.mouse.up();
    }
    await this.wait(after);
  }
  async type(loc: Locator, text: string, delay = 55) {
    await this.click(loc, 120);
    if (await loc.inputValue()) {
      await loc.press("ControlOrMeta+A");
      await this.wait(250);
    }
    await loc.pressSequentially(text, { delay });
    await this.wait(200);
  }
}

test(`demo (${MODE})`, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: [`--force-device-scale-factor=${touch ? 2 : 1.25}`] });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(`${OUT}/frames`, { recursive: true });
  const context = await browser.newContext(
    touch
      ? { baseURL: "http://127.0.0.1:4173", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: "light" }
      : { baseURL: "http://127.0.0.1:4173", viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25, colorScheme: "light" },
  );
  context.setDefaultTimeout(10_000);
  await context.addInitScript(`window.__demoTouch = ${touch};\n${overlay}`);
  const page = await context.newPage();
  const d = new Director(page);

  await page.goto("/signin");
  await expect(page.getByTestId("pitch")).toBeVisible();
  expect(await page.evaluate("innerWidth")).toBe(touch ? 390 : 1280); // layout is the real phone / laptop width
  if (!touch) await page.mouse.move(900, 500);
  await d.wait(600);

  // ---- start filming: the browser renders at full device scale (launch flag), so frames are crisp.
  const cdp = await context.newCDPSession(page);
  const frames: { file: string; t: number }[] = [];
  cdp.on("Page.screencastFrame", async (f) => {
    const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(`${OUT}/frames/${file}`, Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp ?? Date.now() / 1000 });
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  const shot = (name: string) => page.screenshot({ path: `${OUT}/check-${name}.jpg`, quality: 92, type: "jpeg" });

  await d.caption("Matchday: tournaments for any game, from chess to carrom", 2300);

  // Sign up
  await d.click(page.getByRole("link", { name: "Create an account" }));
  await d.caption("Sign up in seconds", 700);
  await d.type(page.getByLabel("Name", { exact: true }), "Anand");
  await d.type(page.getByLabel("Username"), "anand");
  await d.type(page.getByLabel("Password", { exact: true }), "rook to e4!", 55);
  await d.click(page.getByRole("button", { name: "Show password" }), 800);
  await d.click(page.getByRole("button", { name: "Hide password" }), 300);
  await d.click(page.getByLabel("Date of birth"), 150);
  await page.getByLabel("Date of birth").fill("1996-12-25");
  await d.wait(400);
  await d.click(page.getByRole("button", { name: /Next: your games/ }), 700);
  await d.caption("Pick your games", 600);
  await d.click(page.getByLabel("I play Chess"));
  await d.click(page.getByLabel("I play Table tennis"));
  await d.click(page.getByRole("button", { name: "Create my account" }), 900);
  await d.caption("The first account is the Super admin, who decides who can run tournaments", 2600);

  // Create a tournament
  await d.click(page.getByRole("button", { name: /Create a .*tournament/ }).first(), 700);
  await d.caption("Create a tournament in four steps", 600);
  await d.click(page.getByRole("radio", { name: /Chess/i }));
  await d.click(page.getByRole("button", { name: /Next/ }), 600);
  await d.click(page.getByRole("radio", { name: /Individual|Singles/ }).first());
  await d.click(page.getByRole("button", { name: /Next →/ }), 600);
  await d.caption("League, knockout, groups or Swiss", 900);
  await d.click(page.getByRole("radio", { name: /Swiss/ }));
  await d.click(page.getByLabel("Number of rounds"), 150);
  await page.getByLabel("Number of rounds").fill("3");
  await d.wait(400);
  await d.click(page.getByRole("button", { name: /Next →/ }), 600);
  await d.type(page.getByLabel("Tournament name"), "Bengaluru Rapid Open", 45);
  await d.click(page.getByRole("button", { name: /Next →/ }), 900);
  await shot("review");
  await d.click(page.getByRole("button", { name: /Create tournament/ }), 900);
  await expect(page.getByTestId("tournament-title")).toHaveText("Bengaluru Rapid Open");

  // Players
  await d.click(page.getByRole("tab", { name: "Players" }), 500);
  await d.caption("Add players, or share the link so they can join themselves", 900);
  await d.click(page.getByRole("radio", { name: "No account" }), 400);
  for (const [name, rating] of [["Asha", "1820"], ["Ravi", "1745"], ["Meera", "1690"], ["Kabir", "1610"]]) {
    await d.type(page.getByLabel("Name", { exact: true }), name, 35);
    await page.getByLabel(/Rating/).fill(rating);
    await d.click(page.getByRole("button", { name: "Add", exact: true }), 350);
  }
  await d.caption("Close registration and the first round is paired", 900);
  await d.click(page.getByRole("button", { name: /Close registration and draw/ }), 900);

  // Play three rounds
  await d.click(page.getByRole("tab", { name: "Fixtures" }), 700);
  await shot("fixtures");
  const playRound = async (round: number, slow: boolean) => {
    const heading = page.getByRole("heading", { name: `Round ${round}`, exact: true });
    await expect(heading).toBeVisible();
    const cards = heading.locator("xpath=..").getByTestId("match-card");
    const count = await cards.count();
    for (let i = 0; i < count; i++) {
      const card = cards.nth(i);
      await d.click(card, slow ? 700 : 400);
      if (slow && i === 0) await shot("score");
      const radios = page.getByRole("dialog").getByRole("radio");
      await d.click(radios.nth((round + i) % 3 === 0 ? 1 : 0), slow ? 600 : 300);
      await d.click(page.getByRole("button", { name: "Save result" }), slow ? 700 : 450);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  };
  await d.caption("Enter results in two taps", 500);
  await playRound(1, true);
  await d.caption("Swiss pairing does the rest, round after round", 400);
  await d.click(page.getByRole("button", { name: /Pair round 2/ }), 700);
  await playRound(2, false);
  await d.click(page.getByRole("button", { name: /Pair round 3/ }), 700);
  await playRound(3, false);

  // Standings and champion
  await d.click(page.getByRole("tab", { name: "Standings" }), 500);
  await d.caption("Live standings with Buchholz tie-breaks", 2400);
  await shot("standings");
  await d.click(page.getByRole("tab", { name: "Overview" }), 500);
  await d.reveal(page.getByTestId("champion"));
  await d.caption("…and a champion 🏆", 2400);

  // Dark mode
  await d.caption("Dark mode, or follow your device", 400);
  await d.click(page.getByTestId("theme-toggle"), 500);
  await d.click(page.getByTestId("theme-toggle"), 1200);
  await d.click(page.getByRole("tab", { name: "Standings" }), 1800);
  await shot("dark");

  // People
  await d.click(page.getByRole("link", { name: "People" }), 700);
  await d.caption("Super admins add people, reset passwords and grant admin", 2800);
  await shot("people");
  await d.caption("", 900);

  await cdp.send("Page.stopScreencast");
  frames.push({ file: frames[frames.length - 1].file, t: Date.now() / 1000 });
  const lines: string[] = [];
  for (let i = 0; i < frames.length - 1; i++) {
    lines.push(`file 'frames/${frames[i].file}'`, `duration ${Math.max(0.001, frames[i + 1].t - frames[i].t).toFixed(4)}`);
  }
  lines.push(`file 'frames/${frames[frames.length - 2].file}'`);
  writeFileSync(`${OUT}/list.txt`, lines.join("\n") + "\n");
  console.log(`${MODE}: ${frames.length} frames over ${(frames[frames.length - 1].t - frames[0].t).toFixed(1)}s`);
  await context.close();
  await browser.close();
});
