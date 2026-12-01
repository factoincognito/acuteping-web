/* Sonar Geometry Calculator. Copyright 2026 Adam Smolowicz.
   Licensed under the PolyForm Noncommercial License 1.0.0: https://polyformproject.org/licenses/noncommercial/1.0.0
   Required Notice: Copyright 2026 Adam Smolowicz */

/**
 * The shell of the page (docs/SPEC.md 2.1): the one module that touches the
 * document, the window, the storage and the canvases. It finds the elements,
 * reads the fields, resolves the style, writes what the modules return, gives
 * each painter its canvas, and owns the saved state, the events, the dialogs,
 * the stopwatch and the frames. The order of what it does when the page loads
 * and on every event is the earlier page's (its lines 1795 to 1981 and the
 * lines of each section that touch the page).
 */
import {
  activeTargetView,
  BEAM_CANVAS,
  BEAM_DELAY_MS,
  beamModes,
  beamView,
  CANVAS_DOWN,
  CANVAS_FLAT,
  CANVAS_FORWARD,
  CANVAS_WIDE,
  paintBeam,
  paintDown,
  paintFlat,
  paintForward,
  paintWide,
} from "./activetarget";
import {
  beamList,
  behindView as beamsBehindView,
  buildScene,
  CANVAS as CANVAS_3D,
  cmpList,
  compareView,
  footprintView,
  paintScene,
  sideView,
} from "./beams";
import { behindView } from "./behind";
import { chipDefaults, chipGroups, drawnLegend } from "./chips";
import { contextView, segmentsView } from "./context";
import { CANVAS_2D, CANVAS_DS, coverageView, paintScreen2d, paintScreenDs } from "./coverage";
import { dataRowAt, dataRows, dataView, dialogTop, disputeView } from "./datacards";
import { createFormatter } from "./format";
import { figureHelpView, hasHelp, settingHelpView } from "./help";
import { FIRST_TAB, nextTab, setupLine, tabOf } from "./labtabs";
import { lightShadowView } from "./lightshadow";
import { mythView } from "./myth";
import {
  isLongProse,
  type Mode,
  modeOf,
  pinnedText,
  pinsOf,
  pinsText,
  withoutPin,
  withPin,
} from "./quickboat";
import {
  checkSettings,
  equipment,
  equipmentView,
  hiddenFor,
  isModified,
  metresASecond,
  num,
  parseSettings,
  settingsView,
  speedFromMs,
} from "./settings";
import {
  CANVAS as CANVAS_SIM,
  ERR_DEPTHS,
  errDepthShown,
  paintSideScan,
  sideScanView,
  workedExample,
} from "./sidescan";
import { loadState, restoreField, saveState } from "./state";
import {
  alignOf,
  anglesView,
  combined,
  frequencyChoice,
  liveAnglesView,
  livePreset,
  liveView,
  nameFor,
  namesOf,
  namesView,
  primaryView,
  secondaryView,
} from "./transducers";
import type {
  Beam,
  DataRow,
  Equipment,
  Formatter,
  Names,
  Preset,
  RawFields,
  SavedField,
  Scene3d,
  Scene3dState,
  SectionLocal,
  SectionView,
  Settings,
  StateStorage,
  Surface,
  Theme,
  UiState,
  UnitSystem,
} from "./types";
import {
  DEFAULT_SYSTEM,
  isSpeedUnit,
  roundShown,
  speedChoices,
  speedUnitFor,
  stepShown,
  systemOf,
  toMetres,
  toShown,
} from "./units";

/** What every view and painter of a section reads (the `ViewInput` of docs/SPEC.md 3.2). */
interface ViewInput {
  readonly settings: Settings;
  readonly eq: Equipment;
  readonly ui: UiState;
  readonly names: Names;
  readonly local: SectionLocal;
  readonly scene3d: Scene3dState;
  readonly theme: Theme;
  readonly fmt: Formatter;
}

/** The fields of the sections that hold a number, and those that hold a choice (docs/SPEC.md 2.1). */
const LOCAL_NUMBERS = [
  "frac",
  "fx",
  "fy",
  "fz",
  "lsfx",
  "lsfh",
  "rbw",
  "rof",
  "ro",
  "rrod",
  "rs",
  "s1",
  "s2",
  "scrT",
  "sr",
  "ssR",
  "tscr",
  "x",
  "y",
  "z",
  "zf",
] as const;
const LOCAL_CHOICES = ["ssalign", "img-p", "img-s", "live-p", "at-n"] as const;

/** The keys of the view state that a row of buttons chooses one value of. */
type ChoiceKey = "ssMode" | "ssf" | "f2d" | "fds" | "db" | "lsB" | "lsA";

/** The 3D view as the page starts with it, and its limits. */
const VIEW_3D: Scene3dState = { yaw: -0.6, pitch: 0.45, zoom: 1, zx: 1 };
const ZOOM_3D = { least: 0.3, most: 6, wheelIn: 1.1, wheelOut: 0.9, button: 1.25 } as const;
const TURN_PER_PIXEL = 0.01;
const PITCH_3D = { least: -0.2, most: Math.PI / 2 } as const;
const FIXED_VIEWS: Readonly<Record<string, readonly [number, number] | undefined>> = {
  iso: [-0.6, 0.45],
  behind: [0, 0],
  above: [0, Math.PI / 2],
  side: [Math.PI / 2, 0],
};

/** How long a copy button says what happened, and how often the stopwatch shows its time, in ms. */
const COPY_NOTE_MS = 2500;
const STOPWATCH_TICK_MS = 100;

/** A frame of the earlier page where the browser has no animation frames, in ms. */
const FRAME_FALLBACK_MS = 16;

// ---------------------------------------------------------------------------
// The page: finding, reading and writing
// ---------------------------------------------------------------------------

const $ = (id: string): HTMLElement | null => document.getElementById(id);

/** An element the page cannot work without. */
function must<T>(found: T | null | undefined, what: string): T {
  if (found === null || found === undefined) throw new TypeError(`the page has no ${what}`);
  return found;
}

function each(selector: string, fn: (el: HTMLElement) => void): void {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) fn(el);
}

/** The element an event came from that matches, or is inside one that matches. */
function hit(ev: Event, selector: string): HTMLElement | null {
  return ev.target instanceof Element ? ev.target.closest<HTMLElement>(selector) : null;
}

type Field = HTMLInputElement | HTMLSelectElement;

const isField = (el: Element | null): el is Field =>
  el instanceof HTMLInputElement || el instanceof HTMLSelectElement;

/** The text of a field, or undefined for a field the page does not have. */
function textOf(id: string): string | undefined {
  const el = $(id);
  return isField(el) ? el.value : undefined;
}

/** The value of a field the page always has. */
const choiceOf = (id: string): string => textOf(id) ?? "";

/** A custom property of the page's style, as the style resolves it now. */
function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** The page's style: every custom property is read when it is asked for. */
const theme: Theme = {
  colours: new Proxy<Record<string, string>>(
    {},
    { get: (_target, name) => (typeof name === "string" ? css(name) : undefined) },
  ),
};

/** The system of units the page shows lengths and speeds in, chosen by the visitor and never by the locale. */
let system: UnitSystem = DEFAULT_SYSTEM;

