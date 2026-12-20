/*
 * SPDX-FileCopyrightText: © Sebastian Thomschke and contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 * SPDX-ArtifactOfProjectHomePage: https://github.com/Second-Hand-Friends/kleinanzeigen-bot/
 */

export const WANTED_SHIPPING_LABELS = {
  SHIPPING: "Versand möglich",
  PICKUP: "Nur Abholung",
} as const;

export const CONDITION_TRIGGER_XPATH =
  "//label[contains(@for, '.condition')]/following::button" +
  "[@aria-haspopup='dialog' or @aria-haspopup='true'][1]";
export const CATEGORY_CHANGE_CONTROL_XPATH =
  "//a[contains(., 'Kategorie')] | //button[contains(., 'Kategorie')]";
export const CATEGORY_NEXT_BUTTON_XPATH = "//button[contains(., 'Weiter')]";
export const CATEGORY_PICKER_RADIO_SELECTOR =
  "#ad-category-picker input[type='radio'][name='category-suggestions']";
export const CITY_LISTBOX_ID_FALLBACK = "ad-city-menu";
export const CITY_SELECTED_OPTION_ID = "ad-city-selected-option";
export const SHIPPING_OTHER_METHODS_BUTTON_XPATH =
  '//button[contains(., "Andere Versandmethoden")]';
export const SHIPPING_BACK_BUTTON_XPATH = '//button[contains(., "Zurück")]';
export const SHIPPING_DONE_BUTTON_XPATH = '//button[contains(., "Fertig")]';
export const SHIPPING_DIALOG_XPATH = '//*[self::dialog or @role="dialog"]';
export const SHIPPING_DIALOG_DONE_BUTTON_XPATH =
  `${SHIPPING_DIALOG_XPATH}//button[contains(., "Fertig")]`;
export const SHIPPING_DIALOG_NEXT_BUTTON_XPATH =
  `${SHIPPING_DIALOG_XPATH}//button[contains(., "Weiter")]`;
export const IMAGE_FILE_INPUT_SELECTOR = "input[type=file]";
export const IMAGE_MARKER_SELECTOR = "input[name^='adImages'][name$='.url']";
export const IMAGE_REMOVE_BUTTON_SELECTOR = "button[aria-label='Bild entfernen']";
export const CAPTCHA_IFRAME_SELECTOR =
  "iframe[name^='a-'][src^='https://www.google.com/recaptcha/api2/anchor?'], " +
  "#ulp-auth0-v2-captcha, .ulp-captcha, input[name='captcha']";
export const SUBMIT_BUTTON_XPATH =
  "//button[contains(., 'Anzeige aufgeben') or " +
  "contains(., 'Änderungen speichern') or contains(., 'Anzeige speichern')]";
// New two-step flow: the form ends with "Naechster Schritt", then a package page.
export const NEXT_STEP_BUTTON_XPATH =
  "//button[contains(., 'Nächster Schritt')]";
export const PACKAGE_PAGE_XPATH =
  "//*[contains(text(), 'Basis Paket') or contains(text(), 'Wähle nun dein Paket')]";
// Before a package is chosen this button reads "Weiter"; it only turns into
// "Anzeige aufgeben" once Basis is selected. Never click "Weiter" here.
export const PACKAGE_PUBLISH_BUTTON_XPATH =
  "//*[self::button or @role='button']" +
  "[contains(normalize-space(.), 'Anzeige aufgeben')]";
