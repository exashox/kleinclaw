import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { TMP_ROOT } from "./helpers/tmp-root.js";
import {
  buildRedactions,
  buildChildEnv,
  buildKleinanzeigenArgs,
  checkKleinanzeigenBrowser,
  configureKleinanzeigenBrowser,
  draftKleinanzeigenAd,
  detectUserActionRequest,
  extractKleinanzeigenDiagnostics,
  getKleinanzeigenAdSchema,
  getKleinanzeigenBrowserStatus,
  getKleinanzeigenStatus,
  listKleinanzeigenImages,
  listKleinanzeigenAds,
  redactArgs,
  readKleinanzeigenAd,
  readKleinanzeigenMessages,
  runKleinanzeigenOperation,
  runProcess,
  sanitizeText,
  searchKleinanzeigenMarket,
  sendKleinanzeigenMessage,
  setKleinanzeigenAdActive,
  setKleinanzeigenAdFields,
} from "../src/cli.js";
import {
  createNodeCommandRunner,
  withCommandRunner,
  withMockMiniclawScript,
  writeExecutableMockScript,
} from "./helpers/command-runner.js";
import { createKleinanzeigenTools } from "../src/tools.js";

const SENTINEL_USER = "sentinel-user@example.invalid";
const SENTINEL_PASSWORD = "sentinel-password-value";
const SENTINEL_COOKIE = "sentinel-cookie-value";
const SENTINEL_TOKEN = "sentinel-token-value";
const SENTINEL_PROFILE_NAME = "Sentinel Profile";
const SENTINEL_PROFILE_DIR = "profile-sentinel-path";

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertJsonOmits(value, needles) {
  const text = JSON.stringify(value);
  for (const needle of needles) {
    assert.doesNotMatch(text, new RegExp(escapeRegExp(needle)), `payload leaks ${needle}`);
  }
}

async function executeKleinanzeigenTool(config, name, params = {}) {
  const tool = createKleinanzeigenTools(config).find((entry) => entry.name === name);
  assert.ok(tool, `tool ${name} should exist`);
  const result = await tool.execute("test-call", params);
  return JSON.parse(result.content[0].text);
}

function sentinelNeedles({ profilePath } = {}) {
  return [
    SENTINEL_USER,
    SENTINEL_PASSWORD,
    SENTINEL_COOKIE,
    SENTINEL_TOKEN,
    ...(profilePath ? [profilePath] : []),
    SENTINEL_PROFILE_DIR,
    SENTINEL_PROFILE_NAME,
  ];
}

async function writeScopedAdFixture(
  tmp,
  yaml = "active: true\ntitle: Sample Listing\n",
) {
  const adRoot = path.join(tmp, "ads");
  const adDir = path.join(adRoot, "sample-listing");
  const adPath = path.join(adDir, "ad.yaml");
  const configPath = path.join(tmp, "config.yaml");
  await fs.mkdir(adDir, { recursive: true });
  await fs.writeFile(adPath, yaml, "utf8");
  await fs.writeFile(configPath, `ad_files:\n  - ${JSON.stringify(adPath)}\n`, "utf8");
  return { adDir, adPath, adRoot, configPath };
}

describe("kleinanzeigen CLI argument builder", () => {
  it("builds fixed verify args with redacted config args", () => {
    const args = buildKleinanzeigenArgs(
      "verify",
      {},
      {
        configPath: "/secret/config.yaml",
        workspaceMode: "portable",
        lang: "en",
      },
    );

    assert.deepEqual(args, [
      "--config=/secret/config.yaml",
      "--logfile=",
      "--workspace-mode=portable",
      "--lang=en",
      "verify",
    ]);
    assert.deepEqual(redactArgs(args), [
      "--config=[redacted]",
      "--logfile=",
      "--workspace-mode=portable",
      "--lang=en",
      "verify",
    ]);
  });

  it("passes scoped ad file overrides without exposing them in command metadata", () => {
    const args = buildKleinanzeigenArgs(
      "verify",
      {},
      {
        configPath: "/secret/config.yaml",
        adFileOverrides: ["/secret/ads/lamp/ad.yaml"],
      },
    );

    assert.deepEqual(args, [
      "--config=/secret/config.yaml",
      "--logfile=",
      "--workspace-mode=portable",
      "--ad-file=/secret/ads/lamp/ad.yaml",
      "verify",
    ]);
    assert.deepEqual(redactArgs(args), [
      "--config=[redacted]",
      "--logfile=",
      "--workspace-mode=portable",
      "--ad-file=[redacted]",
      "verify",
    ]);
  });

  it("passes fill-only to publish and nowhere else", () => {
    const config = { configPath: "/secret/config.yaml" };
    assert.ok(
      buildKleinanzeigenArgs("publish", { confirm: true, fillOnly: true }, config)
        .includes("--fill-only"),
    );
    assert.ok(
      !buildKleinanzeigenArgs("update", { confirm: true, fillOnly: true }, config)
        .includes("--fill-only"),
    );
  });

  it("requires confirmation and numeric ad IDs for delete", () => {
    assert.throws(
      () => buildKleinanzeigenArgs("delete", { adIds: ["123"] }),
      /confirm must be true/,
    );
    assert.throws(
      () =>
        buildKleinanzeigenArgs(
          "delete",
          { confirm: true, adIds: ["123;rm"] },
          { configPath: "config.yaml" },
        ),
      /numeric ad IDs/,
    );

    assert.deepEqual(
      buildKleinanzeigenArgs(
        "delete",
        { confirm: true, adIds: ["123", "456"] },
        { configPath: "config.yaml" },
      ),
      [
        "--config=config.yaml",
        "--logfile=",
        "--workspace-mode=portable",
        "--allow-live-browser",
        "delete",
        "--ads=123,456",
      ],
    );
  });

  it("rejects unsupported selectors instead of forwarding arbitrary args", () => {
    assert.throws(
      () =>
        buildKleinanzeigenArgs(
          "publish",
          { confirm: true, selector: "--help" },
          { configPath: "config.yaml" },
        ),
      /selector must be one of/,
    );
    assert.throws(
      () =>
        buildKleinanzeigenArgs(
          "publish",
          { confirm: true, selectors: ["changed", "--help"] },
          { configPath: "config.yaml" },
        ),
      /selectors must contain only/,
    );
  });

  it("supports current update and extend selectors", () => {
    assert.deepEqual(
      buildKleinanzeigenArgs(
        "update",
        { confirm: true, selector: "all" },
        { configPath: "config.yaml" },
      ),
      [
        "--config=config.yaml",
        "--logfile=",
        "--workspace-mode=portable",
        "--allow-live-browser",
        "update",
        "--ads=all",
      ],
    );
    assert.throws(
      () =>
        buildKleinanzeigenArgs(
          "publish",
          { confirm: true, adIds: ["123"], selector: "due" },
          { configPath: "config.yaml" },
        ),
      /adIds cannot be combined/,
    );
    assert.deepEqual(
      buildKleinanzeigenArgs(
        "publish",
        { confirm: true, selectors: ["changed", "due", "changed"] },
        { configPath: "config.yaml" },
      ),
      [
        "--config=config.yaml",
        "--logfile=",
        "--workspace-mode=portable",
        "--allow-live-browser",
        "publish",
        "--ads=changed,due",
      ],
    );
    assert.deepEqual(
      buildKleinanzeigenArgs(
        "extend",
        { confirm: true },
        { configPath: "config.yaml" },
      ),
      [
        "--config=config.yaml",
        "--logfile=",
        "--workspace-mode=portable",
        "--allow-live-browser",
        "extend",
        "--ads=all",
      ],
    );
  });
});

describe("kleinanzeigen CLI status", () => {
  it("checks executable capabilities without reading config contents", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-status-"));
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "const command = process.argv[2];",
        "if (command === 'version') console.log('1.2.3');",
        "else if (command === 'help') console.log('publish verify delete update download extend');",
        "else process.exit(2);",
      ],
    );
    const mockConfig = path.join(tmp, "config.yaml");
    await fs.writeFile(mockConfig, "password: should-not-be-read\n", "utf8");

    const status = await getKleinanzeigenStatus(withMockMiniclawScript(mockCli, {
      configPath: mockConfig,
      workingDirectory: tmp,
      workspaceMode: "portable",
    }));

    assert.equal(status.ok, true);
    assert.equal(status.version, "1.2.3");
    assert.equal(status.configFile.exists, true);
    assert.equal(status.configFile.isFile, true);
    assert.deepEqual(status.commands, {
      verify: true,
      diagnose: false,
      publish: true,
      update: true,
      delete: true,
      download: true,
      extend: true,
    });
    assert.doesNotMatch(JSON.stringify(status), /should-not-be-read|password/);
  });

  it("uses the embedded miniclaw runtime by default", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-status-"));
    const mockConfig = path.join(tmp, "config.yaml");
    await fs.writeFile(mockConfig, "password: should-not-be-read\n", "utf8");

    const status = await getKleinanzeigenStatus(withCommandRunner({
      configPath: mockConfig,
      workingDirectory: tmp,
      workspaceMode: "portable",
    }));

    assert.equal(status.ok, true);
    assert.equal(status.executable, "miniclaw");
    assert.equal(status.version, "2026+miniclaw");
    assert.equal(status.runtimeVersion, "2026+miniclaw");
    const pkg = JSON.parse(await fs.readFile(new URL("../package.json", import.meta.url), "utf8"));
    assert.equal(status.pluginVersion, pkg.version);
    assert.deepEqual(status.commands, {
      verify: true,
      diagnose: true,
      publish: true,
      update: true,
      delete: true,
      download: true,
      extend: true,
    });
    assert.doesNotMatch(JSON.stringify(status), /should-not-be-read|password/);
  });
});

