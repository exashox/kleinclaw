import path from "node:path";
import { isNumericIdSelector } from "../ad-selector.js";
function resolvePath(value) {
    return path.resolve(value);
}
function readOptionValue(argv, index, option) {
    const current = argv[index] ?? "";
    const equals = current.indexOf("=");
    if (equals !== -1) {
        return { value: current.slice(equals + 1), nextIndex: index };
    }
    const value = argv[index + 1];
    if (value === undefined) {
        throw new Error(`${option} requires an argument`);
    }
    return { value, nextIndex: index + 1 };
}
const READ_OPTIONS = [
    ["--query", "query", "string"],
    ["--category-id", "categoryId", "number"],
    ["--min-price", "minPrice", "number"],
    ["--max-price", "maxPrice", "number"],
    ["--pages", "pages", "number"],
    ["--conversation", "conversationId", "string"],
    ["--limit", "limit", "number"],
    ["--text", "text", "string"],
    ["--after", "afterMessageId", "string"],
    ["--ad-id", "adId", "string"],
    ["--allow-text", "allowedText", "string"],
];
function readNumberOption(name, value) {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
        throw new Error(`${name} must be a non-negative whole number`);
    }
    return Number(trimmed);
}
export function parseArgs(argv) {
    const parsed = {
        command: "help",
        adsSelector: "due",
        adsSelectorExplicit: false,
        adFileOverrides: [],
        configPath: resolvePath("config.yaml"),
        configArg: null,
        logfilePath: resolvePath("miniclaw.log"),
        logfileExplicitlyProvided: false,
        logfileArg: null,
        workspaceMode: null,
        keepOldAds: false,
        fillOnly: false,
        allowLiveBrowser: false,
        verbose: false,
        lang: null,
    };
    const commands = [];
    for (let index = 2; index < argv.length; index += 1) {
        const arg = argv[index] ?? "";
        if (arg === "-h" || arg === "--help") {
            parsed.command = "help";
            return parsed;
        }
        if (arg === "-v" || arg === "--verbose") {
            parsed.verbose = true;
            continue;
        }
        if (arg === "--force") {
            parsed.adsSelector = "all";
            parsed.adsSelectorExplicit = true;
            continue;
        }
        if (arg === "--keep-old") {
            parsed.keepOldAds = true;
            continue;
        }
        if (arg === "--fill-only") {
            parsed.fillOnly = true;
            continue;
        }
        if (arg === "--allow-live-browser") {
            parsed.allowLiveBrowser = true;
            continue;
        }
        if (arg.startsWith("--online-ads")) {
            const option = readOptionValue(argv, index, "--online-ads");
            const ids = option.value.split(",").map((part) => part.trim()).filter(Boolean);
            if (!ids.length || ids.some((id) => !/^\d{5,}$/.test(id))) {
                throw new Error("--online-ads expects comma-separated numeric ad IDs");
            }
            parsed.onlineAdIds = ids.map((id) => Number.parseInt(id, 10));
            index = option.nextIndex;
            continue;
        }
        if (arg.startsWith("--ads")) {
            const option = readOptionValue(argv, index, "--ads");
            parsed.adsSelector = option.value.trim().toLowerCase();
            parsed.adsSelectorExplicit = true;
            index = option.nextIndex;
            continue;
        }
        if (arg === "--ad-file" || arg.startsWith("--ad-file=")) {
            const option = readOptionValue(argv, index, "--ad-file");
            parsed.adFileOverrides.push(resolvePath(option.value));
            index = option.nextIndex;
            continue;
        }
        if (arg.startsWith("--config")) {
            const option = readOptionValue(argv, index, "--config");
            parsed.configArg = option.value;
            parsed.configPath = resolvePath(option.value);
            index = option.nextIndex;
            continue;
        }
        if (arg.startsWith("--logfile")) {
            const option = readOptionValue(argv, index, "--logfile");
            parsed.logfileArg = option.value;
            parsed.logfileExplicitlyProvided = true;
            parsed.logfilePath = option.value ? resolvePath(option.value) : null;
            index = option.nextIndex;
            continue;
        }
        if (arg.startsWith("--workspace-mode")) {
            const option = readOptionValue(argv, index, "--workspace-mode");
            const mode = option.value.trim().toLowerCase();
            if (mode !== "portable" && mode !== "xdg") {
                throw new Error(`Invalid --workspace-mode '${option.value}'`);
            }
            parsed.workspaceMode = mode;
            index = option.nextIndex;
            continue;
        }
        if (arg === "--download-dir" || arg.startsWith("--download-dir=")) {
            const option = readOptionValue(argv, index, "--download-dir");
            parsed.downloadDir = option.value ? resolvePath(option.value) : null;
            index = option.nextIndex;
            continue;
        }
        if (arg.startsWith("--lang")) {
            const option = readOptionValue(argv, index, "--lang");
            parsed.lang = option.value;
            index = option.nextIndex;
            continue;
        }
        if (arg === "--include-buyer") {
            parsed.read = { ...parsed.read, includeBuyerConversations: true };
            continue;
        }
        if (arg === "--mark-read") {
            parsed.read = { ...parsed.read, markRead: true };
            continue;
        }
        const readOption = READ_OPTIONS.find(([name]) => arg === name || arg.startsWith(`${name}=`));
        if (readOption) {
            const [name, key, kind] = readOption;
            const option = readOptionValue(argv, index, name);
            parsed.read = {
                ...parsed.read,
                [key]: kind === "number" ? readNumberOption(name, option.value) : option.value,
            };
            index = option.nextIndex;
            continue;
        }
        if (arg.startsWith("-")) {
            throw new Error(`unknown option: ${arg}`);
        }
        commands.push(arg);
    }
    if (commands.length > 1) {
        throw new Error(`More than one command given: ${commands.join(", ")}`);
    }
    parsed.command = commands[0] ?? "help";
    return parsed;
}
export function isValidAdsSelector(selector, validKeywords) {
    return (validKeywords.has(selector) ||
        selector.split(",").every((entry) => validKeywords.has(entry.trim())) ||
        isNumericIdSelector(selector));
}
function selectorError(selector, validValues) {
    return `Invalid --ads selector: "${selector}". Valid values: ${validValues}.`;
}
export function prepareCommand(parsed) {
    let adsSelector = parsed.adsSelector;
    let validKeywords = null;
    let defaultSelector = null;
    let validValues = "";
    switch (parsed.command) {
        case "verify":
        case "update-content-hash":
            adsSelector = "all";
            break;
        case "publish":
            validKeywords = new Set(["all", "new", "due", "changed"]);
            defaultSelector = "due";
            validValues = "comma-separated keywords (all, new, due, changed) or numeric IDs";
            break;
        case "update":
            validKeywords = new Set(["all", "changed"]);
            defaultSelector = "changed";
            validValues = "comma-separated keywords (all, changed) or numeric IDs";
            break;
        case "extend":
            validKeywords = new Set(["all"]);
            defaultSelector = "all";
            validValues = "all or comma-separated numeric IDs";
            break;
        case "download":
            validKeywords = new Set(["all", "new"]);
            defaultSelector = "new";
            validValues = "comma-separated keywords (all, new) or numeric IDs";
            break;
    }
    if (validKeywords !== null && !isValidAdsSelector(adsSelector, validKeywords)) {
        if (parsed.adsSelectorExplicit) {
            return {
                command: parsed.command,
                adsSelector,
                adsSelectorExplicit: parsed.adsSelectorExplicit,
                ok: false,
                error: selectorError(adsSelector, validValues),
            };
        }
        adsSelector = defaultSelector ?? adsSelector;
    }
    return {
        command: parsed.command,
        adsSelector,
        adsSelectorExplicit: parsed.adsSelectorExplicit,
        ok: true,
        error: null,
    };
}