/** The visitor's locale, and the unit system. */
let fmt = createFormatter(undefined, system);

/** The element a view names: by its id, or by its place under the element with an id. */
function find(key: string): HTMLElement | null {
  const at = key.indexOf(" > ");
  if (at < 0) return $(key);
  const root = key.slice(0, at);
  const from = root === "body" || root === "html" ? root : `#${CSS.escape(root)}`;
  return document.querySelector<HTMLElement>(from + key.slice(at));
}

/** Writes a view to the page: of each element only what the view holds. */
function apply(view: SectionView): void {
  for (const [key, patch] of Object.entries(view)) {
    const el = find(key);
    if (!el) continue;
    if (patch.attrs)
      for (const [name, value] of Object.entries(patch.attrs)) el.setAttribute(name, value);
    if (patch.html !== undefined) el.innerHTML = patch.html;
    if (patch.text !== undefined) el.textContent = patch.text;
    if (patch.classes) el.className = patch.classes.join(" ");
    if (patch.value !== undefined && isField(el)) el.value = patch.value;
    if (patch.checked !== undefined && el instanceof HTMLInputElement) el.checked = patch.checked;
    if (patch.hidden !== undefined) el.hidden = patch.hidden;
  }
}

/** A canvas as a painter gets it. */
function surface(id: string): Surface {
  const canvas = $(id);
  if (!(canvas instanceof HTMLCanvasElement)) throw new TypeError(`the page has no canvas ${id}`);
  const ctx = must(canvas.getContext("2d"), `2D context for ${id}`);
  return {
    get width() {
      return canvas.width;
    },
    get height() {
      return canvas.height;
    },
    ctx,
    resize(height: number) {
      canvas.height = height;
      return ctx;
    },
  };
}

// ---------------------------------------------------------------------------
// The saved state
// ---------------------------------------------------------------------------

/** The browser's storage, reached only inside the calls, where a storage that is not there is caught. */
const storage: StateStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
};

const state = loadState(storage);
const ui = state.ui;

/** Every field the page saves, as it stands. */
function savedFields(): SavedField[] {
  const fields: SavedField[] = [];
  each("[data-save]", (el) => {
    if (!isField(el)) return;
    fields.push({
      id: el.id,
      value: el.type === "checkbox" && "checked" in el ? el.checked : el.value,
    });
  });
  return fields;
}

function save(): void {
  saveState(storage, state, savedFields());
}

function restore(): void {
  each("[data-save]", (el) => {
    if (!isField(el)) return;
    const saved = restoreField(state.v, el.id, el.type === "checkbox");
    if (!saved) return;
    if ("checked" in saved) {
      if (el instanceof HTMLInputElement) el.checked = saved.checked;
    } else el.value = saved.value;
  });
}

// ---------------------------------------------------------------------------
// The transducers and the settings
// ---------------------------------------------------------------------------

/** The transducer the page calculates with. */
const preset = (): Preset => combined(choiceOf("img-p"), choiceOf("img-s"));

function fillSec(): void {
  apply(secondaryView(choiceOf("img-p"), choiceOf("img-s")));
}

function fillLive(): void {
  apply(liveView(choiceOf("img-p"), choiceOf("live-p")));
}

let names: Names = namesOf("", "");

function setNames(): void {
  names = namesOf(choiceOf("img-p"), choiceOf("live-p"));
  each("[data-n]", (el) => {
    const name = nameFor(names, el.getAttribute("data-n") ?? "");
    if (name && el.textContent !== name) el.textContent = name;
  });
  apply(namesView(names));
}

/** The "?" buttons exist only once the page has its help pictures: not yet while the angles are first written. */
let helpReady = false;