describe("browser config tools", () => {
  it("reads only the non-secret browser config section", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-browser-"));
    const mockConfig = path.join(tmp, "config.yaml");
    await fs.writeFile(
      mockConfig,
      [
        "login:",
        "  username: hidden@example.invalid",
        "  password: should-not-leak",
        "browser:",
        "  arguments:",
        "    - --disable-dev-shm-usage",
        "    - --no-sandbox",
        "  binary_location: # \"/usr/bin/chromium\"",
        "  extensions: []",
        "  use_private_window: true",
        "  user_data_dir: \"\"",
        "  profile_name: \"\"",
      ].join("\n"),
      "utf8",
    );

    const status = await getKleinanzeigenBrowserStatus(withCommandRunner({
      configPath: mockConfig,
      workingDirectory: tmp,
      workspaceMode: "portable",
    }));

    assert.equal(status.ok, true);
    assert.equal(status.operation, "browser_status");
    assert.equal(status.browser.configured.browser, "auto");
    assert.deepEqual(status.browser.supportedChoices, [
      "auto",
      "chromium",
      "google-chrome",
      "microsoft-edge",
    ]);
    assert.equal(status.browser.configured.binaryLocation, "");
    assert.equal(status.browser.configured.usePrivateWindow, true);
    assert.equal(status.browser.effective.userDataDir, path.posix.join(".temp", "browser-profile"));
    assert.deepEqual(status.browser.configured.arguments, [
      "--disable-dev-shm-usage",
      "--no-sandbox",
    ]);
    assert.deepEqual(status.connection, { mode: "launch" });
    assert.doesNotMatch(JSON.stringify(status), /should-not-leak|hidden@example/);
  });

  it("reports connect mode for an external browser", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-browser-"));
    const mockConfig = path.join(tmp, "config.yaml");
    await fs.writeFile(
      mockConfig,
      [
        "browser:",
        "  arguments:",
        "    - --remote-debugging-host=kleinclaw-browser",
        "    - --remote-debugging-port=9223",
        "    - --remote-debugging-token=secret-devtools-token-123",
      ].join("\n"),
      "utf8",
    );

    const status = await getKleinanzeigenBrowserStatus(withCommandRunner({
      configPath: mockConfig,
      workingDirectory: tmp,
      workspaceMode: "portable",
    }));

    assert.equal(status.connection.mode, "connect");
    assert.equal(status.connection.remoteHost, "kleinclaw-browser");
    assert.equal(status.connection.remotePort, 9223);
    assert.equal(status.connection.accessTokenConfigured, true);
    assert.match(status.connection.note, /already running browser/);
    assert.ok(
      status.browser.configured.arguments.includes("--remote-debugging-token=[redacted]"),
    );
    assert.doesNotMatch(JSON.stringify(status), /secret-devtools-token/);
  });

  it("updates only safe browser keys after confirmation", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-browser-"));
    const mockConfig = path.join(tmp, "config.yaml");
    await fs.writeFile(
      mockConfig,
      [
        "login:",
        "  username: hidden@example.invalid",
        "  password: should-not-leak",
        "browser:",
        "  arguments:",
        "    - --disable-dev-shm-usage",
        "  binary_location: \"/usr/bin/old-browser\"",
        "  extensions: []",
        "  use_private_window: true",
        "  user_data_dir: \"/secret/profile\"",
        "  profile_name: \"Profile 1\"",
      ].join("\n"),
      "utf8",
    );

    const result = await configureKleinanzeigenBrowser(
      {
        confirm: true,
        browser: "auto",
        usePrivateWindow: false,
        profileMode: "workspace",
      },
      withCommandRunner({
        configPath: mockConfig,
        workingDirectory: tmp,
      }),
    );
    const updated = await fs.readFile(mockConfig, "utf8");

    assert.equal(result.ok, true);
    assert.equal(result.operation, "browser_configure");
    assert.equal(result.changed, true);
    assert.match(updated, /password: should-not-leak/);
    assert.match(updated, /binary_location: ""/);
    assert.match(updated, /use_private_window: false/);
    assert.match(updated, /user_data_dir: ""/);
    assert.match(updated, /profile_name: ""/);
    assert.doesNotMatch(
      JSON.stringify(result),
      /should-not-leak|hidden@example|\/secret\/profile|Profile 1/,
    );
  });

  it("omits config secrets and browser profile details from browser helper JSON", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-browser-"));
    const mockConfig = path.join(tmp, "config.yaml");
    const profilePath = path.join(tmp, SENTINEL_PROFILE_DIR);
    const mockBrowser = path.join(tmp, "mock-browser");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "if (process.argv.includes('diagnose')) {",
        "  console.log('(ok) Browser binary is executable');",
        "  process.exit(0);",
        "}",
        "process.exit(2);",
      ],
    );
    await fs.writeFile(mockBrowser, "#!/usr/bin/env node\n", "utf8");
    await fs.chmod(mockBrowser, 0o700);
    await fs.writeFile(
      mockConfig,
      [
        "login:",
        `  username: ${SENTINEL_USER}`,
        `  password: ${SENTINEL_PASSWORD}`,
        `cookie: ${SENTINEL_COOKIE}`,
        `token: ${SENTINEL_TOKEN}`,
        "browser:",
        "  arguments:",
        `    - --user-data-dir=${JSON.stringify(profilePath)}`,
        "  binary_location: \"\"",
        "  extensions: []",
        "  use_private_window: true",
        `  user_data_dir: ${JSON.stringify(profilePath)}`,
        `  profile_name: ${JSON.stringify(SENTINEL_PROFILE_NAME)}`,
      ].join("\n"),
      "utf8",
    );

    const config = withMockMiniclawScript(mockCli, {
      configPath: mockConfig,
      workingDirectory: tmp,
    });
    const status = await getKleinanzeigenBrowserStatus(config);
    const configured = await configureKleinanzeigenBrowser(
      {
        confirm: true,
        browser: "auto",
        usePrivateWindow: false,
        profileMode: "workspace",
      },
      config,
    );
    const checked = await checkKleinanzeigenBrowser(
      {
        binaryLocation: mockBrowser,
        allowUnsupportedBrowser: true,
        profileMode: "custom",
        userDataDir: profilePath,
        profileName: SENTINEL_PROFILE_NAME,
      },
      config,
    );

    assert.equal(status.browser.configured.userDataDir, "[configured-profile-dir]");
    assert.equal(status.browser.configured.profileName, "[configured-profile]");
    assert.equal(checked.browser.configured.userDataDir, "[configured-profile-dir]");
    assert.equal(checked.browser.configured.profileName, "[configured-profile]");
    assertJsonOmits(
      [status, configured, checked],
      sentinelNeedles({ profilePath }),
    );
  });

  it("rejects custom browser settings for persistent config changes", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-browser-"));
    const mockConfig = path.join(tmp, "config.yaml");
    const mockBrave = path.join(tmp, "brave");
    await fs.writeFile(mockBrave, "#!/usr/bin/env node\n", "utf8");
    await fs.chmod(mockBrave, 0o700);
    await fs.writeFile(
      mockConfig,
      [
        "browser:",
        "  binary_location: \"\"",
        "  use_private_window: true",
      ].join("\n"),
      "utf8",
    );

    await assert.rejects(
      () =>
        configureKleinanzeigenBrowser(
          { confirm: true, binaryLocation: mockBrave, allowUnsupportedBrowser: true },
          withCommandRunner({ configPath: mockConfig, workingDirectory: tmp }),
        ),
      /binaryLocation, allowUnsupportedBrowser cannot be changed/,
    );
    await assert.rejects(
      () =>
        configureKleinanzeigenBrowser(
          { confirm: true, profileMode: "custom", userDataDir: "profile" },
          withCommandRunner({ configPath: mockConfig, workingDirectory: tmp }),
        ),
      /userDataDir cannot be changed/,
    );
    await assert.rejects(
      () =>
        configureKleinanzeigenBrowser(
          { confirm: true, profileName: "Default" },
          withCommandRunner({ configPath: mockConfig, workingDirectory: tmp }),
        ),
      /profileName requires profileMode system-default/,
    );
  });

  it("checks a browser through miniclaw diagnostics without changing config", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-browser-"));
    const mockConfig = path.join(tmp, "config.yaml");
    const mockBrowser = path.join(tmp, "mock-browser");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "if (process.argv.includes('diagnose')) {",
        "  console.log('(ok) Browser binary exists: /tmp/mock-browser');",
        "  console.log('(ok) Browser binary is executable');",
        "  process.exit(0);",
        "}",
        "process.exit(2);",
      ],
    );
    await fs.writeFile(mockBrowser, "#!/usr/bin/env node\nconsole.log('Mock Browser 1.0')\n", "utf8");
    await fs.chmod(mockBrowser, 0o700);
    await fs.writeFile(
      mockConfig,
      [
        "browser:",
        "  binary_location: \"\"",
        "  use_private_window: true",
      ].join("\n"),
      "utf8",
    );

    const result = await checkKleinanzeigenBrowser(
      {
        binaryLocation: mockBrowser,
        allowUnsupportedBrowser: true,
        usePrivateWindow: false,
      },
      withMockMiniclawScript(mockCli, {
        configPath: mockConfig,
        workingDirectory: tmp,
      }),
    );
    const original = await fs.readFile(mockConfig, "utf8");

    assert.equal(result.ok, true);
    assert.equal(result.operation, "browser_check");
    assert.equal(result.canUse, true);
    assert.equal(result.command.args.at(-1), "diagnose");
    assert.match(original, /binary_location: ""/);
  });
});

