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
    buttonAfter = 1,
    packagePage = true,
  } = {}) {
    const clicked = [];
    const executed = [];
    let currentUrl = "https://www.kleinanzeigen.de/p-anzeige-aufgeben-schritt2.html";
    const controller = {
      clicked,
      executed,
      async webClick(type, value) {
        clicked.push(value);
      },
      async webExecute(script) {
        if (script === "window.location.href") {
          return currentUrl;
        }
        if (script.includes("Basis")) {
          executed.push(script.match(/const variant = (\d+)/)[1]);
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
        if (value.includes("Basis Paket")) {
          return packagePage ? {} : null;
        }
        if (value.includes("Anzeige aufgeben") && executed.length >= buttonAfter) {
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
    assert.deepEqual(controller.executed, ["0"]);
    assert.deepEqual(controller.clicked, ["next-step", "publish"]);
  });

  it("clicks Basis label and card until the publish button shows up", async () => {
    const controller = twoStepController({ buttonAfter: 3 });

    assert.equal(await submit(controller), 3431209999);
    assert.deepEqual(controller.executed, ["0", "1", "2"]);
    assert.deepEqual(controller.clicked, ["next-step", "publish"]);
  });

  it("never publishes when the Basis package is not safely selected", async () => {
    const controller = twoStepController({ packageState: "unchecked" });

    await assert.rejects(submit(controller), { name: "PackageSelectionError" });
    assert.deepEqual(controller.clicked, ["next-step"]);
  });

  it("never publishes when the publish button stays hidden", async () => {
    const controller = twoStepController({ buttonAfter: 99 });

    await assert.rejects(submit(controller), /publish button did not appear/);
    assert.deepEqual(controller.clicked, ["next-step"]);
  });

  it("fails clearly when no package page follows the next step", async () => {
    const controller = twoStepController({ packagePage: false });

    await assert.rejects(submit(controller), /package page not shown/);
    assert.deepEqual(controller.executed, []);
  });
});
