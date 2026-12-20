import path from "node:path";

import {
  assignKleinanzeigenInternalIds,
  buildRedactions,
  checkKleinanzeigenBrowser,
  cleanupKleinanzeigenStorage,
  configureKleinanzeigenBrowser,
  draftKleinanzeigenAd,
  findKleinanzeigenAd,
  getKleinanzeigenAdSchema,
  getKleinanzeigenBrowserStatus,
  getKleinanzeigenStatus,
  kleinanzeigenImagePreferences,
  listKleinanzeigenImages,
  listKleinanzeigenAds,
  readKleinanzeigenAd,
  readKleinanzeigenMessages,
  runKleinanzeigenOperation,
  sanitizeText,
  searchKleinanzeigenCategories,
  searchKleinanzeigenMarket,
  sendKleinanzeigenMessage,
  setKleinanzeigenAdActive,
  setKleinanzeigenAdFields,
  setKleinanzeigenAdImages,
  syncCheckKleinanzeigenAd,
  referenceImagesKleinanzeigenAd,
  syncKleinanzeigenAds,
} from "./cli.js";

export const SIDE_EFFECT_TOOL_NAMES = new Set([
  "kleinanzeigen_publish",
  "kleinanzeigen_update",
  "kleinanzeigen_delete",
  "kleinanzeigen_download",
  "kleinanzeigen_extend",
  "kleinanzeigen_browser_configure",
  "kleinanzeigen_draft_ad",
  "kleinanzeigen_set_ad_active",
  "kleinanzeigen_set_ad_fields",
  "kleinanzeigen_set_ad_images",
  "kleinanzeigen_assign_internal_ids",
  "kleinanzeigen_sync_check",
  "kleinanzeigen_reference_images",
  "kleinanzeigen_sync",
  "kleinanzeigen_storage_cleanup",
  "kleinanzeigen_image_preferences",
  "kleinanzeigen_send_message",
]);

export function resolveApprovalToolNames(tools, config = {}) {
  const mode = typeof config.approvalMode === "string" ? config.approvalMode : "all";

  if (mode === "none") {
    return new Set();
  }
  if (mode === "mutating") {
    return new Set(SIDE_EFFECT_TOOL_NAMES);
  }

  return new Set(tools.map((tool) => tool.name));
}

function relativeConfiguredPath(value, config = {}) {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }

  const raw = value.trim();
  const resolved = path.resolve(raw);
  for (const root of Array.isArray(config.adRoots) ? config.adRoots : []) {
    if (typeof root !== "string" || root.trim() === "") {
      continue;
    }
    const rootResolved = path.resolve(root);
    const relative = path.relative(rootResolved, resolved);
    if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
      return relative ? relative.split(path.sep).join("/") : path.basename(rootResolved);
    }
  }

  if (!path.isAbsolute(raw)) {
    return raw;
  }

  return `[redacted-path]/${path.basename(resolved)}`;
}

