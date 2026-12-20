# Changelog

## 0.5.27 - 2026-12-20

- hung-tab recovery opens the fresh tab before it closes the hung one. Closing
  the last tab first made Chromium exit and the browser add-on restart it in
  the middle of the run

## 0.5.26 - 2026-12-20

- update: after "Anzeige speichern" Kleinanzeigen now offers a paid
  "Top-Anzeige" dialog. KleinClaw takes the free way out ("Ohne Top-Anzeige
  weiter"; any "Ohne … weiter" button) instead of waiting until the update
  is reported as uncertain

## 0.5.25 - 2026-12-20

- the browser session closes tabs that do not answer within 8 seconds (a hung
  renderer after an earlier run) and opens a fresh tab. Before, every later
  run failed with "Page navigation did not commit"
- helper skill: retry an uncertain update and a hung-tab error once on its own

## 0.5.24 - 2026-12-20

- helper skill: find old copies and duplicates of an ad from `previous_ids` and
  the ID log on your own instead of asking the user for the IDs

## 0.5.23 - 2026-12-20

- new tool `kleinanzeigen_reference_images`: downloads the images of another
  online listing (`referenceAdId`, e.g. the old copy before a republish) in
  online order into `.kleinclaw/reference-images` and lists them next to the
  local images of one ad, so the agent can restore an image order with
  `kleinanzeigen_set_ad_images` and a scoped `kleinanzeigen_update`
- helper skill: how to restore a lost image order, and to do it before the old
  listing is deleted

## 0.5.22 - 2026-12-20

- every ad ID handed out or deleted is logged in
  `.kleinclaw/ad-id-log.jsonl` next to config.yaml (JSONL: `at`, `event`
  published/updated/deleted/delete-not-found/delete-failed, `id`,
  `previousId`, `title`, `adFile`, `error`). Writing the log never breaks a run
- ad.yaml keeps earlier IDs of a listing in `previous_ids` after a republish;
  the field does not change the content hash and survives draft updates

## 0.5.21 - 2026-12-20

- `kleinanzeigen_delete` takes `onlineAdIds` for listings that exist only
  online (the old copy after a republish, duplicates). miniclaw
  (`delete --online-ads=…`) deletes only IDs that are published on the
  account; the plugin refuses IDs that a local ad file still tracks, so the
  current listing cannot be deleted this way. Local ad files stay untouched
- helper skill: after a "new ad is live, but old ad … was not deleted" warning,
  delete the old listing with `onlineAdIds` instead of asking the user to do
  it by hand

## 0.5.20 - 2026-12-20

- publish never republishes an ad that is already live. Waiting for the
  result and deleting the old ad now run after the attempt loop; a failure
  there becomes a `Publish warning: … new ad is live, but old ad <id> was not
  deleted` line instead of a retry. Before, a failed old-ad deletion retried
  the whole publish and created duplicates
- deleting ads reads the CSRF token from the page scripts
  (`webContext.csrfToken`); `<meta name="_csrf">` is gone from
  "Meine Anzeigen" and stays only as a fallback
- helper skill: republish means new ad plus deleting the old one (never
  extend, it costs money), how to read the new warning, Basis is automatic

## 0.5.19 - 2026-12-20

- package page, verified live: the page draws the package selection from
  React state. A real mouse click on the Basis label turns "Weiter" into
  "Anzeige aufgeben"; a radio that is only checked in the DOM made that click a
  no-op. miniclaw now unchecks such a radio the way React tracks it, clicks
  the Basis label with a real mouse click, waits for an enabled "Anzeige
  aufgeben" and re-checks Basis before clicking. Script clicks remain as
  fallbacks; the 0.5.18 prototype-setter reset is gone

## 0.5.18 - 2026-12-20

- package page: Basis is now selected in up to four ways until "Anzeige
  aufgeben" appears: a JS click that first clears the pre-set checked state
  (so React sees a real change), a real CDP mouse click on the Basis radio,
  one on the "Basis Paket" title, and a click on the card. Right before
  publishing, miniclaw re-checks that Basis is selected and nothing paid
- a selected paid package aborts at once (`PackageSelectionError (paid)`)
- if the publish button never appears, the error lists the package page
  structure (radio names/states, button labels) for diagnosis; that page holds
  no personal data
- Windows: test suite green, LF checkout via `.gitattributes`, agent-facing
  relative paths always use "/"

## 0.5.17 - 2026-12-20

- package page: the publish button reads "Weiter" until the page has
  registered the Basis package, and only then "Anzeige aufgeben". miniclaw now
  clicks Basis via radio, label and card in turn and waits for "Anzeige
  aufgeben" after each try. It never clicks "Weiter"; if the button does not
  appear, the attempt aborts with `PackageSelectionError`
- a missing package page after "Nächster Schritt" is now a clear
  `PackageSelectionError` instead of "submission may have succeeded"

## 0.5.16 - 2026-12-20

- publishing follows the new Kleinanzeigen two-step flow: "Nächster Schritt",
  then the package page. miniclaw selects the free Basis package, checks that
  no paid package is selected and only then clicks publish. If Basis cannot be
  confirmed, the attempt aborts with `PackageSelectionError` and nothing is
  published. Forms without the extra step keep the old submit button

## 0.5.15 - 2026-12-20

- publish and update without explicit scope (selectors `due`, `new`,
  `changed`, `all`) pass every `ad.yaml` under `adRoots` plus whatever the
  `ad_files` patterns of `config.yaml` match. Before, ads named `ad.yaml` were
  invisible to these runs when `config.yaml` only had the default `ad_*`
  pattern, so the scheduled `due` run always reported nothing due
- miniclaw prints one line per retried or failed publish/update attempt with
  the error, so a failed ad no longer ends with only "1 failed after retries"
- `kleinanzeigen_list_ads` reports `effectiveRepublicationInterval` (own value
  or `ad_defaults`), `ageDays` and `dueForRepublication`
- quick tools accept an optional `timeoutMs` instead of rejecting the call

## 0.5.14 - 2026-12-01

- sync works in two stages. Stage 1 reads "Meine Anzeigen" (new read-only
  miniclaw command `own-ads`, strict: an incomplete list fails instead of
  leaving ads out) and matches it with the local ads:
  - an ad whose stored ID is gone but whose title matches exactly one unclaimed
    online ad was republished: the new ID is saved in `ad.yaml`
    (`idRelinked`, `previousKleinanzeigenId`; dry run only reports it). Before,
    such ads showed up as `deleted_online` because the old ID's page says
    "Gelöscht"
  - ads not listed at all are `missing_online` (reliable), several title
    matches `ambiguous_online`
  - online ads without a local ad are listed in `overview.onlineOnly`
  - each checked ad carries its `onlineState` from the list
- stage 2, the detail check, only covers listed ads; republished ads and ads
  whose listed title or state differs come first
- without a readable list the sync works as before (`overview.available:
  false`)

## 0.5.13 - 2026-11-27

- sync: when the browser run ends early (lost browser connection, browser
  restart, crash), ads it did not reach are `not_checked` instead of
  `not_found_online`, and the result is `partial`. Before, a restarted browser
  made every remaining ad look missing online

## 0.5.12 - 2026-11-22

- new plugin setting `paymentDetails` (`accountHolder`, `iban`, optional
  `bic`; IBAN checksum verified): your own bank details for buyers who pay by
  transfer
- `kleinanzeigen_send_message`: `includePaymentDetails: true` replaces
  `{bankverbindung}` in the text with the configured bank details (appended if
  the placeholder is missing). The agent never types them; any other account
  number, phone number, email, or link is still refused. The reply goes
  through the message API, so the web chat's fraud warning dialog does not
  appear
- miniclaw `send-message`: `--allow-text=<TEXT>` exempts exactly that block
  from the content checks
- skill: bank transfer only after the user agreed for this buyer; replies never
  through the browser's web chat, warnings are never clicked through

## 0.5.11 - 2026-11-21

- sync: `shipping_costs` is not compared when the local ad uses carriers
  (`shipping_options`, e.g. `DHL_5`); Kleinanzeigen sets that price itself and
  shows the cheapest one (`Versand ab 7,69 €`), so a carrier price change is no
  online edit
- sync: taking over a changed `shipping_type` (`PICKUP` to `SHIPPING`) also
  takes over the online `shipping_costs` and `shipping_options`, so the local
  ad does not end up with shipping but no price or carrier

## 0.5.10 - 2026-11-21

- miniclaw download reads the ad page layout of 2026-11 (gallery next to
  `#viewad-main-info`):
  - images: the ad images in page order (large `$_59` variant); thumbnails of
    the seller's other ads and of similar ads are left out
  - shipping: the shipping line in `#viewad-main-info` (`+ Versand ab 7,69 €`,
    `Nur Abholung`)
  - creation date: the date span in `#viewad-main-info`
  - the old selectors are still tried first
- with images and shipping readable again, `kleinanzeigen_sync` compares them
  again; run it with `dryRun: true` first

## 0.5.9 - 2026-11-21

- `kleinanzeigen_sync` / `kleinanzeigen_sync_check`: the page structure is
  saved to `.kleinclaw/diagnostics/page-structure-<time>.json` next to the
  miniclaw `config.yaml` (the five newest are kept); `pageDiagnostics` now
  names the file and the missing parts per ad instead of carrying the whole
  structure, which the agent runtime cut off
- miniclaw download: with `MINICLAW_PAGE_STRUCTURE_DIR` set, the page
  structure goes to `page-structure-<id>.json` there instead of stderr
- sync: `deleted_online` / `sold_online` tells the agent that Kleinanzeigen
  shows a sold ad as `Gelöscht` too and to mark a sold item with
  `kleinanzeigen_set_ad_fields` (`sold: true`), so the sync skips it

## 0.5.8 - 2026-11-21

- miniclaw download: when the gallery, the shipping line, or the creation date
  cannot be read, or the title starts with a state label, the download prints
  `Page structure for ad <id>: ...` on stderr: where ad images, the shipping
  line, dates, and state labels sit on the page (element paths and at most 60
  characters of label text, never the description); this finds the selectors
  of the logged-in ad page
- `kleinanzeigen_sync` / `kleinanzeigen_sync_check`: `pageDiagnostics` passes
  that structure on per Kleinanzeigen ID

## 0.5.7 - 2026-11-20

- `kleinanzeigen_sync` / `kleinanzeigen_sync_check`: fields that could not be
  read online (shipping `NOT_APPLICABLE`, empty `sell_directly`, no images) are
  no longer reported as online edits; before, a dry run proposed to overwrite
  the local category and shipping type with these placeholder values
- sync: a category ID without its third level (`210/223`) matches the local
  category `... > Ersatz- & Reparaturteile` (`210/223/ersatz_reparaturteile`)
- sync: `Gelöscht •` / `Verkauft •` in front of the online title gives
  `deleted_online` / `sold_online` and nothing is taken over; `Reserviert •` is
  ignored for the comparison (`reserved: true`); a title taken over never
  keeps the label
- miniclaw download: the security overlay on the ad page is probed briefly
  instead of waiting about 24 seconds on every ad

## 0.5.6 - 2026-11-20

- miniclaw download: the creation date is read best effort; when neither the
  old XPath nor `#viewad-extra-info > div:nth-child(1) > span:nth-child(2)`
  exists, the first German date in `#viewad-extra-info` is used, otherwise
  `created_on` stays empty instead of failing the download

## 0.5.5 - 2026-11-20

- miniclaw download: optional fields on the ad page (street, phone, contact
  name, price, shipping, gallery, the old creation-date XPath) are checked once
  and briefly; before, every missing field waited through all retries (about
  24 seconds), which made five ads take more than ten minutes
- `kleinanzeigen_sync` and `kleinanzeigen_sync_check`: the browser run stops
  60 seconds before the requested `timeoutMs`, so the agent gets the ads read so
  far (`partial: true`); ads that were not reached are `not_checked` instead of
  `not_found_online`

## 0.5.4 - 2026-11-20

- miniclaw download: one unreadable ad page no longer stops the whole run; the
  other ads are still downloaded and `DONE:` reports `(N failed)`; a lost
  browser connection still stops the run
- miniclaw download: the seller's contact box is read best effort; a changed
  layout (`No HTML element found with CSS class 'iconlist-text'`) leaves the
  contact name out instead of failing the download
- `kleinanzeigen_sync`: ads that could not be downloaded are reported as
  `download_failed` with the reason instead of `not_found_online`

## 0.5.3 - 2026-11-20

- browser tools (publish, update, delete, download, extend, verify, sync,
  sync check, market search, messages, send message, browser check) accept
  `timeoutMs` and ask the agent to pass 600000: the Codex agent harness stops
  plugin tool calls after 90 seconds otherwise, while the browser run continues
  in the background
- `kleinanzeigen_sync`: `maxAds` defaults to 5 (maximum 20)
- helper skill: pass `timeoutMs`, and check the local ad before repeating an
  action after a harness timeout

## 0.5.2 - 2026-11-20

- `kleinanzeigen_status`: `pluginVersion` reports the installed KleinClaw version,
  `runtimeVersion` the embedded miniclaw runtime (`version` stays the runtime
  version for compatibility)

## 0.5.1 - 2026-11-20

- add `kleinanzeigen_sync`: compare up to 20 published ads with Kleinanzeigen in one
  browser run; online changes are taken over locally when the local ad is
  unchanged since the last publish or sync, local changes are reported as
  `local_ahead`, changes on both sides as `conflict`; `online_hash` and
  `last_synced_on` in `ad.yaml` remember the last live state (excluded from the
  content hash)
- add `kleinanzeigen_storage_cleanup`: report or move images that belong to no
  ad, byte-identical duplicates, and leftover temporary folders to
  `<adRoot>/.kleinclaw/trash/<date>`; purge the trash after a retention time
- `kleinanzeigen_set_ad_images`: moves inbox photos instead of copying them
  (`keepSource` keeps them), skips byte-identical duplicates, reuses an identical
  file already in the ad folder, and records `assessments` and `orderSource`
- add `kleinanzeigen_image_preferences`: learns the user's preferred image order
  from approved and corrected proposals, plus explicit image rules

- live browser runs (publish, update, delete, download, extend, sync check) use
  the new plugin setting `liveTimeoutMs` (default 10 minutes) instead of the
  2-minute `timeoutMs`
- miniclaw: the wait for the "ad is being checked" page after a successful
  submit (`timeouts.publishing_result`) now defaults to 20 seconds instead of
  5 minutes; the new ad ID is already saved at that point
- a publish or update that times out without success evidence is marked
  `uncertain` with next steps that prevent a duplicate publication

- internal ad IDs: `internal_id` in `ad.yaml` is the stable reference for an
  ad across republications; `kleinanzeigen_draft_ad` assigns it, the new
  `kleinanzeigen_assign_internal_ids` numbers existing ads, and every
  ad-scoped tool accepts `internalIds` (delete and download map them to the
  current Kleinanzeigen IDs); `internal_id` is excluded from the content hash
- add `kleinanzeigen_find_ad`: resolve an ad by internal ID, Kleinanzeigen ID,
  or title words and flag ambiguous matches
- `kleinanzeigen_list_ads`: `internalId`, `adsWithoutInternalId`,
  `internalIdDuplicates`, `nextFreeInternalId`, and `query: "#12"`
- `kleinanzeigen_draft_ad`: overwriting a draft keeps `internal_id`, `id`,
  `content_hash`, and the other publication fields, so it no longer turns a
  published ad into a duplicate on the next publish
- add `kleinanzeigen_set_ad_images`: set the image order of one ad and copy
  photos from an inbox folder under `adRoots`
- publish and update store an `images_fingerprint`, so swapped image files
  with unchanged names count as `changed`
- `kleinanzeigen_set_ad_fields`: `title` and `description`
- add `kleinanzeigen_sync_check`: download one published ad temporarily,
  compare it with the local ad, and optionally take over the online version;
  miniclaw `download` accepts `--download-dir`
- miniclaw: `publishing.delete_old_ads_by_title` now defaults to `false`, so a
  republication no longer deletes other ads that share the title
- operation outcomes name the internal ID and the previous Kleinanzeigen ID
  after a republication
- helper skill: internal IDs, several ads in one conversation, image order,
  changing published ads, and sync after edits on the website

## 0.5.0 - 2026-11-15

- add `kleinanzeigen_send_message`: replies in conversations about local ads;
  re-reads the conversation right before sending and refuses when the buyer
  wrote something newer, when it is the buyer's turn, when the conversation is
  about another ad, or when the reply names a price below the ad's minimum
  price (asking price when none is set); refuses phone numbers, email
  addresses, links, and account numbers; marks the conversation read
- `kleinanzeigen_set_ad_fields`: `minPrice`, `clearMinPrice`, and
  `negotiationNotes`, stored in `.negotiation.json` next to the ad
- `kleinanzeigen_messages`: `managed` marker for conversations about local ads,
  `newestMessageId`, `awaitingReply`, `latestOffer`, `offerStatus`, `paid`, and
  for local ads `localAd` and `offerAssessment`
- `kleinanzeigen_list_ads` shows stored negotiation settings
- helper skill: buyer conversations and negotiation guide (judging offers,
  countering, several buyers, scams, what needs the user, schedule)

## 0.4.0 - 2026-11-09

- add `kleinanzeigen_market_search`: reads current listings for a query
  (optionally by category, price range, up to three pages) in the browser and
  returns parsed prices with the price spread (min, quartiles, median, max)
- add `kleinanzeigen_messages`: lists conversations about the account's own
  ads and reads single conversations including price offers; read-only, leaves
  buyer-side conversations out unless asked
- add `--remote-debugging-token` for protected DevTools endpoints; miniclaw
  sends it as `?token=`, never prints it, and stops at once on HTTP 401/403
- KleinClaw Browser add-on 0.4.0: the DevTools port 9223 requires the new
  `cdp_token` option (locked while it is empty), and noVNC accepts only Home
  Assistant ingress connections

## 0.3.0 - 2026-11-09

- add the **KleinClaw Browser** Home Assistant add-on (visible Chromium with
  noVNC, persistent profile, DevTools proxy reachable by add-on hostname); the
  repository root is now installable as a Home Assistant add-on repository
- let miniclaw attach to a browser in a sibling container (private IPv4 or
  local hostname) and transfer upload images as bytes to remote browsers
- support the new "Kategorie wählen" dialog by walking the category path level
  by level; add `kleinanzeigen_categories` to search categories by name
- add `fillOnly` to `kleinanzeigen_publish` to fill the form without submitting
- add `kleinanzeigen_set_ad_fields` for price, price type, sold state and
  recording the ID of an ad published by hand
- show connect mode in `kleinanzeigen_browser_status` and skip local binary
  checks in `kleinanzeigen_browser_check` when attaching to an external browser
- add a selling routine reference to the helper skill

## 0.2.4

- stop with a clear "do not retry for 24 hours" message when Kleinanzeigen
  shows "IP-Bereich vorübergehend gesperrt" after the password step

## 0.2.3

- handle the Kleinanzeigen "Code senden" SMS challenge after the password step:
  request the code, let the account owner type it in an interactive terminal,
  enter and submit it; without a terminal no code is requested
- recognize the English "Send code" page as well
- stop with a clear message when a captcha appears after the password step
- prefer Auth0's primary submit button over "resend code" and tick "remember
  this device" when offered
- print the code page structure (no field values) when the code field is not
  found, and the login page structure (headings, error messages, language) when
  the post-password step stays inconclusive
- persist an explicit **Always allow** choice in the existing `approvalMode`
- keep approval descriptions within the supported OpenClaw request limit

## 0.2.2

- make the readme easier to follow for first-time KleinClaw users
- explain where OpenClaw plugin config and tool policy snippets belong
- document common config fields and allowed values near their examples
- publish a matching GitHub and Clawhub release after the 0.2.1 Clawhub-only
  release drift

## 0.2.1

- make live listing and browser automation impact explicit in published metadata
  and helper guidance
- require plugin approval routing by removing the no-approval mode
- restrict persistent browser configuration to supported browser/profile choices
- keep publish-error diagnostics sparse and avoid storing ad payloads or page
  captures

## 0.2.0

### Changed

- replace the external `kleinanzeigen-bot` command dependency with the embedded
  TypeScript `miniclaw` runtime
- keep the browser automation model inside the package with CDP-style Chromium
  control, local browser profile handling, and the existing KleinClaw approval
  gates
- make embedded miniclaw defaults use miniclaw app names and local schema hints
- switch package metadata to AGPL-3.0-or-later for the embedded derived code

### Removed

- remove the old `cliPath`/external executable configuration surface from the
  OpenClaw plugin config
- remove unused embedded miniclaw resource files from the published package
- avoid Python, Playwright, and upstream bot package dependencies in the
  ClawHub package

### Verified

- package checks assert that the npm lockfile, packed runtime files, generated
  default config, and plugin config schema no longer expose the stale external
  runtime surface
- VM release testing proved the packaged branch can run, publish, and delete
  through embedded miniclaw from an isolated Omarchy guest

## 0.1.6

- add a concise troubleshooting section for sandboxed routed agents
- align package and OpenClaw plugin metadata for the next ClawHub release

## 0.1.5

- document sandbox tool-policy exposure for routed agents
- align package and OpenClaw plugin metadata for the next ClawHub release

## 0.1.4

- render readme images on package pages
- keep unused image assets out of the package

## 0.1.3

- ship the helper skill inside the plugin package
- verify packaged files before publishing

## 0.1.2

- delegate local command execution to the OpenClaw runtime command helper

## 0.1.1

- require OpenClaw 2026.5.3 beta or newer for ClawHub npm-pack installs

## 0.1.0

Initial KleinClaw package.

- registers typed OpenClaw tools for a local Kleinanzeigen helper workflow
- keeps credentials and full config contents outside the plugin
- scopes ad reads, drafts, and operations to configured ad roots
- defaults drafts to inactive and blocks scoped publish for inactive ads
- adds approval prompts, confirm flags, output caps, and redaction
- includes browser status/config/check helpers for browser settings
