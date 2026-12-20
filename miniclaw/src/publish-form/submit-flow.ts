/*
 * SPDX-FileCopyrightText: © Sebastian Thomschke and contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 * SPDX-ArtifactOfProjectHomePage: https://github.com/Second-Hand-Friends/kleinanzeigen-bot/
 */

import { By, Is, TimeoutError } from "../web-primitives.js";
import {
  CAPTCHA_IFRAME_SELECTOR,
  CONFIRMATION_URL_FRAGMENT,
  IMPRINT_GUIDANCE_SUBMIT_ID,
  NEXT_STEP_BUTTON_XPATH,
  NO_IMAGE_HINT_BUTTON_XPATH,
  PACKAGE_PAGE_XPATH,
  PACKAGE_PUBLISH_BUTTON_XPATH,
  PAYMENT_FORM_ID,
  BASIC_PACKAGE_LABEL_SELECTOR,
  type BasicPackageMode,
  selectBasicPackageJs,
  SUBMIT_BUTTON_XPATH,
  TRACKING_SCRIPT_TEXT_JS,
  VISIBILITY_UPSELL_SKIP_BUTTON_XPATH,
} from "./constants.js";
import {
  CaptchaEncountered,
  PublishSubmissionUncertainError,
} from "./errors.js";
import { clickElement } from "./element-helpers.js";
import {
  type CaptchaOptions,
  type PublishingFormController,
  type PublishingImagesAd,
  type SubmitAdOptions,
} from "./types.js";

export async function checkAndWaitForCaptcha(
  controller: Pick<PublishingFormController, "webProbe">,
  {
    autoRestart = false,
    captchaDetectionTimeout,
    isLoginPage = true,
    onManualCaptcha,
    restartDelaySeconds = null,
    scrollPageDown,
  }: CaptchaOptions = {},
): Promise<boolean> {
  const captchaElement = await controller.webProbe(
    By.CSS_SELECTOR,
    CAPTCHA_IFRAME_SELECTOR,
    { timeout: captchaDetectionTimeout },
  );
  if (captchaElement === null) {
    return false;
  }

  if (!isLoginPage && autoRestart) {
    throw new CaptchaEncountered(restartDelaySeconds);
  }

  if (!isLoginPage && scrollPageDown) {
    await scrollPageDown();
  }
  if (onManualCaptcha) {
    await onManualCaptcha();
  }
  return true;
}

export function parseConfirmationAdId(url: string): number | null {
  if (!url.includes(CONFIRMATION_URL_FRAGMENT)) {
    return null;
  }
  const parsed = new URL(url, "https://www.kleinanzeigen.de");
  const adId = parsed.searchParams.get("adId");
  if (!adId || !/^\d+$/.test(adId)) {
    return null;
  }
  const numericAdId = Number.parseInt(adId, 10);
  return Number.isFinite(numericAdId) ? numericAdId : null;
}

export async function recoverAdIdFromRedirect(
  controller: Pick<PublishingFormController, "webExecute">,
): Promise<number | null> {
  let referrer = "";
  try {
    referrer = String(await controller.webExecute("document.referrer") ?? "");
  } catch (error) {
    if (!(error instanceof TimeoutError)) {
      throw error;
    }
  }

  const referrerAdId = parseConfirmationAdId(referrer);
  if (referrerAdId !== null) {
    return referrerAdId;
  }

  try {
    const scriptContent = String(
      await controller.webExecute(TRACKING_SCRIPT_TEXT_JS) ?? "",
    );
    const match = /p-anzeige-aufgeben-bestaetigung\.html\?adId=(\d+)/
      .exec(scriptContent);
    return match ? Number.parseInt(match[1]!, 10) : null;
  } catch (error) {
    if (error instanceof TimeoutError) {
      return null;
    }
    throw error;
  }
}

async function waitForCondition(
  controller: Pick<PublishingFormController, "webSleep">,
  condition: () => Promise<boolean>,
  timeout = 30,
): Promise<void> {
  const deadline = Date.now() + timeout * 1000;
  do {
    if (await condition()) {
      return;
    }
    await controller.webSleep(500, 800);
  } while (Date.now() < deadline);
  throw new TimeoutError("Condition not met");
}

async function waitForConfirmationUrl(
  controller: Pick<PublishingFormController, "webExecute" | "webSleep">,
  {
    confirmationTimeout = 30,
    waitForConfirmation,
  }: Pick<SubmitAdOptions, "confirmationTimeout" | "waitForConfirmation"> = {},
): Promise<number> {
  const checkConfirmationUrl = async () => {
    const url = String(await controller.webExecute("window.location.href"));
    return url.includes(CONFIRMATION_URL_FRAGMENT);
  };

  if (waitForConfirmation) {
    await waitForConfirmation(checkConfirmationUrl, {
      timeout: confirmationTimeout,
    });
  } else {
    await waitForCondition(controller, checkConfirmationUrl, confirmationTimeout);
  }

  const currentUrl = String(await controller.webExecute("window.location.href"));
  const adId = parseConfirmationAdId(currentUrl);
  if (adId === null) {
    throw new TimeoutError("Confirmation URL did not contain an ad ID");
  }
  return adId;
}

