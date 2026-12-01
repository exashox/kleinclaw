/*
 * SPDX-FileCopyrightText: © KleinClaw contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import path from "node:path";

import { createBrowserSession, type BrowserSession } from "../browser-session.js";
import { loadConfigFile } from "../io.js";
import {
  buildMarketSearchUrl,
  MARKET_SEARCH_EXTRACT_JS,
  summarizeMarketPrices,
  toMarketListings,
  type MarketSearchPageResult,
} from "../market-research.js";
import {
  MESSAGEBOX_JS,
  normalizeMessageboxRequest,
  normalizeMessageboxSendRequest,
  type MessageboxResult,
  type MessageboxSendResult,
} from "../messagebox.js";
import { fetchPublishedAds } from "../published-ads.js";
import { errorMessage } from "../value-guards.js";
import { type Workspace } from "../workspace.js";
import { type ParsedArgs } from "./types.js";

/** Machine-readable result line on stdout; everything else goes to stderr. */
export const RESULT_MARKER = "KLEINCLAW_RESULT ";
const ROOT_URL = "https://www.kleinanzeigen.de";
const MAX_SEARCH_PAGES = 3;
const PAGE_TIMEOUT_MS = 30000;

interface ReadPage {
  goto(url: string, options?: { timeout?: number; waitUntil?: "load" | "domcontentloaded" }): Promise<void>;
  evaluate(pageFunction: string, arg?: unknown): Promise<unknown>;
  url: string;
}

export type OpenReadSession = (parsed: ParsedArgs, workspace: Workspace | null) => Promise<{
  page: ReadPage;
  close(): Promise<void>;
}>;

async function openLiveReadSession(parsed: ParsedArgs, workspace: Workspace | null) {
  const config = await loadConfigFile(parsed.configPath);
  const session: BrowserSession = await createBrowserSession(config, {
    allowLiveBrowser: parsed.allowLiveBrowser,
    cwd: path.dirname(parsed.configPath),
    defaultUserDataDir: workspace?.browserProfileDir ?? null,
    timeout: PAGE_TIMEOUT_MS / 1000,
  });
  // A tab of our own keeps the user's tabs untouched; closing the session
  // closes only tabs miniclaw opened.
  const page = await session.context.newPage() as unknown as ReadPage;
  return { page, close: () => session.close() };
}