// Trusted-click targets: the radio marked by the "mark" step and the Basis title.
export const BASIC_PACKAGE_MARKED_SELECTOR = "[data-kleinclaw-basic='1']";
export const BASIC_PACKAGE_TITLE_XPATH = "//*[normalize-space(text())='Basis Paket']";
export type BasicPackageMode = "check" | "reset-click" | "mark" | "card" | "describe";
// Selects the free "Basis" package and reports what is checked afterwards:
// "basic" (Basis checked, no paid package), "unchecked", "paid" or "missing".
// "describe" returns a structural summary of the package page for diagnostics;
// the page holds no personal data.
export const selectBasicPackageJs = (mode: BasicPackageMode): string => `(() => {
  const mode = ${JSON.stringify(mode)};
  const radios = [...document.querySelectorAll("input[type='radio'], [role='radio']")];
  const labelOf = (radio) => {
    const parts = [];
    if (radio.labels) for (const label of radio.labels) parts.push(label.textContent || "");
    const wrap = radio.closest("label");
    if (wrap) parts.push(wrap.textContent || "");
    parts.push(radio.getAttribute("aria-label") || "", radio.value || "");
    let node = radio.parentElement;
    for (let i = 0; i < 3 && node; i += 1, node = node.parentElement) {
      if (/Paket/.test(node.textContent || "")) { parts.push(node.textContent || ""); break; }
    }
    return parts.join(" ");
  };
  const isChecked = (radio) =>
    radio.checked === true || radio.getAttribute("aria-checked") === "true";
  const short = (text) => String(text || "").replace(/\\s+/g, " ").trim().slice(0, 40);
  if (mode === "describe") {
    const radioInfo = radios.slice(0, 12).map((radio) => ({
      tag: radio.tagName.toLowerCase(),
      name: radio.getAttribute("name"),
      value: short(radio.getAttribute("value")),
      checked: isChecked(radio),
      label: short(labelOf(radio)),
    }));
    const buttons = [...document.querySelectorAll("button, [role='button']")]
      .map((button) => short(button.textContent) + (button.disabled ? " [disabled]" : ""))
      .filter(Boolean)
      .slice(-15);
    return JSON.stringify({ radios: radioInfo, buttons });
  }
  const packages = radios.filter((radio) => /Paket/i.test(labelOf(radio)));
  const basic = packages.find((radio) => /Basis/i.test(labelOf(radio)));
  if (!basic) return "missing";
  const fire = (el) => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    el.click();
  };
  const cardOf = (radio) => {
    let node = radio;
    while (node.parentElement && !/Plus Paket|Premium Paket/.test(node.parentElement.textContent || "")) {
      node = node.parentElement;
    }
    return node;
  };
  if (mode === "reset-click") {
    // Clear the checked state behind React's back, so the click is a real change.
    if (basic instanceof HTMLInputElement && basic.checked) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked").set;
      setter.call(basic, false);
    }
    basic.click();
  } else if (mode === "mark") {
    basic.setAttribute("data-kleinclaw-basic", "1");
  } else if (mode === "card") {
    fire(cardOf(basic));
  }
  const groupOf = (radio) => radio.getAttribute("name") || radio.closest("[role='radiogroup']");
  const paid = radios.filter((radio) =>
    radio !== basic && isChecked(radio) && groupOf(basic) && groupOf(radio) === groupOf(basic));
  if (paid.length > 0) return "paid";
  return isChecked(basic) ? "basic" : "unchecked";
})()`;
export const IMPRINT_GUIDANCE_SUBMIT_ID = "imprint-guidance-submit";
export const NO_IMAGE_HINT_BUTTON_XPATH =
  '//button[contains(., "Ohne Bild veröffentlichen")]';
export const VISIBILITY_UPSELL_SKIP_BUTTON_XPATH =
  '//button[contains(., "Ohne Hochschieben weiter")]';
export const PAYMENT_FORM_ID = "myftr-shppngcrt-frm";
export const CONFIRMATION_URL_FRAGMENT =
  "p-anzeige-aufgeben-bestaetigung.html?adId=";
export const TRACKING_SCRIPT_TEXT_JS =
  "[...document.querySelectorAll('script')].map(s => s.textContent).join('\\n')";
export const CONDITION_GERMAN_TO_API: Record<string, string> = {
  neu: "new",
  wie_neu: "like_new",
  sehr_gut: "like_new",
  gut: "ok",
  in_ordnung: "alright",
  defekt: "defect",
};
