## Publish Result Caveats

- Check the structured `outcome` first. Success evidence can include `DONE:`
  counts, published or updated IDs, selected ad config changes observed after
  miniclaw exits, or another explicit success signal returned by KleinClaw.
- If the structured result is empty, times out, reports a noisy process exit, or
  stops after browser interaction, do not assume failure automatically.
- If the result is unclear, tell the user what happened and suggest checking the
  listing on Kleinanzeigen or rerunning a scoped list, verify, or download when
  appropriate.
- `succeeded_with_process_timeout` means the ad is online and its ID is saved;
  report it as success.
- `timed_out` with `uncertain: true` after publish: the ad may be online
  without its new ID saved locally. Never publish it again in that state. Ask
  the user to look at "Meine Anzeigen", or run `kleinanzeigen_download` with
  `selector: "new"` to find online ads missing locally, then record the ID with
  `kleinanzeigen_set_ad_fields` `publishedAdId`.
- `PublishSubmissionUncertainError` after `kleinanzeigen_update`: the edit may
  or may not be saved. An update keeps the Kleinanzeigen ID, so running the
  same scoped update once more is safe and creates no duplicate. Do that
  before asking the user to check by hand.
- `TimeoutError: Page navigation did not commit`: the browser tab hung.
  KleinClaw closes hung tabs at the start of the next run, so retry the same
  call once. Only if it fails again, tell the user and quote the error.
- Always pass `timeoutMs: 600000` to tools whose description asks for it
  (publish, update, delete, download, extend, verify, sync, sync_check, market
  search, messages, browser check). Without it some agent harnesses stop the
  call after 90 seconds and report a timeout although the browser run goes on
  in the background and may still publish the ad.
- After such a harness timeout, never repeat the action right away. Wait a few
  minutes, then check the local ad (`kleinanzeigen_read_ad`: did `id` or
  `updated_on` change?) before doing anything else.
- Publish one ad per call. Several ads in one call add up and make a timeout
  more likely.
- Treat `Approval timed out` as an OpenClaw/tool approval timing issue, not as a
  Kleinanzeigen runtime failure. Retry only after the user confirms again.
- Republishing an ad is meant to create a new listing and delete the old one
  (the free way to push an ad up again). Never switch to `kleinanzeigen_extend`
  for that: extending costs money.
- `Publish warning: <title>: new ad is live, but old ad <id> was not deleted`
  means the publish worked and only the cleanup failed. Do not publish again.
  Delete the old listing yourself: `kleinanzeigen_delete` with
  `onlineAdIds: ["<old id>"]` (after the user confirms). Then tell the user.
  If the image order matters, restore it from the old listing first
  (`kleinanzeigen_reference_images`, see Image order); after deleting it the
  old order is gone.
- `onlineAdIds` is for listings that exist only online: the old copy after a
  republish, or duplicates. Find them with `kleinanzeigen_download`
  `selector: "new"` (online ads missing locally) or by asking the user. The
  tool refuses IDs that a local ad still tracks, so the current listing (the
  `id` in its ad.yaml) can never be deleted this way. Never use `adIds` for
  duplicates: that path deletes the tracked listing.
- Every published and deleted ad ID is logged in `.kleinclaw/ad-id-log.jsonl`
  next to config.yaml (one JSON line per event: published, updated, deleted,
  delete-not-found, delete-failed, with old and new ID). The ad.yaml keeps
  earlier IDs in `previous_ids`. Use both to find old copies and duplicates.
- To find the leftovers of one ad yourself, never ask the user for IDs first:
  collect `previous_ids` from its ad.yaml plus every `id` and `previousId` in
  the log whose `adFile` is this ad. Every one of them except the current `id`
  is an old copy or a duplicate. Before deleting, check that it is still
  online (the tool skips IDs that are not on the account).
- The free Basis package is chosen automatically on the package page. Never ask
  the user which package to use.
