export declare const AD_ID_LOG_FILE: string;
export type AdIdLogEvent = "published" | "updated" | "deleted" | "delete-not-found" | "delete-failed";
export interface AdIdLogEntry {
    event: AdIdLogEvent;
    id: number | null;
    previousId?: number | null;
    title?: string;
    adFile?: string;
    error?: string;
}
export declare function adIdLogPath(configPath: string): string;
export declare function appendAdIdLog(logPath: string | null | undefined, entry: AdIdLogEntry, now?: Date): Promise<void>;
