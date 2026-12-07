import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_TOASTS, dismiss, peekToasts, toast } from "../src/state/toast.ts";
describe("toasts", () => {
  it("never shows more than a few at once, keeping errors and the newest", () => {
    toast("error", "Something broke");
    for (let i = 1; i <= 16; i++) toast("success", `Guest ${i} added`);
    const shown = peekToasts();
    assert.equal(shown.length, MAX_TOASTS);
    assert.equal(shown[0].text, "Something broke");
    assert.equal(shown.at(-1)!.text, "Guest 16 added");
    for (const t of shown) dismiss(t.id);
  });

  it("doesn't stack the same message twice", () => {
    toast("info", "Refreshed");
    toast("info", "Refreshed");
    assert.equal(peekToasts().filter((t) => t.text === "Refreshed").length, 1);
    for (const t of peekToasts()) dismiss(t.id);
  });
});