function addQM(): void {
  if (!helpReady) return;
  each("label[for]", (label) => {
    const id = label.getAttribute("for") ?? "";
    if (!hasHelp(id) || label.querySelector(".qm")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "qm";
    button.setAttribute("data-help", id);
    button.setAttribute("aria-label", "Show what this setting means");
    button.textContent = "?";
    label.appendChild(button);
  });
}

function buildSegs(): void {
  apply(segmentsView(preset(), ui));
}

function buildImg(): void {
  const p = preset();
  apply(anglesView(p, alignOf(textOf("ssalign") ?? null, state.v.ssalign)));
  addQM();
  Object.assign(ui, frequencyChoice(ui, p));
  buildSegs();
}

function buildLive(): void {
  apply(liveAnglesView(livePreset(choiceOf("live-p"))));
  addQM();
}

// ---------------------------------------------------------------------------
// The units
// ---------------------------------------------------------------------------

/** The fields that hold a length. The model reads them in metres; the page shows them in the chosen system. */
const LENGTH_FIELDS: ReadonlySet<string> = new Set([
  "dep",
  "ssr",
  "atr",
  "zt",
  "lsfx",
  "lsfh",
  "ssR",
  "s1",
  "s2",
  "ro",
  "rs",
  "z",
  "x",
  "zf",
  "y",
  "fx",
  "fz",
  "fy",
  "sr",
  "rbw",
  "rof",
  "rrod",
]);

/**
 * What a switch wrote into a field: the text, the value it was written from (in
 * metres or in metres a second), and the text and unit the field had before.
 * While a field still shows that text (and, for the speed, that unit), the next
 * switch reads the value from here and writes the text it had before, so that a
 * switch there and back leaves every field as it was.
 */
interface Written {
  readonly text: string;
  readonly base: number;
  readonly unit?: string;
  readonly fromText: string;
  readonly fromUnit?: string;
}

const written = new Map<string, Written>();

/** A number as a field's text: to the places its unit counts, without trailing zeros. */
function fieldText(value: number, digits: number): string {
  const text = fmt.num(value, digits);
  return /[.,]\d+$/.test(text) ? text.replace(/0+$/, "").replace(/[.,]$/, "") : text;
}

/** The value of a field of length, in metres, as the model reads it; NaN for a text that is no number. */
function metresOfField(id: string, text: string | undefined): number {
  const typed = num(text);
  if (system === "metric" || !LENGTH_FIELDS.has(id) || !Number.isFinite(typed)) return typed;
  const kept = written.get(id);
  return kept && kept.text === text ? kept.base : toMetres(system, typed);
}

/** The text of a field as the model reads it: a length of the imperial page in metres, any other field as it stands. */
function modelText(id: string, text: string): string {
  if (system === "metric" || !LENGTH_FIELDS.has(id)) return text;
  const metres = metresOfField(id, text);
  return Number.isFinite(metres) ? String(metres) : text;
}

/** The fields of the page by id, as Settings reads them. */
function rawFields(): RawFields {
  return Object.fromEntries(
    savedFields().map((field) => [
      field.id,
      typeof field.value === "string" ? modelText(field.id, field.value) : field.value,
    ]),
  );
}

const settingsNow = (): Settings => parseSettings(rawFields(), preset());

const equipmentNow = (): Equipment => equipment(rawFields(), livePreset(choiceOf("live-p")));

/** The 3D view: its angle, zoom and stretch, and the scene the last drawing built. */
let view3d: Scene3dState = VIEW_3D;
let scene: Scene3d | null = null;

/** What the views and painters read, from the page as it stands. */
function viewInput(): ViewInput {
  const local: Record<string, number | string> = {};
  for (const id of LOCAL_NUMBERS) local[id] = metresOfField(id, textOf(id));
  for (const id of LOCAL_CHOICES) {
    const value = textOf(id);
    if (value !== undefined) local[id] = value;
  }
  return {
    settings: settingsNow(),
    eq: equipmentNow(),
    ui,
    names,
    local,
    scene3d: view3d,
    theme,
    fmt,
  };
}

function applyEq(eq: Equipment): void {
  each("[data-eq]", (el) => {
    el.hidden = hiddenFor(eq, el.getAttribute("data-eq") ?? "");
  });
  apply(equipmentView(eq));
  showTab();
}

// ---------------------------------------------------------------------------
// The sections
// ---------------------------------------------------------------------------

/** What the SideScan hero card shows of the section: each element of the card, and the element it shows. */
const HERO_MIRRORS: readonly (readonly [string, string])[] = [
  ["hero-serr", "ss-serr"],
  ["hero-dep-err", "dep-err"],
  ["hero-ssr-err", "ssR-err"],
  ["hero-label", "out-label"],
  ["hero-x", "out-x"],
  ["hero-note", "out-note"],
  ["hero-c1", "c1"],
  ["hero-c2", "c2"],
  ["hero-sketch", "sketch"],
  ["hero-sketch-myth", "sketch-myth"],
  ["hero-myth-note", "myth-note"],
  ["hero-err", "err-svg"],
];

/**
 * The hero card is a projection of the section: its readouts and pictures are
 * what the section's own are, and its two boxes are two more views of the
 * fields of Settings and of Reading, which stay the one place a value is kept.
 */
function mirrorHero(): void {
  for (const [shown, source] of HERO_MIRRORS) {
    const from = $(source);
    const to = $(shown);
    if (!from || !to) continue;
    // What is copied has no `id`, so no id of the page is ever there twice.
    if (to.innerHTML !== from.innerHTML) to.innerHTML = from.innerHTML;
    to.hidden = from.hidden;
    const label = from.getAttribute("aria-label");
    if (label !== null && to.getAttribute("aria-label") !== label) {
      to.setAttribute("aria-label", label);
    }
  }
  // The list of the two readings holds ids of its own, so only whether it is shown is taken over.
  const heroCompare = $("hero-compare");
  const compare = $("compare");
  if (heroCompare && compare) heroCompare.hidden = compare.hidden;
  for (const [box, field] of [
    ["hero-dep", "dep"],
    ["hero-ssr", "ssR"],
  ] as const) {
    const to = $(box);
    const from = $(field);
    if (isField(to) && isField(from) && document.activeElement !== to) to.value = from.value;
  }
}

/** The text of a select's chosen option, or nothing when it has none chosen (the empty value). */
function chosenText(id: string): string {
  const select = $(id);
  if (!(select instanceof HTMLSelectElement) || select.value === "") return "";
  return select.selectedOptions[0]?.textContent ?? "";
}

/** The "Your setup" line of Full Lab: the sonars the visitor chose and the depth. */
function setupView(input: ViewInput): SectionView {
  const dep = input.settings.dep;
  return {
    "setup-text": {
      text: setupLine({
        imaging: chosenText("img-p"),
        second: chosenText("img-s"),
        live: input.eq.at ? chosenText("live-p") : "",
        depth: Number.isFinite(dep) && dep > 0 ? fmt.m(dep) : "",
      }),
    },
  };
}

function renderSS(input: ViewInput): void {
  apply(sideScanView(input));
  apply(mythView(input));
  paintSideScan(surface(CANVAS_SIM), input);
  mirrorHero();
}

function renderVS(input: ViewInput): void {
  apply(coverageView(input));
  paintScreen2d(surface(CANVAS_2D), input);
  paintScreenDs(surface(CANVAS_DS), input);
}

/** The wait before the beams of the live sonar are drawn. */
let beamTimer: number | undefined;

function renderAT(input: ViewInput): void {
  const view = activeTargetView(input);
  apply(view);
  // A section that a setting stops leaves the wait of an earlier drawing alone:
  // its beams are still drawn, from the settings of that drawing.
  if (view["at-serr"]?.text) return;
  paintForward(surface(CANVAS_FORWARD), input);
  paintDown(surface(CANVAS_DOWN), input);
  paintFlat(surface(CANVAS_FLAT), input);
  paintWide(surface(CANVAS_WIDE), input);
  window.clearTimeout(beamTimer);
  beamTimer = window.setTimeout(() => {
    for (const mode of beamModes(input.eq)) {
      const canvas = surface(BEAM_CANVAS[mode]);
      const width = canvas.width;
      paintBeam(mode, canvas, { settings: input.settings, eq: input.eq, theme, fmt });
      apply(beamView(mode, width, { settings: input.settings, eq: input.eq, fmt }));
    }
  }, BEAM_DELAY_MS);
}

function render3D(): void {
  if (!scene) return;
  paintScene(surface(CANVAS_3D), scene, { scene3d: view3d, theme, fmt });
}

/** The beams of the page as it stands. */
const beamsNow = (): Beam[] => beamList(settingsNow(), names);

/** The count over each list of beams and the legend over each view. */
function writeLegend(input: ViewInput): void {
  const legend = drawnLegend(
    cmpList(input.settings, names, input.eq, ui.behind),
    beamList(input.settings, names),
    input.eq,
  );
  each("[data-cnt]", (el) => {
    el.textContent = legend.count;
  });
  each("[data-drawn]", (el) => {
    const choice = el.closest("details.sub")?.querySelector<HTMLElement>("[data-inlsel]");
    const open = choice ? !choice.hidden : null;
    el.innerHTML = `${legend.html}<button type="button" class="linkbtn" data-tosel aria-expanded="${open}">${open ? "Done" : "Change"}</button>`;
  });
}

function renderCmp(input: ViewInput): void {
  // The message alone, which no beam can keep from being worked out.
  const message = compareView({ ...input, ui: { behind: {} } })["cmp-serr"];
  if (message) apply({ "cmp-serr": message });
  if (message?.text) return;
  // One view at a time, as the earlier page writes them: a view that throws
  // leaves those before it written.
  writeLegend(input);
  apply(beamsBehindView(input));
  apply(footprintView(input));
  apply(sideView(input));
  scene = buildScene(input);
  render3D();
}

function renderDB(input: ViewInput): void {
  apply(behindView(input));
}

function renderLS(input: ViewInput): void {
  apply(lightShadowView(input));
}

// ---------------------------------------------------------------------------
// Drawing the page
// ---------------------------------------------------------------------------

let queued = false;

function schedule(): void {
  if (queued) return;
  queued = true;
  const frame =
    window.requestAnimationFrame ||
    ((callback: () => void): void => {
      window.setTimeout(callback, FRAME_FALLBACK_MS);
    });
  frame(() => {
    queued = false;
    renderAll();
  });
}

/**
 * Whether anything of `el` can be seen: nothing around it is hidden or is a
 * section that its tab does not show, and no closed card or section around it
 * holds it as anything but its summary. The
 * one check the renderers ask, for an open section and for a pinned panel.
 */
function isPanelOnScreen(el: Element | null): boolean {
  for (let node = el; node; node = node.parentElement) {
    if (node instanceof HTMLElement && (node.hidden || node.classList.contains("off"))) {
      return false;
    }
    const parent = node.parentElement;
    if (parent instanceof HTMLDetailsElement && !parent.open && node.tagName !== "SUMMARY") {
      return false;
    }
  }
  return true;
}

/** The panels that can be pinned, by key: the panel, where it belongs, and the section it is from. */
const pinnable = new Map<string, { panel: Element; home: Comment; from: string }>();

/** Whether a panel of the section `key` is in the Quick Boat stack and on screen. */
function pinnedOnScreen(key: string): boolean {
  const stack = $("qb-stack");
  for (const entry of pinnable.values()) {
    if (entry.from === key && entry.panel.parentElement === stack && isPanelOnScreen(entry.panel)) {
      return true;
    }
  }
  return false;
}

/** Whether the section `key` has anything on screen: its own body, or a panel of it in the Quick Boat stack. */
function sectionOnScreen(key: string): boolean {
  if (isPanelOnScreen($(`sec-${key}`)?.querySelector(":scope > .sec-body") ?? null)) return true;
  return pinnedOnScreen(key);
}

/** The messages of a setting a section refuses, by section; they stand outside every panel. */
const SECTION_MESSAGES: readonly (readonly [string, string])[] = [
  ["ss", "ss-serr"],
  ["vs", "vs-serr"],
  ["at", "at-serr"],
  ["cmp", "cmp-serr"],
];

/**
 * Quick Boat's one notice above the stack: the message of each section that
 * has a panel in the stack on screen and refuses a setting, once each, without
 * what the hero card on screen already says; and the way to Settings. The
 * messages are not in any panel, so a moved panel would leave them behind.
 */
function showNotice(): void {
  const notice = $("qb-notice");
  if (!notice) return;
  const shown = new Set<string>();
  const heroText = $("hero-serr");
  const hero = pinnable.get("hero-ss")?.panel;
  if (
    heroText &&
    !heroText.hidden &&
    hero?.parentElement === $("qb-stack") &&
    isPanelOnScreen(hero)
  ) {
    shown.add((heroText.textContent ?? "").trim());
  }
  const lines: string[] = [];
  if (mode === "quick") {
    for (const [section, id] of SECTION_MESSAGES) {
      const source = $(id);
      const text = (source?.textContent ?? "").trim();
      if (!source || source.hidden || !text || shown.has(text) || !pinnedOnScreen(section))
        continue;
      shown.add(text);
      lines.push(text);
    }
  }
  const key = lines.join("\n");
  if (notice.getAttribute("data-lines") === key) return;
  notice.setAttribute("data-lines", key);
  notice.replaceChildren();
  notice.hidden = lines.length === 0;
  if (lines.length === 0) return;
  for (const text of lines) {
    const line = document.createElement("p");
    line.className = "err";
    line.textContent = text;
    notice.appendChild(line);
  }
  const link = document.createElement("button");
  link.type = "button";
  link.className = "linkbtn";
  link.setAttribute("data-goto", "1");
  link.textContent = "Change in Settings";
  notice.appendChild(link);
}

/** The card a click was in and where it stood, so that the page can be scrolled back to it. */
let anchor: { el: Element; top: number } | null = null;

function renderAll(): void {
  const input = viewInput();
  apply(settingsView(checkSettings(input.settings, input.eq, fmt.unit)));
  each("[data-src]", (line) => {
    const field = $(line.getAttribute("data-src") ?? "");
    if (!field) return;
    line.classList.toggle(
      "mod",
      isModified(isField(field) ? field.value : "", field.getAttribute("data-def")),
    );
  });
  applyEq(input.eq);
  apply(setupView(input));
  apply(contextView(input));
  if (sectionOnScreen("ss")) renderSS(input);
  if (sectionOnScreen("vs")) renderVS(input);
  if (sectionOnScreen("at")) renderAT(input);
  if (sectionOnScreen("cmp")) renderCmp(input);
  if (sectionOnScreen("db")) renderDB(input);
  if (sectionOnScreen("ls")) renderLS(input);
  showNotice();
  if (anchor) {
    const dy = anchor.el.getBoundingClientRect().top - anchor.top;
    if (Math.abs(dy) > 0.5) window.scrollBy(0, dy);
    anchor = null;
  }
  save();
}

// ---------------------------------------------------------------------------
// The page as it loads
// ---------------------------------------------------------------------------

apply(primaryView());
fillSec();
fillLive();
restore();
fillSec();
fillLive();
restore();
buildImg();
buildLive();
restore();
system = systemOf(textOf("units"));
readSavedSpeed();
syncUnits();
unsavedLengths();
setNames();

// The 3D view: the pointer turns it, the wheel and the buttons zoom it.
(() => {
  const canvas = $(CANVAS_3D);
  if (!canvas) return;
  let drag: readonly [number, number] | null = null;
  let frame = 0;
  const redraw = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      render3D();
    });
  };
  canvas.addEventListener("pointerdown", (ev) => {
    drag = [ev.clientX, ev.clientY];
    canvas.setPointerCapture(ev.pointerId);
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    view3d = {
      ...view3d,
      yaw: view3d.yaw - (ev.clientX - drag[0]) * TURN_PER_PIXEL,
      pitch: Math.max(
        PITCH_3D.least,
        Math.min(PITCH_3D.most, view3d.pitch + (ev.clientY - drag[1]) * TURN_PER_PIXEL),
      ),
    };
    drag = [ev.clientX, ev.clientY];
    redraw();
  });
  const end = (): void => {
    drag = null;
    canvas.style.cursor = "grab";
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? ZOOM_3D.wheelIn : ZOOM_3D.wheelOut;
      view3d = {
        ...view3d,
        zoom: Math.max(ZOOM_3D.least, Math.min(ZOOM_3D.most, view3d.zoom * factor)),
      };
      redraw();
    },
    { passive: false },
  );
  each("[data-v3]", (button) => {
    button.addEventListener("click", () => {
      const v = button.getAttribute("data-v3") ?? "";
      if (v === "zx") {
        const zx = view3d.zx === 1 ? 2 : view3d.zx === 2 ? 4 : 1;
        view3d = { ...view3d, zx };
        button.textContent = `Stretch depth ×${zx === 4 ? 1 : zx * 2}`;
        button.setAttribute("aria-pressed", String(zx > 1));
      } else if (v === "in") {
        view3d = { ...view3d, zoom: Math.min(ZOOM_3D.most, view3d.zoom * ZOOM_3D.button) };
      } else if (v === "out") {
        view3d = { ...view3d, zoom: Math.max(ZOOM_3D.least, view3d.zoom / ZOOM_3D.button) };
      } else {
        const [yaw, pitch] = must(FIXED_VIEWS[v], `3D view ${v}`);
        view3d = { ...view3d, yaw, pitch };
      }
      redraw();
    });
  });
})();

