/**
 * The pure parts of a live connection (docs/design/live-data-providers.md 3.5, 3.7, 3.12):
 * the address, the stream URL, the subscribe message, the back-off delay and the size of a
 * frame. The socket itself is the shell's (`main.ts`). Nothing here opens a connection.
 */

import type { ConnectionState, DataPointId, Floors } from "./types";

/** The first delay of the back-off, its factor and its cap, in milliseconds. UNMEASURED until step 5. */
export const BACKOFF_FIRST_MS = 1000;
export const BACKOFF_FACTOR = 2;
export const BACKOFF_CAP_MS = 30000;

/**
 * How long an open socket may stay without any message before the page closes it and opens a new one, in
 * milliseconds (3.7). Adam, 2026-12-04, "approved": 30 s. UNMEASURED until step 5.
 */
export const SILENCE_MS = 30000;

/** The longest frame the page reads, in UTF-16 code units. UNMEASURED until step 5. */
export const MAX_FRAME_CHARS = 65536;

/** The query the page adds to the address the visitor entered (3.5). */
const STREAM_QUERY = "subscribe=none&sendCachedValues=false";

/** The result of reading an address. */
export type ParsedAddress =
  | { readonly ok: true; readonly address: string }
  | { readonly ok: false; readonly message: string };

const LABEL = "[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?";
/** The host as the address has it: a name or IPv4 address, or an IPv6 address in brackets (checked further in `hostFits`). */
const HOST = `(?:${LABEL}(?:\\.${LABEL})*\\.?|\\[[0-9A-Fa-f:.]+\\])`;
const ADDRESS = new RegExp(`^(?:ws|wss)://(${HOST})(?::(\\d+))?(?:/[^\\s?#@]*)?$`, "i");

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const DIGITS_AND_DOTS = /^[\d.]+$/;

/** An IPv4 address of four parts from 0 to 255. */
function isIPv4(text: string): boolean {
  return IPV4.test(text) && text.split(".").every((part) => Number(part) <= 255);
}

/** An IPv6 address, the text between the brackets: groups of at most four hex digits, one `::` at most, an IPv4 address as the last two groups. */
function isIPv6(text: string): boolean {
  if (!text.includes(":")) return false;
  const doubled = text.split("::");
  if (doubled.length > 2) return false;
  const groups = (part: string): string[] => (part === "" ? [] : part.split(":"));
  const all = doubled.flatMap(groups);
  let count = 0;
  for (const [i, g] of all.entries()) {
    if (i === all.length - 1 && g.includes(".")) {
      if (!isIPv4(g)) return false;
      count += 2;
    } else if (/^[0-9A-Fa-f]{1,4}$/.test(g)) count += 1;
    else return false;
  }
  return doubled.length === 2 ? count <= 7 : count === 8;
}

/** Whether the host is a name, an IPv4 address of four parts from 0 to 255, or an IPv6 address; a name made of digits and dots only is no name. */
function hostFits(host: string): boolean {
  if (host.startsWith("[")) return isIPv6(host.slice(1, -1));
  const bare = host.endsWith(".") ? host.slice(0, -1) : host;
  return DIGITS_AND_DOTS.test(bare) ? isIPv4(bare) : true;
}

/** What the group shows for an address the page cannot use. PLACEHOLDER wording: the text is set with the layout (docs/design/live-data-providers.md 1 item 3). */
export const ADDRESS_MESSAGE =
  "Enter an address that starts with ws:// or wss://, for example ws://host:3000/path.";

/**
 * Reads the address a visitor entered: `ws://` or `wss://` (any letter case), a name, an
 * IPv4 address or an IPv6 address in brackets, an optional port from 1 to 65535 and a path.
 * White space around it is dropped. White space inside, credentials, a query and a fragment
 * are rejected; an empty path and a trailing slash are accepted as entered. Never throws.
 */
export function parseAddress(input: unknown): ParsedAddress {
  const bad: ParsedAddress = { ok: false, message: ADDRESS_MESSAGE };
  if (typeof input !== "string") return bad;
  const text = input.trim();
  const m = ADDRESS.exec(text);
  if (m === null) return bad;
  if (!hostFits(m[1] ?? "")) return bad;
  const port = m[2];
  if (port !== undefined) {
    const n = Number(port);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return bad;
  }
  return { ok: true, address: text };
}

/** The address of the stream: the address as entered plus the query that asks for nothing until subscribed. */
export function streamUrl(address: string): string {
  return `${address}?${STREAM_QUERY}`;
}

/**
 * The one subscribe message: the paths asked for, in the context given, each as it changes (policy `instant`).
 * No period: a value the server sends again keeps its old timestamp and never passes the floor (3.2).
 */
export function subscribeMessage(context: string, paths: readonly string[]): string {
  return JSON.stringify({
    context,
    subscribe: paths.map((path) => ({ path, policy: "instant" })),
  });
}

/**
 * The floors with the floor of each of `ids` raised to `stamp`, never lowered (3.2). A `stamp` that is not
 * a finite number changes nothing. `floors` is not changed; a new object is given.
 */
export function raiseFloors(floors: Floors, ids: readonly DataPointId[], stamp: number): Floors {
  if (!Number.isFinite(stamp)) return floors;
  const raised: Partial<Record<DataPointId, number>> = { ...floors };
  for (const id of ids) {
    const at = raised[id];
    if (at === undefined || stamp > at) raised[id] = stamp;
  }
  return raised;
}

/**
 * The delay before the next attempt, in milliseconds, after `attempt` earlier ones (0 for
 * the first). Always finite and between the first delay and the cap, for any input.
 */
export function nextDelayMs(attempt: number): number {
  if (!Number.isFinite(attempt) || attempt <= 0) {
    return attempt === Number.POSITIVE_INFINITY ? BACKOFF_CAP_MS : BACKOFF_FIRST_MS;
  }
  const steps = Math.min(Math.floor(attempt), 64);
  return Math.min(BACKOFF_CAP_MS, BACKOFF_FIRST_MS * BACKOFF_FACTOR ** steps);
}

/** Whether a frame is a string of at most `MAX_FRAME_CHARS` UTF-16 code units. */
export function frameWithinLimit(frame: unknown): boolean {
  return typeof frame === "string" && frame.length <= MAX_FRAME_CHARS;
}

/** Where the shell's socket stands: none, opening, open, failed before it opened, or closed after it had opened. */
export type Phase = "idle" | "connecting" | "open" | "refused" | "closed";

/** What the state of the "Live data" group is read from. */
export interface GroupFacts {
  /** The address as the visitor committed it, as entered. */
  readonly typed: string;
  readonly phase: Phase;
  /** Whether a data point bound to the provider is live now. */
  readonly live: boolean;
}

/**
 * The state the "Live data" group shows (docs/design/live-data-providers.md 3.12 and 3.5). An address
 * that is empty is `no-address`; one the page cannot use is `rejected`, whatever the socket was.
 * With a usable address and no socket (nothing is bound, or the page is in the background) the
 * group reads as not connected. An open socket is `connected` while a data point bound to it is
 * live, else `connected-no-data`. Never throws.
 */
export function connectionStateOf(facts: GroupFacts): ConnectionState {
  const typed = facts.typed;
  if (typeof typed !== "string" || typed.trim() === "") return "no-address";
  if (!parseAddress(typed).ok) return "rejected";
  switch (facts.phase) {
    case "connecting":
      return "connecting";
    case "refused":
      return "refused";
    case "closed":
      return "closed";
    case "open":
      return facts.live ? "connected" : "connected-no-data";
    default:
      return "no-address";
  }
}
