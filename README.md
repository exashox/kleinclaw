# KleinClaw

<p align="center">
  <a href="https://github.com/ilyaZar/kleinclaw/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ilyaZar/kleinclaw/ci.yml?branch=main&style=flat-square&logo=github&logoColor=white&label=CI&labelColor=2a7e3b&color=1b5e2a"></a>
  <a href="https://codecov.io/gh/ilyaZar/kleinclaw"><img alt="coverage" src="https://img.shields.io/codecov/c/github/ilyaZar/kleinclaw/main?style=flat-square&logo=codecov&logoColor=white&labelColor=6b3fa0&color=4b2d73"></a>
  <a href="https://github.com/ilyaZar/kleinclaw/blob/main/package.json"><img alt="version" src="https://img.shields.io/github/package-json/v/ilyaZar/kleinclaw?style=flat-square&label=version&labelColor=4a999d&color=346c6e"></a>
  <a href="https://docs.openclaw.ai/tools/clawhub"><img alt="OpenClaw code plugin" src="https://img.shields.io/badge/OpenClaw-code%20plugin-b83232?style=flat-square&labelColor=111111"></a>
  <a href="https://nodejs.org"><img alt="TypeScript Node 22+" src="https://img.shields.io/badge/TypeScript-Node%2022%2B-264a6e?style=flat-square&logo=typescript&logoColor=ffffff&labelColor=3178c6"></a>
  <a href="https://github.com/ilyaZar/kleinclaw/blob/main/LICENSE"><img alt="license" src="https://img.shields.io/github/license/ilyaZar/kleinclaw?style=flat-square&labelColor=629944&color=446a30"></a>
</p>

<p align="center">
  <img alt="kleinclaw-logo" src="assets/repo_logo2.png" width="480">
</p>

KleinClaw is an OpenClaw plugin for publishing "Inserate" on `kleinanzeigen.de`:
adding and deleting your own ads, managing the kleinanzeigen publishing process,
and related tasks around this more broadly. For non-German natives, "Inserate"
is the German word most people use for ads/listings on platforms resembling the
Ebay/marketplace style.

KleinClaw runs the bundled TypeScript `miniclaw` runtime through helper tools.
The plugin wrapper does not store `kleinanzeigen` credentials or expose full
credential-bearing config contents to the underlying OpenClaw agent.

Operation tools pass the configured local `miniclaw` config path to the runtime,
and `miniclaw` reads that config locally when it verifies or changes ad
listings. Browser helper tools inspect or edit only selected non-secret
`browser:` keys. Command output returned to OpenClaw is capped and redacted.

## What it adds

KleinClaw gives an OpenClaw agent a local miniclaw runtime for Kleinanzeigen
listing workflows. The browser session, account checks, and credential-bearing
config stay inside the local runtime. OpenClaw receives capped, redacted command
results: it **does not** receive credentials, cookies, or full config contents.

While the underlying `miniclaw` runtime can be used standalone, for example
directly from the CLI, most users should think in terms of workflows executed by
the OpenClaw agent, rather than individual helper names: the user expresses the
workflow, the agent drives the tools.

### Workflow

- Check setup, config wiring, and browser readiness before a live run.
- Discover listing folders inside configured `adRoots` and address each ad by
  a stable internal ID.
- Draft inactive local ads from user-provided text and local image filenames.
- Verify one listing folder or the full miniclaw workspace before changes.
- Publish or republish, update, delete explicit IDs, download listings, and
  extend eligible ads after confirmation.
- Return capped, redacted outcomes so agents can report what happened without
  needing credentials, cookies, or full config contents.

A common approach is to have a directory, its path specified by `adRoots`, with
one sub-directory per item you want to sell. That folder holds its `.yaml`
config and images: together this defines a single Inserat or ad.

The primary operation tools are `kleinanzeigen_verify`, `kleinanzeigen_publish`,
`kleinanzeigen_update`, `kleinanzeigen_delete`, `kleinanzeigen_download`, and
`kleinanzeigen_extend`. Drafting, discovery, and browser helpers are available
for agent-led setup and preflight, but the bundled helper skill should choose
those details during normal use, meaning: your agent does the heavy lifting
while you provide images and loose descriptions of your Inserate/ads.

The tools are part of KleinClaw's normal public plugin surface and run the
bundled local command. Current OpenClaw runtimes may discover them through tool
search instead of sending every schema up front; that does not make them
optional or disabled. By default all shipped KleinClaw tools route through
OpenClaw approval before they run. Choosing **Always allow** once stores
`approvalMode: "none"` in the plugin config, including across restarts, until an
operator changes the mode. **Allow once** does not change it. OpenClaw approval
is a human review gate; `confirm: true` is a separate tool-level intent guard,
not another authenticated approval or a sandbox boundary. Keep `adRoots` limited
to listing workspaces you intend the plugin to read or write. Mutating tools
still require `confirm: true`. Tool output is capped and redacted for configured
paths, email addresses, and credential-like lines.