// Data and sources.
let figures: DataRow[] = [];

/** Keeps a dialog next to the button that opened it, also when the page sits in a frame taller than the screen. */
function placeDlg(dialog: HTMLElement, near: Element): void {
  dialog.style.top = dialogTop(
    near.getBoundingClientRect().top,
    dialog.offsetHeight,
    window.innerHeight,
    screen.height,
  );
}

/** Opens a dialog next to the button that asked for it. */
function showDialog(dialog: HTMLElement | null, near: Element): void {
  if (dialog instanceof HTMLDialogElement && typeof dialog.showModal === "function") {
    dialog.showModal();
    placeDlg(dialog, near);
  }
}

function buildData(): void {
  if (!$("data-list")) return;
  const input = viewInput();
  figures = dataRows(input);
  apply(dataView(input));
  each("#data-list details.sub", (card) => {
    if (!(card instanceof HTMLDetailsElement)) return;
    const key = card.getAttribute("data-sub") ?? "";
    if (!ui.sub) ui.sub = {};
    if (ui.sub[key] === true) card.open = true;
    card.addEventListener("toggle", () => {
      ui.sub[key] = card.open;
      save();
    });
  });
}

document.addEventListener("click", (ev) => {
  const button = hit(ev, "[data-dispute]");
  if (!button) return;
  const figure = dataRowAt(figures, button.getAttribute("data-dispute") ?? "");
  if (!figure) return;
  apply(disputeView(figure));
  showDialog($(figure.noDispute ? "nod-dlg" : "dsp-dlg"), button);
});

