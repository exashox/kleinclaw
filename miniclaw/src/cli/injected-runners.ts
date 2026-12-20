import { runDeleteAdsBatch } from "../delete-orchestration.js";
import { runDownloadAdsBatch } from "../download-orchestration.js";
import { runExtendAdsBatch } from "../extend-orchestration.js";
import { saveDataFile } from "../io.js";
import { isNumericIdSelector } from "../ad-selector.js";
import { AdUpdateStrategy } from "../model/ad-model.js";
import { type LoadedAd } from "../selection.js";
import {
  type PublishedAdState,
  runPublishAdsBatch,
  runUpdateAdsBatch,
} from "../publish-orchestration.js";
import { ensureDirectory, type Workspace } from "../workspace.js";
import {
  attemptFailureLines,
  deleteDoneMessage,
  downloadDoneMessage,
  extendDoneMessage,
  noAdsMessage,
  printDoneBlock,
  sideEffectDoneMessage,
} from "./messages.js";
import {
  loadDownloadCommand,
  loadSideEffectAds,
  type LoadedSideEffectAds,
} from "./loaders.js";
import {
  type Command,
  type ParsedArgs,
  type SideEffectCommandContext,
  type SideEffectHandlers,
} from "./types.js";

interface LoadedInjectedSideEffectContext extends LoadedSideEffectAds {
  publishedAds: readonly PublishedAdState[];
}

async function loadInjectedSideEffectContext(
  parsed: ParsedArgs,
  sideEffects: SideEffectHandlers,
  loaded?: LoadedSideEffectAds,
): Promise<LoadedInjectedSideEffectContext | null> {
  const { ads, config } = loaded ?? await loadSideEffectAds(parsed);
  if (!ads.length) {
    printDoneBlock(noAdsMessage(parsed.command) ?? "DONE: No ads found.");
    return null;
  }

  const context: SideEffectCommandContext = { ads, config, parsed };
  const publishedAds = await sideEffects.fetchPublishedAds!(context);
  return { ads, config, publishedAds };
}

function hasSideEffectHandlers(
  sideEffects: SideEffectHandlers | undefined,
  names: readonly (keyof SideEffectHandlers)[],
): boolean {
  return names.every((name) => !!sideEffects?.[name]);
}

export function hasInjectedPublishUpdateHandlers(
  command: Command | string,
  sideEffects: SideEffectHandlers | undefined,
): boolean {
  if (!hasSideEffectHandlers(sideEffects, ["fetchPublishedAds"])) {
    return false;
  }
  if (command === "publish") {
    return !!sideEffects?.publishAd;
  }
  if (command === "update") {
    return !!sideEffects?.updateAd;
  }
  return false;
}

/**
 * Fills the publish form for exactly one ad and stops before submitting, so
 * the user can review it in the browser. Nothing is deleted or saved.
 */
async function runFillOnlyPublish(
  ads: readonly LoadedAd[],
  sideEffects: SideEffectHandlers,
): Promise<number> {
  if (ads.length !== 1) {
    throw new Error(
      `--fill-only needs exactly one selected ad, got ${ads.length}. ` +
        "Scope the run to a single ad folder.",
    );
  }
  const [loadedAd] = ads as [LoadedAd];
  await sideEffects.publishAd!({
    ad: loadedAd.ad,
    adFile: loadedAd.filePath,
    attempt: 1,
    mode: AdUpdateStrategy.Replace,
    publishedAds: [],
    raw: loadedAd.raw,
    relativePath: loadedAd.relativePath,
  });
  printDoneBlock(
    `DONE: Filled the publish form for "${loadedAd.ad.title}" without submitting. ` +
      "Review it in the browser and click \"Anzeige aufgeben\" to publish.",
  );
  return 0;
}

export async function runInjectedPublishUpdateCommand(
  parsed: ParsedArgs,
  sideEffects: SideEffectHandlers,
  loaded?: LoadedSideEffectAds,
): Promise<number> {
  const loadedContext = await loadInjectedSideEffectContext(
    parsed,
    sideEffects,
    loaded,
  );
  if (!loadedContext) {
    return 0;
  }
  const { ads, config, publishedAds } = loadedContext;

  if (parsed.command === "publish" && parsed.fillOnly) {
    return await runFillOnlyPublish(ads, sideEffects);
  }

  const commonOptions = {
    captureError: sideEffects.captureError,
    publishedAds,
    sleep: sideEffects.sleep,
    waitForPublishingResult: sideEffects.waitForPublishingResult,
  };
  const result = parsed.command === "publish"
    ? await runPublishAdsBatch(ads, {
      ...commonOptions,
      deleteAd: sideEffects.deleteAd,
      deleteOldAds: config.publishing.deleteOldAds,
      deleteOldAdsByTitle: config.publishing.deleteOldAdsByTitle,
      keepOldAds: parsed.keepOldAds,
      publishAd: sideEffects.publishAd!,
    })
    : await runUpdateAdsBatch(ads, {
      ...commonOptions,
      publishAd: sideEffects.updateAd!,
    });

  for (const line of attemptFailureLines(result.events)) {
    console.error(line);
  }
  printDoneBlock(
    sideEffectDoneMessage(parsed.command, result.succeeded, result.failed),
  );
  return 0;
}

export function hasInjectedDeleteHandlers(
  command: Command | string,
  sideEffects: SideEffectHandlers | undefined,
): boolean {
  return command === "delete" &&
    hasSideEffectHandlers(sideEffects, ["fetchPublishedAds", "deleteAd"]);
}

