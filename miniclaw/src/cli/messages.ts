import { type Command, type CommandPlan } from "./types.js";

export function noAdsMessage(command: Command | string): string | null {
  switch (command) {
    case "publish":
      return "DONE: No new/outdated ads found.";
    case "update":
      return "DONE: No changed ads found.";
    case "delete":
      return "DONE: No ads to delete found.";
    case "extend":
      return "DONE: No ads found to extend.";
    case "update-content-hash":
      return "DONE: No active ads found.";
    default:
      return null;
  }
}

export function printDoneBlock(message: string): void {
  console.error("############################################");
  console.error(message);
  console.error("############################################");
}

export function printDiagnosticLine(status: string, message: string): void {
  if (message.startsWith("===") || message.startsWith("  ")) {
    console.error(message);
    return;
  }
  console.error(`(${status}) ${message}`);
}

export function browserCommandMessage(plan: CommandPlan): string {
  if (plan.command === "download") {
    return (
      "download requires browser automation; rerun with " +
      "--allow-live-browser after confirming the account side effect."
    );
  }

  const count = plan.selectedCount ?? plan.selectedAds.length;
  const plural = count === 1 ? "ad" : "ads";
  return (
    `${plan.command} selected ${count} ${plural}, ` +
    "but browser automation is gated. Rerun with --allow-live-browser " +
    "after confirming the account side effect."
  );
}

function pluralizedAds(count: number): string {
  return `${count} ${count === 1 ? "ad" : "ads"}`;
}

export function sideEffectDoneMessage(
  command: Command | string,
  succeeded: number,
  failed: number,
): string {
  if (command === "publish") {
    const message = `DONE: (Re-)published ${pluralizedAds(succeeded)}`;
    return failed > 0
      ? `${message} (${failed} failed after retries)`
      : message;
  }
  if (command === "update") {
    const message = `DONE: Updated ${pluralizedAds(succeeded)}`;
    return failed > 0
      ? `${message} (${failed} failed after retries)`
      : message;
  }
  return `DONE: Processed ${pluralizedAds(succeeded)}`;
}

export interface AttemptFailureEvent {
  adId?: number | null;
  attempt?: number;
  errorMessage?: string;
  errorName?: string;
  status: string;
  title: string;
}

/**
 * One line per retried or failed attempt, so callers see why an ad failed
 * instead of only the failure count in the DONE block.
 */
export function attemptFailureLines(
  events: readonly AttemptFailureEvent[],
): string[] {
  const lines: string[] = [];
  for (const event of events) {
    const reason = [event.errorName, event.errorMessage]
      .filter((part) => typeof part === "string" && part.trim())
      .join(": ") || "unknown error";
    if (event.status === "old-ad-not-deleted") {
      // The new ad is live; only the cleanup of the old one failed.
      const oldId = event.adId ? `old ad ${event.adId}` : "old ad";
      lines.push(
        `Publish warning: ${event.title}: new ad is live, but ${oldId} was not deleted: ${reason}`,
      );
      continue;
    }
    if (event.status !== "retry" && event.status !== "failed") {
      continue;
    }
    const label = event.status === "failed" ? "failed" : "retrying";
    const attempt = event.attempt !== undefined ? ` (attempt ${event.attempt})` : "";
    lines.push(`Publish ${label}${attempt}: ${event.title}: ${reason}`);
  }
  return lines;
}

export function deleteDoneMessage(deleted: number, processed: number): string {
  return `DONE: Deleted ${deleted} of ${pluralizedAds(processed)}`;
}

export function extendDoneMessage(extended: number, attempted: number): string {
  if (attempted === 0) {
    return "DONE: No ads extended.";
  }
  return `DONE: Extended ${pluralizedAds(extended)}`;
}

export function downloadDoneMessage(
  selector: string,
  downloaded: number,
  targetCount: number,
  failed = 0,
): string {
  const failures = failed > 0 ? ` (${failed} failed)` : "";
  if (selector === "new") {
    return `DONE: Downloaded ${pluralizedAds(downloaded)}${failures}`;
  }
  return `DONE: Downloaded ${downloaded} of ${pluralizedAds(targetCount)}${failures}`;
}
