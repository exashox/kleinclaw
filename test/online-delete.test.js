import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { TMP_ROOT } from "./helpers/tmp-root.js";
import { buildKleinanzeigenArgs, runKleinanzeigenOperation } from "../src/cli.js";
import { withMockMiniclawScript, writeExecutableMockScript } from "./helpers/command-runner.js";
import { parseArgs } from "../miniclaw/dist/cli/parser.js";

async function fixture(prefix) {
  const tmp = await fs.mkdtemp(path.join(TMP_ROOT, prefix));
  const adRoot = path.join(tmp, "ads");
  const adDir = path.join(adRoot, "newmar");
  const adPath = path.join(adDir, "ad.yaml");
  const configPath = path.join(tmp, "config.yaml");
  const marker = path.join(tmp, "argv.json");
  await fs.mkdir(adDir, { recursive: true });
  await fs.writeFile(adPath, "active: true\nid: 3604161495\ntitle: Newmar RM-20\n", "utf8");
  await fs.writeFile(configPath, 'ad_files:\n  - "**/ad.yaml"\ncategories: {}\n', "utf8");
  const mockCli = await writeExecutableMockScript(path.join(tmp, "mock-cli.mjs"), [
    "#!/usr/bin/env node",
    "import fs from 'node:fs';",
    `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
    "console.log('DONE: Deleted 2 of 2 ads');",
  ]);
  const config = withMockMiniclawScript(mockCli, { configPath, adRoots: [adRoot] });
  return { config, configPath, marker };
}

describe("delete online-only listings", () => {
  it("passes onlineAdIds as --online-ads and as the selector", () => {
    const args = buildKleinanzeigenArgs(
      "delete",
      { confirm: true, onlineAdIds: ["3565283101", "3604154073"] },
      { configPath: "/c/config.yaml", workspaceMode: "portable" },
    );
    assert.deepEqual(args.slice(-3), [
      "delete",
      "--ads=3565283101,3604154073",
      "--online-ads=3565283101,3604154073",
    ]);
  });

  it("rejects onlineAdIds together with adIds", () => {
    assert.throws(
      () => buildKleinanzeigenArgs(
        "delete",
        { confirm: true, adIds: ["1"], onlineAdIds: ["2"] },
        { configPath: "/c/config.yaml" },
      ),
      /cannot be combined/,
    );
  });

  it("deletes online-only IDs without touching local ad files", async () => {
    const { config, marker } = await fixture("kleinclaw-online-delete-");
    const result = await runKleinanzeigenOperation(
      "delete",
      { confirm: true, onlineAdIds: ["3565283101", "3604154073"] },
      config,
    );
    const argv = JSON.parse(await fs.readFile(marker, "utf8"));

    assert.equal(result.ok, true);
    assert.equal(argv.some((arg) => arg.startsWith("--ad-file=")), false);
    assert.ok(argv.includes("--online-ads=3565283101,3604154073"));
  });

  it("refuses to delete a listing that a local ad still tracks", async () => {
    const { config, marker } = await fixture("kleinclaw-online-tracked-");
    await assert.rejects(
      runKleinanzeigenOperation(
        "delete",
        { confirm: true, onlineAdIds: ["3604157782", "3604161495"] },
        config,
      ),
      /3604161495 belong to local ads/,
    );
    await assert.rejects(fs.access(marker));
  });

  it("parses --online-ads in miniclaw", () => {
    const parsed = parseArgs(["node", "miniclaw", "delete", "--online-ads=3565283101,3604154073"]);
    assert.deepEqual(parsed.onlineAdIds, [3565283101, 3604154073]);
    assert.throws(() => parseArgs(["node", "miniclaw", "delete", "--online-ads=abc"]), /numeric ad IDs/);
  });
});

describe("miniclaw online delete runner", () => {
  it("deletes only IDs that are published on the account", async () => {
    const { runInjectedDeleteCommand } = await import("../miniclaw/dist/cli/injected-runners.js");
    const deletedIds = [];
    const errors = [];
    const originalError = console.error;
    const originalLog = console.log;
    console.error = (line) => errors.push(String(line));
    console.log = () => {};
    try {
      await runInjectedDeleteCommand(
        { command: "delete", onlineAdIds: [3565283101, 1234567] },
        {
          deleteAd: async ({ ad }) => {
            deletedIds.push(ad.id);
            ad.id = null;
            return true;
          },
          fetchPublishedAds: async () => [{ id: 3565283101, title: "Newmar RM-20" }],
        },
        { ads: [], config: {} },
      );
    } finally {
      console.error = originalError;
      console.log = originalLog;
    }
    assert.deepEqual(deletedIds, [3565283101]);
    assert.ok(errors.some((line) => /1234567 is not one of your published ads/.test(line)));
    assert.ok(errors.some((line) => /Online delete deleted: 3565283101 Newmar RM-20/.test(line)));
  });
});
