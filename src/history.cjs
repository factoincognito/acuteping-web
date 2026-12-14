/**
 * The pure part of the version history (docs/SPEC.md 5.6): the text of the changelog to the list of
 * entries, the versions, the decision of what opens by itself after an upgrade, and the text the
 * build writes into the page. `vite.config.mts` reads this file when it builds and the page's script
 * imports it. The file is CommonJS, with its types in `history.d.cts`, for the reason `features.cjs`
 * gives; it imports nothing and touches no storage and no file.
 */

"use strict";

/** A version: three whole numbers of digits (`package.json` has the same form, `vite.config.mts`). */
const VERSION = /^\d+\.\d+\.\d+$/;

/** Whether a value is a version (item 3). */
function isVersion(text) {
  return typeof text === "string" && VERSION.test(text);
}

/** The digits of a number of a version without its leading zeros ("0" for zero). */
function digits(part) {
  return part.replace(/^0+(?=\d)/, "");
}

/** -1, 0 or 1 as `a` is below, equal to or above `b`, number by number; a text that is no version throws. */
function compareVersions(a, b) {
  if (!isVersion(a) || !isVersion(b)) {
    throw new TypeError(`not a version: ${isVersion(a) ? b : a}`);
  }
  const x = a.split(".").map(digits);
  const y = b.split(".").map(digits);
  for (let i = 0; i < 3; i++) {
    const p = x[i];
    const q = y[i];
    if (p.length !== q.length) return p.length < q.length ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

/** Whether year, month and day are a day of the calendar. */
function isCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const length = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= length;
}

const BLANK = /^[ \t]*$/;
const HEADING = /^## (\S+) - (\S+)$/;
const ITEM = /^- (.*\S.*)$/;
const CONTINUATION = /^ {2}(.*\S.*)$/;

/**
 * The entries of the changelog text, newest first, each `{ version, date, lines }` (item 2). `version`
 * is the version of `package.json`, which the first entry must be. A text the grammar refuses throws an
 * Error whose message names the line and the cause.
 */
function parseChangelog(text, version) {
  if (!isVersion(version)) throw new TypeError(`not a version: ${version}`);
  const lines = String(text)
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  const start = lines.findIndex((line) => line.startsWith("## "));
  if (start === -1) throw new Error('the changelog has no entry (no line that starts with "## ")');

  const entries = [];
  let current = null;
  /** The item that a continuation line continues: the last part list of the current entry. */
  let parts = null;

  const close = () => {
    if (current === null) return;
    if (current.items.length === 0) {
      throw new Error(`the entry ${current.version} (line ${current.at}) has no item`);
    }
    entries.push({
      version: current.version,
      date: current.date,
      lines: current.items.map((item) => item.join(" ")),
    });
  };

  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 1;
    if (BLANK.test(line)) continue;
    if (line.startsWith("## ")) {
      close();
      const heading = HEADING.exec(line);
      if (heading === null) {
        throw new Error(`line ${n}: the heading is not of the form "## <version> - <date>"`);
      }
      const [, v, date] = heading;
      if (!isVersion(v)) throw new Error(`line ${n}: "${v}" is not a version`);
      const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
      if (d === null || !isCalendarDate(Number(d[1]), Number(d[2]), Number(d[3]))) {
        throw new Error(`line ${n}: "${date}" is not a date of the form YYYY-MM-DD`);
      }
      const before = entries[entries.length - 1];
      if (before !== undefined) {
        const order = compareVersions(before.version, v);
        if (order === 0) throw new Error(`line ${n}: the version ${v} appears twice`);
        if (order < 0) {
          throw new Error(
            `line ${n}: the versions are not in descending order (${v} after ${before.version})`,
          );
        }
      }
      current = { version: v, date, at: n, items: [] };
      parts = null;
      continue;
    }
    const item = ITEM.exec(line);
    if (item !== null) {
      parts = [item[1].trim()];
      current.items.push(parts);
      continue;
    }
    if (/^-[ \t]*$/.test(line)) throw new Error(`line ${n}: an item has no text`);
    const continuation = CONTINUATION.exec(line);
    if (continuation !== null) {
      if (parts === null) throw new Error(`line ${n}: a continuation line with no item before it`);
      parts.push(continuation[1].trim());
      continue;
    }
    throw new Error(`line ${n}: not a heading, an item or a continuation of one`);
  }
  close();

  if (compareVersions(entries[0].version, version) !== 0) {
    throw new Error(
      `the first entry is ${entries[0].version}, not ${version}, the version of package.json`,
    );
  }
  return entries;
}

/**
 * The entries to show when the page has loaded (item 4): `stored` is the version last seen or `null`
 * for none, `version` the build's, `entries` the list newest first. Nothing for a stored text that is
 * no version, for one equal to or above the build's; else the entries above it and not above the
 * build's, in the order given.
 */
function whatOpens(stored, version, entries) {
  if (stored === null || !isVersion(stored) || !isVersion(version)) return [];
  if (compareVersions(stored, version) >= 0) return [];
  return entries.filter(
    (entry) =>
      compareVersions(entry.version, stored) > 0 && compareVersions(entry.version, version) <= 0,
  );
}

/** The text the build writes into the page for the list: JSON with every `<` as `<` (item 2). */
function serializeHistory(entries) {
  return JSON.stringify(
    entries.map(({ version, date, lines }) => ({ version, date, lines })),
  ).replaceAll("<", "\\u003c");
}

module.exports = { compareVersions, isVersion, parseChangelog, serializeHistory, whatOpens };