function printResult(result: unknown): void {
  console.log(`${RESULT_MARKER}${JSON.stringify(result)}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withReadSession(
  parsed: ParsedArgs,
  workspace: Workspace | null,
  openSession: OpenReadSession,
  task: (page: ReadPage) => Promise<unknown>,
): Promise<number> {
  if (!parsed.allowLiveBrowser) {
    console.error(
      `${parsed.command} reads Kleinanzeigen in the browser; rerun with --allow-live-browser.`,
    );
    return 2;
  }
  const session = await openSession(parsed, workspace);
  try {
    printResult(await task(session.page));
    return 0;
  } catch (error) {
    console.error(`${parsed.command} failed: ${errorMessage(error)}`);
    return 1;
  } finally {
    await session.close().catch(() => undefined);
  }
}

export async function runMarketSearch(
  parsed: ParsedArgs,
  workspace: Workspace | null,
  openSession: OpenReadSession = openLiveReadSession,
): Promise<number> {
  const options = parsed.read ?? {};
  const query = options.query?.trim() ?? "";
  if (!query) {
    console.error("market-search needs --query");
    return 2;
  }
  const pages = Math.min(Math.max(options.pages ?? 1, 1), MAX_SEARCH_PAGES);
  return await withReadSession(parsed, workspace, openSession, async (page) => {
    const results: MarketSearchPageResult[] = [];
    const urls: string[] = [];
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      const url = buildMarketSearchUrl({
        query,
        categoryId: options.categoryId ?? null,
        minPrice: options.minPrice ?? null,
        maxPrice: options.maxPrice ?? null,
        page: pageNumber,
      }, ROOT_URL);
      if (pageNumber > 1) {
        // Read like a person would, not as fast as possible.
        await sleep(1500 + Math.floor(Math.random() * 1500));
      }
      await page.goto(url, { timeout: PAGE_TIMEOUT_MS, waitUntil: "load" });
      urls.push(url);
      const result = await page.evaluate(MARKET_SEARCH_EXTRACT_JS) as MarketSearchPageResult;
      results.push(result);
      if (result.noResults || result.listings.length < 25) {
        break;
      }
    }
    const listings = toMarketListings(results);
    return {
      query,
      categoryId: options.categoryId ?? null,
      minPrice: options.minPrice ?? null,
      maxPrice: options.maxPrice ?? null,
      pagesRead: results.length,
      urls,
      summary: results[0]?.summary ?? "",
      source: results.find((result) => result.source !== "none")?.source ?? "none",
      noResults: results[0]?.noResults ?? false,
      stats: summarizeMarketPrices(listings),
      listings,
    };
  });
}

export async function runMessages(
  parsed: ParsedArgs,
  workspace: Workspace | null,
  openSession: OpenReadSession = openLiveReadSession,
): Promise<number> {
  let request;
  try {
    request = normalizeMessageboxRequest({
      conversationId: parsed.read?.conversationId ?? null,
      limit: parsed.read?.limit,
      includeBuyerConversations: parsed.read?.includeBuyerConversations,
    });
  } catch (error) {
    console.error(errorMessage(error));
    return 2;
  }
  return await withReadSession(parsed, workspace, openSession, async (page) => {
    // Any www.kleinanzeigen.de page works; this one is small and needs a session.
    await page.goto(`${ROOT_URL}/m-nachrichten.html`, {
      timeout: PAGE_TIMEOUT_MS,
      waitUntil: "domcontentloaded",
    });
    if (!KLEINANZEIGEN_PAGE.test(page.url)) {
      return { status: "not_logged_in" } satisfies MessageboxResult;
    }
    return await page.evaluate(MESSAGEBOX_JS, request) as MessageboxResult;
  });
}

const KLEINANZEIGEN_PAGE = /^https:\/\/(www\.)?kleinanzeigen\.de\//;

export interface OwnAdSummary {
  id: string;
  title: string;
  state: string | null;
  price: string | number | null;
  endDate: string | null;
}

function primitive(value: unknown): string | number | null {
  return typeof value === "string" || typeof value === "number" ? value : null;
}

/**
 * Lists the account's ads from the "Meine Anzeigen" JSON. Strict: a list that
 * is not complete fails instead of leaving ads out, so a caller can rely on
 * "not listed" meaning "not online".
 */
export async function runOwnAds(
  parsed: ParsedArgs,
  workspace: Workspace | null,
  openSession: OpenReadSession = openLiveReadSession,
): Promise<number> {
  return await withReadSession(parsed, workspace, openSession, async (page) => {
    await page.goto(`${ROOT_URL}/m-meine-anzeigen.html`, {
      timeout: PAGE_TIMEOUT_MS,
      waitUntil: "domcontentloaded",
    });
    if (!/^https:\/\/(www\.)?kleinanzeigen\.de\/m-meine-anzeigen/.test(page.url)) {
      return { status: "not_logged_in" };
    }
    const ads = await fetchPublishedAds(
      async (url) => ({
        content: await page.evaluate(
          `fetch(${JSON.stringify(url)}, { credentials: "include", headers: { Accept: "application/json" } })` +
            `.then((response) => { if (!response.ok) throw new Error("HTTP " + response.status); return response.text(); })`,
        ),
      }),
      { rootUrl: ROOT_URL, strict: true },
    );
    return {
      status: "ok",
      count: ads.length,
      fields: ads[0] ? Object.keys(ads[0]).sort() : [],
      ads: ads.map((ad): OwnAdSummary => ({
        id: String(ad.id),
        title: typeof ad.title === "string" ? ad.title : "",
        state: typeof ad.state === "string" ? ad.state : null,
        price: primitive(ad.price),
        endDate: typeof ad.endDate === "string" ? ad.endDate : null,
      })),
    };
  });
}

/** Sends one reply after re-checking the conversation in the page. */
export async function runSendMessage(
  parsed: ParsedArgs,
  workspace: Workspace | null,
  openSession: OpenReadSession = openLiveReadSession,
): Promise<number> {
  let request;
  try {
    request = normalizeMessageboxSendRequest({
      conversationId: parsed.read?.conversationId ?? "",
      text: parsed.read?.text ?? "",
      afterMessageId: parsed.read?.afterMessageId ?? "",
      expectedAdId: parsed.read?.adId ?? "",
      minPrice: parsed.read?.minPrice ?? null,
      markRead: parsed.read?.markRead === true,
      allowedText: parsed.read?.allowedText ?? null,
    });
  } catch (error) {
    console.error(errorMessage(error));
    return 2;
  }
  return await withReadSession(parsed, workspace, openSession, async (page) => {
    await page.goto(`${ROOT_URL}/m-nachrichten.html`, {
      timeout: PAGE_TIMEOUT_MS,
      waitUntil: "domcontentloaded",
    });
    if (!KLEINANZEIGEN_PAGE.test(page.url)) {
      return { status: "not_logged_in" } satisfies MessageboxSendResult;
    }
    return await page.evaluate(MESSAGEBOX_JS, request) as MessageboxSendResult;
  });
}
