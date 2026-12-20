import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { responsivePages } from "../miniclaw/dist/browser/cdp-adapter.js";

function fakePage(id, { hangs = false, initFails = false } = {}) {
  const page = {
    closed: false,
    target: { id, url: `https://www.kleinanzeigen.de/p-anzeige-bearbeiten.html?adId=${id}` },
    async init() {
      if (initFails) {
        throw new Error("connect failed");
      }
    },
    client: {
      async send(method, params, options) {
        assert.equal(method, "Runtime.evaluate");
        assert.ok(options.timeoutMs <= 8000);
        if (hangs) {
          throw new Error(`CDP command timed out: ${method}`);
        }
        return { result: { value: 1 } };
      },
    },
    async close() {
      page.closed = true;
    },
  };
  return page;
}

describe("unresponsive browser tabs", () => {
  it("closes hung tabs and keeps responsive ones", async () => {
    const ok = fakePage("a");
    const hung = fakePage("b", { hangs: true });
    const broken = fakePage("c", { initFails: true });
    const original = console.error;
    const messages = [];
    console.error = (line) => messages.push(line);
    try {
      const pages = await responsivePages([hung, ok, broken], 30000);
      assert.deepEqual(pages, [ok]);
    } finally {
      console.error = original;
    }
    assert.equal(hung.closed, true);
    assert.equal(broken.closed, true);
    assert.equal(ok.closed, false);
    // Only host and path are logged, never the query string.
    assert.equal(messages.length, 2);
  });

  it("opens a fresh tab before closing the last hung one", async () => {
    const events = [];
    const hung = fakePage("only", { hangs: true });
    const originalClose = hung.close;
    hung.close = async () => {
      events.push("close-hung");
      await originalClose();
    };
    const fresh = fakePage("fresh");
    const original = console.error;
    console.error = () => {};
    let pages;
    try {
      pages = await responsivePages([hung], 30000, async () => {
        events.push("open-fresh");
        return fresh;
      });
    } finally {
      console.error = original;
    }
    // Closing the last tab first would make Chromium exit mid-run.
    assert.deepEqual(events, ["open-fresh", "close-hung"]);
    assert.deepEqual(pages, [fresh]);
  });

  it("does not open a tab when a responsive one is left", async () => {
    const ok = fakePage("ok");
    const hung = fakePage("hung", { hangs: true });
    let opened = false;
    const original = console.error;
    console.error = () => {};
    try {
      const pages = await responsivePages([ok, hung], 30000, async () => {
        opened = true;
        return fakePage("fresh");
      });
      assert.deepEqual(pages, [ok]);
    } finally {
      console.error = original;
    }
    assert.equal(opened, false);
    assert.equal(hung.closed, true);
  });

  it("logs only host and path", async () => {
    const messages = [];
    const original = console.error;
    console.error = (line) => messages.push(line);
    try {
      await responsivePages([fakePage("x", { hangs: true }), fakePage("y", { initFails: true })], 30000);
    } finally {
      console.error = original;
    }
    assert.deepEqual(messages, [
      "Closed an unresponsive browser tab: www.kleinanzeigen.de/p-anzeige-bearbeiten.html",
      "Closed an unresponsive browser tab: www.kleinanzeigen.de/p-anzeige-bearbeiten.html",
    ]);
  });
});