// The help pictures.
helpReady = true;

document.addEventListener(
  "click",
  (ev) => {
    const button = hit(ev, "[data-hdat]");
    if (!button) return;
    ev.preventDefault();
    ev.stopPropagation();
    const figure = dataRowAt(figures, button.getAttribute("data-hdat") ?? "");
    const view = figure && figureHelpView(viewInput(), figure);
    if (!view) return;
    apply(view);
    showDialog($("help-dlg"), button);
  },
  true,
);

document.addEventListener(
  "click",
  (ev) => {
    const button = hit(ev, "[data-help]");
    if (!button) return;
    ev.preventDefault();
    ev.stopPropagation();
    const label = must(button.parentNode, "label around the help button").cloneNode(true);
    if (label instanceof Element) label.querySelector(".qm")?.remove();
    const view = settingHelpView(
      viewInput(),
      button.getAttribute("data-help") ?? "",
      label.textContent ?? "",
    );
    if (!view) return;
    apply(view);
    showDialog($("help-dlg"), button);
  },
  true,
);

// The wiring.
document.addEventListener(
  "click",
  (ev) => {
    const target = hit(ev, ".tog, [data-setall], [data-tosel]");
    const card = target && (target.closest("[data-inlsel]") || target.closest("details.sub"));
    if (card) anchor = { el: card, top: card.getBoundingClientRect().top };
  },
  true,
);

/** A row of buttons that chooses one value of the view state. */
function seg(id: string, key: ChoiceKey): void {
  const wrap = must($(id), `row of buttons ${id}`);
  const sync = (): void => {
    for (const button of Array.from(wrap.children)) {
      button.setAttribute(
        "aria-pressed",
        String(button.getAttribute("data-v") === String(ui[key])),
      );
    }
  };
  wrap.addEventListener("click", (ev) => {
    const button = hit(ev, "button[data-v]");
    if (!button) return;
    ui[key] = button.getAttribute("data-v") ?? "";
    sync();
    schedule();
  });
  sync();
}
seg("ssmode", "ssMode");
seg("ssf", "ssf");
seg("f2d", "f2d");
seg("fds", "fds");
seg("dbt", "db");
seg("lsb", "lsB");
seg("lsa", "lsA");

/** The chips of the beams, in one of the places that hold them. */
function fillChips(wrap: Element, beams: readonly Beam[]): void {
  wrap.innerHTML = "";
  for (const group of chipGroups(names, beams, ui.behind)) {
    const box = document.createElement("div");
    box.className = "bgrp";
    box.setAttribute("data-eq", group.eq);
    box.innerHTML = `<p class="bgrp-h">${group.heading}</p>`;
    const row = document.createElement("div");
    row.className = "chips";
    box.appendChild(row);
    for (const item of group.items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tog";
      if (item.eq !== null) button.setAttribute("data-eq", item.eq);
      button.style.setProperty("--c", item.colour);
      button.innerHTML = item.html;
      button.setAttribute("aria-pressed", item.pressed ? "true" : "false");
      button.setAttribute("data-bid", item.id);
      button.addEventListener("click", () => {
        ui.behind[item.id] = !ui.behind[item.id];
        each(`.tog[data-bid="${item.id}"]`, (other) => {
          other.setAttribute("aria-pressed", ui.behind[item.id] ? "true" : "false");
        });
        schedule();
      });
      row.appendChild(button);
    }
    wrap.appendChild(box);
  }
}

function buildChips(): void {
  const beams = beamsNow();
  const defaults = chipDefaults(beams, ui.behind, ui.fp);
  ui.behind = defaults.behind;
  ui.fp = defaults.fp;
  each("[data-chipwrap]", (wrap) => {
    if (wrap.offsetParent !== null || wrap.id === "allb-chips") fillChips(wrap, beams);
  });
}

document.addEventListener(
  "click",
  (ev) => {
    const target = hit(ev, "[data-secall], [data-all]");
    if (!target) return;
    ev.preventDefault();
    ev.stopPropagation();
    const set = (details: Element, open: boolean): void => {
      if (details instanceof HTMLDetailsElement) details.open = open;
    };
    if (target.hasAttribute("data-all")) {
      const on = target.getAttribute("data-all") === "1";
      each("details.sub", (card) => {
        if (!(on && card.hasAttribute("data-guard"))) set(card, on);
      });
    } else {
      const section = must(target.closest("details.sec"), "section around the button");
      const on = target.getAttribute("data-secall") === "1";
      if (on) set(section, true);
      for (const card of Array.from(section.querySelectorAll("details.sub"))) {
        if (!(on && card.hasAttribute("data-guard"))) set(card, on);
      }
    }
  },
  true,
);

document.addEventListener("click", (ev) => {
  const target = hit(ev, "[data-tosel]");
  if (!target) return;
  const card = must(target.closest("details.sub"), "card around the button");
  const choice = must(card.querySelector<HTMLElement>("[data-inlsel]"), "choice of beams");
  const picture = card.querySelector("svg.fig, #b3d");
  if (picture && picture.nextElementSibling !== choice) {
    must(picture.parentNode, "parent of the picture").insertBefore(choice, picture.nextSibling);
  }
  choice.hidden = !choice.hidden;
  target.textContent = choice.hidden ? "Change" : "Done";
  target.setAttribute("aria-expanded", String(!choice.hidden));
  if (!choice.hidden) {
    fillChips(must(choice.querySelector("[data-chipwrap]"), "place for the chips"), beamsNow());
  }
  applyEq(equipmentNow());
});

each("details.sub", (card) => {
  if (!(card instanceof HTMLDetailsElement)) return;
  const key = card.getAttribute("data-sub") ?? "";
  if (!ui.sub) ui.sub = {};
  if (ui.sub[key] === false || card.hasAttribute("data-guard")) card.open = false;
  card.addEventListener("toggle", () => {
    ui.sub[key] = card.open;
    if (card.open) schedule();
    else save();
  });
});