async function handlePostSubmitPrompts(
  controller: Pick<PublishingFormController, "webProbe">,
  ad: Pick<PublishingImagesAd, "images">,
  {
    onPaymentForm,
    quickDomTimeout,
  }: Pick<SubmitAdOptions, "onPaymentForm" | "quickDomTimeout"> = {},
): Promise<void> {
  const imprintButton = await controller.webProbe(
    By.ID,
    IMPRINT_GUIDANCE_SUBMIT_ID,
    { timeout: quickDomTimeout },
  );
  if (imprintButton !== null) {
    await clickElement(imprintButton, "Unable to submit imprint guidance");
  }

  if (ad.images.length === 0) {
    const imageHintButton = await controller.webProbe(
      By.XPATH,
      NO_IMAGE_HINT_BUTTON_XPATH,
      { timeout: quickDomTimeout },
    );
    if (imageHintButton !== null) {
      await clickElement(
        imageHintButton,
        "Unable to confirm publish without image",
      );
    }
  }

  const visibilityUpsellSkipButton = await controller.webProbe(
    By.XPATH,
    VISIBILITY_UPSELL_SKIP_BUTTON_XPATH,
    { timeout: quickDomTimeout },
  );
  if (visibilityUpsellSkipButton !== null) {
    await clickElement(
      visibilityUpsellSkipButton,
      "Unable to continue without paid visibility upsell",
    );
  }

  const paymentForm = await controller.webProbe(
    By.ID,
    PAYMENT_FORM_ID,
    { timeout: quickDomTimeout },
  );
  if (paymentForm !== null && onPaymentForm) {
    await onPaymentForm();
  }
}

export class PackageSelectionError extends Error {
  constructor(state: string) {
    super(`Free Basis package could not be selected safely (${state})`);
    this.name = "PackageSelectionError";
  }
}

// Two-step flow: "Naechster Schritt" leads to a package page. Only the free
// Basis package is ever chosen; anything else aborts before publishing.
async function clickSubmitButton(
  controller: Pick<
    PublishingFormController,
    "webClick" | "webExecute" | "webProbe" | "webSleep"
  >,
  {
    packageSelectionTimeout = 30,
    publishButtonTimeout = 4,
    quickDomTimeout,
  }: Pick<
    SubmitAdOptions,
    "packageSelectionTimeout" | "publishButtonTimeout" | "quickDomTimeout"
  > = {},
): Promise<void> {
  const nextStepButton = await controller.webProbe(
    By.XPATH,
    NEXT_STEP_BUTTON_XPATH,
    { timeout: quickDomTimeout },
  );
  if (nextStepButton === null) {
    await controller.webClick(By.XPATH, SUBMIT_BUTTON_XPATH);
    return;
  }

  await clickElement(nextStepButton, "Unable to continue to package selection");
  const packagePage = await controller.webProbe(
    By.XPATH,
    PACKAGE_PAGE_XPATH,
    { timeout: packageSelectionTimeout },
  );
  if (packagePage === null) {
    // "Naechster Schritt" never publishes, so nothing went out yet.
    throw new PackageSelectionError("package page not shown");
  }

  // The publish button only appears once the page has registered Basis, and
  // pages differ in what they react to. Try JS first, then real mouse clicks.
  const runSelection = async (mode: BasicPackageMode): Promise<string> => {
    const state = String(await controller.webExecute(selectBasicPackageJs(mode)) ?? "");
    if (state === "missing" || state === "paid") {
      throw new PackageSelectionError(state);
    }
    return state;
  };
  const trustedClick = async (by: By, value: string): Promise<void> => {
    const element = await controller.webProbe(by, value, { timeout: quickDomTimeout });
    if (element?.mouseClick) {
      await element.mouseClick();
    }
  };
  // Verified live: a real mouse click on the Basis label after "prepare"
  // turns "Weiter" into "Anzeige aufgeben". Script clicks are fallbacks.
  const steps: Array<() => Promise<void>> = [
    async () => {
      await runSelection("prepare");
      await trustedClick(By.CSS_SELECTOR, BASIC_PACKAGE_LABEL_SELECTOR);
    },
    async () => {
      await runSelection("prepare");
      await runSelection("label-click");
    },
    async () => { await runSelection("card"); },
  ];

  for (const step of steps) {
    await step();
    const publishButton = await controller.webProbe(
      By.XPATH,
      PACKAGE_PUBLISH_BUTTON_XPATH,
      { timeout: publishButtonTimeout },
    );
    if (publishButton === null) {
      continue;
    }
    // Re-check right before the click: Basis selected, nothing paid.
    if (await runSelection("check") !== "basic") {
      continue;
    }
    await controller.webSleep(300, 600);
    await clickElement(publishButton, "Unable to click publish button");
    return;
  }

  const layout = String(await controller.webExecute(selectBasicPackageJs("describe")) ?? "");
  throw new PackageSelectionError(`publish button did not appear; page: ${layout}`);
}

export async function submitAdForm(
  controller: Pick<
    PublishingFormController,
    "webClick" | "webExecute" | "webProbe" | "webSleep"
  >,
  ad: Pick<PublishingImagesAd, "images">,
  options: SubmitAdOptions = {},
): Promise<number> {
  await clickSubmitButton(controller, options);

  try {
    await handlePostSubmitPrompts(controller, ad, options);
    return await waitForConfirmationUrl(controller, options);
  } catch (error) {
    if (!(error instanceof TimeoutError)) {
      throw error;
    }
    let adId: number | null = null;
    try {
      adId = options.recoverAdId
        ? await options.recoverAdId()
        : await recoverAdIdFromRedirect(controller);
    } catch {
      adId = null;
    }
    if (adId === null) {
      throw new PublishSubmissionUncertainError();
    }
    return adId;
  }
}

export async function checkPublishingResult(
  controller: Pick<PublishingFormController, "webCheck">,
): Promise<boolean> {
  const isDisplayed = async (id: string): Promise<boolean> => {
    try {
      return await controller.webCheck(By.ID, id, Is.DISPLAYED);
    } catch (error) {
      if (error instanceof TimeoutError) {
        return false;
      }
      throw error;
    }
  };

  return await isDisplayed("checking-done") ||
    await isDisplayed("not-completed");
}
