import { type DeleteAdHook } from "../publish-orchestration.js";
import { By, type WebElement, type WebResponse } from "../web-primitives.js";
interface DeletePublishedAdController {
    webExecute?(jscode: string): Promise<unknown>;
    webFind(type: By, value: string): Promise<WebElement>;
    webOpen(url: string): Promise<void>;
    webRequest(url: string, method?: string, validResponseCodes?: number | Iterable<number>, headers?: Record<string, string> | null): Promise<WebResponse>;
    webSleep(minMs?: number, maxMs?: number): Promise<void>;
}
export declare const CSRF_TOKEN_FROM_SCRIPTS_JS = "(() => {\n  for (const script of document.querySelectorAll(\"script\")) {\n    const match = /\"csrfToken\"\\s*:\\s*\"([^\"]+)\"/.exec(script.textContent || \"\");\n    if (match) return match[1];\n  }\n  return \"\";\n})()";
export declare function deletePublishedAd(controller: DeletePublishedAdController, rootUrl: string, { ad, deleteOldAdsByTitle, publishedAds, }: Parameters<DeleteAdHook>[0]): Promise<boolean>;
export {};