The package also ships a `kleinanzeigen-helper-skill` under `skills/`. OpenClaw
loads plugin skills when the plugin is enabled, so agents get the longer
operating guide for safe discovery, drafting, browser checks, publish preflight,
and result interpretation without putting those instructions into every tool
description.

## Install

KleinClaw requires OpenClaw 2026.6.5 or newer.

### Managed installs

```bash
openclaw plugins install clawhub:kleinclaw
```

Managed installs enable KleinClaw automatically. Restart or reload the Gateway
after installing plugin code.

### Linked source checkout

In a directory of your choice, run

```bash
git clone https://github.com/ilyaZar/kleinclaw
```

Then link and enable the checkout:

```bash
openclaw plugins install -l path/to/your/directory-choice/kleinclaw
openclaw plugins enable kleinclaw
openclaw gateway restart
```

For both install methods, tool exposure depends on the active profile and
sandbox policy, not the install source. See [Configure](#configure) for the
conditional grants. Those steps use `openclaw config file`, so they also work
on the remaining inferior platforms :) .

To check which KleinClaw version is running, ask the agent for
`kleinanzeigen_status`: `pluginVersion` is the plugin version, `runtimeVersion`
the embedded miniclaw runtime.

### Built-in skill

The plugin ships a built-in `kleinanzeigen-helper-skill`, so agents get workflow
guidance when the plugin is enabled. The same guidance is also published as the
standalone
[`kleinanzeigen-helper`](https://clawhub.ai/ilyazar/kleinanzeigen-helper) skill
from the [`ilyaZar/kleinanzeigen-helper` GitHub repo][helper-github] if you want
to install, inspect, or update the skill separately. The standalone skill adds
guidance only; the Kleinanzeigen publishing engine still comes from the
KleinClaw plugin.

[helper-github]: https://github.com/ilyaZar/kleinanzeigen-helper

The package includes the TypeScript `miniclaw` runtime engine for publishing.
Listing config, ad roots, and workspace mode are configured under the plugin
config below.

## Configure

OpenClaw keeps its settings in one active JSON config file. For normal local
installs that file is usually `~/.openclaw/openclaw.json`, but wrappers,
profiles, or services can point OpenClaw at a different file with
`OPENCLAW_CONFIG_PATH`. Check the exact file first:

```bash
openclaw config file
```

KleinClaw uses the usual OpenClaw plugin shape in that file. Plugin entries live
under `plugins.entries`, the entry name is the plugin id (`kleinclaw`), and the
plugin's own settings live under `plugins.entries.kleinclaw.config`.

There are two configs involved:

- The OpenClaw JSON config enables KleinClaw, exposes its tools, and tells the
  plugin where your local miniclaw workspace is.
- The miniclaw `config.yaml` stays separate. It contains the Kleinanzeigen-side
  settings that miniclaw reads locally when it verifies, publishes, updates, or
  downloads Inserate.

If your active OpenClaw config already contains `plugins` or `tools`, merge the
examples below into the existing JSON instead of replacing the whole file.

In your active OpenClaw config file, add or update this plugin block:

```json
{
  "plugins": {
    "entries": {
      "kleinclaw": {
        "enabled": true,
        "config": {
          "configPath": "/home/me/kleinanzeigen/config.yaml",
          "adRoots": ["/home/me/kleinanzeigen-ads"],
          "workspaceMode": "portable",
          "lang": "de",
          "timeoutMs": 120000,
          "maxOutputChars": 6000,
          "approvalMode": "all"
        }
      }
    }
  }
}
```

Plugin config fields:

- `enabled`: `true` loads the installed plugin.
- `configPath`: path to the local miniclaw `config.yaml`.
- `workingDirectory`: alternative to `configPath`; KleinClaw reads `config.yaml`
  from that directory. Use either `configPath` or `workingDirectory`.
- `adRoots`: directories where KleinClaw may discover, read, draft, or scope
  local ad folders. Keep this narrow.
- `workspaceMode`: `portable` or `xdg`. `portable` is the default and keeps
  miniclaw workspace files beside `config.yaml`; `xdg` uses user config/cache
  directories.
- `lang`: `de` or `en` for miniclaw display language.
- `timeoutMs`: maximum runtime for one local miniclaw command (status, verify,
  market search, messages), from `1000` to `600000` milliseconds. Defaults to
  `120000`.
- Agent harness budget: some OpenClaw agent harnesses bound each tool call on
  their own (the Codex harness: 90 seconds unless the call passes `timeoutMs`,
  at most 600000). All browser tools therefore accept `timeoutMs` and ask the
  agent to pass `600000`. A harness timeout does not stop the miniclaw process;
  it keeps running and may still finish the publish.
- `liveTimeoutMs`: maximum runtime for one live browser run (publish, update,
  delete, download, extend, sync check), from `1000` to `1800000`
  milliseconds. Defaults to `600000` (or `timeoutMs` if that is higher). A run
  that is stopped after Kleinanzeigen accepted the ad but before miniclaw saved
  the new ID leaves the ad online without a local ID; the outcome is then marked
  `uncertain`.
- `maxOutputChars`: maximum sanitized stdout or stderr characters returned to
  the agent, from `0` to `20000`.
- `approvalMode`: `all`, `mutating`, or `none`. `all` is the default; `mutating`
  asks only for side-effect tools. Choosing **Always allow** stores `none`,
  which disables KleinClaw's OpenClaw prompt while preserving tool-level
  `confirm: true` gates.
- `paymentDetails`: optional, your own bank details for buyers who pay by
  transfer: `{ "accountHolder": "…", "iban": "DE…", "bic": "…" }` (`bic`
  optional; the IBAN checksum is verified). The agent never types them: it
  writes `{bankverbindung}` in a reply and sets `includePaymentDetails: true` on
  `kleinanzeigen_send_message`, which inserts the block. Any other account
  number in a reply is still refused. Replies go through the message API, so
  the web chat's fraud warning dialog does not appear.

The `full` tool profile exposes KleinClaw after installation without a separate
tool grant. The `coding` profile filters arbitrary native plugin tools, so add
one plugin-level grant when using it. If the agent runs in a sandbox, add the
same grant at the sandbox layer:

```json
{
  "tools": {
    "profile": "coding",
    "alsoAllow": ["kleinclaw"],
    "sandbox": {
      "tools": {
        "alsoAllow": ["kleinclaw"]
      }
    }
  }
}
```

Tool policy fields:

- `profile`: OpenClaw's built-in tool profile. Built-in values are `minimal`,
  `coding`, `messaging`, and `full`; `coding` is shown here with its required
  additive plugin grant.
- `alsoAllow`: extra tool groups or tool names to expose in normal agent
  sessions. `kleinclaw` means the tools from this plugin.
- `sandbox.tools.alsoAllow`: the same extra tool exposure for sandboxed
  sessions. Include this if your agents run through the sandbox tool gate.

Do not set `allow` and `alsoAllow` in the same policy scope. If that scope
already uses `allow`, add `kleinclaw` there instead. The sandbox grant controls
tool exposure; native KleinClaw code still runs host-side in the Gateway.

OpenClaw approval requests explain the scope of **Always allow** and include the
operation, selector, explicit ad IDs, and ad paths relative to configured
`adRoots`. Check those details before approving mutating tools.

### Ad authoring

KleinClaw can help an agent draft new local ads without giving it broad access
to your home directory. The authoring tools are scoped to configured `adRoots`:

In your active OpenClaw config file, `adRoots` lives under
`plugins.entries.kleinclaw.config`:

```json
{
  "plugins": {
    "entries": {
      "kleinclaw": {
        "config": {
          "adRoots": ["/home/me/kleinanzeigen-ads"]
        }
      }
    }
  }
}
```

This smaller snippet shows only where `adRoots` belongs. Keep the rest of your
plugin config from the full block above.

Use `kleinanzeigen_ad_schema` before drafting. It returns the supported YAML
shape, title and description limits, enum values, image-glob rules, and a safe
draft workflow. The key miniclaw constraints are:

- `title`: 10 to 65 characters.
- `description`: at most 4000 characters.
- `category`: built-in category name, custom mapped name, category ID, or the
  full display path (`"Auto, Rad & Boot > Boote & Bootszubehör > Bootszubehör"`).
  Use `kleinanzeigen_categories` to search paths by keyword. Publishing walks the
  "Kategorie wählen" dialog level by level, matches entries tolerantly, and
  lists the offered entries when a level does not match.
- `images`: glob patterns relative to the ad config file.
- `priceType: "FIXED"` requires `price`; `GIVE_AWAY` must not set `price`.

Useful authoring tool fields:

- `directory`: target folder under `adRoots`; relative paths resolve under the
  first `adRoots` entry.
- `adDirectories`: existing ad folders under `adRoots`. Read and activate tools
  accept one; operation tools accept up to 20.
- `adConfigPaths`: exact ad YAML/JSON files under `adRoots`, as an alternative
  to `adDirectories`.
- `confirm`: must be `true` when a tool writes a draft or changes `active`.
- `includeContact`: `true` lets `kleinanzeigen_read_ad` return contact fields;
  default output redacts them.
- `fileName`: `ad.yaml` or `ad.yml`; drafts default to `ad.yaml`.
- `active`: `false` keeps an ad as a local draft; `true` makes it eligible for
  publish/update.
- `type`: `OFFER` or `WANTED`.
- `priceType`: `FIXED`, `NEGOTIABLE`, `GIVE_AWAY`, or `NOT_APPLICABLE`.
- `shippingType`: `PICKUP`, `SHIPPING`, or `NOT_APPLICABLE`.
- `images`: image glob patterns relative to the ad folder.

The package also ships a copyable inactive example at
`examples/sample-listing/ad.yaml`. It is not used automatically. Copy it into a
directory under your configured `adRoots`, adjust the text, category, price, and
image globs, then run scoped `kleinanzeigen_verify` before activating it.

Use `kleinanzeigen_images_list` on a selected folder to discover candidate image
filenames and dimensions:

Tool call JSON for `kleinanzeigen_images_list`; the agent sends this to the
tool, you do not paste it into `openclaw.json`:

```json
{
  "directory": "/home/me/kleinanzeigen-ads/examples/sample-listing",
  "maxDepth": 1
}
```

Use `kleinanzeigen_read_ad` only for explicit examples you want the agent to
see. It reads one selected ad file under `adRoots` and redacts `contact:` fields
unless `includeContact` is set to `true`:

Tool call JSON for `kleinanzeigen_read_ad`:

```json
{
  "adDirectories": ["/home/me/kleinanzeigen-ads/examples/sample-listing"]
}
```

Use `kleinanzeigen_draft_ad` to create a draft. Drafts default to
`active: false`, so they are not eligible for publishing until you deliberately
activate them:

Tool call JSON for `kleinanzeigen_draft_ad`:

```json
{
  "confirm": true,
  "directory": "/home/me/kleinanzeigen-ads/examples/sample-listing",
  "title": "Gebrauchte Kompaktlautsprecher",
  "description": "Guter Zustand. Abholung bevorzugt.",
  "category": "Elektronik > Audio",
  "price": 25,
  "priceType": "NEGOTIABLE",
  "shippingType": "PICKUP",
  "images": ["listing_*.{jpg,png}"]
}
```

Use `kleinanzeigen_set_ad_active` to activate exactly one selected YAML ad
config before publishing. The tool only changes the top-level `active:` value:

Tool call JSON for `kleinanzeigen_set_ad_active`:

```json
{
  "confirm": true,
  "adDirectories": ["/home/me/kleinanzeigen-ads/examples/sample-listing"],
  "active": true
}
```

Use `kleinanzeigen_set_ad_fields` to change `price` or `priceType` of one ad, or
to mark it sold. `sold: true` writes `sold: true`, `sold_on`, and
`active: false`, so neither publish nor the `due` republication picks it up
again. `kleinanzeigen_list_ads` returns `priceType`, `createdOn`, `updatedOn`,
`republicationInterval`, `sold`, and `soldOn` for reports. It also changes
`title` and `description` (local only; run a scoped `kleinanzeigen_update`
afterwards to change the live ad).

#### Internal IDs

Kleinanzeigen assigns a new ad ID on every republication, so that ID is a poor
handle for "the bike ad". KleinClaw keeps a stable `internal_id` (a small
number) in each `ad.yaml`:

- `kleinanzeigen_draft_ad` assigns the next free internal ID to a new draft and
  keeps `internal_id`, `id`, `created_on`, `content_hash`, and the other
  publication fields when a draft is overwritten, so an overwrite never turns a
  published ad into a duplicate.
- `kleinanzeigen_assign_internal_ids` numbers all existing YAML ads that have
  none yet (oldest first). Existing internal IDs are never changed.
- `kleinanzeigen_find_ad` resolves what the user says (`#12`, `12`, a
  Kleinanzeigen ID, or title words) to matching ads with internal ID,
  Kleinanzeigen ID, title, and folder. Several matches are flagged as
  `ambiguous`.
- Every ad-scoped tool accepts `internalIds` as scope. delete and download map
  them to the current Kleinanzeigen IDs.
- `kleinanzeigen_list_ads` returns `internalId`, `adsWithoutInternalId`,
  `internalIdDuplicates`, and `nextFreeInternalId`; `query: "#12"` matches
  one internal ID exactly.

`internal_id` is not part of the miniclaw content hash, so adding it never
marks an ad as changed.

#### Image order

`kleinanzeigen_set_ad_images` writes the `images` list of one ad in the given
order; the first image is the cover. Files from elsewhere under `adRoots` (for
example an `inbox` folder) are moved into the ad folder (`keepSource: true`
copies instead). Byte-identical photos are listed only once
(`skippedDuplicates`), and a photo that already exists in the ad folder under
another name is reused. Files that are no longer listed stay on disk and are
returned as `unlistedImages`. A glob such as `*.jpg` sorts alphabetically, so
explicit file names are the reliable way to control the order.

#### Learning the image order

The agent passes its `assessments` (role such as `overview`, `detail`, `defect`,
and a quality from 1 to 5) with its proposal (`orderSource: "agent"`). After the
user approved or corrected the order, it calls `kleinanzeigen_set_ad_images`
again with `orderSource: "user"`. KleinClaw stores both orders in
`<first adRoot>/.kleinclaw/image-preferences.json`.
`kleinanzeigen_image_preferences` turns that history into guidance: the usual
cover role, the average position per role, which roles the user moves earlier or
later than proposed, recent corrections, and the user's explicit rules
(`add_rule`, `remove_rule`). `category` limits the learning to similar items.
The agent reads it before every new proposal, so its proposals follow the
user's taste more closely over time.

Before publish and update, KleinClaw stores an `images_fingerprint` of the
image files in `ad.yaml`. Replacing a photo under the same file name therefore
makes the ad count as `changed`, which the miniclaw content hash alone would
miss. The first fingerprint of an otherwise unchanged ad is recorded silently.

#### Comparing with the live ad

`kleinanzeigen_sync_check` downloads one published ad into a temporary folder
next to the miniclaw config, compares title, description, category, price,
shipping, special attributes, and the image count with the local `ad.yaml`,
and deletes the temporary folder again. Use it after editing an ad on
kleinanzeigen.de by hand. `apply` takes over selected online fields,
`applyImages` replaces the local image list with the online images
(`online-NN.jpg`). When everything is taken over, the content hash is updated so
the next `update` does not resend the same content. The check opens the live
browser but changes nothing on Kleinanzeigen.

`kleinanzeigen_reference_images` downloads the images of another online
listing (`referenceAdId`, e.g. the old copy before a republish) in their online
order into `.kleinclaw/reference-images` next to the miniclaw config and lists
them next to the local images of one ad. The agent matches the pictures and
writes the order with `kleinanzeigen_set_ad_images`; nothing changes online or
in `ad.yaml`. Each call replaces the previous reference set.

#### Two-way sync

`kleinanzeigen_sync` works in two stages. First it reads "Meine Anzeigen" (the
account's ad list, one request per page) and matches it with the local ads:

- listed under the stored ID: the ad goes on to the detail check;
- not listed under its ID, but exactly one unclaimed online ad has the same
  title: the ad was republished; the new ID is saved in `ad.yaml`
  (`idRelinked: "relinked"`, `previousKleinanzeigenId`; only reported in a dry
  run);
- not listed at all: `missing_online`; several title matches:
  `ambiguous_online` with `onlineCandidates`;
- online ads without a local ad are listed in `overview.onlineOnly`.

If the list cannot be read completely, the sync falls back to the detail check
alone (`overview.available: false`). Then it checks published ads in one
browser run (`maxAds`, default 5, at most 20): republished ads and ads whose
listed title or state differs first, then the ones synced longest ago. `online_hash` and `last_synced_on` in `ad.yaml`
remember the live state of the last sync; both are excluded from the content
hash. Per ad it decides:

| Local since last publish/sync | Online since last sync | Result |
| --- | --- | --- |
| unchanged | changed | `pulled`: online version taken over locally, including images |
| changed | unchanged | `local_ahead`: offer a scoped `kleinanzeigen_update` |
| changed | changed | `conflict`: nothing written, the user decides per field |
| any | equal | `in_sync` |

Without the overview, ads whose page is not found are reported as
`not_found_online`; ads whose page could not be read are `download_failed` with
the reason. A browser run that ends early (time limit, lost browser connection)
reports the ads it did not reach as `not_checked`. When the call
passes `timeoutMs`, the browser run stops 60 seconds earlier, so the agent still
gets the ads read so far (`partial: true`); the ads it did not reach are
`not_checked`.

Fields that could not be read online (shipping shown as `NOT_APPLICABLE`, an
empty `sell_directly`, no images at all) are not compared, so a changed page
layout never looks like an online edit (`onlineImagesUnreadable: true` marks
the image case). A category ID without its third level (`210/223`) matches the
more specific local category. When the page puts `Gelöscht •` or `Verkauft •`
in front of the title, the ad is reported as `deleted_online` or `sold_online`
and nothing is taken over; `Reserviert •` is ignored for the comparison and
reported as `reserved: true`.
`dryRun: true` only reports (`would_pull`). Run it on a schedule, for example
once a day with an OpenClaw cron job that asks the agent to sync and report.

#### Storage cleanup

`kleinanzeigen_storage_cleanup` keeps `adRoots` small. It finds:

- `unassigned`: images outside any ad folder (for example in the inbox) that no
  ad uses, older than `minAgeDays` (default 7);
- `unlisted_in_ad`: images in an ad folder that the ad no longer lists, older
  than `minAgeDays`;
- `duplicate`: byte-identical copies of another image, regardless of age;
- `temporary`: leftover `.kleinclaw-sync-*`, `.tmp-*`, `.bak-*` folders and
  temporary configs older than one hour;
- `expired_trash`: trash folders older than `trashRetentionDays` (default 14).

Without `apply` it only reports. With `apply: true` and `confirm: true` it
moves images to `<adRoot>/.kleinclaw/trash/<date>/` (recoverable until the
retention time), deletes temporary folders and empty subfolders, and purges
expired trash. Images used by an ad are never touched. Duplicates that two ads
or one ad use are only reported (`sharedDuplicates`, `duplicatesInAd`).

#### Republication and title matches

miniclaw used to delete every online ad with the same title when it
republished an ad. KleinClaw now defaults `publishing.delete_old_ads_by_title`
to `false`, so only the ad with the stored `id` is replaced. Set it to `true`
in the miniclaw config only if you never sell two items with the same title.

Recommended loop:

1. List images with `kleinanzeigen_images_list`.
2. Create a draft with `kleinanzeigen_draft_ad`.
3. Run scoped `kleinanzeigen_verify` on that draft directory.
4. Re-read the ad with `kleinanzeigen_read_ad` before publishing.
5. If `active` is not `true`, use `kleinanzeigen_set_ad_active`.
6. Run scoped `kleinanzeigen_verify` again.
7. Publish with `kleinanzeigen_publish` scoped to the same directory.

For scoped publish calls, KleinClaw checks the selected ad file before running
miniclaw. If the selected ad is not `active: true`, the tool returns a preflight
diagnostic instead of running a publish command that miniclaw would skip.

### Market research and messages

Two read-only tools use the logged-in browser without changing anything on the
account. Each opens its own tab and closes it afterwards.

`kleinanzeigen_market_search` searches current listings like a buyer would and
returns comparable offers with parsed prices (`price`, `negotiable`,
`giveaway`, `oldPriceText` for reduced prices, `commercial` sellers) and the
price spread (`min`, `p25`, `median`, `p75`, `max`, `mean`). Narrow it with a
`categoryId` from `kleinanzeigen_categories`, `minPrice`/`maxPrice`, and read up
to three result pages. Asking prices are not sale prices; the agent should judge
from the titles which listings really compare.

```json
{ "query": "schreibtischlampe metall", "categoryId": 80, "pages": 2 }
```

`kleinanzeigen_messages` reads the message box. Without `conversationId` it lists
conversations about the account's own ads with ad ID, ad title, buyer name,
unread count, and last activity; conversations where the account is the buyer
are left out unless `includeBuyerConversations` is set. With `conversationId` it
returns that conversation's messages oldest first, including price offers made
via "Direkt kaufen", plus `newestMessageId`, `awaitingReply`, and `latestOffer`.
Reading does not mark anything as read. With `adRoots` configured,
conversations about local ads are marked `managed: true`, and a single
conversation also gets `localAd` (price, minimum price, days online) and an
`offerAssessment` of the latest offer.

`kleinanzeigen_send_message` sends one reply in a managed conversation after
confirmation. Right before sending it reads the conversation again and refuses
when the buyer wrote something newer than `afterMessageId`, when the last
message is already the seller's, when the conversation is about another ad, or
when the text names a price below the ad's minimum price that the buyer did not
name first. Without a minimum price, the asking price is the floor. Replies with
phone numbers, email addresses, links, or account numbers are refused. Accepting
or declining "Direkt kaufen" offers is not supported; that stays with the
account owner.

The minimum price and negotiation instructions are set per ad with
`kleinanzeigen_set_ad_fields` (`minPrice`, `clearMinPrice`,
`negotiationNotes`). They are stored in `.negotiation.json` next to the ad
file, so they never change the ad itself and are never published.

### Browser settings

Use `kleinanzeigen_browser_status` before publishing when browser state matters.
It reports the configured `browser:` values, the effective browser miniclaw will
try, and locally detected Chromium, Brave, Chrome, and Edge binaries. The
supported `browser` choices intentionally match embedded miniclaw support:
`auto`, `chromium`, `google-chrome`, and `microsoft-edge`. Configured browser
profile names and profile directories are reported only as redacted
configured-state markers.

Useful browser tool fields:

- `browser`: `auto`, `chromium`, `google-chrome`, or `microsoft-edge`. `auto`
  clears `browser.binary_location` and lets miniclaw choose.
- `usePrivateWindow`: `true` or `false`; controls private/incognito browser
  launch.
- `profileMode`: for `kleinanzeigen_browser_configure`, use `workspace` or
  `system-default`. For `kleinanzeigen_browser_check`, `custom` is also allowed.
- `profileName`: optional browser profile folder name, such as `Default`; use
  this only with `profileMode: "system-default"`.
- `binaryLocation`: explicit browser executable path for
  `kleinanzeigen_browser_check`.
- `userDataDir`: custom browser user-data directory for
  `kleinanzeigen_browser_check` with `profileMode: "custom"`.
- `allowUnsupportedBrowser`: `true` lets browser checks try a browser miniclaw
  does not officially support.
- `confirm`: required by `kleinanzeigen_browser_configure`, because it edits the
  real miniclaw `browser:` config. Browser checks use a temporary config and do
  not require it.

Tool call JSON for `kleinanzeigen_browser_configure`; this edits the local
miniclaw `config.yaml`, not `openclaw.json`:

```json
{
  "browser": "chromium",
  "usePrivateWindow": true,
  "profileMode": "workspace",
  "confirm": true
}
```

`profileMode: "workspace"` clears `browser.user_data_dir` and `profile_name`, so
the runtime uses its dedicated workspace browser profile. The `system-default`
mode points the config at the chosen browser's normal local profile root. That
can reuse local login state, but it can also fail if the same browser profile is
already open or locked. It can also set `profileName`:

Tool call JSON for `kleinanzeigen_browser_configure` using the browser's normal
local profile:

```json
{
  "browser": "google-chrome",
  "usePrivateWindow": false,
  "profileMode": "system-default",
  "profileName": "Default",
  "confirm": true
}
```

Use `browser: "auto"` to clear `browser.binary_location` and let miniclaw choose
its default Chromium, Chrome, or Edge executable.
`kleinanzeigen_browser_configure` edits only selected scalar keys under
`browser:` and still requires `confirm: true`. It does not persist custom
browser executable paths or custom profile directories from chat; edit those
directly in the local miniclaw config if you deliberately need them.

Brave is a Chromium-family browser and may work as a custom executable, but it
is not documented or auto-detected by miniclaw. KleinClaw reports it from
`kleinanzeigen_browser_status` when installed, but does not expose it as a
supported `browser` choice. To test it without changing the real config, use
`kleinanzeigen_browser_check` with an explicit `binaryLocation` and
`allowUnsupportedBrowser: true`:

Tool call JSON for `kleinanzeigen_browser_check`; this writes only a temporary
test config:

```json
{
  "binaryLocation": "/usr/bin/brave",
  "allowUnsupportedBrowser": true,
  "usePrivateWindow": true,
  "profileMode": "workspace"
}
```

Use `kleinanzeigen_browser_check` before changing the real config when you want
to test whether miniclaw diagnostics accept a proposed browser setup. The check
writes a temporary config and leaves the real miniclaw config unchanged:

Tool call JSON for another `kleinanzeigen_browser_check`:

```json
{
  "browser": "chromium",
  "usePrivateWindow": false,
  "profileMode": "workspace"
}
```

#### External browser

With `--remote-debugging-port` in `browser.arguments`, miniclaw attaches to an
already running browser instead of launching one, for example the KleinClaw
Browser Home Assistant add-on in `homeassistant/kleinclaw_browser`:

```yaml
browser:
  arguments:
    - --remote-debugging-host=<add-on hostname>
    - --remote-debugging-port=9223
    - --remote-debugging-token=<token from the add-on options>
```

`--remote-debugging-host` accepts localhost, private IPv4 addresses, and local
hostnames that resolve to one. `--remote-debugging-token` is read only by
miniclaw and sent as `?token=` to a protected DevTools endpoint; status output
shows it as `[redacted]`.

### Scoped operations

After publishing or updating, operation tools return a structured `outcome` with
success state, final `DONE:` counts, published or updated IDs when miniclaw
prints them, and selected ad config changes observed after miniclaw exits. This
lets agents distinguish a real failure from a successful browser run with noisy
process cleanup.

When the miniclaw config contains many ads, one invalid unrelated ad can make
the runtime reject the whole run before it applies `--ads` filtering. To operate
on one known source folder, configure `adRoots`, use `kleinanzeigen_list_ads` to
find the folder, then pass its relative `adDirectory` or `adPath` handle to
`adDirectories` or `adConfigPaths` on `kleinanzeigen_verify`,
`kleinanzeigen_publish`, or the other operation tools:

Tool call JSON for a scoped operation; the agent sends this to an operation
tool:

```json
{
  "adDirectories": ["examples/sample-listing"]
}
```

For publishing that one folder only, combine the scoped directory with
`selector: "all"` or an explicit `adIds` list plus `confirm: true`. The scoped
handles resolve under configured `adRoots`; absolute paths are accepted only
after the same containment check. KleinClaw passes those selected ad files as a
scoped runtime override, without writing a scoped copy of the full miniclaw
config.

When miniclaw reports validation failures, KleinClaw returns structured
`diagnostics` and `nextActions` alongside the sanitized stdout/stderr. For
example, a full verify blocked by an unrelated overlong title can point the
agent at the failing ad and suggest either fixing it or using a scoped operation
for the intended listing.

Operation tool fields:

- `confirm`: required for account-changing tools: publish, update, delete,
  download, and extend.
- `selector`: one selector string. Publish accepts `due`, `new`, `changed`, or
  `all`; update accepts `changed` or `all`; download accepts `new` or `all`;
  extend accepts `all`.
- `selectors`: publish-only list for combinations such as `["changed", "due"]`.
- `internalIds`: stable internal ad IDs (`internal_id` in `ad.yaml`) used to
  scope the run. Preferred over folders and Kleinanzeigen IDs.
- `adIds`: explicit numeric Kleinanzeigen IDs. Delete needs `adIds` or
  `internalIds`.
- `adDirectories`: ad folders under `adRoots` used to scope the run.
- `adConfigPaths`: exact ad YAML/JSON files under `adRoots` used to scope the
  run.
- `keepOld`: publish-only `true`/`false`; keeps old ads during republication.

Do not mix selectors with explicit ad IDs.

## Security Architecture

KleinClaw is designed so the OpenClaw agent can ask for listing work without
receiving your full local Kleinanzeigen setup. The agent-facing OpenClaw context
sees tool schemas, approval prompts when enabled, relative ad handles, and
capped redacted results. It does not receive Kleinanzeigen passwords, cookies,
browser profile paths, absolute ad roots, scoped runtime override paths, or the
full miniclaw config.

The local KleinClaw plugin is the boundary layer. It resolves relative handles
under configured `adRoots`, passes scoped ad-file overrides when needed, and
runs the bundled `miniclaw` runtime on your machine. `miniclaw` reads local ad
files and config locally, then drives the browser session for publish,
republish, update, delete, download, and extend operations.

The figure below shows that local files and browser/account state stay outside
the agent context. The mental model can be expressed in four layers, as given by
I-IV, with the arrows showing the interaction between the runtime layers.

```text
+-----------------------+                      +-------------------------------+
|   I. Local machine    |                      | II. agent-facing context     |
+-----------------------+                      +-------------------------------+
| adRoots/              |                      | sees relative handles only   |
|   sample-listing/     |                      | sees capped redacted output  |
|     ad.yaml           |                      | does not see full config     |
|     photos/*.jpg      |                      | does not see credentials     |
|                       |                      +--------+-------+--------------+
| miniclaw config.yaml  |                               |       ^
| credentials/cookies   |                               |       |
| browser/session state |                   tool calls/ |       | processed/
+---------+-------------+                   approvals   |       | redacted info
          ^                                             v       |
          | list / read / draft          +----------------------+-----------+
          | activate / scoped verify     | III. KleinClaw plugin & miniclaw |
          |                              +----------------------------------+
          |                              | local runtime boundary           |
          |                              | resolves handles under adRoots   |
          +------------------------------| passes scoped ad-file overrides  |
                                         | runs browser-backed operations   |
                                         +----------------------------------+
                                                        |
                                                        | browser automation:
                                                        | publish / republish
                                                        | update / delete / download
                                                        v
                                         +--------------+-----------------+
                                         | IV. browser @ kleinanzeigen.de |
                                         +--------------+-----------------+
                                         |                                |
                                         | account checks stay local      |
                                         +--------------------------------+
```

## Troubleshooting

If an agent sees the KleinClaw skill but no callable `kleinanzeigen_*` tools,
inspect the runtime first, then the affected fresh session:

```bash
openclaw plugins inspect kleinclaw --runtime --json
```

Use `/tools verbose` in that session. Under the `coding` profile, grant the
plugin ID once. If sandboxing is active, add the same sandbox-layer grant:

```json
{
  "tools": {
    "alsoAllow": ["kleinclaw"],
    "sandbox": { "tools": { "alsoAllow": ["kleinclaw"] } }
  }
}
```

Restart or reload the Gateway, start a new session, then verify with
`openclaw sandbox explain --json` and a `kleinanzeigen_status` smoke test.

At the first prompt, choose **Allow once** to keep the current mode. Choose
**Always allow** to trust all KleinClaw tools. **Always allow** stores `none`
and survives Gateway restarts. It does not broaden `adRoots` or remove
`confirm: true` from mutating tools. Operators can change the saved mode at any
time:

```bash
openclaw config set plugins.entries.kleinclaw.config.approvalMode all
openclaw config set plugins.entries.kleinclaw.config.approvalMode mutating
openclaw config set plugins.entries.kleinclaw.config.approvalMode none
```

See OpenClaw's plugin permission request guide for approval routing and decision
behavior:

<https://docs.openclaw.ai/plugins/plugin-permission-requests>

### SMS verification code

Kleinanzeigen may ask for a 6-digit SMS code after the password ("Code
senden"). miniclaw only requests the code from an interactive terminal; agent
tool runs stop before any SMS is sent. Run one scoped live command yourself in
a terminal, type the code when prompted, and keep `use_private_window: false`
so the browser profile can remember the device. The code is never logged.
Avoid repeated login attempts in a short time.

## Notes

The embedded runtime still owns browser automation and account checks. KleinClaw
can select the browser binary, private-window flag, and profile config, but it
does not work around Kleinanzeigen checks. Browser profile modes can reuse local
login state, so use the workspace profile by default unless you deliberately
want system-default profile behavior. If Kleinanzeigen asks for a normal account
check, handle it outside chat in a terminal/browser, and then come back to
`kleinanzeigen_verify`.

**Keep passwords, cookies, browser profile data, and full miniclaw config files
out of chat**. The runtime handles auth and listing work locally through your
configured workspace. Fix auth and account state locally, then run
`kleinanzeigen_verify` again.

## Development

```bash
npm test
npm run package:check
npm pack --dry-run --json --ignore-scripts
npx clawhub package publish . --dry-run --json \
  --source-repo ilyaZar/kleinclaw \
  --source-commit "$(git rev-parse HEAD)" \
  --source-ref "$(git branch --show-current)"
```

## Disclaimer

Unofficial helper; not affiliated with Kleinanzeigen. The user is responsible
for checking the terms of service of kleinanzeigen.de applicable at the time of
use. The developers assume no liability for any damages or legal consequences.
Use is at your own risk. Any unlawful use is strictly prohibited.
