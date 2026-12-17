/**
 * The readout of a data point that comes from a provider: the texts of the read-only box that
 * replaces the stepper (docs/design/live-data-providers.md 1, the approved drawing B to D, and
 * 3.2, 3.3, 3.9, 3.10). Pure code: the shell puts the texts in the page. The texts "No data"
 * and "Speed is 0." are defined once, in `settings.ts`.
 */

import { NO_DATA, speedFromMs, speedLabel } from "./settings";
import type {
  ConnectionState,
  DataPointId,
  Formatter,
  HeldMap,
  Resolved,
  SectionView,
} from "./types";

/** A speed in metres a second as text in the unit `sogu` names, for `f`'s locale. */
export function speedText(ms: number, sogu: string, f?: Formatter): string {
  const unit = speedLabel(sogu);
  if (ms === 0) return `0 ${unit}`;
  const speed = speedFromMs(ms, sogu);
  const digits = (n: number, places: number): string => (f ? f.num(n, places) : n.toFixed(places));
  // Below 1 three decimals; from 1 up a tenth, trailing zero kept. A speed above 0 is never
  // shown as 0: what three decimals would write as 0.000 reads "< 0.001" (3.3). What three
  // decimals would round up to 1.000 is a speed of 1, so it gets the tenth of a speed from 1 up.
  const thousandths = Math.round(speed * 1000);
  if (thousandths === 0) return `< ${digits(0.001, 3)} ${unit}`;
  if (thousandths < 1000) return `${digits(speed, 3)} ${unit}`;
  return `${digits(speed, 1)} ${unit}`;
}

/** What the shell shows for a data point whose source is a provider. */
export interface ReadoutView {
  readonly state: "live" | "nodata";
  /** The left of the box: the value in the page's unit, or "No data". */
  readonly value: string;
  /** The right of the box: the provider's name, with its age while live, or "not connected". */
  readonly note: string;
  /** The second line of a field with no data once a reading has come; `age` is "" when it is unknown (3.10). */
  readonly old: { readonly value: string; readonly age: string } | null;
}

export interface ReadoutInput {
  readonly id: DataPointId;
  readonly resolved: Resolved;
  readonly label: string;
  readonly connected: boolean;
  readonly sogu: string;
  readonly fmt: Formatter;
}

const seconds = (ageMs: number): string => `${Math.floor(ageMs / 1000)} s ago`;

/** The value of a reading, in metres or metres a second, as the readout writes it. */
function valueText(i: ReadoutInput, value: number): string {
  return i.id === "depth" ? i.fmt.m(value) : speedText(value, i.sogu, i.fmt);
}

/** The readout of a provider-sourced field, or `null` for a typed one. */
export function readout(i: ReadoutInput): ReadoutView | null {
  const r = i.resolved;
  if (r.state === "settings") return null;
  if (r.state === "live") {
    return {
      state: "live",
      value: valueText(i, r.value),
      note: `${i.label} · ${seconds(r.ageMs)}`,
      old: null,
    };
  }
  return {
    state: "nodata",
    value: NO_DATA,
    note: i.connected ? i.label : `${i.label} · not connected`,
    old: r.last
      ? {
          value: valueText(i, r.last.value),
          age: r.ageMs === undefined ? "" : seconds(r.ageMs),
        }
      : null,
  };
}

/**
 * What the shell writes in the page for one field's readout: the elements are named by `prefix`
 * (`dep` and `sog` of Settings, `hero-dep` of the Quick Boat card). `view` is null for a typed
 * field, which switches the box off. The second line is "last", the value and, when the age is
 * known, a comma and the age; the words around them and the OLD tag are in the markup.
 */
export function readoutPatches(prefix: string, view: ReadoutView | null): SectionView {
  const old = view?.old ?? null;
  return {
    [`${prefix}-stepper`]: {
      attrs: { "data-sourced": view ? "1" : "0", "data-ro": view?.state ?? "" },
    },
    [`${prefix}-ro-value`]: { text: view?.value ?? "" },
    [`${prefix}-ro-note`]: { text: view?.note ?? "" },
    [`${prefix}-ro-old`]: { hidden: old === null },
    [`${prefix}-ro-old-value`]: { text: old?.value ?? "" },
    [`${prefix}-ro-old-age`]: { text: old && old.age !== "" ? `, ${old.age}` : "" },
  };
}

/**
 * What the "Live data" group says of a refused connection. A browser gives the page no reason for a
 * refused handshake, so the text names both causes (docs/design/live-data-providers.md 3.4, drawing E).
 */
export const REFUSED_MESSAGE =
  "Could not connect. The server is unreachable, or its certificate does not match the address.";

/** What the one status line of the "Live data" group is written from. */
export interface ConnectionView {
  readonly state: ConnectionState;
  /** `rejected`: what the page said of the address (`parseAddress`). */
  readonly message?: string;
  /** The data points whose source is this provider. */
  readonly bound: readonly DataPointId[];
  readonly resolved: Readonly<Record<DataPointId, Resolved>>;
  readonly held: HeldMap;
  /** The page's clock, `performance.now()`. */
  readonly now: number;
  /** `closed`: milliseconds to the next attempt. */
  readonly nextInMs?: number;
}

const ORDER: readonly DataPointId[] = ["depth", "sog"];
const NAME: Readonly<Record<DataPointId, string>> = { depth: "depth", sog: "speed" };

/** Whole seconds of a number of milliseconds, rounded down; a negative or non-finite number is 0. */
const wholeSeconds = (ms: number): number =>
  Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;

/** Milliseconds since the latest accepted reading of a bound data point whose age is known, or undefined. */
function silentMs(v: ConnectionView): number | undefined {
  let least: number | undefined;
  for (const id of v.bound) {
    const h = v.held[id];
    if (h?.accepted === undefined || h.ageUnknown === true) continue;
    const age = v.now - h.accepted.receivedAt;
    if (!Number.isFinite(age) || age < 0) continue;
    if (least === undefined || age < least) least = age;
  }
  return least;
}

/** The text of the status line of the "Live data" group, one for each `ConnectionState`. Plain text: the shell writes it as text. */
export function connectionText(v: ConnectionView): string {
  switch (v.state) {
    case "no-address":
      return "Not connected";
    case "rejected":
      return v.message ?? "Address rejected.";
    case "connecting":
      return "Connecting\u2026";
    case "refused":
      return REFUSED_MESSAGE;
    case "closed":
      return v.nextInMs === undefined || !Number.isFinite(v.nextInMs)
        ? "Closed"
        : `Closed, next attempt in ${Math.max(0, Math.ceil(v.nextInMs / 1000))} s`;
    case "connected-no-data": {
      const silent = silentMs(v);
      return silent === undefined
        ? "Connected, no data received"
        : `Connected, no reading for ${wholeSeconds(silent)} s`;
    }
    case "connected": {
      const ages = ORDER.filter((id) => v.bound.includes(id))
        .map((id) => [id, v.resolved[id]] as const)
        .filter(([, r]) => r.state === "live")
        .map(([id, r]) => `${NAME[id]} ${wholeSeconds(r.state === "live" ? r.ageMs : 0)} s ago`);
      return ages.length === 0 ? "Connected" : `Connected, ${ages.join(", ")}`;
    }
  }
}