document.addEventListener("click", (ev) => {
  const button = hit(ev, "[data-copy]");
  if (!button) return;
  ev.preventDefault();
  const text = button.getAttribute("data-copy") ?? "";
  const label = button.getAttribute("data-lab") || (button.textContent ?? "");
  button.setAttribute("data-lab", label);
  const done = (ok: boolean): void => {
    if (ok) button.textContent = "Copied";
    else {
      button.textContent = label === "Copy address" ? "Select and copy the address" : "Copy failed";
    }
    setTimeout(() => {
      button.textContent = label;
    }, COPY_NOTE_MS);
  };
  const fallback = (): void => {
    try {
      const field = document.createElement("textarea");
      field.value = text;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      must(button.parentNode, "parent of the copy button").appendChild(field);
      field.select();
      const ok = document.execCommand("copy");
      field.remove();
      done(ok);
    } catch {
      done(false);
    }
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => done(true), fallback);
  } else fallback();
});

buildChips();
buildData();
addQM();

// The beam angles ask before they open.
(() => {
  const dialog = $("ang-dlg");
  each("details.sub[data-guard]", (card) => {
    if (!(card instanceof HTMLDetailsElement)) return;
    const summary = must(card.querySelector<HTMLElement>("summary"), "heading of the card");
    summary.addEventListener("click", (ev) => {
      if (card.open) return;
      ev.preventDefault();
      if (dialog instanceof HTMLDialogElement && typeof dialog.showModal === "function") {
        dialog.returnValue = "";
        dialog.onclose = () => {
          if (dialog.returnValue === "ok") card.open = true;
          summary.focus();
        };
        dialog.showModal();
        placeDlg(dialog, summary);
        dialog.querySelector<HTMLElement>(".dlg-ok")?.blur();
      } else card.open = true;
    });
  });
})();

function setAllBeams(on: boolean): void {
  const eq = equipmentNow();
  for (const beam of beamsNow()) if (eq[beam.eq]) ui.behind[beam.id] = on;
  buildChips();
  schedule();
}

document.addEventListener("click", (ev) => {
  const target = hit(ev, "[data-setall]");
  if (target) setAllBeams(target.getAttribute("data-setall") === "1");
});

/** The label of a chip of the error graphs, in the unit of the page. */
function depthLabel(depth: number): string {
  return `${errDepthShown(fmt, depth)} ${fmt.unit}`;
}