describe("ad authoring tools", () => {
  it("returns ad schema guidance without reading local config", () => {
    const result = getKleinanzeigenAdSchema();

    assert.equal(result.ok, true);
    assert.equal(result.operation, "ad_schema");
    assert.deepEqual(result.schema.requiredForDraft, ["title", "description", "category"]);
    assert.equal(result.schema.limits.title.maxLength, 65);
    assert.equal(result.schema.template.active, false);
  });

  it("reads one selected ad with contact fields redacted by default", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-read-ad-"));
    const adDir = path.join(tmp, "drafts", "sample-listing");
    const adPath = path.join(adDir, "ad.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      adPath,
      [
        "active: true",
        "title: Sample Listing Audio",
        "description: Guter Zustand",
        "category: Elektronik > Audio",
        "contact:",
        "  name: Secret Name",
        "  phone: \"01234\"",
      ].join("\n"),
      "utf8",
    );

    const result = await readKleinanzeigenAd(
      { adDirectories: [adDir] },
      { adRoots: [tmp] },
    );

    assert.equal(result.ok, true);
    assert.equal(result.adPath, path.posix.join("drafts", "sample-listing", "ad.yaml"));
    assert.equal(result.summary.title, "Sample Listing Audio");
    assert.match(result.yaml, /name: \[redacted-contact\]/);
    assert.doesNotMatch(result.yaml, /Secret Name|01234/);
  });

  it("lists local image files with dimensions and miniclaw support", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-images-"));
    const adDir = path.join(tmp, "drafts", "sample-listing");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      path.join(adDir, "sample-listing.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2jvWyAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    await fs.writeFile(path.join(adDir, "ignore.txt"), "not an image", "utf8");

    const result = await listKleinanzeigenImages(
      { directory: adDir },
      { adRoots: [tmp] },
    );

    assert.equal(result.ok, true);
    assert.equal(result.count, 1);
    assert.equal(result.images[0].file, "sample-listing.png");
    assert.equal(result.images[0].width, 2);
    assert.equal(result.images[0].height, 3);
    assert.equal(result.images[0].supportedByMiniclaw, true);
  });

  it("creates a safe inactive ad draft under configured roots", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-draft-"));
    const adDir = path.join(tmp, "drafts", "sample-listing");

    const result = await draftKleinanzeigenAd(
      {
        confirm: true,
        directory: adDir,
        title: "Sample Listing Audio",
        description: "Guter Zustand.\nAbholung bevorzugt.",
        category: "Elektronik > Audio",
        price: 25,
        priceType: "NEGOTIABLE",
        shippingType: "PICKUP",
        images: ["sample-listing_*.{jpg,png}"],
        specialAttributes: { condition_s: "like_new" },
      },
      { adRoots: [tmp] },
    );
    const yaml = await fs.readFile(path.join(adDir, "ad.yaml"), "utf8");

    assert.equal(result.ok, true);
    assert.equal(result.active, false);
    assert.match(yaml, /active: false/);
    assert.match(yaml, /title: "Sample Listing Audio"/);
    assert.match(yaml, /description: \|/);
    assert.match(yaml, /condition_s: "like_new"/);
    assert.match(yaml, /images:\n  - "sample-listing_\*\.\{jpg,png\}"/);
  });

  it("rejects draft image paths that escape the ad directory", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-draft-"));

    await assert.rejects(
      () =>
        draftKleinanzeigenAd(
          {
            confirm: true,
            directory: path.join(tmp, "draft"),
            title: "Sample Listing Audio",
            description: "Guter Zustand",
            category: "Elektronik > Audio",
            images: ["../secret.jpg"],
          },
          { adRoots: [tmp] },
        ),
      /relative to the ad directory/,
    );
  });

  it("sets one YAML ad active without rewriting other fields", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-active-"));
    const adDir = path.join(tmp, "drafts", "lamp");
    const adPath = path.join(adDir, "ad.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      adPath,
      [
        "# yaml-language-server: $schema=https://example.invalid/ad.schema.json",
        "active: false",
        "title: Schreibtischlampe aus Metall",
        "category: Haus & Garten",
        "images:",
        "  - lampe_*.jpg",
        "",
      ].join("\n"),
      "utf8",
    );

    const result = await setKleinanzeigenAdActive(
      {
        confirm: true,
        adDirectories: [adDir],
        active: true,
      },
      { adRoots: [tmp] },
    );
    const yaml = await fs.readFile(adPath, "utf8");

    assert.equal(result.ok, true);
    assert.equal(result.changed, true);
    assert.equal(result.previousActive, false);
    assert.equal(result.active, true);
    assert.equal(result.summary.active, true);
    assert.match(yaml, /^active: true$/m);
    assert.match(yaml, /title: Schreibtischlampe aus Metall/);
    assert.match(yaml, /  - lampe_\*\.jpg/);
  });

  it("inserts an active flag when a YAML ad has no active field", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-active-"));
    const adDir = path.join(tmp, "drafts", "lamp");
    const adPath = path.join(adDir, "ad.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      adPath,
      [
        "# yaml-language-server: $schema=https://example.invalid/ad.schema.json",
        "title: Schreibtischlampe aus Metall",
        "category: Haus & Garten",
        "",
      ].join("\n"),
      "utf8",
    );

    const result = await setKleinanzeigenAdActive(
      {
        confirm: true,
        adConfigPaths: [adPath],
        active: true,
      },
      { adRoots: [tmp] },
    );
    const yaml = await fs.readFile(adPath, "utf8");

    assert.equal(result.ok, true);
    assert.equal(result.changed, true);
    assert.equal(result.previousActive, null);
    assert.match(yaml, /^# yaml-language-server: .+\nactive: true\ntitle:/);
  });
});

