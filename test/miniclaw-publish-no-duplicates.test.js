import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { runPublishAdsBatch } from "../miniclaw/dist/publish-orchestration.js";
import { attemptFailureLines } from "../miniclaw/dist/cli/messages.js";
import {
  CSRF_TOKEN_FROM_SCRIPTS_JS,
  deletePublishedAd,
} from "../miniclaw/dist/publish-side-effects/delete-hook.js";
import { TimeoutError } from "../miniclaw/dist/web-primitives.js";

function loadedAd(id) {
  return {
    ad: { id, price: 20, priceReductionCount: 0, title: "Newmar RM-20" },
    filePath: "/ads/newmar/ad.yaml",
    raw: { id, title: "Newmar RM-20" },
    relativePath: "newmar/ad.yaml",
  };
}

describe("miniclaw publish without duplicates", () => {
  it("never republishes when deleting the old ad fails after publishing", async () => {
    let publishes = 0;
    const result = await runPublishAdsBatch([loadedAd(3565283101)], {
      deleteAd: async () => {
        throw new TimeoutError("No HTML element found using CSS selector 'meta[name=_csrf]'");
      },
      deleteOldAds: "AFTER_PUBLISH",
      maxRetries: 3,
      publishAd: async () => {
        publishes += 1;
      },
      retryDelayMs: 0,
      sleep: async () => {},
    });

    assert.equal(publishes, 1);
    assert.equal(result.succeeded, 1);
    assert.equal(result.failed, 0);
    assert.deepEqual(result.events.map((event) => event.status), [
      "success",
      "old-ad-not-deleted",
    ]);
    assert.deepEqual(attemptFailureLines(result.events), [
      "Publish warning: Newmar RM-20: new ad is live, but old ad 3565283101 was not deleted: " +
        "TimeoutError: No HTML element found using CSS selector 'meta[name=_csrf]'",
    ]);
  });

  it("still retries when the publish step itself times out", async () => {
    let publishes = 0;
    const result = await runPublishAdsBatch([loadedAd(1)], {
      maxRetries: 3,
      publishAd: async () => {
        publishes += 1;
        if (publishes === 1) {
          throw new TimeoutError("form not ready");
        }
      },
      retryDelayMs: 0,
      sleep: async () => {},
    });

    assert.equal(publishes, 2);
    assert.equal(result.succeeded, 1);
    assert.deepEqual(result.events.map((event) => event.status), ["retry", "success"]);
  });

  it("reads the CSRF token from the page scripts before the old meta tag", async () => {
    const requests = [];
    const controller = {
      async webExecute(script) {
        assert.equal(script, CSRF_TOKEN_FROM_SCRIPTS_JS);
        return "token-from-web-context";
      },
      async webFind() {
        throw new Error("meta tag should not be needed");
      },
      async webOpen() {},
      async webRequest(url, method, codes, headers) {
        requests.push({ url, method, headers });
        return { statusCode: 200 };
      },
      async webSleep() {},
    };
    const ad = { id: 3604154073, title: "Newmar RM-20" };

    const deleted = await deletePublishedAd(controller, "https://www.kleinanzeigen.de", {
      ad,
      deleteOldAdsByTitle: false,
      publishedAds: [],
    });

    assert.equal(deleted, true);
    assert.deepEqual(requests, [{
      url: "https://www.kleinanzeigen.de/m-anzeigen-loeschen.json?ids=3604154073",
      method: "POST",
      headers: { "x-csrf-token": "token-from-web-context" },
    }]);
  });

  it("finds the token in a webContext script and skips empty values", () => {
    const scripts = [
      '{"userRatingsVisible":true,"csrfToken":"","userBadges":[]}',
      'window.x={"webContext":{"baseUrl":"https://www.kleinanzeigen.de","csrfToken":"abc-123"}}',
    ];
    const document = {
      querySelectorAll: () => scripts.map((textContent) => ({ textContent })),
    };
    const token = new Function("document", `return ${CSRF_TOKEN_FROM_SCRIPTS_JS};`)(document);
    assert.equal(token, "abc-123");
  });
});
