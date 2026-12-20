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
    assert.deepEqual(messages, [
      "Closed an unresponsive browser tab: www.kleinanzeigen.de/p-anzeige-bearbeiten.html",
      "Closed an unresponsive browser tab: www.kleinanzeigen.de/p-anzeige-bearbeiten.html",
    ]);
  });
});