function truncateText(value, max = 256) {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max - 3)}...`;
}

function summarizeList(values, config, max = 48) {
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }

  return truncateText(
    values
      .map((value) => relativeConfiguredPath(value, config))
      .filter(Boolean)
      .join(", "),
    max,
  );
}

export function buildKleinanzeigenApprovalDescription({ toolName, params = {}, config = {} }) {
  const operation = toolName.replace(/^kleinanzeigen_/, "");
  const lines = [
    "Always allow trusts all KleinClaw tools until changed.",
    `Operation: ${operation}`,
  ];

  if (typeof params.includeContact === "boolean") {
    lines.push(`Include contact: ${params.includeContact}`);
  }
  if (typeof params.keepOld === "boolean") {
    lines.push(`Keep old ads: ${params.keepOld}`);
  }
  if (params.fillOnly === true) {
    lines.push("Fill only: form is filled, not submitted");
  }
  if (params.price !== undefined) {
    lines.push(`Price: ${truncateText(String(params.price), 12)} EUR`);
  }
  if (typeof params.priceType === "string") {
    lines.push(`Price type: ${truncateText(params.priceType, 12)}`);
  }
  if (typeof params.sold === "boolean") {
    lines.push(`Sold: ${params.sold}`);
  }
  if (typeof params.publishedAdId === "string") {
    lines.push(`Record published ad ID: ${truncateText(params.publishedAdId, 16)}`);
  }
  if (params.minPrice !== undefined) {
    lines.push(`Minimum price: ${truncateText(String(params.minPrice), 12)} EUR`);
  }
  if (params.clearMinPrice === true) {
    lines.push("Minimum price: remove");
  }
  if (typeof params.negotiationNotes === "string") {
    lines.push(`Negotiation notes: ${truncateText(params.negotiationNotes || "(remove)", 60)}`);
  }
  if (typeof params.conversationId === "string" && typeof params.text === "string") {
    lines.push(`Conversation: ${truncateText(params.conversationId, 40)} (ad ${truncateText(String(params.adId ?? "?"), 16)})`);
    lines.push(`Reply: ${truncateText(params.text.replace(/\s+/g, " "), 100)}`);
  }
  if (typeof params.selector === "string") {
    lines.push(`Selector: ${truncateText(params.selector, 44)}`);
  }
  if (Array.isArray(params.selectors) && params.selectors.length > 0) {
    lines.push(`Selectors: ${truncateText(params.selectors.join(", "), 44)}`);
  }
  const adPaths = [
    ...(Array.isArray(params.adDirectories) ? params.adDirectories : []),
    ...(Array.isArray(params.adConfigPaths) ? params.adConfigPaths : []),
  ];
  const summarizedAdPaths = summarizeList(adPaths, config);
  if (summarizedAdPaths) {
    lines.push(`Ad paths (${adPaths.length}): ${summarizedAdPaths}`);
  }
  if (Array.isArray(params.internalIds) && params.internalIds.length > 0) {
    lines.push(
      `Internal IDs (${params.internalIds.length}): ${truncateText(params.internalIds.join(", "), 44)}`,
    );
  }
  if (Array.isArray(params.adIds) && params.adIds.length > 0) {
    lines.push(`Ad IDs (${params.adIds.length}): ${truncateText(params.adIds.join(", "), 44)}`);
  }
  if (Array.isArray(params.onlineAdIds) && params.onlineAdIds.length > 0) {
    lines.push(
      `Online-only ad IDs (${params.onlineAdIds.length}): ${truncateText(params.onlineAdIds.join(", "), 44)}`,
    );
  }
  if (operation !== "draft_ad" && typeof params.title === "string") {
    lines.push(`New title: ${truncateText(params.title, 60)}`);
  }
  if (operation !== "draft_ad" && typeof params.description === "string") {
    lines.push(`New description: ${params.description.length} characters`);
  }
  if (operation === "set_ad_images" && Array.isArray(params.images)) {
    lines.push(
      `Images in order (${params.images.length}): ${truncateText(
        params.images.map((entry) => path.basename(String(entry))).join(", "),
        120,
      )}`,
    );
  }
  if (operation === "set_ad_images" && typeof params.orderSource === "string") {
    lines.push(`Order from: ${params.orderSource === "user" ? "user (recorded for learning)" : "agent proposal"}`);
  }
  if (operation === "sync") {
    lines.push("Opens the live browser and downloads the selected ads to compare them");
    lines.push(params.dryRun === true
      ? "Dry run: nothing is changed locally"
      : "Online changes are taken over locally where the local ad is unchanged");
  }
  if (operation === "storage_cleanup") {
    lines.push(params.apply === true
      ? "Moves unassigned and duplicate images to .kleinclaw/trash, deletes temp folders"
      : "Report only: nothing is moved");
  }
  if (operation === "image_preferences" && typeof params.rule === "string") {
    lines.push(`Image rule: ${truncateText(params.rule, 100)}`);
  }
  if (operation === "reference_images" && typeof params.referenceAdId === "string") {
    lines.push(`Opens the live browser and downloads the images of listing ${truncateText(params.referenceAdId, 20)}`);
  }
  if (operation === "sync_check") {
    lines.push("Opens the live browser and downloads this ad to compare it");
    if (Array.isArray(params.apply) && params.apply.length > 0) {
      lines.push(`Take over from online: ${truncateText(params.apply.join(", "), 80)}`);
    }
    if (params.applyImages === true) {
      lines.push("Take over online images");
    }
  }
  if (typeof params.directory === "string") {
    lines.push(`Directory: ${truncateText(relativeConfiguredPath(params.directory, config) ?? "", 44)}`);
  }
  if (
    ["verify", "publish", "update", "download", "extend"].includes(operation) &&
    adPaths.length === 0 &&
    !params.adIds?.length &&
    !params.internalIds?.length
  ) {
    lines.push("Scope: miniclaw config default selection");
  }

  if (operation === "browser_configure" || operation === "browser_check") {
    const browserSettings = [];
    if (typeof params.browser === "string") {
      browserSettings.push(`browser=${truncateText(params.browser, 16)}`);
    }
    if (typeof params.usePrivateWindow === "boolean") {
      browserSettings.push(`private=${params.usePrivateWindow}`);
    }
    if (typeof params.profileMode === "string") {
      browserSettings.push(`mode=${truncateText(params.profileMode, 16)}`);
    }
    if (typeof params.allowUnsupportedBrowser === "boolean") {
      browserSettings.push(`unsupported=${params.allowUnsupportedBrowser}`);
    }
    if (typeof params.profileName === "string") {
      browserSettings.push(`profile=${truncateText(params.profileName || "(default)", 16)}`);
    }
    if (browserSettings.length > 0) {
      lines.push(`Browser: ${browserSettings.join(", ")}`);
    }
    if (typeof params.binaryLocation === "string") {
      lines.push(
        `Binary: ${truncateText(relativeConfiguredPath(params.binaryLocation, config) ?? "", 28)}`,
      );
    }
    if (typeof params.userDataDir === "string") {
      lines.push(
        `Data dir: ${truncateText(relativeConfiguredPath(params.userDataDir, config) ?? "", 28)}`,
      );
    }
  } else if (operation === "draft_ad") {
    if (typeof params.fileName === "string") {
      lines.push(`Draft file: ${truncateText(params.fileName, 44)}`);
    }
    if (typeof params.active === "boolean") {
      lines.push(`Active: ${params.active}`);
    }
    if (typeof params.overwrite === "boolean") {
      lines.push(`Overwrite: ${params.overwrite}`);
    }
    if (typeof params.title === "string") {
      lines.push(`Title: ${truncateText(params.title, 44)}`);
    }
    if (typeof params.category === "string") {
      lines.push(`Category: ${truncateText(params.category, 44)}`);
    }
  } else if (operation === "set_ad_active") {
    if (typeof params.active === "boolean") {
      lines.push(`Active: ${params.active}`);
    }
  }

  return truncateText(lines.join("\n"));
}

const adIdsSchema = {
  type: "array",
  minItems: 1,
  maxItems: 50,
  items: {
    type: "string",
    pattern: "^[0-9]+$",
  },
  description: "Explicit numeric Kleinanzeigen ad IDs.",
};

const internalIdsSchema = {
  type: "array",
  minItems: 1,
  maxItems: 20,
  items: {
    type: "integer",
    minimum: 1,
  },
  description:
    "Internal ad IDs (internal_id in ad.yaml). The stable reference for an ad: it never " +
    "changes, unlike the Kleinanzeigen ID after a republication. Prefer this scope.",
};

const singleInternalIdsSchema = {
  ...internalIdsSchema,
  maxItems: 1,
};

const adConfigPathsSchema = {
  type: "array",
  minItems: 1,
  maxItems: 20,
  items: {
    type: "string",
  },
  description:
    "Explicit ad YAML/JSON files to scope this operation to. Paths must be inside configured adRoots.",
};

const adDirectoriesSchema = {
  type: "array",
  minItems: 1,
  maxItems: 20,
  items: {
    type: "string",
  },
  description: [
    "Directories containing ad.yaml, ad.yml, or ad.json to scope this operation to.",
    "Paths must be inside configured adRoots.",
  ].join(" "),
};

const singleAdConfigPathsSchema = {
  ...adConfigPathsSchema,
  maxItems: 1,
};

const singleAdDirectoriesSchema = {
  ...adDirectoriesSchema,
  maxItems: 1,
};

const adConfigScopeProperties = {
  internalIds: internalIdsSchema,
  adConfigPaths: adConfigPathsSchema,
  adDirectories: adDirectoriesSchema,
};

const singleAdScopeProperties = {
  internalIds: singleInternalIdsSchema,
  adConfigPaths: singleAdConfigPathsSchema,
  adDirectories: singleAdDirectoriesSchema,
};

const adOperationScopeProperties = {
  adIds: adIdsSchema,
  ...adConfigScopeProperties,
};

const confirmSchema = {
  type: "boolean",
  const: true,
  description: "Must be true only after the user explicitly confirms this operation.",
};

const browserSchema = {
  type: "string",
  enum: ["auto", "chromium", "google-chrome", "microsoft-edge"],
  description:
    "Browser to write into browser.binary_location. Auto clears the value and uses miniclaw detection.",
};

const profileModeSchema = {
  type: "string",
  enum: ["workspace", "system-default", "custom"],
  description: [
    "workspace clears profile settings, system-default uses the chosen browser's",
    "normal profile root, custom uses userDataDir.",
  ].join(" "),
};

const configurableProfileModeSchema = {
  type: "string",
  enum: ["workspace", "system-default"],
  description: [
    "workspace clears profile settings, system-default uses the chosen browser's",
    "normal profile root.",
  ].join(" "),
};

const draftStringMapSchema = {
  type: "object",
  additionalProperties: { type: "string" },
};

const draftAdProperties = {
  confirm: confirmSchema,
  directory: {
    type: "string",
    description:
      "Target draft directory inside configured adRoots. Relative paths resolve under the first adRoot.",
  },
  fileName: {
    type: "string",
    enum: ["ad.yaml", "ad.yml"],
    description: "Draft file name. Defaults to ad.yaml.",
  },
  overwrite: {
    type: "boolean",
    description: "Replace an existing draft file. Defaults to false.",
  },
  active: {
    type: "boolean",
    description: "Whether the ad is eligible for publish. Defaults to false for safe drafts.",
  },
  type: {
    type: "string",
    enum: ["OFFER", "WANTED"],
    description: "Listing type. Defaults to OFFER.",
  },
  title: {
    type: "string",
    minLength: 10,
    maxLength: 65,
    description: "Kleinanzeigen title.",
  },
  description: {
    type: "string",
    maxLength: 4000,
    description: "Ad description. Multiline text is supported.",
  },
  descriptionPrefix: {
    type: "string",
    description: "Optional ad-level description prefix.",
  },
  descriptionSuffix: {
    type: "string",
    description: "Optional ad-level description suffix.",
  },
  category: {
    type: "string",
    description: "Built-in category name, custom mapped category name, or category ID.",
  },
  specialAttributes: draftStringMapSchema,
  price: {
    type: "integer",
    minimum: 0,
    description: "Whole euro price. Required when priceType is FIXED.",
  },
  priceType: {
    type: "string",
    enum: ["FIXED", "NEGOTIABLE", "GIVE_AWAY", "NOT_APPLICABLE"],
    description: "Pricing mode. Defaults to NEGOTIABLE.",
  },
  shippingType: {
    type: "string",
    enum: ["PICKUP", "SHIPPING", "NOT_APPLICABLE"],
    description: "Shipping mode. Defaults to PICKUP for drafts.",
  },
  shippingCosts: {
    type: "number",
    minimum: 0,
    description: "Custom shipping cost.",
  },
  shippingOptions: {
    type: "array",
    minItems: 1,
    maxItems: 8,
    items: {
      type: "string",
      enum: [
        "DHL_2",
        "Hermes_Päckchen",
        "Hermes_S",
        "DHL_5",
        "Hermes_M",
        "DHL_10",
        "DHL_20",
        "DHL_31,5",
        "Hermes_L",
      ],
    },
    description: "Predefined package options. Use one size group.",
  },
  sellDirectly: {
    type: "boolean",
    description: "Enable direct purchase. Requires shipping settings.",
  },
  images: {
    type: "array",
    minItems: 1,
    maxItems: 24,
    items: { type: "string" },
    description: "Image glob patterns relative to the draft ad directory.",
  },
  contact: draftStringMapSchema,
  republicationInterval: {
    type: "integer",
    minimum: 1,
    description: "Days between republication cycles.",
  },
};

function textResult(payload) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    details: {
      ok: payload.ok,
      operation: payload.operation,
      exitCode: payload.exitCode,
      timedOut: payload.timedOut,
      needsUserAction: payload.needsUserAction ?? false,
    },
  };
}

function errorTextResult(error, operation, config, { needsUserAction } = {}) {
  const stderr = sanitizeText(
    error instanceof Error ? error.message : String(error),
    buildRedactions(config),
    2000,
  );
  const payload = {
    ok: false,
    operation,
    exitCode: null,
    signal: null,
    timedOut: false,
  };
  if (needsUserAction !== undefined) {
    payload.needsUserAction = needsUserAction;
  }
  return textResult({
    ...payload,
    stdout: "",
    stderr,
  });
}

function objectSchema(properties, required = []) {
  return {
    type: "object",
    additionalProperties: false,
    properties,
    ...(required.length ? { required } : {}),
  };
}

function handledTool({ operation, handler, needsUserAction, ...tool }) {
  return {
    ...tool,
    async execute(_toolCallId, params) {
      try {
        return textResult(await handler(this.config, params ?? {}));
      } catch (error) {
        return errorTextResult(error, operation, this.config, { needsUserAction });
      }
    },
  };
}

function localTool(config, { needsUserAction = false, ...definition }) {
  return bindToolConfig(
    handledTool({ ...definition, needsUserAction }),
    config,
  );
}

function operationTool({ name, label, description, operation, parameters }) {
  return handledTool({
    name,
    label,
    description,
    parameters,
    operation,
    handler: (config, params) => runKleinanzeigenOperation(operation, params, config),
  });
}

function configuredOperationTool(config, definition) {
  return bindToolConfig(operationTool(definition), config);
}

function operationSelectorSchema(values, defaultValue) {
  return {
    type: "string",
    enum: values,
    description: `Configured ad selector. Defaults to ${defaultValue}.`,
  };
}

function adOperationSchema(properties = {}, required = ["confirm"]) {
  return objectSchema(
    {
      confirm: confirmSchema,
      ...properties,
      ...adOperationScopeProperties,
    },
    required,
  );
}

function statusTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_status",
    label: "Kleinanzeigen Status",
    description:
      "Check embedded miniclaw availability and config wiring without reading the config. " +
      "pluginVersion is the installed KleinClaw version; runtimeVersion is the embedded " +
      "miniclaw runtime.",
    parameters: objectSchema({}),
    operation: "status",
    handler: (toolConfig) => getKleinanzeigenStatus(toolConfig),
  });
}

function listAdsTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_list_ads",
    label: "Kleinanzeigen List Ads",
    description:
      "List configured local ad folders under trusted adRoots without publishing anything.",
    parameters: objectSchema({
      query: {
        type: "string",
        description: "Optional case-insensitive text to match path, title, ID, or category.",
      },
      maxResults: {
        type: "integer",
        minimum: 1,
        maximum: 200,
        description: "Maximum number of matching ad summaries to return.",
      },
    }),
    operation: "list_ads",
    handler: (toolConfig, params) => listKleinanzeigenAds(toolConfig, params),
  });
}

function adSchemaTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_ad_schema",
    label: "Kleinanzeigen Ad Schema",
    description:
      "Return a safe ad YAML schema and draft workflow for miniclaw ads.",
    parameters: objectSchema({}),
    operation: "ad_schema",
    handler: () => getKleinanzeigenAdSchema(),
  });
}

function categoriesTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_categories",
    label: "Kleinanzeigen Categories",
    description:
      "Search Kleinanzeigen categories by keyword and return full display paths with IDs " +
      "to choose an ad's category.",
    parameters: objectSchema({
      query: {
        type: "string",
        description: "Keywords, e.g. \"boot zubehör\" or \"ladegerät\". All words must match.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        description: "Maximum results. Defaults to 25.",
      },
    }),
    operation: "categories",
    handler: (_toolConfig, params) => searchKleinanzeigenCategories(params),
  });
}

function marketSearchTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_market_search",
    label: "Kleinanzeigen Market Search",
    description:
      "Search current Kleinanzeigen listings in the browser and return comparable offers " +
      "with parsed prices and the price spread (min, quartiles, median, max). Read-only. " +
      "Asking prices are not sale prices; judge from titles which listings really compare.",
    parameters: objectSchema(
      {
        query: {
          type: "string",
          minLength: 2,
          maxLength: 100,
          description: "Search words like a buyer would type them, e.g. \"schreibtischlampe metall\".",
        },
        categoryId: {
          type: "integer",
          minimum: 1,
          description: "Optional category ID from kleinanzeigen_categories to narrow the search.",
        },
        minPrice: { type: "integer", minimum: 0, description: "Optional minimum price in euros." },
        maxPrice: { type: "integer", minimum: 0, description: "Optional maximum price in euros." },
        pages: {
          type: "integer",
          minimum: 1,
          maximum: 3,
          description: "Result pages to read (25 listings each). Defaults to 1.",
        },
        includeCommercial: {
          type: "boolean",
          description: "Keep listings of commercial sellers. Defaults to true.",
        },
      },
      ["query"],
    ),
    operation: "market_search",
    handler: (toolConfig, params) => searchKleinanzeigenMarket(params, toolConfig),
  });
}

function messagesTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_messages",
    label: "Kleinanzeigen Messages",
    description:
      "Read the Kleinanzeigen message box in the browser. Without conversationId: list " +
      "conversations about the account's own ads (ad ID, ad title, buyer, unread count, " +
      "last activity; managed: true when the ad is a local ad). With conversationId: " +
      "return that conversation's messages oldest first, including price offers, " +
      "newestMessageId (needed to reply), awaitingReply, and for local ads localAd and " +
      "offerAssessment. Read-only; does not mark anything as read. Reply with " +
      "kleinanzeigen_send_message.",
    parameters: objectSchema({
      conversationId: {
        type: "string",
        pattern: "^[A-Za-z0-9:_-]{3,100}$",
        description: "Conversation ID from the list to read its messages.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        description:
          "Conversations to list (default 20) or latest messages to return (default 30).",
      },
      includeBuyerConversations: {
        type: "boolean",
        description:
          "Also list conversations where the account owner is the buyer. Defaults to " +
          "false: those are private and not about the account's ads.",
      },
    }),
    operation: "messages",
    handler: (toolConfig, params) => readKleinanzeigenMessages(params, toolConfig),
  });
}

function readAdTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_read_ad",
    label: "Kleinanzeigen Read Ad",
    description:
      "Read one existing ad config under trusted adRoots with contact fields redacted by default.",
    parameters: objectSchema({
      ...singleAdScopeProperties,
      includeContact: {
        type: "boolean",
        description: "Include contact fields instead of redacting them. Defaults to false.",
      },
    }),
    operation: "read_ad",
    handler: (toolConfig, params) => readKleinanzeigenAd(params, toolConfig),
  });
}

function imagesListTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_images_list",
    label: "Kleinanzeigen Images List",
    description:
      "List image files and basic dimensions under one trusted adRoots directory.",
    parameters: objectSchema(
      {
        directory: {
          type: "string",
          description:
            "Directory to scan. Must be inside configured adRoots; relative paths use the first adRoot.",
        },
        maxDepth: {
          type: "integer",
          minimum: 0,
          maximum: 6,
          description: "Maximum directory recursion depth. Defaults to 2.",
        },
        maxResults: {
          type: "integer",
          minimum: 1,
          maximum: 500,
          description: "Maximum images to return. Defaults to 100.",
        },
      },
      ["directory"],
    ),
    operation: "images_list",
    handler: (toolConfig, params) => listKleinanzeigenImages(params, toolConfig),
  });
}

function draftAdTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_draft_ad",
    label: "Kleinanzeigen Draft Ad",
    description:
      "Create or replace a safe ad.yaml draft under trusted adRoots without publishing.",
    parameters: objectSchema(
      draftAdProperties,
      ["confirm", "directory", "title", "description", "category"],
    ),
    operation: "draft_ad",
    handler: (toolConfig, params) => draftKleinanzeigenAd(params, toolConfig),
  });
}

function setAdActiveTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_set_ad_active",
    label: "Kleinanzeigen Set Ad Active",
    description:
      "Set the top-level active flag for one YAML ad config under trusted adRoots.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        ...singleAdScopeProperties,
        active: {
          type: "boolean",
          description: "Whether the selected ad is eligible for publish/update.",
        },
      },
      ["confirm", "active"],
    ),
    operation: "set_ad_active",
    handler: (toolConfig, params) => setKleinanzeigenAdActive(params, toolConfig),
  });
}

function setAdFieldsTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_set_ad_fields",
    label: "Kleinanzeigen Set Ad Fields",
    description:
      "Change title, description, price, price type, or the sold marker of one YAML ad " +
      "config under trusted adRoots, or record a hand-submitted publication. Marking sold " +
      "also deactivates the ad. Local only: run kleinanzeigen_update afterwards to change " +
      "the live ad.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        ...singleAdScopeProperties,
        title: {
          type: "string",
          minLength: 10,
          maxLength: 65,
          description: "New Kleinanzeigen title.",
        },
        description: {
          type: "string",
          maxLength: 4000,
          description: "New ad description (replaces the whole text). Multiline is supported.",
        },
        price: {
          type: "integer",
          minimum: 0,
          description: "New price in whole euros.",
        },
        priceType: {
          type: "string",
          enum: ["FIXED", "NEGOTIABLE", "GIVE_AWAY"],
          description: "FIXED (Festpreis), NEGOTIABLE (VB), or GIVE_AWAY (zu verschenken).",
        },
        sold: {
          type: "boolean",
          description:
            "true marks the item sold (sets sold_on to today and active to false) so it is " +
            "never republished.",
        },
        publishedAdId: {
          type: "string",
          pattern: "^[0-9]{6,15}$",
          description:
            "Record an ad that was submitted by hand (e.g. after fillOnly): writes this " +
            "Kleinanzeigen ad ID and today as publication date, so the due republication " +
            "does not publish it again.",
        },
        minPrice: {
          type: "integer",
          minimum: 0,
          description:
            "Lowest price in whole euros the user accepts in negotiations (never tell buyers). " +
            "Stored locally next to the ad. Without it, replies may not name a price below " +
            "the asking price.",
        },
        clearMinPrice: {
          type: "boolean",
          description: "true removes the stored minPrice.",
        },
        negotiationNotes: {
          type: "string",
          maxLength: 500,
          description:
            "The user's negotiation instructions for this item, e.g. \"pickup only\", " +
            "\"bundle with the lamp for 40\". Stored locally; empty text removes them.",
        },
      },
      ["confirm"],
    ),
    operation: "set_ad_fields",
    handler: (toolConfig, params) => setKleinanzeigenAdFields(params, toolConfig),
  });
}

function sendMessageTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_send_message",
    label: "Kleinanzeigen Send Message",
    description:
      "Send one reply in a Kleinanzeigen conversation about one of the local ads. Right " +
      "before sending, the conversation is read again: the reply is refused if the buyer " +
      "wrote something newer than afterMessageId, if the last message is already the " +
      "seller's, if the conversation is about another ad, or if the text names a price " +
      "below the ad's minPrice (the asking price when none is set). Text with phone " +
      "numbers, email addresses, links, or account numbers is refused. To send the user's " +
      "own bank details (plugin setting paymentDetails), write {bankverbindung} in the text " +
      "and set includePaymentDetails: true; only after the user agreed to a bank transfer " +
      "with this buyer. Cannot accept or decline \"Direkt kaufen\" offers.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        conversationId: {
          type: "string",
          pattern: "^[A-Za-z0-9:_-]{3,100}$",
          description: "Conversation ID from kleinanzeigen_messages.",
        },
        adId: {
          type: "string",
          pattern: "^[0-9]{6,15}$",
          description: "Ad ID of the conversation; must belong to a local ad.",
        },
        afterMessageId: {
          type: "string",
          description:
            "newestMessageId from reading this conversation with kleinanzeigen_messages; " +
            "the message this reply answers.",
        },
        text: {
          type: "string",
          minLength: 1,
          maxLength: 1000,
          description:
            "The reply as the buyer will read it. {bankverbindung} marks where the " +
            "configured bank details go.",
        },
        includePaymentDetails: {
          type: "boolean",
          description:
            "Replace {bankverbindung} with the user's bank details from the plugin settings " +
            "(appended when the placeholder is missing). Only after the user agreed to a bank " +
            "transfer with this buyer. Defaults to false.",
        },
        markRead: {
          type: "boolean",
          description: "Mark the conversation as read after sending. Defaults to true.",
        },
      },
      ["confirm", "conversationId", "adId", "afterMessageId", "text"],
    ),
    operation: "send_message",
    handler: (toolConfig, params) => sendKleinanzeigenMessage(params, toolConfig),
  });
}

function findAdTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_find_ad",
    label: "Kleinanzeigen Find Ad",
    description:
      "Find local ads by internal ID (#12 or 12), Kleinanzeigen ID, or title words. Use it " +
      "whenever the user names an ad, then scope every further call with internalIds.",
    parameters: objectSchema(
      {
        ref: {
          type: "string",
          description: "Internal ID, Kleinanzeigen ID, or words from the title.",
        },
        maxResults: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "Maximum matches to return. Defaults to 10.",
        },
      },
      ["ref"],
    ),
    operation: "find_ad",
    handler: (toolConfig, params) => findKleinanzeigenAd(params, toolConfig),
  });
}

function assignInternalIdsTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_assign_internal_ids",
    label: "Kleinanzeigen Assign Internal IDs",
    description:
      "Give every local YAML ad under adRoots without internal_id the next free internal ID " +
      "(oldest ads first). Existing internal IDs are never changed. Local only.",
    parameters: objectSchema({ confirm: confirmSchema }, ["confirm"]),
    operation: "assign_internal_ids",
    handler: (toolConfig, params) => assignKleinanzeigenInternalIds(params, toolConfig),
  });
}

function setAdImagesTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_set_ad_images",
    label: "Kleinanzeigen Set Ad Images",
    description:
      "Set the images of one YAML ad in display order. The first image is the cover. Photos " +
      "from elsewhere under adRoots (e.g. an inbox folder) are moved into the ad folder; " +
      "byte-identical duplicates are skipped. Read kleinanzeigen_image_preferences first. " +
      "Local only: run kleinanzeigen_update afterwards for a published ad.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        ...singleAdScopeProperties,
        images: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: { type: "string" },
          description:
            "Image files in display order: names relative to the ad directory, paths " +
            "relative to an adRoot, or absolute paths inside adRoots. .jpg/.jpeg/.png/.gif.",
        },
        assessments: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              image: { type: "string", description: "Image as listed in images." },
              role: {
                type: "string",
                enum: [
                  "overview",
                  "angle",
                  "detail",
                  "label",
                  "defect",
                  "accessory",
                  "scale",
                  "packaging",
                  "other",
                ],
              },
              quality: { type: "integer", minimum: 1, maximum: 5 },
              note: { type: "string", maxLength: 200 },
            },
            required: ["image", "role"],
          },
          description:
            "Your assessment per image (role and quality 1-5). Stored for learning the " +
            "user's preferred order.",
        },
        orderSource: {
          type: "string",
          enum: ["agent", "user"],
          description:
            "agent (default): your proposal. user: the order the user approved or " +
            "corrected; KleinClaw records the difference to your proposal.",
        },
        keepSource: {
          type: "boolean",
          description:
            "Keep inbox photos after copying them into the ad folder. Defaults to false " +
            "(they are moved, so no unassigned copies remain).",
        },
      },
      ["confirm", "images"],
    ),
    operation: "set_ad_images",
    handler: (toolConfig, params) => setKleinanzeigenAdImages(params, toolConfig),
  });
}

function syncCheckTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_sync_check",
    label: "Kleinanzeigen Sync Check",
    description:
      "Download one published ad from Kleinanzeigen into a temporary folder and compare it " +
      "with the local ad.yaml (title, description, category, price, shipping, attributes, " +
      "image count). Optionally take over online values with apply/applyImages. Opens the " +
      "live browser; nothing is changed on Kleinanzeigen.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        ...singleAdScopeProperties,
        apply: {
          type: "array",
          minItems: 1,
          maxItems: 11,
          uniqueItems: true,
          items: {
            type: "string",
            enum: [
              "title",
              "description",
              "category",
              "price",
              "price_type",
              "type",
              "shipping_type",
              "shipping_costs",
              "shipping_options",
              "sell_directly",
              "special_attributes",
            ],
          },
          description: "Fields to take over from the online ad into the local ad.yaml.",
        },
        applyImages: {
          type: "boolean",
          description:
            "Replace the local image list with the online images (copied as online-NN.jpg).",
        },
      },
      ["confirm"],
    ),
    operation: "sync_check",
    needsUserAction: true,
    handler: (toolConfig, params) => syncCheckKleinanzeigenAd(params, toolConfig),
  });
}

function referenceImagesTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_reference_images",
    label: "Kleinanzeigen Reference Images",
    description:
      "Download the images of another online listing (e.g. the old copy before a republish " +
      "or a duplicate) in their online order into .kleinclaw/reference-images, next to the " +
      "local images of one ad. Use it to restore an image order: match the pictures, then " +
      "kleinanzeigen_set_ad_images. Do this before deleting the old listing. Opens the live " +
      "browser; nothing is changed on Kleinanzeigen or in the ad.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        ...singleAdScopeProperties,
        referenceAdId: {
          type: "string",
          pattern: "^[0-9]{5,}$",
          description: "Kleinanzeigen ID of the listing whose image order to copy.",
        },
      },
      ["confirm", "referenceAdId"],
    ),
    operation: "reference_images",
    needsUserAction: true,
    handler: (toolConfig, params) => referenceImagesKleinanzeigenAd(params, toolConfig),
  });
}

function syncTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_sync",
    label: "Kleinanzeigen Sync",
    description:
      "Sync local ads with Kleinanzeigen. Stage 1 reads \"Meine Anzeigen\" for all ads: " +
      "republished ads get their new ID (idRelinked), ads not listed are missing_online, " +
      "online ads without a local ad are in overview.onlineOnly. Stage 2 compares up to " +
      "maxAds listed ads in detail (default 5, max 20). Online changes are taken over " +
      "locally when the local ad is unchanged; local changes are reported as local_ahead, " +
      "changes on both sides as conflict. The browser run stops 60 s before timeoutMs and " +
      "returns a partial result; ads it did not reach are not_checked. Nothing is changed " +
      "on Kleinanzeigen.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        internalIds: internalIdsSchema,
        maxAds: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          description: "Maximum ads per run. Defaults to 5; more may not finish within the tool time budget.",
        },
        dryRun: {
          type: "boolean",
          description: "Only report; do not write anything locally.",
        },
      },
      ["confirm"],
    ),
    operation: "sync",
    needsUserAction: true,
    handler: (toolConfig, params) => syncKleinanzeigenAds(params, toolConfig),
  });
}

function storageCleanupTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_storage_cleanup",
    label: "Kleinanzeigen Storage Cleanup",
    description:
      "Find images under adRoots that belong to no ad (older than minAgeDays), byte-identical " +
      "duplicate images, and leftover temporary folders. Without apply it only reports. With " +
      "apply and confirm it moves images to <adRoot>/.kleinclaw/trash/<date>, deletes " +
      "temporary folders and empty subfolders, and purges trash older than trashRetentionDays. " +
      "Images used by an ad are never touched.",
    parameters: objectSchema({
      confirm: confirmSchema,
      apply: {
        type: "boolean",
        description: "Move/delete the found items. Defaults to false (report only).",
      },
      minAgeDays: {
        type: "integer",
        minimum: 0,
        maximum: 365,
        description: "Only unassigned images older than this many days. Defaults to 7.",
      },
      trashRetentionDays: {
        type: "integer",
        minimum: 0,
        maximum: 365,
        description: "Purge trash folders older than this many days. Defaults to 14.",
      },
    }),
    operation: "storage_cleanup",
    handler: (toolConfig, params) => cleanupKleinanzeigenStorage(params, toolConfig),
  });
}

function imagePreferencesTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_image_preferences",
    label: "Kleinanzeigen Image Preferences",
    description:
      "What KleinClaw learned about the user's preferred image order: explicit rules, the " +
      "usual cover role, average position per role, how the user corrects your proposals, " +
      "and recent corrections. Read it before ordering images. add_rule/remove_rule manage " +
      "the user's explicit rules.",
    parameters: objectSchema({
      action: {
        type: "string",
        enum: ["read", "add_rule", "remove_rule"],
        description: "Defaults to read.",
      },
      category: {
        type: "string",
        description: "Only learn from ads whose category contains this text.",
      },
      rule: {
        type: "string",
        maxLength: 300,
        description: "Rule text for add_rule, in the user's words.",
      },
      ruleId: {
        type: "integer",
        minimum: 1,
        description: "Rule to remove with remove_rule.",
      },
      confirm: confirmSchema,
    }),
    operation: "image_preferences",
    handler: (toolConfig, params) => kleinanzeigenImagePreferences(params, toolConfig),
  });
}

function browserStatusTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_browser_status",
    label: "Kleinanzeigen Browser Status",
    description:
      "Read the non-secret browser section and detected local browser binaries.",
    parameters: objectSchema({}),
    operation: "browser_status",
    handler: (toolConfig) => getKleinanzeigenBrowserStatus(toolConfig),
  });
}

function browserConfigureTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_browser_configure",
    label: "Kleinanzeigen Browser Configure",
    description:
      "Change only the local miniclaw browser config after explicit user confirmation.",
    parameters: objectSchema(
      {
        confirm: confirmSchema,
        browser: browserSchema,
        usePrivateWindow: {
          type: "boolean",
          description: "Whether miniclaw should launch a private or incognito browser window.",
        },
        profileMode: configurableProfileModeSchema,
        profileName: {
          type: "string",
          description:
            "Optional browser profile directory name for profileMode system-default.",
        },
      },
      ["confirm"],
    ),
    operation: "browser_configure",
    handler: (toolConfig, params) => configureKleinanzeigenBrowser(params, toolConfig),
  });
}

function browserCheckTool(config) {
  return localTool(config, {
    name: "kleinanzeigen_browser_check",
    label: "Kleinanzeigen Browser Check",
    description:
      "Run miniclaw browser diagnostics against current or temporary browser settings.",
    parameters: objectSchema({
      browser: browserSchema,
      binaryLocation: {
        type: "string",
        description:
          "Explicit executable path. Use browser for known installed browsers when possible.",
      },
      usePrivateWindow: {
        type: "boolean",
        description: "Whether the checked config should use a private or incognito window.",
      },
      profileMode: profileModeSchema,
      userDataDir: {
        type: "string",
        description: "Browser user data directory. Required when profileMode is custom.",
      },
      profileName: {
        type: "string",
        description: "Optional browser profile directory name, such as Default or Profile 1.",
      },
      allowUnsupportedBrowser: {
        type: "boolean",
        description:
          "Allow binaryLocation to point at a custom browser that miniclaw does not officially support.",
      },
    }),
    operation: "browser_check",
    handler: (toolConfig, params) => checkKleinanzeigenBrowser(params, toolConfig),
  });
}

function bindToolConfig(tool, config) {
  const execute = tool.execute;
  return {
    ...tool,
    execute(toolCallId, params) {
      return execute.call({ config }, toolCallId, params);
    },
  };
}

// Agent harnesses bound each tool call on their own: the Codex harness gives a
// dynamic tool 90 s unless the call passes timeoutMs (capped at 600000). Browser
// runs need longer, so these tools accept timeoutMs and ask the agent to send it.
export const LONG_RUNNING_TOOL_NAMES = new Set([
  "kleinanzeigen_verify",
  "kleinanzeigen_publish",
  "kleinanzeigen_update",
  "kleinanzeigen_delete",
  "kleinanzeigen_download",
  "kleinanzeigen_extend",
  "kleinanzeigen_sync",
  "kleinanzeigen_sync_check",
  "kleinanzeigen_reference_images",
  "kleinanzeigen_market_search",
  "kleinanzeigen_messages",
  "kleinanzeigen_send_message",
  "kleinanzeigen_browser_check",
]);

export const HARNESS_TIMEOUT_MS = 600000;

const harnessTimeoutSchema = {
  type: "integer",
  minimum: 1000,
  maximum: HARNESS_TIMEOUT_MS,
  description:
    `Time budget for this tool call in ms. Always pass ${HARNESS_TIMEOUT_MS}: browser runs ` +
    "take minutes, and some agent harnesses stop tool calls after 90 s otherwise.",
};

// Agents tend to send timeoutMs to every kleinanzeigen tool once they learned it,
// so the quick tools accept it too instead of failing the call.
const optionalTimeoutSchema = {
  ...harnessTimeoutSchema,
  description: "Optional time budget for this tool call in ms. Not needed for this tool.",
};

function withHarnessTimeouts(tools) {
  return tools.map((tool) => {
    if (!LONG_RUNNING_TOOL_NAMES.has(tool.name)) {
      if (tool.parameters?.type !== "object" || tool.parameters.properties?.timeoutMs) {
        return tool;
      }
      return {
        ...tool,
        parameters: {
          ...tool.parameters,
          properties: { ...tool.parameters.properties, timeoutMs: optionalTimeoutSchema },
        },
      };
    }
    return {
      ...tool,
      description: `${tool.description} Pass timeoutMs: ${HARNESS_TIMEOUT_MS}.`,
      parameters: {
        ...tool.parameters,
        properties: { ...tool.parameters.properties, timeoutMs: harnessTimeoutSchema },
      },
    };
  });
}

export function createKleinanzeigenTools(config = {}) {
  return withHarnessTimeouts([
    statusTool(config),
    listAdsTool(config),
    adSchemaTool(config),
    categoriesTool(config),
    marketSearchTool(config),
    messagesTool(config),
    findAdTool(config),
    readAdTool(config),
    imagesListTool(config),
    browserStatusTool(config),
    browserCheckTool(config),
    browserConfigureTool(config),
    draftAdTool(config),
    setAdActiveTool(config),
    setAdFieldsTool(config),
    setAdImagesTool(config),
    assignInternalIdsTool(config),
    syncCheckTool(config),
    referenceImagesTool(config),
    syncTool(config),
    storageCleanupTool(config),
    imagePreferencesTool(config),
    sendMessageTool(config),
    configuredOperationTool(config, {
      name: "kleinanzeigen_verify",
      label: "Kleinanzeigen Verify",
      description:
        "Verify the configured local miniclaw setup and return sanitized output.",
      operation: "verify",
      parameters: objectSchema(adConfigScopeProperties),
    }),
    configuredOperationTool(config, {
      name: "kleinanzeigen_publish",
      label: "Kleinanzeigen Publish",
      description:
        "Publish or republish configured ads via miniclaw after explicit user confirmation.",
      operation: "publish",
      parameters: adOperationSchema({
        selector: operationSelectorSchema(["due", "new", "changed", "all"], "due"),
        selectors: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          uniqueItems: true,
          items: {
            type: "string",
            enum: ["due", "new", "changed", "all"],
          },
          description: "Publish selector list for combinations.",
        },
        keepOld: {
          type: "boolean",
          description: "Keep old ads during republication.",
        },
        fillOnly: {
          type: "boolean",
          description:
            "Fill the publish form for exactly one ad (scope with adDirectories or " +
            "adConfigPaths) including images, but do not submit. The user reviews " +
            "and submits in the browser. Nothing is published, deleted, or saved.",
        },
      }),
    }),
    configuredOperationTool(config, {
      name: "kleinanzeigen_update",
      label: "Kleinanzeigen Update",
      description:
        "Update configured ads via miniclaw after explicit user confirmation.",
      operation: "update",
      parameters: adOperationSchema({
        selector: operationSelectorSchema(["changed", "all"], "changed"),
      }),
    }),
    configuredOperationTool(config, {
      name: "kleinanzeigen_delete",
      label: "Kleinanzeigen Delete",
      description:
        "Delete explicitly selected Kleinanzeigen ads (adIds or internalIds) via miniclaw " +
        "after confirmation. For listings that exist only online (an old copy after " +
        "republishing, duplicates) pass onlineAdIds instead; IDs a local ad still tracks " +
        "are refused there.",
      operation: "delete",
      parameters: adOperationSchema({
        onlineAdIds: {
          type: "array",
          items: { type: "string", pattern: "^[0-9]+$" },
          minItems: 1,
          maxItems: 20,
          description:
            "Kleinanzeigen IDs of online-only listings to delete. Not combinable with adIds.",
        },
      }, ["confirm"]),
    }),
    configuredOperationTool(config, {
      name: "kleinanzeigen_download",
      label: "Kleinanzeigen Download",
      description:
        "Download configured ads via miniclaw after explicit user confirmation.",
      operation: "download",
      parameters: adOperationSchema({
        selector: operationSelectorSchema(["new", "all"], "new"),
      }),
    }),
    configuredOperationTool(config, {
      name: "kleinanzeigen_extend",
      label: "Kleinanzeigen Extend",
      description:
        "Extend eligible configured ads via miniclaw after explicit user confirmation.",
      operation: "extend",
      parameters: adOperationSchema({
        selector: operationSelectorSchema(["all"], "all"),
      }),
    }),
  ]);
}
