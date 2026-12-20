/*
 * SPDX-FileCopyrightText: © Sebastian Thomschke and contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 * SPDX-ArtifactOfProjectHomePage: https://github.com/Second-Hand-Friends/kleinanzeigen-bot/
 */

import { type Ad } from "../model/ad-model.js";
import { type DeleteAdHook } from "../publish-orchestration.js";
import { By, type WebElement, type WebResponse } from "../web-primitives.js";
import { csrfTokenFromElement } from "./browser-elements.js";

interface DeletePublishedAdController {
  webExecute?(jscode: string): Promise<unknown>;
  webFind(type: By, value: string): Promise<WebElement>;
  webOpen(url: string): Promise<void>;
  webRequest(
    url: string,
    method?: string,
    validResponseCodes?: number | Iterable<number>,
    headers?: Record<string, string> | null,
  ): Promise<WebResponse>;
  webSleep(minMs?: number, maxMs?: number): Promise<void>;
}

function publishedAdId(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function deletionTargetIds(
  ad: Pick<Ad, "id" | "title">,
  publishedAds: readonly Record<string, unknown>[],
  deleteOldAdsByTitle: boolean,
): number[] {
  const ids = new Set<number>();
  if (deleteOldAdsByTitle) {
    for (const publishedAd of publishedAds) {
      const id = publishedAdId(publishedAd.id);
      if (id === null) {
        continue;
      }
      if (ad.id === id || publishedAd.title === ad.title) {
        ids.add(id);
      }
    }
  } else if (ad.id !== null) {
    ids.add(ad.id);
  }
  return [...ids].sort((left, right) => left - right);
}

// Since late 2026 the token sits in the page scripts ("webContext.csrfToken");
// older pages had <meta name="_csrf">. Empty values are skipped.
export const CSRF_TOKEN_FROM_SCRIPTS_JS = `(() => {
  for (const script of document.querySelectorAll("script")) {
    const match = /"csrfToken"\\s*:\\s*"([^"]+)"/.exec(script.textContent || "");
    if (match) return match[1];
  }
  return "";
})()`;

async function csrfTokenFromPage(controller: DeletePublishedAdController): Promise<string> {
  if (controller.webExecute) {
    const token = String(await controller.webExecute(CSRF_TOKEN_FROM_SCRIPTS_JS) ?? "");
    if (token) {
      return token;
    }
  }
  const csrfElement = await controller.webFind(
    By.CSS_SELECTOR,
    "meta[name=_csrf]",
  );
  return await csrfTokenFromElement(csrfElement);
}

export async function deletePublishedAd(
  controller: DeletePublishedAdController,
  rootUrl: string,
  {
    ad,
    deleteOldAdsByTitle,
    publishedAds,
  }: Parameters<DeleteAdHook>[0],
): Promise<boolean> {
  const targetIds = deletionTargetIds(
    ad,
    publishedAds as readonly Record<string, unknown>[],
    deleteOldAdsByTitle,
  );
  if (targetIds.length === 0) {
    return false;
  }

  await controller.webOpen(`${rootUrl}/m-meine-anzeigen.html`);
  const csrfToken = await csrfTokenFromPage(controller);

  let deleted = false;
  for (const targetId of targetIds) {
    const response = await controller.webRequest(
      `${rootUrl}/m-anzeigen-loeschen.json?ids=${targetId}`,
      "POST",
      [200, 404],
      { "x-csrf-token": csrfToken },
    );
    if (response.statusCode === 200) {
      deleted = true;
    }
  }

  ad.id = null;
  await controller.webSleep();
  return deleted;
}
