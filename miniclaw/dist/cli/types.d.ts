import { type DownloadAdHook, type ExtractOwnAdsUrlsHook, type NavigateToAdPageHook } from "../download-orchestration.js";
import { type ExtendAdHook } from "../extend-orchestration.js";
import { type Config } from "../model/config-model.js";
import { type CapturePublishError, type DeleteAdHook, type PublishedAdState, type PublishingResultHook, type PublishAdAttempt, type SleepHook } from "../publish-orchestration.js";
import { type LoadedAd } from "../selection.js";
export type Command = "publish" | "verify" | "delete" | "update" | "download" | "extend" | "update-check" | "update-content-hash" | "create-config" | "diagnose" | "market-search" | "messages" | "send-message" | "own-ads" | "help" | "version";
export interface ParsedArgs {
    command: Command | string;
    adsSelector: string;
    adsSelectorExplicit: boolean;
    adFileOverrides: string[];
    configPath: string;
    configArg: string | null;
    logfilePath: string | null;
    logfileExplicitlyProvided: boolean;
    logfileArg: string | null;
    workspaceMode: "portable" | "xdg" | null;
    keepOldAds: boolean;
    /** delete only: online ad IDs that have no local ad file (e.g. duplicates). */
    onlineAdIds?: number[];
    fillOnly: boolean;
    allowLiveBrowser: boolean;
    verbose: boolean;
    lang: string | null;
    /** Overrides download.dir for this run (used by KleinClaw sync checks). */
    downloadDir?: string | null;
    /** Options of the read-only browser commands (market-search, messages). */
    read?: ReadCommandOptions;
}
export interface ReadCommandOptions {
    query?: string;
    categoryId?: number;
    minPrice?: number;
    maxPrice?: number;
    pages?: number;
    conversationId?: string;
    limit?: number;
    includeBuyerConversations?: boolean;
    /** send-message: reply text, newest answered message, ad of the conversation. */
    text?: string;
    afterMessageId?: string;
    adId?: string;
    /** send-message: the account owner's configured block (bank details), exempt from content checks. */
    allowedText?: string;
    markRead?: boolean;
}
export interface CommandPreparation {
    command: Command | string;
    adsSelector: string;
    adsSelectorExplicit: boolean;
    ok: boolean;
    error: string | null;
}
export interface PlannedAd {
    relativePath: string;
    title: string;
    id: number | null;
    active: boolean;
}
export interface CommandPlan {
    command: Command | string;
    adsSelector: string;
    loadAds: boolean;
    excludeAdsWithId: boolean | null;
    selectedCount: number | null;
    selectedAds: PlannedAd[];
    needsBrowser: boolean;
    doneMessage: string | null;
}
export interface SideEffectCommandContext {
    ads: readonly LoadedAd[];
    config: Config;
    parsed: ParsedArgs;
    strictPublishedAds?: boolean;
}
export interface SideEffectHandlers {
    captureError?: CapturePublishError;
    deleteAd?: DeleteAdHook;
    downloadAd?: DownloadAdHook;
    extractOwnAdsUrls?: ExtractOwnAdsUrlsHook;
    fetchPublishedAds?: (context: SideEffectCommandContext) => Promise<readonly PublishedAdState[]> | readonly PublishedAdState[];
    extendAd?: ExtendAdHook;
    navigateToAdPage?: NavigateToAdPageHook;
    publishAd?: PublishAdAttempt;
    sleep?: SleepHook;
    updateAd?: PublishAdAttempt;
    waitForPublishingResult?: PublishingResultHook;
}
export interface CloseableSideEffectHandlers extends SideEffectHandlers {
    close?: () => Promise<void>;
}
export type CreateLiveSideEffects = (context: {
    config: Config;
    parsed: ParsedArgs;
}) => Promise<CloseableSideEffectHandlers> | CloseableSideEffectHandlers;
export interface RunOptions {
    createLiveSideEffects?: CreateLiveSideEffects;
    sideEffects?: SideEffectHandlers;
}
