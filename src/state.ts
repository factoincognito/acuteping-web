/**
 * The saved state of the page: its key, its defaults, loading, restoring a
 * field and saving (the earlier page's lines 25 to 40 and 223 to 232). The
 * storage is passed in, so nothing here touches `localStorage`; the shell
 * passes an object whose `getItem` and `setItem` call it, so that a storage
 * that cannot even be reached fails inside the calls, where it is caught.
 */
import { FIRST_TAB } from "./labtabs";
import { hasOwn } from "./own";
import { DEFAULT_MODE, FIRST_PINS } from "./quickboat";
import type { FieldRestore, SavedField, SavedState, StateStorage, UiState } from "./types";

/** The storage key of the earlier page, kept so that what a visitor saved with it still loads. */
export const STORAGE_KEY = "sonar-geometry";

/**
 * The view state of a first visitor, in the order the earlier page sets it
 * (lines 34 to 40), then the view of the page and the panels pinned to it.
 * `ui.sub` is not among them: it has a rule of its own, see
 * `loadState`.
 */
export const UI_DEFAULTS: Readonly<Omit<UiState, "sub">> = {
  open: { set: true },
  lsB: "rock",
  lsA: "low",
  ssMode: "bottom",
  ssf: "0",
  f2d: "0",
  fds: "0",
  db: "ss",
  relDepth: 5,
  errOn: { 1: true, 3: true, 5: true, 8: true, 10: true },
  behind: {
    side0: true,
    side1: false,
    side2: false,
    cone0: true,
    cone1: true,
    down0: true,
    down1: true,
    down2: true,
    live: true,
    livel: true,
  },
  mode: DEFAULT_MODE,
  pins: FIRST_PINS,
  tab: FIRST_TAB,
};

/**
 * The values a saved choice may have: those the page's own buttons stand for (`data-v` in
 * `index.html`; a test compares the two). A saved value that is none of them is ignored and the
 * field shows its default, which is `UI_DEFAULTS`' (the Decision of 2026-12-02). The three
 * frequency choices (`ssf`, `f2d`, `fds`) are not here: their values depend on the transducer
 * (`frequencyChoice` in `transducers.ts`).
 */
export const CHOICES = {
  lsB: ["flat", "rock", "up", "down", "drop", "wave"],
  lsA: ["low", "steep"],
  ssMode: ["bottom", "susp"],
  db: ["ss", "vs"],
} as const satisfies Readonly<Partial<Record<keyof UiState, readonly string[]>>>;

/** What was read from the storage, before anything is known about its shape. */
type Loose = Record<string, unknown>;

/** Whether a value is an object of entries: not null, not an array, and not text, a number or a truth value. */
function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Line 30 to 33, with the Decision of 2026-12-02: a default that is a group
 * fills in the entries the saved group lacks, after replacing a saved value
 * that is no object of entries (an array too) by an empty one; a choice with a
 * list of values (`CHOICES`) is used when the saved value is none of them; any
 * other default is used only when nothing at all is saved for the key.
 */
function applyDefault(ui: Loose, key: string, value: unknown): void {
  const choices: readonly unknown[] | undefined = (CHOICES as Record<string, readonly unknown[]>)[
    key
  ];
  if (value && typeof value === "object") {
    if (!isRecord(ui[key])) ui[key] = {};
    const group = ui[key] as Loose;
    for (const [name, entry] of Object.entries(value)) {
      if (group[name] === undefined) group[name] = entry;
    }
  } else if (ui[key] === undefined || (choices && !choices.includes(ui[key]))) {
    ui[key] = value;
  }
}

/**
 * The saved state, or the defaults where nothing usable is saved. A storage
 * that throws and a saved text that is not JSON both give the defaults.
 *
 * As the earlier page loads it (line 28), with the guard of the
 * specification's 2.4: a saved `v` or `ui` that is not an object of entries
 * (an array, text, a number, a truth value, null) is replaced by an empty
 * one, so the page starts from its defaults where the earlier page stops with
 * a TypeError or takes an array as it is. So `v` and `ui` of the result are
 * always objects of entries. What their entries hold is not checked: it is
 * kept as it was saved, except the entries of `ui` that have a list of valid
 * values (`CHOICES`) or are a group: a saved value that is not valid is
 * ignored and the default is used (the Decision of 2026-12-02).
 */
export function loadState(storage: StateStorage): SavedState {
  let v: Loose = {};
  let ui: Loose = {};
  try {
    const loaded: unknown = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
    if (loaded && typeof loaded === "object") {
      const saved = loaded as { v?: unknown; ui?: unknown };
      if (isRecord(saved.v)) v = saved.v;
      if (isRecord(saved.ui)) ui = saved.ui;
    }
  } catch {
    // No storage, or no JSON in it: start from the defaults.
  }
  for (const [key, value] of Object.entries(UI_DEFAULTS)) applyDefault(ui, key, value);
  // Lines 1548 and 1895 replace only a missing or falsy `sub`; a `sub` that is no object of entries
  // (text, a number, true, an array) is ignored too, as the built page's strict script would throw.
  if (!isRecord(ui.sub)) ui.sub = {};
  // Checked above: `v` and `ui` are objects of entries. Asserted here, not
  // checked: that the entries are of the declared types; they are taken as saved.
  return { v: v as SavedState["v"], ui: ui as Loose & UiState };
}

/**
 * What a saved value writes to its field when the page starts (lines 225 and
 * 226, with the Decision of 2026-12-02): a tick box takes exactly `true` or
 * `false`; a field that chooses from a list (`options`, the values of its
 * options) takes exactly one text of the list; another field takes the value
 * as text unless it is empty or null. Any other saved value is ignored, and a
 * field with nothing saved under its id is left as it is too (undefined): only
 * an entry the saved object holds itself is saved, so an id such as `toString`
 * finds nothing.
 */
export function restoreField(
  v: Readonly<Record<string, unknown>>,
  id: string,
  checkbox: boolean,
  options?: readonly string[],
): FieldRestore | undefined {
  if (!hasOwn(v, id)) return undefined;
  const saved = v[id];
  if (checkbox) return typeof saved === "boolean" ? { checked: saved } : undefined;
  if (options)
    return typeof saved === "string" && options.includes(saved) ? { value: saved } : undefined;
  return saved != null && saved !== "" ? { value: String(saved) } : undefined;
}

/**
 * Takes the fields into the state and writes the state to the storage (line
 * 231). A storage that refuses the write is ignored, as on the earlier page.
 */
export function saveState(
  storage: StateStorage,
  state: SavedState,
  fields: Iterable<SavedField>,
): void {
  try {
    for (const field of fields) state.v[field.id] = field.value;
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // The page works without its storage.
  }
}
