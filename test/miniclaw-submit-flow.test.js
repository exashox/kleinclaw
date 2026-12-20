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

  function twoStepController({ packageState }) {
    const clicked = [];
    const executed = [];
    let currentUrl = "https://www.kleinanzeigen.de/p-anzeige-aufgeben-schritt2.html";
    const controller = {
      clicked,
      executed,
      async webClick(type, value) {
        clicked.push(value);
        if (value.includes("veröffentlichen")) {
          currentUrl =
            "https://www.kleinanzeigen.de/" +
            "p-anzeige-aufgeben-bestaetigung.html?adId=3431209999";
        }
      },
      async webExecute(script) {
        if (script === "window.location.href") {
          return currentUrl;
        }
        if (script.includes("Basis")) {
          executed.push("select-basic");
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
          return {};
        }
        return null;
      },
      async webSleep() {},
    };
    return controller;
  }

  it("picks the free Basis package in the two-step flow", async () => {
    const controller = twoStepController({ packageState: "basic" });

    const adId = await submitAdForm(controller, { images: ["image.jpg"] }, {
      confirmationTimeout: 1,
      quickDomTimeout: 0,
    });

    assert.equal(adId, 3431209999);
    assert.deepEqual(controller.executed, ["select-basic"]);
    assert.equal(controller.clicked[0], "next-step");
    assert.match(controller.clicked[1], /veröffentlichen/);
  });

  it("never publishes when the Basis package is not safely selected", async () => {
    const controller = twoStepController({ packageState: "unchecked" });

    await assert.rejects(
      submitAdForm(controller, { images: ["image.jpg"] }, {
        confirmationTimeout: 1,
        quickDomTimeout: 0,
      }),
      { name: "PackageSelectionError" },
    );
    assert.deepEqual(controller.clicked, ["next-step"]);
  });
});
