import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { adIdLogPath, appendAdIdLog } from "../miniclaw/dist/ad-id-log.js";
import { Config } from "../miniclaw/dist/model/config-model.js";
import { updateAdConfigAfterPublish } from "../miniclaw/dist/publish-form/metadata.js";
import { createBrowserPublishUpdateSideEffects } from "../miniclaw/dist/publish-side-effects.js";
import { TMP_ROOT } from "./helpers/tmp-root.js";

const NOW = new Date("2026-12-20T10:00:00.000Z");

async function readLog(logPath) {
  const text = await fs.readFile(logPath, "utf8");
  return text.trim().split("\n").map((line) => JSON.parse(line));
}

async function tmpConfig() {
  const dir = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-idlog-"));
  return path.join(dir, "config.yaml");
}

describe("ad ID log", () => {
  it("appends JSONL entries next to the config", async () => {
    const configPath = await tmpConfig();
    const logPath = adIdLogPath(configPath);
    assert.equal(logPath, path.join(path.dirname(configPath), ".kleinclaw", "ad-id-log.jsonl"));

    await appendAdIdLog(logPath, { event: "published", id: 2, previousId: 1, title: "A" }, NOW);
    await appendAdIdLog(logPath, { event: "deleted", id: 1 }, NOW);

    assert.deepEqual(await readLog(logPath), [
      { at: NOW.toISOString(), event: "published", id: 2, previousId: 1, title: "A" },
      { at: NOW.toISOString(), event: "deleted", id: 1 },
    ]);
  });

  it("never throws and skips without a path", async () => {
    await appendAdIdLog(null, { event: "deleted", id: 1 }, NOW);
    const configPath = await tmpConfig();
    // A file where the log directory should be makes mkdir fail.
    await fs.writeFile(path.join(path.dirname(configPath), ".kleinclaw"), "");
    const original = console.error;
    console.error = () => {};
    try {
      await appendAdIdLog(adIdLogPath(configPath), { event: "deleted", id: 1 }, NOW);
    } finally {
      console.error = original;
    }
  });

  it("keeps earlier IDs in previous_ids when an ad gets a new ID", () => {
    const adConfig = { id: 111, title: "Newmar" };
    updateAdConfigAfterPublish(adConfig, { id: 111 }, 222, undefined, NOW);
    assert.equal(adConfig.id, 222);
    assert.deepEqual(adConfig.previous_ids, [111]);

    updateAdConfigAfterPublish(adConfig, { id: 222 }, 333, undefined, NOW);
    assert.deepEqual(adConfig.previous_ids, [111, 222]);

    // Same ID (update in place) adds nothing.
    updateAdConfigAfterPublish(adConfig, { id: 333 }, 333, undefined, NOW);
    assert.deepEqual(adConfig.previous_ids, [111, 222]);
  });

  it("logs published and deleted IDs from the browser side effects", async () => {
    const configPath = await tmpConfig();
    const adFile = path.join(path.dirname(configPath), "ads", "newmar", "ad.yaml");
    const controller = {
      async webOpen() {},
      async webExecute() {
        return "csrf-token";
      },
      async webRequest() {
        return { statusCode: 200, content: "" };
      },
      async webSleep() {},
    };
    const sideEffects = await createBrowserPublishUpdateSideEffects(new Config({}), {
      configPath,
      controller,
      loginBeforeCommands: false,
      now: () => NOW,
      publishAdFormImpl: async () => ({ adId: 3604161495 }),
    });
    const context = {
      ad: { id: 3565283101, title: "Newmar RM-20", price: 20, priceReductionCount: 0 },
      adFile,
      raw: { id: 3565283101, title: "Newmar RM-20" },
    };

    await sideEffects.publishAd(context);
    await sideEffects.deleteAd({ ...context, ad: { ...context.ad, id: 3565283101 } }).catch(() => {});

    const entries = await readLog(adIdLogPath(configPath));
    assert.deepEqual(entries[0], {
      at: NOW.toISOString(),
      event: "published",
      id: 3604161495,
      previousId: 3565283101,
      title: "Newmar RM-20",
      adFile: "ads/newmar/ad.yaml",
    });
    assert.equal(entries[1].id, 3565283101);
    assert.match(entries[1].event, /^delete/);
    assert.equal(entries[1].adFile, "ads/newmar/ad.yaml");
  });
});
