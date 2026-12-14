/** One release of the changelog (`history.cjs`). */
export interface HistoryEntry {
  /** The version, three numbers separated by dots. */
  readonly version: string;
  /** The date of the release, `YYYY-MM-DD`. */
  readonly date: string;
  /** What the release brings, one text for each item. */
  readonly lines: readonly string[];
}

/** Whether a value is a version (three whole numbers separated by dots). */
export function isVersion(text: unknown): text is string;

/** -1, 0 or 1 as `a` is below, equal to or above `b`; a text that is no version throws a TypeError. */
export function compareVersions(a: string, b: string): -1 | 0 | 1;

/** The entries of the changelog text, newest first; the first is `version`. Refused text throws an Error that names the line. */
export function parseChangelog(text: string, version: string): HistoryEntry[];

/** The entries to show when the page has loaded: the stored version (or `null`), the build's, the list newest first. */
export function whatOpens(
  stored: string | null,
  version: string,
  entries: readonly HistoryEntry[],
): HistoryEntry[];

/** The text the build writes into the page for the list. */
export function serializeHistory(entries: readonly HistoryEntry[]): string;
