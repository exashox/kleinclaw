import fs from "node:fs/promises";
import path from "node:path";
// Append-only record of every Kleinanzeigen ID that was handed out or
// deleted, so listings stay traceable after republishing (also duplicates).
export const AD_ID_LOG_FILE = path.join(".kleinclaw", "ad-id-log.jsonl");
export function adIdLogPath(configPath) {
    return path.join(path.dirname(configPath), AD_ID_LOG_FILE);
}
export async function appendAdIdLog(logPath, entry, now = new Date()) {
    if (!logPath) {
        return;
    }
    try {
        await fs.mkdir(path.dirname(logPath), { recursive: true });
        const line = JSON.stringify({ at: now.toISOString(), ...entry });
        await fs.appendFile(logPath, `${line}\n`, "utf8");
    }
    catch (error) {
        // The log must never break a publish or delete run.
        console.error(`Ad ID log not written: ${error.message}`);
    }
}