/** Writes the chosen system to everything on the page that names a unit or counts in one. */
function syncUnits(): void {
  fmt = createFormatter(undefined, system);
  const select = $("units");
  if (isField(select)) select.value = system;
  each("[data-units]", (button) => {
    button.setAttribute("aria-pressed", String(button.getAttribute("data-units") === system));
  });
  for (const id of LENGTH_FIELDS) {
    const unit = $(id)?.closest(".stepper")?.querySelector(".unit");
    if (unit) unit.textContent = fmt.unit;
  }
  each("[data-len-unit]", (el) => {
    el.textContent = fmt.unit;
  });
  const sogu = $("sogu");
  if (sogu instanceof HTMLSelectElement) {
    const offered = speedChoices(system);
    for (const option of Array.from(sogu.options)) {
      const hidden = !offered.includes(option.value);
      option.hidden = hidden;
      option.disabled = hidden;
    }
    if (!offered.includes(sogu.value)) sogu.value = offered[0] ?? sogu.value;
  }
  each("[data-len]", (el) => {
    el.textContent =
      system === "imperial"
        ? `${el.getAttribute("data-ft") ?? ""} ${fmt.unit}`
        : `${el.getAttribute("data-len") ?? ""} ${fmt.unit}`;
  });
  // Prose that names a distance in words: "a few meters", "about 10 feet".
  each("[data-len-word]", (el) => {
    const words =
      system === "imperial" ? el.getAttribute("data-ft-word") : el.getAttribute("data-len-word");
    if (words) el.textContent = words;
  });
  const example = workedExample(fmt);
  apply({
    "err-svg": { attrs: { "aria-label": example.aria } },
    "ex-label": { text: example.label },
    "ex-rows": {
      html: example.rows
        .map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`)
        .join(""),
    },
    "ex-math": { text: example.math },
  });
  for (const id of ["err-chips", "rel-chips"]) {
    Array.from($(id)?.children ?? []).forEach((chip, i) => {
      const depth = ERR_DEPTHS[i];
      const sq = chip.querySelector(".sq");
      if (depth !== undefined && sq) chip.innerHTML = `${sq.outerHTML}${depthLabel(depth)}`;
    });
  }
}

/** A speed as a field writes it: to a tenth, without trailing zeros. */
function speedText(ms: number, unit: string): string {
  return fieldText(Math.round(speedFromMs(ms, unit) * 10) / 10, 1);
}

/**
 * A page that was saved with a speed unit its system does not offer (`imperial`
 * with km/h, `metric` with mph) reads it as the unit it names: the speed is
 * converted through m/s into the unit the page of its system selects. A unit
 * the page does not know gives both fields the values of the markup.
 */
function readSavedSpeed(): void {
  const sog = $("sog");
  const sogu = $("sogu");
  if (!(sog instanceof HTMLInputElement) || !(sogu instanceof HTMLSelectElement)) return;
  if (speedChoices(system).includes(sogu.value)) return;
  if (!isSpeedUnit(sogu.value)) {
    sog.value = sog.defaultValue;
    const first = speedChoices(system)[0] ?? "";
    sogu.value = Array.from(sogu.options).find((o) => o.defaultSelected)?.value ?? first;
    return;
  }
  const unit = speedUnitFor(system, sogu.value);
  const typed = num(sog.value);
  if (Number.isFinite(typed)) sog.value = speedText(metresASecond(typed, sogu.value), unit);
  sogu.value = unit;
}

/**
 * Switches the page to the other system: every field of length and the speed
 * are written in the new unit, from the value they hold in metres and metres a
 * second, and everything that names a unit follows. A field that still shows
 * what the last switch wrote goes back to the text it had before; a field that
 * holds no number is left as typed.
 */
function setSystem(next: UnitSystem): void {
  if (next === system) {
    syncUnits();
    return;
  }
  const lengths = new Map<string, { metres: number; text: string; kept: Written | undefined }>();
  for (const id of LENGTH_FIELDS) {
    const field = $(id);
    if (!isField(field)) continue;
    const kept = written.get(id);
    const matches = kept !== undefined && kept.text === field.value;
    lengths.set(id, {
      metres: matches ? kept.base : metresOfField(id, field.value),
      text: field.value,
      kept: matches ? kept : undefined,
    });
  }
  const sog = $("sog");
  const sogu = $("sogu");
  const unitWas = isField(sogu) ? sogu.value : "";
  const speedKept = written.get("sog");
  const speedMatches =
    speedKept !== undefined && speedKept.text === textOf("sog") && speedKept.unit === unitWas;
  const speed = speedMatches ? speedKept.base : settingsNow().ms;
  system = next;
  syncUnits();
  for (const [id, { metres, text: before, kept }] of lengths) {
    const field = $(id);
    if (!isField(field)) continue;
    if (!Number.isFinite(metres)) {
      written.delete(id);
      continue;
    }
    const text =
      kept?.fromText ??
      fieldText(roundShown(system, toShown(system, metres)), system === "imperial" ? 1 : 2);
    field.value = text;
    written.set(id, { text, base: metres, fromText: before });
  }
  if (isField(sog) && isField(sogu)) {
    const unit = speedUnitFor(system, unitWas);
    sogu.value = unit;
    if (Number.isFinite(speed)) {
      const text =
        speedMatches && speedKept.fromUnit === unit ? speedKept.fromText : speedText(speed, unit);
      const before = { text: sog.value, unit: unitWas };
      sog.value = text;
      written.set("sog", { text, base: speed, unit, fromText: before.text, fromUnit: before.unit });
    } else written.delete("sog");
  }
  syncUnits();
  // The cards of the Data section hold lengths that were written when they were built.
  buildData();
  schedule();
}

/**
 * A field of length that the saved state of an imperial page lacks, because it
 * was saved before the field was added, still holds the metric default of the
 * markup: it is written in feet, from that default.
 */
function unsavedLengths(): void {
  if (system === "metric") return;
  for (const id of LENGTH_FIELDS) {
    const field = $(id);
    if (!isField(field) || restoreField(state.v, id, false)) continue;
    const metres = num(field.value);
    if (!Number.isFinite(metres)) continue;
    const before = field.value;
    const text = fieldText(roundShown(system, toShown(system, metres)), 1);
    field.value = text;
    written.set(id, { text, base: metres, fromText: before });
  }
}

each("[data-units]", (button) => {
  button.addEventListener("click", () => setSystem(systemOf(button.getAttribute("data-units"))));
});
$("units")?.addEventListener("change", (ev) => {
  if (ev.target instanceof HTMLSelectElement) setSystem(systemOf(ev.target.value));
});

// The depths of the error graph: each is shown or hidden.
(() => {
  const wrap = must($("err-chips"), "chips of the error graph");
  wrap.innerHTML = "";
  ERR_DEPTHS.forEach((depth, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.innerHTML = `<span class="sq" style="background:var(--s${i + 1})"></span>${depthLabel(depth)}`;
    const sync = (): void => {
      button.setAttribute("aria-pressed", ui.errOn[depth] ? "true" : "false");
    };
    sync();
    button.addEventListener("click", () => {
      ui.errOn[depth] = !ui.errOn[depth];
      sync();
      schedule();
    });
    wrap.appendChild(button);
  });
})();

// The depth of the relative-error graph: one is chosen.
(() => {
  const wrap = must($("rel-chips"), "chips of the relative-error graph");
  const sync = (): void => {
    Array.from(wrap.children).forEach((chip, i) => {
      chip.setAttribute("aria-pressed", String(ERR_DEPTHS[i] === Number(ui.relDepth)));
    });
  };
  ERR_DEPTHS.forEach((depth, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.innerHTML = `<span class="sq" style="background:var(--s${i + 1})"></span>${depthLabel(depth)}`;
    button.addEventListener("click", () => {
      ui.relDepth = depth;
      sync();
      schedule();
    });
    wrap.appendChild(button);
  });
  sync();
})();

each(".stepper button", (button) => {
  button.addEventListener("click", () => {
    const id = button.getAttribute("data-for") ?? "";
    let current = num(textOf(id));
    if (!Number.isFinite(current)) current = 0;
    const metricStep = Number.parseFloat(button.getAttribute("data-step") ?? "");
    const step = LENGTH_FIELDS.has(id)
      ? Math.sign(metricStep) * stepShown(system, Math.abs(metricStep))
      : metricStep;
    const field = must($(id), `field ${id}`);
    if (isField(field)) {
      field.value = fmt
        .num(Math.max(0, Math.round((current + step) * 10) / 10), 1)
        .replace(/[.,]0$/, "");
    }
    schedule();
  });
});

document.addEventListener("input", (ev) => {
  if (ev.target instanceof Element && ev.target.matches("input, select")) schedule();
});
document.addEventListener("change", (ev) => {
  if (ev.target instanceof Element && ev.target.matches("select, input[type=checkbox]")) schedule();
});
document.addEventListener("click", (ev) => {
  if (!hit(ev, "[data-goto]")) return;
  if (mode === "quick") setView("lab", pins);
  selectTab(FIRST_TAB);
  must($("sec-set"), "Settings").scrollIntoView({ behavior: "smooth", block: "start" });
});
must($("ang-reset"), "reset button").addEventListener("click", () => {
  each("#ang-img [data-def], #ang-live [data-def]", (el) => {
    if (isField(el)) el.value = el.getAttribute("data-def") ?? "";
  });
  schedule();
});
must($("img-p"), "choice of transducer").addEventListener("change", () => {
  fillSec();
  fillLive();
  buildImg();
  buildLive();
  setNames();
  buildChips();
  buildData();
  schedule();
});
must($("img-s"), "choice of second transducer").addEventListener("change", () => {
  buildImg();
  buildChips();
  buildData();
  schedule();
});
must($("live-p"), "choice of live sonar").addEventListener("change", () => {
  buildLive();
  setNames();
  buildChips();
  buildData();
  schedule();
});

// The stopwatch.
(() => {
  let started: number | null = null;
  let ticking: number | undefined;
  const button = must($("sw-btn"), "stopwatch button");
  const shown = must($("sw-out"), "stopwatch time");
  button.addEventListener("click", () => {
    if (started === null) {
      const from = Date.now();
      started = from;
      button.textContent = "Stop";
      button.setAttribute("aria-pressed", "true");
      ticking = window.setInterval(() => {
        shown.textContent = `${fmt.num((Date.now() - from) / 1000, 1)} s`;
      }, STOPWATCH_TICK_MS);
    } else {
      window.clearInterval(ticking);
      const seconds = (Date.now() - started) / 1000;
      started = null;
      button.textContent = "Start stopwatch";
      button.setAttribute("aria-pressed", "false");
      shown.textContent = `measured ${fmt.num(seconds, 1)} s`;
      const field = $("tscr");
      if (isField(field)) field.value = fmt.num(seconds, 1);
      schedule();
    }
  });
})();

// The tabs of Full Lab: one section is shown at a time, the one its tab names, and it is always open.
// A visitor opens and closes the cards inside a section, not the section, so `ui.open` of an earlier
// page is kept as it was saved and is no longer read or written.

/** The sections, by key, in the order of their tabs. */
function tabKeys(): string[] {
  return Array.from(document.querySelectorAll("#tabs [data-tab]")).map(
    (tab) => tab.getAttribute("data-tab") ?? "",
  );
}

/** The tabs of the sections that the sonars of the page do not hide (`applyEq`). */
function shownTabs(): string[] {
  return tabKeys().filter((key) => !$(`sec-${key}`)?.hidden);
}

/** The tab that is the current one now. */
function currentTab(): string {
  return tabOf(ui.tab, shownTabs());
}

/** Shows the section of the current tab and its tab drawn as the current one; hides the tabs of hidden sections. */
function showTab(): void {
  const shown = shownTabs();
  const current = tabOf(ui.tab, shown);
  for (const key of tabKeys()) {
    const section = $(`sec-${key}`);
    const tab = $(`tab-${key}`);
    if (!(section instanceof HTMLDetailsElement) || !tab) continue;
    section.open = true;
    section.classList.toggle("off", key !== current);
    tab.hidden = !shown.includes(key);
    tab.setAttribute("aria-selected", String(key === current));
    tab.tabIndex = key === current ? 0 : -1;
  }
  const strip = $("tabs");
  const tab = $(`tab-${current}`);
  if (strip && tab && strip.scrollWidth > strip.clientWidth) {
    if (tab.offsetLeft < strip.scrollLeft) strip.scrollLeft = Math.max(0, tab.offsetLeft - 8);
    else if (tab.offsetLeft + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = tab.offsetLeft + tab.offsetWidth - strip.clientWidth + 8;
    }
  }
}

/** Takes the page to the tab of a section: shown, saved and drawn. */
function selectTab(key: string): void {
  ui.tab = key;
  showTab();
  schedule();
}

showTab();

each("#tabs [data-tab]", (tab) => {
  tab.addEventListener("click", () => selectTab(tab.getAttribute("data-tab") ?? FIRST_TAB));
});
$("tabs")?.addEventListener("keydown", (ev) => {
  // A key with Alt, Ctrl or Meta held belongs to the browser (Alt+Left is Back, Ctrl+Home scrolls).
  if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
  const key = nextTab(shownTabs(), currentTab(), ev.key);
  if (key === null) return;
  ev.preventDefault();
  selectTab(key);
  $(`tab-${key}`)?.focus();
});
// A section's own heading is no toggle in Full Lab.
document.addEventListener("click", (ev) => {
  const summary = hit(ev, "details.sec > summary");
  if (summary && !(ev.target instanceof Element && ev.target.closest("button")))
    ev.preventDefault();
});

// ---------------------------------------------------------------------------
// Quick Boat and Full Lab
// ---------------------------------------------------------------------------

/** The view the page is in, and the panels pinned to Quick Boat, in the order they were pinned. */
let mode: Mode = modeOf(ui.mode);
let pins: string[] = [];

/** Finds every panel that can be pinned and gives it its star; the page is in Full Lab until `place` moves the pinned ones. */
function setupPins(): void {
  each("details.sub[data-sub]", (card) => {
    const key = card.getAttribute("data-sub") ?? "";
    const panel = card.closest("section.panel");
    const section = card.closest("details.sec");
    const summary = card.querySelector(":scope > summary");
    if (!key || !panel || !section || !summary || card.closest("#data-list")) return;
    const home = document.createComment(`home of ${key}`);
    panel.before(home);
    const from = section.getAttribute("data-sec") ?? "";
    const needs = section.getAttribute("data-eq");
    // A panel taken out of its section still waits for the sonars its section is for.
    if (needs && !panel.hasAttribute("data-eq")) panel.setAttribute("data-eq", needs);
    pinnable.set(key, { panel, home, from });
    const star = document.createElement("button");
    star.type = "button";
    star.className = "star";
    star.setAttribute("data-pin", key);
    summary.appendChild(star);
  });
  pins = pinsOf(ui.pins, [...pinnable.keys()]);
}

/** The words of a panel's title, for what its star says. */
function titleOf(key: string): string {
  const title = pinnable.get(key)?.panel.querySelector(".eyebrow")?.textContent ?? key;
  return title.trim();
}

/** Puts the page in its view: the pinned panels in the stack in Quick Boat, every panel at home in Full Lab. */
function place(): void {
  const quick = mode === "quick";
  const stack = must($("qb-stack"), "stack of Quick Boat");
  for (const [key, entry] of pinnable) {
    if (!(quick && pins.includes(key)) && entry.panel.parentElement === stack) {
      entry.home.after(entry.panel);
    }
  }
  if (quick) {
    for (const key of pins) {
      const entry = pinnable.get(key);
      if (entry) stack.appendChild(entry.panel);
    }
  }
  must($("qb"), "Quick Boat").hidden = !quick;
  must($("lab"), "Full Lab").hidden = quick;
  each("[data-labonly]", (el) => {
    (el as HTMLElement).hidden = quick;
  });
  each(".modesw [data-mode]", (button) => {
    button.setAttribute("aria-pressed", String(button.getAttribute("data-mode") === mode));
  });
  apply({
    "qb-count": { text: pinnedText(pins.length) },
    "qb-empty": { hidden: pins.length > 0 },
  });
  for (const [key, entry] of pinnable) {
    const star = entry.panel.querySelector(`.star[data-pin="${key}"]`);
    if (!star) continue;
    const on = pins.includes(key);
    star.setAttribute("aria-pressed", String(on));
    star.setAttribute(
      "aria-label",
      `${on ? "Unpin" : "Pin"} ${titleOf(key)} ${on ? "from" : "to"} Quick Boat`,
    );
    star.textContent = on ? "★" : "☆";
  }
  buildChips();
  schedule();
}

/** Saves the view and the pins, and puts the page in them. */
function setView(next: Mode, nextPins: string[]): void {
  mode = next;
  pins = nextPins;
  ui.mode = mode;
  ui.pins = pinsText(pins);
  place();
  save();
}

document.addEventListener(
  "click",
  (ev) => {
    const star = hit(ev, "[data-pin]");
    if (!star) return;
    ev.preventDefault();
    ev.stopPropagation();
    const key = star.getAttribute("data-pin") ?? "";
    setView(mode, pins.includes(key) ? withoutPin(pins, key) : withPin(pins, key));
  },
  true,
);

document.addEventListener("click", (ev) => {
  const button = hit(ev, "[data-mode]");
  if (button) setView(modeOf(button.getAttribute("data-mode")), pins);
});

/** The "?" of a long paragraph, which Quick Boat shows instead of the paragraph. */
function setupProse(): void {
  each("section.panel .subb p.hint:not([id])", (paragraph) => {
    if (!isLongProse(paragraph.textContent ?? "") || paragraph.closest("#data-list")) return;
    paragraph.setAttribute("data-prose", "");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "proseq";
    button.setAttribute("data-prose-btn", "");
    button.setAttribute("aria-label", "Show the explanation");
    button.textContent = "?";
    paragraph.before(button);
  });
}

document.addEventListener(
  "click",
  (ev) => {
    const button = hit(ev, "[data-prose-btn]");
    if (!button) return;
    ev.preventDefault();
    ev.stopPropagation();
    const paragraph = must(button.nextElementSibling, "paragraph after the button");
    const title = button.closest("section.panel")?.querySelector(".eyebrow")?.textContent ?? "";
    apply({
      "help-h": { text: title.trim() },
      "help-sub": { text: "", hidden: true },
      "help-fig": { html: "" },
      "help-x": { html: `<span>${paragraph.innerHTML}</span>` },
      "help-note": { text: "" },
    });
    showDialog($("help-dlg"), button);
  },
  true,
);

// The two boxes of the hero card write the fields they show; the page draws again for the input.
for (const [box, field] of [
  ["hero-dep", "dep"],
  ["hero-ssr", "ssR"],
] as const) {
  $(box)?.addEventListener("input", () => {
    const from = $(box);
    const to = $(field);
    if (isField(from) && isField(to)) to.value = from.value;
  });
}

setupPins();
setupProse();
place();

renderAll();
