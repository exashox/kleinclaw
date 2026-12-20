import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { submitAdForm } from "../miniclaw/dist/publish-form.js";
import { By } from "../miniclaw/dist/web-primitives.js";

describe("miniclaw submit flow", () => {
  it("declines the paid visibility upsell before waiting for confirmation", async () => {
    const clicked = [];
    let currentUrl = "https://www.kleinanzeigen.de/p-anzeige-aufgeben-schritt2.html";
    let upsellProbeCount = 0;
    const controller = {
      async webClick(type, value) {
        clicked.push({ type, value });
      },
      async webExecute(script) {
        if (script === "window.location.href") {
          return currentUrl;
        }
        if (script === "document.referrer") {
          return "";
        }
        return "";
      },
      async webProbe(type, value) {
        if (
          type === By.XPATH &&
          value === '//button[contains(., "Ohne Hochschieben weiter")]'
        ) {
          upsellProbeCount += 1;
          return {
            async click() {
              clicked.push({ type, value: "skip-paid-visibility" });
              currentUrl =
                "https://www.kleinanzeigen.de/" +
                "p-anzeige-aufgeben-bestaetigung.html?adId=3431202334";
            },
          };
        }
        return null;
      },
      async webSleep() {},
    };

    const adId = await submitAdForm(controller, { images: ["image.jpg"] }, {
      confirmationTimeout: 1,
      quickDomTimeout: 0,
    });

    assert.equal(adId, 3431202334);
    assert.equal(upsellProbeCount, 1);
    assert.equal(
      clicked.some((event) => event.value === "skip-paid-visibility"),
      true,
    );
  });

  function twoStepController({
    packageState = "basic",
    buttonWhen = (state) => state.selections.length >= 1,
    packagePage = true,
  } = {}) {
    const clicked = [];
    const selections = [];
    const state = { selections, mouseClicks: [] };
    let currentUrl = "https://www.kleinanzeigen.de/p-anzeige-aufgeben-schritt2.html";
    const controller = {
      clicked,
      selections,
      state,
      async webClick(type, value) {
        clicked.push(value);
      },
      async webExecute(script) {
        if (script === "window.location.href") {
          return currentUrl;
        }
        const mode = script.match(/const mode = "([a-z-]+)"/)?.[1];
        if (mode === "describe") {
          return JSON.stringify({ radios: [], buttons: ["Abbrechen", "Weiter"] });
        }
        if (mode) {
          selections.push(mode);
          return packageState;
        }
        return "";
      },
      async webProbe(type, value) {
        if (value.includes("Nächster Schritt")) {
          return {
            async click() {
              clicked.push("next-step");
            },
          };
        }
        if (value.includes("Wähle nun dein Paket")) {
          return packagePage ? {} : null;
        }
        if (value.includes("data-kleinclaw-basic") || value.includes("normalize-space(text())='Basis Paket'")) {
          return {
            async mouseClick() {
              state.mouseClicks.push(value);
            },
          };
        }
        if (value.includes("Anzeige aufgeben") && buttonWhen(state)) {
          return {
            async click() {
              clicked.push("publish");
              currentUrl =
                "https://www.kleinanzeigen.de/" +
                "p-anzeige-aufgeben-bestaetigung.html?adId=3431209999";
            },
          };
        }
        return null;
      },
      async webSleep() {},
    };
    return controller;
  }

  const submit = (controller) =>
    submitAdForm(controller, { images: ["image.jpg"] }, {
      confirmationTimeout: 1,
      packageSelectionTimeout: 0,
      publishButtonTimeout: 0,
      quickDomTimeout: 0,
    });

  it("picks the free Basis package in the two-step flow", async () => {
    const controller = twoStepController();

    assert.equal(await submit(controller), 3431209999);
    assert.deepEqual(controller.selections, ["reset-click", "check"]);
    assert.deepEqual(controller.clicked, ["next-step", "publish"]);
  });

  it("falls back to a real mouse click when JS clicks are ignored", async () => {
    const controller = twoStepController({
      buttonWhen: (state) => state.mouseClicks.length > 0,
    });

    assert.equal(await submit(controller), 3431209999);
    assert.equal(controller.state.mouseClicks.length, 1);
    assert.match(controller.state.mouseClicks[0], /data-kleinclaw-basic/);
    assert.deepEqual(controller.clicked, ["next-step", "publish"]);
  });

  it("never publishes when a paid package is selected", async () => {
    const controller = twoStepController({ packageState: "paid" });

    await assert.rejects(submit(controller), /\(paid\)/);
    assert.deepEqual(controller.clicked, ["next-step"]);
  });

  it("never publishes when Basis does not stay selected", async () => {
    const controller = twoStepController({ packageState: "unchecked" });

    await assert.rejects(submit(controller), /publish button did not appear/);
    assert.deepEqual(controller.clicked, ["next-step"]);
  });

  it("describes the package page when the publish button stays hidden", async () => {
    const controller = twoStepController({ buttonWhen: () => false });

    await assert.rejects(submit(controller), /publish button did not appear; page: .*Weiter/);
    assert.deepEqual(controller.clicked, ["next-step"]);
    assert.equal(controller.state.mouseClicks.length, 2);
  });

  it("fails clearly when no package page follows the next step", async () => {
    const controller = twoStepController({ packagePage: false });

    await assert.rejects(submit(controller), /package page not shown/);
    assert.deepEqual(controller.selections, []);
  });
});