export async function runInjectedDeleteCommand(
  parsed: ParsedArgs,
  sideEffects: SideEffectHandlers,
  loaded?: LoadedSideEffectAds,
): Promise<number> {
  if (parsed.onlineAdIds?.length) {
    return await runOnlineDelete(parsed, parsed.onlineAdIds, sideEffects, loaded);
  }
  const loadedContext = await loadInjectedSideEffectContext(
    parsed,
    sideEffects,
    loaded,
  );
  if (!loadedContext) {
    return 0;
  }
  const { ads, config, publishedAds } = loadedContext;

  const result = await runDeleteAdsBatch(ads, {
    afterDelete: config.deleting.afterDelete,
    deleteAd: sideEffects.deleteAd!,
    deleteOldAdsByTitle: config.publishing.deleteOldAdsByTitle,
    publishedAds,
    saveAdConfig: saveDataFile,
  });

  printDoneBlock(deleteDoneMessage(result.deleted, result.processed));
  return 0;
}

/**
 * Deletes listings that exist only online (e.g. leftovers or duplicates).
 * Each ID must be one of the account's published ads; nothing local changes.
 */
async function runOnlineDelete(
  parsed: ParsedArgs,
  onlineAdIds: readonly number[],
  sideEffects: SideEffectHandlers,
  loaded?: LoadedSideEffectAds,
): Promise<number> {
  const { config } = loaded ?? await loadSideEffectAds(parsed);
  const publishedAds = await sideEffects.fetchPublishedAds!({ ads: [], config, parsed });
  const onlineIds = new Set(
    publishedAds.map((ad) => Number((ad as { id?: unknown }).id)).filter(Number.isFinite),
  );
  const ads: LoadedAd[] = [];
  for (const id of onlineAdIds) {
    if (!onlineIds.has(id)) {
      console.error(`Online delete skipped: ${id} is not one of your published ads`);
      continue;
    }
    const title = String(
      (publishedAds.find((ad) => Number((ad as { id?: unknown }).id) === id) as { title?: unknown } | undefined)
        ?.title ?? `online ad ${id}`,
    );
    ads.push({
      ad: { id, title } as LoadedAd["ad"],
      filePath: "",
      raw: {},
      relativePath: `online:${id}`,
    } as LoadedAd);
  }
  if (!ads.length) {
    printDoneBlock(deleteDoneMessage(0, 0));
    return 0;
  }

  const result = await runDeleteAdsBatch(ads, {
    afterDelete: "NONE",
    deleteAd: sideEffects.deleteAd!,
    deleteOldAdsByTitle: false,
    publishedAds,
  });
  for (const event of result.events) {
    console.error(`Online delete ${event.status}: ${event.relativePath.replace("online:", "")} ${event.title}`);
  }
  printDoneBlock(deleteDoneMessage(result.deleted, result.processed));
  return 0;
}

export function hasInjectedExtendHandlers(
  command: Command | string,
  sideEffects: SideEffectHandlers | undefined,
): boolean {
  return command === "extend" &&
    hasSideEffectHandlers(sideEffects, ["fetchPublishedAds", "extendAd"]);
}

export async function runInjectedExtendCommand(
  parsed: ParsedArgs,
  sideEffects: SideEffectHandlers,
  loaded?: LoadedSideEffectAds,
): Promise<number> {
  const loadedContext = await loadInjectedSideEffectContext(
    parsed,
    sideEffects,
    loaded,
  );
  if (!loadedContext) {
    return 0;
  }
  const { ads, publishedAds } = loadedContext;

  const result = await runExtendAdsBatch(ads, {
    extendAd: sideEffects.extendAd!,
    publishedAds,
    saveAdConfig: saveDataFile,
  });

  printDoneBlock(extendDoneMessage(result.extended, result.attempted));
  return 0;
}

export function hasInjectedDownloadHandlers(
  command: Command | string,
  sideEffects: SideEffectHandlers | undefined,
): boolean {
  return command === "download" &&
    hasSideEffectHandlers(sideEffects, [
      "downloadAd",
      "extractOwnAdsUrls",
      "fetchPublishedAds",
      "navigateToAdPage",
    ]);
}

export async function runInjectedDownloadCommand(
  parsed: ParsedArgs,
  sideEffects: SideEffectHandlers,
  workspace: Workspace,
): Promise<number> {
  const { config, downloadDir, effectiveSelector, savedAds } =
    await loadDownloadCommand(parsed, workspace);
  await ensureDirectory(downloadDir, "downloaded ads directory");

  const strictPublishedAds = isNumericIdSelector(effectiveSelector);
  const context: SideEffectCommandContext = {
    ads: savedAds,
    config,
    parsed,
    strictPublishedAds,
  };
  const publishedAds = await sideEffects.fetchPublishedAds!(context);
  const result = await runDownloadAdsBatch({
    downloadAd: sideEffects.downloadAd!,
    downloadDir,
    extractOwnAdsUrls: sideEffects.extractOwnAdsUrls!,
    navigateToAdPage: sideEffects.navigateToAdPage!,
    publishedAds,
    savedAds,
    selector: effectiveSelector,
  });

  printDoneBlock(
    downloadDoneMessage(
      result.selector,
      result.downloaded,
      result.targetCount,
      result.failed,
    ),
  );
  return result.failed > 0 && result.downloaded === 0 ? 1 : 0;
}
