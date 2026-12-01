import { type Workspace } from "../workspace.js";
import { type ParsedArgs } from "./types.js";
/** Machine-readable result line on stdout; everything else goes to stderr. */
export declare const RESULT_MARKER = "KLEINCLAW_RESULT ";
interface ReadPage {
    goto(url: string, options?: {
        timeout?: number;
        waitUntil?: "load" | "domcontentloaded";
    }): Promise<void>;
    evaluate(pageFunction: string, arg?: unknown): Promise<unknown>;
    url: string;
}
export type OpenReadSession = (parsed: ParsedArgs, workspace: Workspace | null) => Promise<{
    page: ReadPage;
    close(): Promise<void>;
}>;
export declare function runMarketSearch(parsed: ParsedArgs, workspace: Workspace | null, openSession?: OpenReadSession): Promise<number>;
export declare function runMessages(parsed: ParsedArgs, workspace: Workspace | null, openSession?: OpenReadSession): Promise<number>;
export interface OwnAdSummary {
    id: string;
    title: string;
    state: string | null;
    price: string | number | null;
    endDate: string | null;
}
/**
 * Lists the account's ads from the "Meine Anzeigen" JSON. Strict: a list that
 * is not complete fails instead of leaving ads out, so a caller can rely on
 * "not listed" meaning "not online".
 */
export declare function runOwnAds(parsed: ParsedArgs, workspace: Workspace | null, openSession?: OpenReadSession): Promise<number>;
/** Sends one reply after re-checking the conversation in the page. */
export declare function runSendMessage(parsed: ParsedArgs, workspace: Workspace | null, openSession?: OpenReadSession): Promise<number>;
export {};