describe("scoped ad configs", () => {
  it("lists ad folders under configured roots", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-list-"));
    const adDir = path.join(tmp, "drafts", "sample-listing");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      path.join(adDir, "ad.yaml"),
      [
        "active: true",
        "title: Sample Listing Audio",
        "category: Audio_und_Hifi",
        "price: 15.00",
        "id: 2923863425",
        "images:",
        "  - sample-listing_*.{jpg,png}",
      ].join("\n"),
      "utf8",
    );

    const result = await listKleinanzeigenAds({ adRoots: [tmp] }, { query: "sample-listing" });

    assert.equal(result.ok, true);
    assert.equal(result.count, 1);
    assert.equal(result.ads[0].relativeDirectory, path.posix.join("drafts", "sample-listing"));
    assert.equal(result.ads[0].adDirectory, path.posix.join("drafts", "sample-listing"));
    assert.equal(result.ads[0].adPath, path.posix.join("drafts", "sample-listing", "ad.yaml"));
    assert.equal(result.ads[0].title, "Sample Listing Audio");
    assert.equal(result.ads[0].id, "2923863425");
    assert.deepEqual(result.ads[0].imageGlobs, ["sample-listing_*.{jpg,png}"]);
    assert.equal(Object.hasOwn(result.ads[0], "root"), false);
    assert.equal(Object.hasOwn(result.ads[0], "directory"), false);
    assert.equal(Object.hasOwn(result.ads[0], "adConfigPath"), false);
    const escapedTmp = tmp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.doesNotMatch(JSON.stringify(result), new RegExp(escapedTmp));
  });

  it("uses relative list handles for scoped read, activate, verify, and publish", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-handles-"));
    const { adPath, adRoot, configPath } = await writeScopedAdFixture(
      tmp,
      [
        "active: false",
        "title: Sample Listing Audio",
        "category: Audio_und_Hifi",
        "images:",
        "  - sample-listing_*.jpg",
        "",
      ].join("\n"),
    );
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "if (process.argv.includes('verify')) {",
        "  console.log('DONE: No configuration errors found.');",
        "  process.exit(0);",
        "}",
        "if (process.argv.includes('publish')) {",
        "  console.log('DONE: (Re-)published 1 ad');",
        "  process.exit(0);",
        "}",
        "process.exit(2);",
      ],
    );

    const list = await listKleinanzeigenAds(
      { adRoots: [adRoot] },
      { query: "sample-listing" },
    );
    const handle = list.ads[0];

    assert.equal(handle.adDirectory, "sample-listing");
    assert.equal(handle.adPath, path.posix.join("sample-listing", "ad.yaml"));

    const read = await readKleinanzeigenAd(
      { adDirectories: [handle.adDirectory] },
      { adRoots: [adRoot] },
    );
    const activated = await setKleinanzeigenAdActive(
      {
        confirm: true,
        adConfigPaths: [handle.adPath],
        active: true,
      },
      { adRoots: [adRoot] },
    );
    const verify = await runKleinanzeigenOperation(
      "verify",
      { adDirectories: [handle.adDirectory] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );
    const publish = await runKleinanzeigenOperation(
      "publish",
      { confirm: true, adConfigPaths: [handle.adPath] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );
    const updated = await fs.readFile(adPath, "utf8");

    assert.equal(read.ok, true);
    assert.equal(read.adPath, handle.adPath);
    assert.equal(activated.ok, true);
    assert.equal(activated.changed, true);
    assert.match(updated, /^active: true$/m);
    assert.equal(verify.ok, true);
    assert.equal(publish.ok, true);
    assertJsonOmits(
      [list, read, activated, verify, publish],
      [tmp, adRoot, configPath, adPath],
    );
  });

  it("rejects ambiguous relative ad handles without leaking roots", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-handles-"));
    const rootA = path.join(tmp, "root-a");
    const rootB = path.join(tmp, "root-b");
    for (const root of [rootA, rootB]) {
      const adDir = path.join(root, "sample-listing");
      await fs.mkdir(adDir, { recursive: true });
      await fs.writeFile(path.join(adDir, "ad.yaml"), "title: Sample Listing\n", "utf8");
    }

    await assert.rejects(
      () =>
        readKleinanzeigenAd(
          { adDirectories: ["sample-listing"] },
          { adRoots: [rootA, rootB] },
        ),
      (error) => {
        assert.match(error.message, /matches multiple adRoots/);
        assert.doesNotMatch(error.message, new RegExp(escapeRegExp(tmp)));
        return true;
      },
    );
  });

  it("runs scoped operations by passing selected ad files", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-scope-"));
    const adRoot = path.join(tmp, "ads");
    const adDir = path.join(adRoot, "sample-listing");
    const marker = path.join(tmp, "argv.json");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
        "console.log('scoped run complete');",
      ],
    );
    const configPath = path.join(tmp, "config.yaml");
    const adPath = path.join(adDir, "ad.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(adPath, "title: Sample Listing\n", "utf8");
    await fs.writeFile(
      configPath,
      [
        "ad_files:",
        "  - /unrelated/broken/ad.yaml",
        "login:",
        "  password: should-not-leak",
        "categories: {}",
      ].join("\n"),
      "utf8",
    );

    const result = await runKleinanzeigenOperation(
      "verify",
      { adDirectories: [adDir] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
        maxOutputChars: 2000,
      }),
    );

    assert.equal(result.ok, true);
    assert.deepEqual(JSON.parse(await fs.readFile(marker, "utf8")), [
      `--config=${configPath}`,
      "--logfile=",
      "--workspace-mode=portable",
      `--ad-file=${adPath}`,
      "verify",
    ]);
    assert.deepEqual(result.command.args, [
      "--config=[redacted]",
      "--logfile=",
      "--workspace-mode=portable",
      "--ad-file=[redacted]",
      "verify",
    ]);
    assert.equal(result.stdout, "scoped run complete");
    assertJsonOmits(result, [tmp, adRoot, adPath, configPath, "should-not-leak"]);
  });

  it("scopes numeric local ad ID operations to matching ad files", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-id-scope-"));
    const adRoot = path.join(tmp, "ads");
    const selectedDir = path.join(adRoot, "ONGOING", "armani-jeans-01");
    const unrelatedDir = path.join(adRoot, "ONGOING", "cut-n-run");
    const selectedPath = path.join(selectedDir, "ad.yaml");
    const unrelatedPath = path.join(unrelatedDir, "ad.yaml");
    const configPath = path.join(tmp, "config.yaml");
    const marker = path.join(tmp, "argv.json");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
        "console.log('DONE: (Re-)published 1 ad');",
      ],
    );
    await fs.mkdir(selectedDir, { recursive: true });
    await fs.mkdir(unrelatedDir, { recursive: true });
    await fs.writeFile(
      selectedPath,
      [
        "active: true",
        "id: 2923858274",
        "title: Neuwertige ARMANI Damen Stretch Jeans Gr. 29 schwarz",
      ].join("\n"),
      "utf8",
    );
    await fs.writeFile(
      unrelatedPath,
      [
        "active: true",
        "id: 9999999999",
        "title: Cut and Run Ausstellung Banksy Tragetasche / 25 Years Card Labour Streetart",
      ].join("\n"),
      "utf8",
    );
    await fs.writeFile(
      configPath,
      [
        "ad_files:",
        '  - "**/ad.yaml"',
        "categories: {}",
        "",
      ].join("\n"),
      "utf8",
    );

    const result = await runKleinanzeigenOperation(
      "publish",
      { confirm: true, adIds: ["2923858274"] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );
    const argv = JSON.parse(await fs.readFile(marker, "utf8"));

    assert.equal(result.ok, true);
    assert.deepEqual(argv, [
      `--config=${configPath}`,
      "--logfile=",
      "--workspace-mode=portable",
      `--ad-file=${selectedPath}`,
      "--allow-live-browser",
      "publish",
      "--ads=2923858274",
    ]);
    assert.equal(argv.includes(`--ad-file=${unrelatedPath}`), false);
    assert.deepEqual(result.command.args, [
      "--config=[redacted]",
      "--logfile=",
      "--workspace-mode=portable",
      "--ad-file=[redacted]",
      "--allow-live-browser",
      "publish",
      "--ads=2923858274",
    ]);
  });

  it("does not scope numeric downloads through local ad files", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-id-download-"));
    const { adPath, adRoot, configPath } = await writeScopedAdFixture(
      tmp,
      "active: true\nid: 2923858274\ntitle: Sample Listing\n",
    );
    const marker = path.join(tmp, "argv.json");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
        "console.log('DONE: Downloaded 1 of 1 ads');",
      ],
    );

    const result = await runKleinanzeigenOperation(
      "download",
      { confirm: true, adIds: ["2923858274"] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );
    const argv = JSON.parse(await fs.readFile(marker, "utf8"));

    assert.equal(result.ok, true);
    assert.deepEqual(argv, [
      `--config=${configPath}`,
      "--logfile=",
      "--workspace-mode=portable",
      "--allow-live-browser",
      "download",
      "--ads=2923858274",
    ]);
    assert.equal(argv.includes(`--ad-file=${adPath}`), false);
  });

  it("keeps multi-ID operations unscoped unless every ID is local", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-id-partial-"));
    const { adPath, adRoot, configPath } = await writeScopedAdFixture(
      tmp,
      "active: true\nid: 2923858274\ntitle: Sample Listing\n",
    );
    const marker = path.join(tmp, "argv.json");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
        "console.log('DONE: updated 0 ads');",
      ],
    );

    const result = await runKleinanzeigenOperation(
      "update",
      { confirm: true, adIds: ["2923858274", "1111111111"] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );
    const argv = JSON.parse(await fs.readFile(marker, "utf8"));

    assert.equal(result.ok, true);
    assert.deepEqual(argv, [
      `--config=${configPath}`,
      "--logfile=",
      "--workspace-mode=portable",
      "--allow-live-browser",
      "update",
      "--ads=2923858274,1111111111",
    ]);
    assert.equal(argv.includes(`--ad-file=${adPath}`), false);
  });

  it("passes all local ad files to selector runs without explicit scope", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-unscoped-"));
    const adRoot = path.join(tmp, "ads");
    const adPaths = [];
    for (const name of ["charger", "lamp"]) {
      const adDir = path.join(adRoot, name);
      await fs.mkdir(adDir, { recursive: true });
      const adPath = path.join(adDir, "ad.yaml");
      await fs.writeFile(adPath, `active: true\ntitle: ${name}\n`, "utf8");
      adPaths.push(adPath);
    }
    const legacyPath = path.join(tmp, "legacy", "ad_old.yaml");
    await fs.mkdir(path.dirname(legacyPath), { recursive: true });
    await fs.writeFile(legacyPath, "active: true\ntitle: legacy\n", "utf8");
    const configPath = path.join(tmp, "config.yaml");
    await fs.writeFile(
      configPath,
      'ad_files:\n  - "./**/ad_*.{json,yml,yaml}"\ncategories: {}\n',
      "utf8",
    );
    const marker = path.join(tmp, "argv.json");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
        "console.log('DONE: (Re-)published 0 ads');",
      ],
    );

    const result = await runKleinanzeigenOperation(
      "publish",
      { confirm: true },
      withMockMiniclawScript(mockCli, { configPath, adRoots: [adRoot] }),
    );
    const argv = JSON.parse(await fs.readFile(marker, "utf8"));
    const adFiles = argv.filter((arg) => arg.startsWith("--ad-file=")).map((arg) => arg.slice(10));
    const expected = await Promise.all([...adPaths, legacyPath].map((entry) => fs.realpath(entry)));

    assert.equal(result.ok, true);
    assert.deepEqual(adFiles.sort(), expected.sort());
    assert.equal(argv.includes("--ads=due"), true);
  });

  it("reports the effective republication interval and due state in list_ads", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-due-"));
    const adRoot = path.join(tmp, "ads");
    const configPath = path.join(tmp, "config.yaml");
    await fs.writeFile(
      configPath,
      "ad_defaults:\n  active: true\n  republication_interval: 14\ncategories: {}\n",
      "utf8",
    );
    const day = 24 * 60 * 60 * 1000;
    const fixtures = {
      old: `active: true\nid: 1\ntitle: old\nupdated_on: ${new Date(Date.now() - 20 * day).toISOString()}\n`,
      fresh: `active: true\nid: 2\ntitle: fresh\nupdated_on: ${new Date(Date.now() - 3 * day).toISOString()}\n`,
      custom: "active: true\nid: 3\ntitle: custom\nrepublication_interval: 30\n" +
        `updated_on: ${new Date(Date.now() - 20 * day).toISOString()}\n`,
      paused: `active: false\nid: 4\ntitle: paused\nupdated_on: ${new Date(Date.now() - 40 * day).toISOString()}\n`,
    };
    for (const [name, yaml] of Object.entries(fixtures)) {
      await fs.mkdir(path.join(adRoot, name), { recursive: true });
      await fs.writeFile(path.join(adRoot, name, "ad.yaml"), yaml, "utf8");
    }

    const result = await listKleinanzeigenAds({ configPath, adRoots: [adRoot] });
    const byTitle = Object.fromEntries(result.ads.map((ad) => [ad.title, ad]));

    assert.equal(byTitle.old.effectiveRepublicationInterval, 14);
    assert.equal(byTitle.old.ageDays, 20);
    assert.equal(byTitle.old.dueForRepublication, true);
    assert.equal(byTitle.fresh.dueForRepublication, false);
    assert.equal(byTitle.custom.effectiveRepublicationInterval, 30);
    assert.equal(byTitle.custom.dueForRepublication, false);
    assert.equal(byTitle.paused.dueForRepublication, false);
  });

  it("does not create scoped temp configs on success or failure", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-temp-config-"));
    const { adDir, adPath, adRoot, configPath } = await writeScopedAdFixture(tmp);
    const profilePath = path.join(tmp, SENTINEL_PROFILE_DIR);
    await fs.writeFile(
      configPath,
      [
        "ad_files:",
        "  - /unrelated/broken/ad.yaml",
        "login:",
        `  username: ${SENTINEL_USER}`,
        `  password: ${SENTINEL_PASSWORD}`,
        `cookie: ${SENTINEL_COOKIE}`,
        `token: ${SENTINEL_TOKEN}`,
        "browser:",
        `  user_data_dir: ${JSON.stringify(profilePath)}`,
        `  profile_name: ${JSON.stringify(SENTINEL_PROFILE_NAME)}`,
        "categories: {}",
      ].join("\n"),
      "utf8",
    );

    async function runScenario(name, exitCode) {
      const marker = path.join(tmp, `${name}-marker.json`);
      const mockCli = await writeExecutableMockScript(
        path.join(tmp, `${name}-mock-cli.mjs`),
        [
          "#!/usr/bin/env node",
          "import fs from 'node:fs';",
          `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify(process.argv.slice(2)));`,
          "console.log('scoped run complete');",
          `process.exit(${exitCode});`,
        ],
      );

      const result = await runKleinanzeigenOperation(
        "verify",
        { adDirectories: [path.basename(adDir)] },
        withMockMiniclawScript(mockCli, {
          configPath,
          adRoots: [adRoot],
          maxOutputChars: 4000,
        }),
      );
      const argv = JSON.parse(await fs.readFile(marker, "utf8"));
      const tempConfigNames = (await fs.readdir(tmp))
        .filter((entry) => entry.startsWith(".kleinclaw-"));

      assert.deepEqual(argv, [
        `--config=${configPath}`,
        "--logfile=",
        "--workspace-mode=portable",
        `--ad-file=${adPath}`,
        "verify",
      ]);
      assert.deepEqual(tempConfigNames, []);
      assertJsonOmits(
        result,
        [
          tmp,
          adRoot,
          adPath,
          configPath,
          ...sentinelNeedles({ profilePath }),
        ],
      );
      return result;
    }

    const success = await runScenario("success", 0);
    const failure = await runScenario("failure", 1);

    assert.equal(success.ok, true);
    assert.equal(failure.ok, false);
  });

  it("rejects scoped ad paths outside configured ad roots", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-scope-"));
    const adRoot = path.join(tmp, "ads");
    const outside = path.join(tmp, "outside");
    const configPath = path.join(tmp, "config.yaml");
    await fs.mkdir(adRoot, { recursive: true });
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(path.join(outside, "ad.yaml"), "title: Outside\n", "utf8");
    await fs.writeFile(configPath, "ad_files: []\ncategories: {}\n", "utf8");

    await assert.rejects(
      () =>
        runKleinanzeigenOperation(
          "verify",
          { adDirectories: [outside] },
          {
            configPath,
            adRoots: [adRoot],
          },
        ),
      /outside configured adRoots/,
    );
  });

  it("blocks scoped publish when the selected ad is inactive", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-preflight-"));
    const adDir = path.join(tmp, "ads", "lamp");
    const configPath = path.join(tmp, "config.yaml");
    const marker = path.join(tmp, "miniclaw-ran");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(marker)}, 'ran');`,
        "console.log('should not run');",
      ],
    );
    const adPath = path.join(adDir, "ad.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      adPath,
      "active: false\ntitle: Schreibtischlampe aus Metall\n",
      "utf8",
    );
    await fs.writeFile(configPath, `ad_files:\n  - ${JSON.stringify(adPath)}\n`, "utf8");

    const result = await runKleinanzeigenOperation(
      "publish",
      { confirm: true, adDirectories: [adDir] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [path.join(tmp, "ads")],
      }),
    );

    assert.equal(result.ok, false);
    assert.equal(result.outcome.status, "preflight_failed");
    assert.equal(result.processOk, false);
    assert.equal(result.exitCode, null);
    assert.equal(result.diagnostics[0].field, "active");
    assert.equal(result.diagnostics[0].active, false);
    assert.match(result.nextActions.join("\n"), /kleinanzeigen_set_ad_active/);
    await assert.rejects(() => fs.stat(marker), /ENOENT/);
  });

  it("returns publish success evidence even when the process exits noisy", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-outcome-"));
    const { adDir, adRoot, configPath } = await writeScopedAdFixture(tmp);
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "console.log(' -> SUCCESS: ad published with ID 2923863425');",
        "console.log('DONE: (Re-)published 1 ad');",
        "process.exit(1);",
      ],
    );

    const result = await runKleinanzeigenOperation(
      "publish",
      { confirm: true, adDirectories: [adDir] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );

    assert.equal(result.ok, true);
    assert.equal(result.processOk, false);
    assert.equal(result.outcome.status, "succeeded");
    assert.equal(result.outcome.success, true);
    assert.deepEqual(result.outcome.adIds, ["2923863425"]);
    assert.match(result.outcome.summary, /published 1 ad/);
  });

  it("uses selected ad config changes as publish success evidence", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-outcome-"));
    const { adDir, adPath, adRoot, configPath } = await writeScopedAdFixture(tmp);
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "import fs from 'node:fs';",
        `fs.appendFileSync(${JSON.stringify(adPath)}, 'id: 2923863425\\n');`,
        "console.error('browser cleanup failed after publish');",
        "process.exit(1);",
      ],
    );

    const result = await runKleinanzeigenOperation(
      "publish",
      { confirm: true, adDirectories: [adDir] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );

    assert.equal(result.ok, true);
    assert.equal(result.processOk, false);
    assert.equal(result.outcome.status, "succeeded");
    assert.deepEqual(result.outcome.changedAdConfigs, [
      {
        adPath: path.posix.join("sample-listing", "ad.yaml"),
        title: "Sample Listing",
        id: "2923863425",
        changedFields: ["id"],
      },
    ]);
  });

  it("parses delete completion counts as changed and total ads", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-outcome-"));
    const { adDir, adRoot, configPath } = await writeScopedAdFixture(
      tmp,
      "title: Sample Listing\nid: 2923863425\n",
    );
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "console.log('DONE: Deleted 1 of 1');",
        "process.exit(0);",
      ],
    );

    const result = await runKleinanzeigenOperation(
      "delete",
      { confirm: true, adIds: ["2923863425"], adDirectories: [adDir] },
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [adRoot],
      }),
    );

    assert.equal(result.ok, true);
    assert.equal(result.outcome.success, true);
    assert.equal(result.outcome.status, "succeeded");
    assert.deepEqual(result.outcome.counts, { changed: 1, failed: 0, total: 1 });
  });
});

describe("diagnostics", () => {
  it("adds structured guidance for miniclaw validation errors", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-diag-"));
    const adDir = path.join(tmp, "drafts", "cut-n-run");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      path.join(adDir, "ad.yaml"),
      'title: "Cut and Run Ausstellung Banksy Tragetasche / 25 Years Card Labour Streetart"\n',
      "utf8",
    );

    const diagnostics = await extractKleinanzeigenDiagnostics(
      [
        "[ERROR] 1 validation error for [AdPartial]:",
        "- title: Value error, title length exceeds 65 characters",
      ].join("\n"),
      { adRoots: [tmp] },
    );

    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].kind, "ad_validation");
    assert.equal(diagnostics[0].field, "title");
    assert.equal(diagnostics[0].adPath, path.posix.join("drafts", "cut-n-run", "ad.yaml"));
    assert.equal(diagnostics[0].titleLength, 75);
    assert.equal(diagnostics[0].limit, 65);
  });

  it("returns diagnostics and next actions from failed miniclaw runs", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-diag-"));
    const adDir = path.join(tmp, "drafts", "cut-n-run");
    const unrelatedDir = path.join(tmp, "SOLD", "shoes");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "console.error('[ERROR] 1 validation error for [AdPartial]:');",
        "console.error('- title: Value error, title length exceeds 65 characters');",
        "process.exit(1);",
      ],
    );
    const configPath = path.join(tmp, "config.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.mkdir(unrelatedDir, { recursive: true });
    await fs.writeFile(
      path.join(adDir, "ad.yaml"),
      'title: "Cut and Run Ausstellung Banksy Tragetasche / 25 Years Card Labour Streetart"\n',
      "utf8",
    );
    await fs.writeFile(
      path.join(unrelatedDir, "ad.yaml"),
      'title: "Original Prada Damen Schuhe Stiefeletten Boots Schwarz Wildleder"\n',
      "utf8",
    );
    await fs.writeFile(
      configPath,
      `ad_files:\n  - ${JSON.stringify(path.join(adDir, "ad.yaml"))}\ncategories: {}\n`,
      "utf8",
    );

    const result = await runKleinanzeigenOperation(
      "verify",
      {},
      withMockMiniclawScript(mockCli, {
        configPath,
        adRoots: [tmp],
      }),
    );

    assert.equal(result.ok, false);
    assert.equal(result.diagnostics[0].adPath, path.posix.join("drafts", "cut-n-run", "ad.yaml"));
    assert.equal(result.diagnostics[0].candidates.length, 1);
    assert.deepEqual(result.nextActions, [
      "use kleinanzeigen_list_ads to find the target ad",
      "use kleinanzeigen_verify with adDirectories or adConfigPaths for one ad",
      "fix invalid ads before unscoped verify or bulk publish",
    ]);
  });

  it("does not attribute scoped title errors to unrelated long-title ads", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-diag-scope-"));
    const selectedDir = path.join(tmp, "ONGOING", "armani-jeans-01");
    const unrelatedDir = path.join(tmp, "ONGOING", "cut-n-run");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "console.error('[ERROR] 1 validation error for [AdPartial]:');",
        "console.error('- title: Value error, title length exceeds 65 characters');",
        "process.exit(1);",
      ],
    );
    const configPath = path.join(tmp, "config.yaml");
    await fs.mkdir(selectedDir, { recursive: true });
    await fs.mkdir(unrelatedDir, { recursive: true });
    await fs.writeFile(
      path.join(selectedDir, "ad.yaml"),
      "title: Neuwertige ARMANI Damen Stretch Jeans Gr. 29 schwarz\n",
      "utf8",
    );
    await fs.writeFile(
      path.join(unrelatedDir, "ad.yaml"),
      'title: "Cut and Run Ausstellung Banksy Tragetasche / 25 Years Card Labour Streetart"\n',
      "utf8",
    );
    await fs.writeFile(
      configPath,
      [
        "ad_files:",
        `  - ${JSON.stringify(path.join(selectedDir, "ad.yaml"))}`,
        `  - ${JSON.stringify(path.join(unrelatedDir, "ad.yaml"))}`,
        "categories: {}",
        "",
      ].join("\n"),
      "utf8",
    );

    try {
      const result = await runKleinanzeigenOperation(
        "verify",
        { adDirectories: ["ONGOING/armani-jeans-01"] },
        withMockMiniclawScript(mockCli, {
          configPath,
          adRoots: [tmp],
        }),
      );

      assert.equal(result.ok, false);
      assert.equal(result.diagnostics[0].field, "title");
      assert.equal(result.diagnostics[0].adPath, undefined);
      assert.equal(result.diagnostics[0].candidates, undefined);
      assert.deepEqual(result.nextActions, [
        "fix the selected ad config and rerun scoped kleinanzeigen_verify",
      ]);
    } finally {
      await fs.rm(tmp, { force: true, recursive: true });
    }
  });
});

describe("redacted output handling", () => {
  it("redacts credential-like lines, email addresses, and configured paths", () => {
    const text = [
      "ok /safe/path",
      "contact: person@example.invalid",
      "using /secret/config.yaml",
      "password: sample-value",
    ].join("\n");

    assert.equal(
      sanitizeText(text, ["/secret/config.yaml"], 1000),
      [
        "ok /safe/path",
        "contact: [redacted-email]",
        "[redacted sensitive line]",
        "[redacted sensitive line]",
      ].join("\n"),
    );
  });

  it("redacts the config parent workspace path", () => {
    const configPath = path.join(TMP_ROOT, "kleinclaw-redactions", "config.yaml");
    const workspacePath = path.dirname(configPath);
    const output = sanitizeText(
      [`Workspace: ${workspacePath}`, `Config: ${configPath}`].join("\n"),
      buildRedactions({ configPath }),
      1000,
    );

    assert.equal(output, "Workspace: [redacted-path]\nConfig: [redacted-path]");
    assert.doesNotMatch(output, /kleinclaw-redactions|config\.yaml/);
  });

  it("does not redact every dot or slash for shallow config paths", () => {
    assert.equal(
      sanitizeText("DONE: version 1.2.3.", buildRedactions({ configPath: "config.yaml" }), 1000),
      "DONE: version 1.2.3.",
    );
    assert.equal(
      sanitizeText("Config: /config.yaml\nPath: /tmp/run", buildRedactions({ configPath: "/config.yaml" }), 1000),
      "Config: [redacted-path]\nPath: /tmp/run",
    );
  });

  it("keeps agent-facing failure payloads free of local paths and secrets", async () => {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-errors-"));
    const adRoot = path.join(tmp, "ads");
    const adDir = path.join(adRoot, "sample-listing");
    const outsideDir = path.join(tmp, "outside");
    const configPath = path.join(tmp, "config.yaml");
    const unreadableConfigPath = path.join(tmp, "unreadable-config.yaml");
    const invalidJsonConfigPath = path.join(tmp, "invalid-config.json");
    const mockCli = await writeExecutableMockScript(
      path.join(tmp, "mock-cli.mjs"),
      [
        "#!/usr/bin/env node",
        "console.error(process.argv.join(' '));",
        `console.error('password: ${SENTINEL_PASSWORD}');`,
        "process.exit(2);",
      ],
    );
    await fs.mkdir(adDir, { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.writeFile(path.join(adDir, "ad.yaml"), "title: Sample Listing\n", "utf8");
    await fs.writeFile(path.join(outsideDir, "ad.yaml"), "title: Outside Listing\n", "utf8");
    await fs.writeFile(configPath, "ad_files: []\ncategories: {}\n", "utf8");
    await fs.writeFile(
      unreadableConfigPath,
      `password: ${SENTINEL_PASSWORD}\n`,
      { encoding: "utf8", mode: 0o000 },
    );
    await fs.writeFile(
      invalidJsonConfigPath,
      `{"password":${JSON.stringify(SENTINEL_PASSWORD)},`,
      "utf8",
    );

    try {
      const baseConfig = {
        configPath,
        adRoots: [adRoot],
      };
      const payloads = [];
      payloads.push(
        await executeKleinanzeigenTool(
          baseConfig,
          "kleinanzeigen_read_ad",
          { adDirectories: [path.join(adRoot, "missing-listing")] },
        ),
      );
      payloads.push(
        await executeKleinanzeigenTool(
          baseConfig,
          "kleinanzeigen_read_ad",
          { adDirectories: [outsideDir] },
        ),
      );
      // Windows has no POSIX file modes, so the config stays readable there.
      if (process.platform !== "win32") {
        payloads.push(
          await executeKleinanzeigenTool(
            { ...baseConfig, configPath: unreadableConfigPath },
            "kleinanzeigen_browser_status",
          ),
        );
      }
      payloads.push(
        await executeKleinanzeigenTool(
          withMockMiniclawScript(mockCli, {
            configPath: invalidJsonConfigPath,
            adRoots: [adRoot],
          }),
          "kleinanzeigen_verify",
          { adDirectories: ["sample-listing"] },
        ),
      );
      payloads.push(
        await executeKleinanzeigenTool(
          baseConfig,
          "kleinanzeigen_browser_check",
          {
            binaryLocation: path.join(tmp, "missing-browser"),
            allowUnsupportedBrowser: true,
          },
        ),
      );
      payloads.push(
        await executeKleinanzeigenTool(
          {
            ...baseConfig,
            commandRunner: async () => {
              throw new Error(`${tmp}/runner failed with ${SENTINEL_PASSWORD}`);
            },
          },
          "kleinanzeigen_verify",
        ),
      );

      for (const payload of payloads) {
        assert.equal(payload.ok, false);
      }
      assertJsonOmits(
        payloads,
        [
          tmp,
          adRoot,
          outsideDir,
          configPath,
          unreadableConfigPath,
          invalidJsonConfigPath,
          "missing-listing",
          "missing-browser",
          SENTINEL_PASSWORD,
        ],
      );
    } finally {
      await fs.chmod(unreadableConfigPath, 0o600).catch(() => {});
    }
  });

  it("can suppress sanitized output entirely", () => {
    assert.equal(sanitizeText("password: sample-value", [], 0), "");
  });

  it("passes only allowlisted non-secret environment variables", () => {
    const env = buildChildEnv({
      PATH: "/bin",
      HOME: "/home/test",
      DEMO_PASSWORD: "sample",
      SERVICE_API_TOKEN: "sample",
      DISPLAY: ":0",
    });

    assert.deepEqual(env, {
      PATH: "/bin",
      HOME: "/home/test",
      DISPLAY: ":0",
    });
  });

  it("caps subprocess stdout and stderr while reading", async () => {
    const result = await runProcess(
      process.execPath,
      [
        "-e",
        "process.stdout.write('x'.repeat(20)); process.stderr.write('y'.repeat(20));",
      ],
      { maxBufferChars: 5, commandRunner: createNodeCommandRunner() },
    );

    assert.equal(result.stdout.length, 6);
    assert.equal(result.stderr.length, 6);
    assert.equal(sanitizeText(result.stdout, [], 5), "xxxxx\n[truncated]");
    assert.equal(sanitizeText(result.stderr, [], 5), "yyyyy\n[truncated]");
  });

  it("detects miniclaw prompts that need a direct user run", () => {
    assert.equal(detectUserActionRequest("Press ENTER when done...").needsUserAction, true);
    assert.equal(detectUserActionRequest("Captcha detected. Sleeping 6h before restart...").needsUserAction, true);
    assert.equal(detectUserActionRequest("# Captcha vorhanden! Bitte lösen Sie das Captcha.").needsUserAction, true);
    assert.equal(detectUserActionRequest("EOFError: EOF when reading a line").needsUserAction, true);
    assert.equal(detectUserActionRequest("DONE: No configuration errors found.").needsUserAction, false);
  });
});

describe("category search", () => {
  it("finds full display paths by keywords regardless of umlaut spelling", async () => {
    const { searchKleinanzeigenCategories } = await import("../src/cli.js");
    const result = await searchKleinanzeigenCategories({ query: "boot zubehoer" });

    assert.equal(result.ok, true);
    assert.equal(result.operation, "categories");
    assert.ok(result.categories.some((entry) =>
      entry.path === "Auto, Rad & Boot > Boote & Bootszubehör > Bootszubehör" &&
      entry.id === "210/211/bootszubehoer"
    ));
    assert.ok(result.categories.every((entry) => entry.path.includes(">")));

    const limited = await searchKleinanzeigenCategories({ query: "auto", limit: 2 });
    assert.equal(limited.categories.length, 2);
    assert.ok(limited.total > 2);
  });
});

describe("ad field changes", () => {
  it("changes price and marks an ad sold so it is never republished", async () => {
    const { setKleinanzeigenAdFields, listKleinanzeigenAds } = await import("../src/cli.js");
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-fields-"));
    const adDir = path.join(tmp, "lamp");
    const adPath = path.join(adDir, "ad.yaml");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      adPath,
      [
        "active: true",
        "id: 3123456789",
        "title: Schreibtischlampe aus Metall",
        "price: 99",
        "price_type: NEGOTIABLE",
        "category: \"210/211/bootszubehoer\"",
        "created_on: \"2026-11-08T10:00:00\"",
        "updated_on: \"2026-11-08T10:00:00\"",
        "images:",
        "  - \"*.jpg\"",
        "",
      ].join("\n"),
      "utf8",
    );

    const priced = await setKleinanzeigenAdFields(
      { confirm: true, adDirectories: [adDir], price: 89, priceType: "FIXED" },
      { adRoots: [tmp] },
    );
    assert.equal(priced.changed, true);
    assert.equal(priced.previous.price, "99");
    assert.equal(priced.summary.price, "89");
    assert.equal(priced.summary.priceType, "FIXED");
    assert.equal(priced.summary.active, true);

    const sold = await setKleinanzeigenAdFields(
      { confirm: true, adDirectories: [adDir], sold: true },
      { adRoots: [tmp] },
      { now: new Date("2026-11-14T12:00:00Z") },
    );
    const yaml = await fs.readFile(adPath, "utf8");
    assert.equal(sold.summary.sold, true);
    assert.equal(sold.summary.soldOn, "2026-11-14");
    assert.equal(sold.summary.active, false);
    assert.match(yaml, /^sold: true$/m);
    assert.match(yaml, /^active: false$/m);
    assert.match(yaml, /^  - "\*\.jpg"$/m);

    const listed = await listKleinanzeigenAds({ adRoots: [tmp] });
    assert.equal(listed.ads[0].createdOn, "2026-11-08T10:00:00");
    assert.equal(listed.ads[0].sold, true);

    await assert.rejects(
      setKleinanzeigenAdFields({ confirm: true, adDirectories: [adDir] }, { adRoots: [tmp] }),
      /set at least one of title, description, price, priceType, sold, publishedAdId/,
    );

    // A hand-submitted ad without ID/dates must not count as due afterwards.
    const manualDir = path.join(tmp, "manual");
    await fs.mkdir(manualDir, { recursive: true });
    await fs.writeFile(
      path.join(manualDir, "ad.yaml"),
      ["active: true", "title: Von Hand veröffentlicht", "price: 10", ""].join("\n"),
      "utf8",
    );
    const recorded = await setKleinanzeigenAdFields(
      { confirm: true, adDirectories: [manualDir], publishedAdId: "3123456790" },
      { adRoots: [tmp] },
      { now: new Date("2026-11-08T20:15:30.123Z") },
    );
    assert.equal(recorded.summary.id, "3123456790");
    assert.equal(recorded.summary.createdOn, "2026-11-08T20:15:30+00:00");
    assert.equal(recorded.summary.updatedOn, "2026-11-08T20:15:30+00:00");
    assert.equal(recorded.summary.active, true);
    await assert.rejects(
      setKleinanzeigenAdFields(
        { confirm: true, adDirectories: [manualDir], publishedAdId: "abc" },
        { adRoots: [tmp] },
      ),
      /numeric Kleinanzeigen ad ID/,
    );
    await assert.rejects(
      setKleinanzeigenAdFields(
        { confirm: true, adDirectories: [adDir], price: 9.5 },
        { adRoots: [tmp] },
      ),
      /whole number/,
    );
  });
});

describe("browser read tools", () => {
  async function browserReadConfig(result, { code = 0, stderr = "" } = {}) {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-read-"));
    const configPath = path.join(tmp, "config.yaml");
    await fs.writeFile(configPath, "ad_files: []\n", "utf8");
    const calls = [];
    return {
      calls,
      config: {
        configPath,
        commandRunner: async (argv) => {
          calls.push(argv);
          return {
            stdout: result === null ? "" : `progress line\nKLEINCLAW_RESULT ${JSON.stringify(result)}\n`,
            stderr,
            code,
            signal: null,
            termination: "exit",
          };
        },
      },
    };
  }

  it("runs market-search with validated options and returns the structured result", async () => {
    const listings = [
      { id: "1", title: "Schreibtischlampe Metall", price: 25, commercial: false },
      { id: "2", title: "Lampe vom Händler", price: 40, commercial: true },
    ];
    const { calls, config } = await browserReadConfig({ query: "schreibtischlampe", listings, stats: { median: 32.5 } });

    const result = await searchKleinanzeigenMarket(
      { query: " schreibtischlampe ", categoryId: 80, maxPrice: 100, pages: 2, includeCommercial: false },
      config,
    );

    assert.equal(result.ok, true);
    assert.equal(result.operation, "market_search");
    assert.equal(result.stats.median, 32.5);
    assert.deepEqual(result.listings.map((listing) => listing.id), ["1"]);
    const args = calls[0].slice(2);
    assert.ok(args.includes("--allow-live-browser"));
    assert.deepEqual(args.slice(args.indexOf("market-search")), [
      "market-search",
      "--query=schreibtischlampe",
      "--category-id=80",
      "--max-price=100",
      "--pages=2",
    ]);

    await assert.rejects(() => searchKleinanzeigenMarket({ query: "x" }, config), /2 to 100 characters/);
    await assert.rejects(
      () => searchKleinanzeigenMarket({ query: "lampe", minPrice: 50, maxPrice: 10 }, config),
      /minPrice must not be greater/,
    );
    await assert.rejects(() => searchKleinanzeigenMarket({ query: "lampe", pages: 4 }, config), /pages must be/);
  });

  it("reads messages and reports a missing login as a user action", async () => {
    const list = await browserReadConfig({ status: "ok", mode: "list", conversations: [{ id: "a:b:c", adId: "123" }] });
    const ok = await readKleinanzeigenMessages({ limit: 5 }, list.config);
    assert.equal(ok.ok, true);
    assert.equal(ok.conversations[0].adId, "123");
    assert.deepEqual(list.calls[0].slice(-2), ["messages", "--limit=5"]);

    const one = await browserReadConfig({ status: "ok", mode: "conversation", messages: [] });
    await readKleinanzeigenMessages({ conversationId: "5p123:456dfzm:7ptv8t9bk", includeBuyerConversations: true }, one.config);
    assert.deepEqual(one.calls[0].slice(-3), ["messages", "--conversation=5p123:456dfzm:7ptv8t9bk", "--include-buyer"]);
    await assert.rejects(
      () => readKleinanzeigenMessages({ conversationId: "../etc" }, one.config),
      /conversationId must contain only/,
    );

    const loggedOut = await browserReadConfig({ status: "not_logged_in" });
    const needsLogin = await readKleinanzeigenMessages({}, loggedOut.config);
    assert.equal(needsLogin.ok, false);
    assert.equal(needsLogin.needsUserAction, true);
    assert.match(needsLogin.userActionHint, /log in/);

    const failed = await browserReadConfig(
      null,
      { code: 1, stderr: "messages failed: HTTP 401 for http://h:9223/json/version?token=[redacted]" },
    );
    const error = await readKleinanzeigenMessages({}, failed.config);
    assert.equal(error.ok, false);
    assert.equal(error.exitCode, 1);
  });
});

describe("negotiation and replies", () => {
  async function workspaceWithAd({ price = "100", priceType = "NEGOTIABLE" } = {}) {
    const tmp = await fs.mkdtemp(path.join(TMP_ROOT, "kleinclaw-reply-"));
    const configPath = path.join(tmp, "config.yaml");
    await fs.writeFile(configPath, "ad_files:\n  - ads/**/ad.yaml\n", "utf8");
    const adDir = path.join(tmp, "ads", "schreibtischlampe");
    await fs.mkdir(adDir, { recursive: true });
    await fs.writeFile(
      path.join(adDir, "ad.yaml"),
      [
        "active: true",
        "id: 3210987654",
        "title: Schreibtischlampe Metall",
        `price: ${price}`,
        `price_type: ${priceType}`,
        "created_on: '2026-11-01T10:00:00+00:00'",
        "",
      ].join("\n"),
      "utf8",
    );
    const calls = [];
    let nextResult = { status: "sent", conversationId: "c1:2:3", adId: "3210987654", markedRead: true };
    const config = {
      configPath,
      adRoots: [path.join(tmp, "ads")],
      commandRunner: async (argv) => {
        calls.push(argv);
        return {
          stdout: `KLEINCLAW_RESULT ${JSON.stringify(nextResult)}\n`,
          stderr: "",
          code: 0,
          signal: null,
          termination: "exit",
        };
      },
    };
    return {
      adDir,
      calls,
      config,
      setResult(result) {
        nextResult = result;
      },
    };
  }

  const reply = (overrides = {}) => ({
    confirm: true,
    conversationId: "c1:2:3",
    adId: "3210987654",
    afterMessageId: "m2",
    text: "Hallo Erika, für 90 € gehört sie Ihnen.",
    ...overrides,
  });

  it("stores negotiation limits next to the ad without touching the ad file", async () => {
    const { adDir, config } = await workspaceWithAd();
    const before = await fs.readFile(path.join(adDir, "ad.yaml"), "utf8");

    const result = await setKleinanzeigenAdFields(
      { confirm: true, adDirectories: [adDir], minPrice: 80, negotiationNotes: "nur Abholung" },
      config,
    );

    assert.equal(result.ok, true);
    assert.deepEqual(result.negotiation, { minPrice: 80, notes: "nur Abholung" });
    assert.equal(await fs.readFile(path.join(adDir, "ad.yaml"), "utf8"), before);
    assert.deepEqual(
      JSON.parse(await fs.readFile(path.join(adDir, ".negotiation.json"), "utf8")),
      { minPrice: 80, notes: "nur Abholung" },
    );
    const listed = await listKleinanzeigenAds(config);
    assert.deepEqual(listed.ads[0].negotiation, { minPrice: 80, notes: "nur Abholung" });

    await assert.rejects(
      () => setKleinanzeigenAdFields({ confirm: true, adDirectories: [adDir], minPrice: 150 }, config),
      /must not be higher than the ad's price/,
    );
    await setKleinanzeigenAdFields(
      { confirm: true, adDirectories: [adDir], clearMinPrice: true, negotiationNotes: "" },
      config,
    );
    await assert.rejects(fs.access(path.join(adDir, ".negotiation.json")));
  });

  it("marks conversations about local ads and assesses offers", async () => {
    const { adDir, config, setResult } = await workspaceWithAd();
    await setKleinanzeigenAdFields({ confirm: true, adDirectories: [adDir], minPrice: 80 }, config);

    setResult({
      status: "ok",
      mode: "list",
      conversations: [
        { id: "c1:2:3", adId: "3210987654", role: "seller" },
        { id: "c9:9:9", adId: "5555555555", role: "seller" },
      ],
    });
    const list = await readKleinanzeigenMessages({}, config);
    assert.deepEqual(list.conversations.map((entry) => entry.managed), [true, false]);
    assert.equal(list.managedCount, 1);

    setResult({
      status: "ok",
      mode: "conversation",
      conversation: { id: "c1:2:3", adId: "3210987654", role: "seller" },
      messages: [],
      latestOffer: { offeredPrice: 70, kind: "BUYER_OFFER_MADE_SELLER_MESSAGE" },
    });
    const one = await readKleinanzeigenMessages({ conversationId: "c1:2:3" }, config);
    assert.equal(one.localAd.title, "Schreibtischlampe Metall");
    assert.equal(one.localAd.minPrice, 80);
    assert.deepEqual(one.offerAssessment, {
      offeredPrice: 70,
      askingPrice: 100,
      minPrice: 80,
      floorUsed: 80,
      floorSource: "minPrice",
      ratioToAsking: 0.7,
      atOrAboveFloor: false,
      gapToFloor: 10,
    });
  });

  it("sends replies only about local ads and with the price floor applied", async () => {
    const { adDir, calls, config, setResult } = await workspaceWithAd();

    const sent = await sendKleinanzeigenMessage(reply(), config);
    assert.equal(sent.ok, true);
    assert.equal(sent.minPriceApplied, 100);
    assert.equal(sent.minPriceSource, "asking price");
    const args = calls.at(-1).slice(2);
    assert.deepEqual(args.slice(args.indexOf("send-message")), [
      "send-message",
      "--conversation=c1:2:3",
      "--text=Hallo Erika, für 90 € gehört sie Ihnen.",
      "--after=m2",
      "--ad-id=3210987654",
      "--min-price=100",
      "--mark-read",
    ]);

    await setKleinanzeigenAdFields({ confirm: true, adDirectories: [adDir], minPrice: 80 }, config);
    await sendKleinanzeigenMessage(reply({ markRead: false }), config);
    assert.ok(calls.at(-1).includes("--min-price=80"));
    assert.ok(!calls.at(-1).includes("--mark-read"));

    setResult({ status: "refused", reason: "conversation_moved_on", message: "newer messages" });
    const refused = await sendKleinanzeigenMessage(reply(), config);
    assert.equal(refused.ok, false);
    assert.match(refused.nextActions[0], /read the conversation again/);

    const callsBefore = calls.length;
    await assert.rejects(
      () => sendKleinanzeigenMessage(reply({ adId: "5555555555" }), config),
      /not one of the local ads/,
    );
    await assert.rejects(
      () => sendKleinanzeigenMessage(reply({ text: "Ruf an: 0151 23456789" }), config),
      /reply not sent: .*phone number/,
    );
    await assert.rejects(
      () => sendKleinanzeigenMessage(reply({ confirm: false }), config),
      /confirm must be true/,
    );
    assert.equal(calls.length, callsBefore, "refused replies never reach the browser");
  });

  it("inserts only the configured bank details for {bankverbindung}", async () => {
    const { calls, config: base } = await workspaceWithAd();
    const config = {
      ...base,
      paymentDetails: { accountHolder: "Max Muster", iban: "de89370400440532013000", bic: "COBADEFFXXX" },
    };
    const block = "Kontoinhaber: Max Muster\nIBAN: DE89 3704 0044 0532 0130 00\nBIC: COBADEFFXXX";

    const sent = await sendKleinanzeigenMessage(
      reply({ text: "Gerne per Überweisung an:\n{bankverbindung}\nDanke!", includePaymentDetails: true }),
      config,
    );
    assert.equal(sent.paymentDetailsIncluded, true);
    let args = calls.at(-1);
    assert.ok(args.includes(`--text=Gerne per Überweisung an:\n${block}\nDanke!`));
    assert.ok(args.includes(`--allow-text=${block}`));

    await sendKleinanzeigenMessage(reply({ text: "Gerne per Überweisung.", includePaymentDetails: true }), config);
    args = calls.at(-1);
    assert.ok(args.includes(`--text=Gerne per Überweisung.\n\n${block}`), "appended without placeholder");

    await sendKleinanzeigenMessage(reply(), config);
    assert.ok(!calls.at(-1).some((arg) => arg.startsWith("--allow-text")));

    const callsBefore = calls.length;
    await assert.rejects(
      () => sendKleinanzeigenMessage(reply({ text: "An: {bankverbindung}" }), config),
      /includePaymentDetails: true/,
    );
    await assert.rejects(
      () => sendKleinanzeigenMessage(
        reply({ text: "IBAN DE89 3704 0044 0532 0130 00 {bankverbindung}", includePaymentDetails: true }),
        config,
      ),
      /reply not sent: .*IBAN|long number/,
    );
    await assert.rejects(
      () => sendKleinanzeigenMessage(reply({ text: "{bankverbindung}", includePaymentDetails: true }), base),
      /no bank details configured/,
    );
    await assert.rejects(
      () => sendKleinanzeigenMessage(
        reply({ text: "{bankverbindung}", includePaymentDetails: true }),
        { ...config, paymentDetails: { accountHolder: "Max Muster", iban: "DE89370400440532013001" } },
      ),
      /not a valid IBAN/,
    );
    assert.equal(calls.length, callsBefore, "refused replies never reach the browser");
  });
});
