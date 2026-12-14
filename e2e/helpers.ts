import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect, type Page, type WebSocketRoute } from "@playwright/test";

/** The key the page saves its state under. */
export const STORAGE_KEY = "sonar-geometry";

/** The sections of the page, by the name each has in the saved state. */
export const SECTIONS = ["set", "ls", "ss", "vs", "at", "cmp", "db", "data", "math"] as const;

export type Section = (typeof SECTIONS)[number];

/** What the page saves: the value of every field, and the view state. */
export interface Saved {
  v: Record<string, string | boolean>;
  ui: Record<string, unknown>;
}

/**
 * What a visitor has saved when the test has not said otherwise: the page in
 * Full Lab, where the sections are. A page with nothing saved opens in Quick
 * Boat; a test of that sets `firstVisit`.
 */
export const LAB_SEED = '{"v":{},"ui":{"mode":"lab"}}';

/**
 * The address of the stand-in Signal K server of the browser tests (RULES.md L § 9 (3)): the one
 * address a WebSocket of the page may open to. A test that calls `standIn.serve()` has Playwright
 * answer there; with no `serve()` nothing listens at it, which is a refused connection.
 */
export const STAND_IN_ADDRESS = "ws://127.0.0.1:4590/signalk/v1/stream";

/**
 * The address of the preview build (playwright.config.ts): the page with every feature that the
 * released page does not have, the Signal K provider and the replay (src/features.cjs). A test of
 * a feature runs there; the released page is the base URL.
 */
export const PREVIEW_URL = "http://localhost:4174";

/** What a test says to the guard of every test. */
export interface Watch {
  /** Accepts the console errors whose text matches, for this test only. */
  allowConsoleError(pattern: RegExp): void;
}

/** One connection the page opened to the stand-in. */
export interface Connection {
  /** The address the page opened, with its query. */
  readonly url: string;
  /** What the page sent, in order. */
  readonly sent: string[];
  /** Whether the page has closed it. */
  pageClosed: boolean;
  /** Sends a text frame, or a binary one, to the page. */
  send(frame: string | Buffer): void;
  /** Closes it from the server's side. */
  close(code?: number): void;
}

/** The stand-in server. */
export interface StandIn {
  readonly address: string;
  /** Every connection the page opened to the address, in order. */
  readonly connections: Connection[];
  /** From now on Playwright answers at the address; `onConnect` runs at each connection. */
  serve(onConnect?: (connection: Connection, index: number) => void): Promise<void>;
  /** Says that this test expects the console errors of a refused connection to the address, and no other. */
  expectRefusal(): void;
}

/**
 * The server's own clock in the messages of the stand-in: the hello says `HELLO_AT`, and each delta that
 * `delta` writes says one second later than the one before, as a server's readings go. A test that needs
 * another time gives it to `delta` or `hello`, in milliseconds since the epoch (the floor rule, 3.2).
 */
export const HELLO_AT = Date.parse("2026-12-04T12:00:00.000Z");
let nextStamp = HELLO_AT + 1000;

/** A Signal K delta for one vessel context, the way the stream writes it: one update, with its timestamp. */
export function delta(
  values: Record<string, number | null | string>,
  context = "vessels.self",
  at?: number,
): string {
  let stamp = at;
  if (stamp === undefined) {
    stamp = nextStamp;
    nextStamp += 1000;
  }
  return JSON.stringify({
    context,
    updates: [
      {
        timestamp: new Date(stamp).toISOString(),
        values: Object.entries(values).map(([path, value]) => ({ path, value })),
      },
    ],
  });
}

/** The two paths of the provider. */
export const DEPTH_PATH = "environment.depth.belowTransducer";
export const SPEED_PATH = "navigation.speedOverGround";

/** The hello message a Signal K server sends first, with the server's time. */
export const hello = (self: string, at = HELLO_AT): string =>
  JSON.stringify({
    name: "stand-in",
    version: "1.7.0",
    self,
    timestamp: new Date(at).toISOString(),
  });

/**
 * Every test of the page runs with this: it fails on a console error, on an
 * uncaught error, on a request for anything but the page's own document and on a
 * WebSocket opened to any address but the stand-in's (`STAND_IN_ADDRESS`). Playwright
 * does not report a WebSocket it answers itself (`routeWebSocket`) to `page.on("websocket")`,
 * so those are exactly the connections the stand-in serves; every other one, a refused one
 * at the stand-in's address included, is reported and checked against the address.
 */
export const test = base.extend<{
  watched: Watch;
  standIn: StandIn;
  firstVisit: boolean;
  realTabs: boolean;
}>({
  firstVisit: [false, { option: true }],
  // Full Lab shows one section at a time. The tests of the sections were written when every
  // section was on screen; they run with the sections of the other tabs shown (what is drawn is
  // still only the section of the current tab, which `openSection` chooses), so that they go on
  // checking what they check. `tabs.e2e.ts` and the layout tests run with the tabs as a visitor has them.
  realTabs: [false, { option: true }],
  watched: [
    async ({ page, baseURL, firstVisit, realTabs }, use) => {
      if (!realTabs) {
        await page.addInitScript(() => {
          document.addEventListener("DOMContentLoaded", () => {
            const style = document.createElement("style");
            style.textContent = "#lab details.sec.off:not([hidden]) { display: block !important; }";
            document.head.append(style);
          });
        });
      }
      if (!firstVisit) {
        await page.addInitScript(
          ([key, value]) => {
            if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
          },
          [STORAGE_KEY, LAB_SEED] as const,
        );
      }
      const problems: string[] = [];
      const requested = new Set<string>();
      const allowed: RegExp[] = [];
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        if (allowed.some((pattern) => pattern.test(message.text()))) return;
        problems.push(`console error: ${message.text()}`);
      });
      page.on("pageerror", (error) => problems.push(`uncaught error: ${error.message}`));
      page.on("request", (request) => requested.add(request.url()));
      page.on("websocket", (socket) => {
        if (!socket.url().startsWith(STAND_IN_ADDRESS)) {
          problems.push(`WebSocket opened to ${socket.url()}, not to the stand-in`);
        }
      });
      await use({ allowConsoleError: (pattern) => allowed.push(pattern) });
      expect(problems).toEqual([]);
      // The document itself, whatever query a test put on its address: nothing from another host or path.
      const paths = [
        ...new Set([...requested].map((u) => `${new URL(u).origin}${new URL(u).pathname}`)),
      ];
      expect(paths, "page loaded more than its own document").toEqual([`${baseURL}/`]);
    },
    { auto: true },
  ],
  standIn: async ({ page, watched }, use) => {
    const connections: Connection[] = [];
    const escaped = STAND_IN_ADDRESS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await use({
      address: STAND_IN_ADDRESS,
      connections,
      async serve(onConnect) {
        await page.routeWebSocket(
          new RegExp(`^${escaped}(/)?(\\?.*)?$`),
          (route: WebSocketRoute) => {
            const connection: Connection = {
              url: route.url(),
              sent: [],
              pageClosed: false,
              send: (frame) => route.send(frame),
              close: (code) => route.close(code === undefined ? undefined : { code }),
            };
            route.onMessage((message) => connection.sent.push(String(message)));
            // The page closed its socket: closing the other side too makes the page's own `close` event fire, as a real server's answer does.
            route.onClose(() => {
              connection.pageClosed = true;
              route.close();
            });
            connections.push(connection);
            onConnect?.(connection, connections.length - 1);
          },
        );
      },
      expectRefusal() {
        watched.allowConsoleError(new RegExp(`^WebSocket connection to '${escaped}[^']*' failed`));
      },
    });
  },
});

export { expect };

/** Waits until the page has drawn what an event asked for: two animation frames. */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<null>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done(null)));
      }),
  );
}

/**
 * Shows a section the way a visitor does, by its tab, unless it is the one shown. Full Lab
 * shows one section at a time, always open; the others are hidden until their tab is chosen.
 */
export async function openSection(page: Page, section: Section): Promise<void> {
  const tab = page.locator(`#tab-${section}`);
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(`#sec-${section}`)).toBeVisible();
  await settled(page);
}

/** The sections whose tabs are shown, in the order of the tabs. */
export async function shownSections(page: Page): Promise<Section[]> {
  return page
    .locator("#tabs [data-tab]:not([hidden])")
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-tab") as string))
    .then((keys) => keys as Section[]);
}

/** Calls `check` with each of the sections, one after the other, each shown by its tab. */
export async function eachSection(
  page: Page,
  check: (section: Section) => Promise<void>,
  only?: readonly Section[],
): Promise<void> {
  for (const section of only ?? (await shownSections(page))) {
    await openSection(page, section);
    await check(section);
  }
}

/** The state the page has saved. */
export async function saved(page: Page): Promise<Saved> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), STORAGE_KEY);
}

/**
 * The view state without the cards that are noted as open. A card the markup
 * has open is noted as open when its toggle event reaches the page's script,
 * which depends on how fast the page was read; a card that is not noted loads
 * as open too, so the two states are the same to a visitor.
 */
export function withoutOpenCards(ui: Record<string, unknown>): Record<string, unknown> {
  const sub = (ui.sub ?? {}) as Record<string, boolean>;
  return { ...ui, sub: Object.fromEntries(Object.entries(sub).filter(([, open]) => !open)) };
}

/** The text the page has saved its state as. */
export async function savedText(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
}

/** Loads the page as a visitor who has `state` saved (over the Full Lab a test starts in). */
export async function gotoWith(
  page: Page,
  state: unknown,
  options: { keepView?: boolean } = {},
): Promise<void> {
  let value = typeof state === "string" ? state : JSON.stringify(state);
  if (!options.keepView && typeof state === "object" && state !== null) {
    // A state that does not say which view it is in is shown in Full Lab, where the sections are.
    const { ui, ...rest } = state as { ui?: Record<string, unknown> };
    value = JSON.stringify({ ...rest, ui: { mode: "lab", ...ui } });
  }
  await page.addInitScript(
    ([key, text, seed]) => {
      const now = localStorage.getItem(key);
      if (now === null || now === seed) localStorage.setItem(key, text);
    },
    [STORAGE_KEY, value, LAB_SEED] as const,
  );
  await page.goto("/");
  await settled(page);
}

/** Loads the page with every section open. */
export async function gotoAllOpen(page: Page): Promise<void> {
  await gotoWith(page, { v: {}, ui: { open: Object.fromEntries(SECTIONS.map((s) => [s, true])) } });
}

/**
 * A digest of what a canvas shows and how many colours it has: a canvas
 * nothing was drawn on has one colour.
 */
export async function picture(
  page: Page,
  id: string,
): Promise<{ digest: number; colours: number }> {
  return page.evaluate((canvasId) => {
    const canvas = document.getElementById(canvasId) as HTMLCanvasElement;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(`no 2D context on ${canvasId}`);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const words = new Uint32Array(data.buffer);
    const seen = new Set<number>();
    let digest = 0x811c9dc5;
    for (const word of words) {
      if (seen.size < 64) seen.add(word);
      digest = Math.imul(digest ^ word, 0x01000193);
    }
    return { digest: digest >>> 0, colours: seen.size };
  }, id);
}

/** How far the document is wider than the window, in pixels. */
export async function sidewaysOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** One recording of the earlier page, as `fixtures/README.md` describes a file. */
export interface Recording {
  scenario: {
    seed: Saved | null;
    fields: Record<string, string | boolean>;
    ui: Record<string, unknown>;
    theme: Record<string, string>;
  };
}

/** The `page` file of a recorded scenario of the earlier page, in one colour scheme. */
export function recording(scenario: string, scheme: "light" | "dark"): Recording {
  const file = join(__dirname, "..", "fixtures", "legacy", scenario, scheme, "page.json");
  return JSON.parse(readFileSync(file, "utf8"));
}

// Helpers of the tests of the live connection (live-connection.e2e.ts, live-source.e2e.ts).

export const state = (page: Page) => page.locator("#sk-state");
export const depth = (page: Page) => page.locator("#dep-ro-value");
export const speed = (page: Page) => page.locator("#sog-ro-value");

/** Full Lab with Settings shown, and nothing saved but `v`. */
export async function lab(page: Page, v: Record<string, string> = {}): Promise<void> {
  await gotoWith(page, { v });
  await openSection(page, "set");
}

/**
 * The same with Playwright's clock in the test's hands: the page's timers stand still until `run`.
 * The page loads with nothing chosen, the clock stops, and then `v` is set the way a visitor sets it
 * (the sources, then the address), so that no timer of the page runs while the clock is running.
 */
export async function timed(page: Page, v: Record<string, string> = {}): Promise<void> {
  await page.clock.install();
  await lab(page);
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  for (const id of ["depth-src", "sog-src"]) {
    const source = v[id];
    if (source !== undefined) await page.locator(`#${id}`).selectOption(source);
  }
  const address = v["sk-addr"];
  if (address !== undefined) await commit(page, address);
}

export const run = (page: Page, ms: number) => page.clock.runFor(ms);

/** Types an address in the "Live data" group and commits it, as a visitor does with Enter. */
export async function commit(page: Page, address: string): Promise<void> {
  const field = page.locator("#sk-addr");
  await field.fill(address);
  await field.press("Enter");
}

/** Chooses Signal K as the source of the data points named. */
export async function bind(page: Page, ...points: ("depth" | "sog")[]): Promise<void> {
  for (const point of points) await page.locator(`#${point}-src`).selectOption("signalk");
}

export const connectionCount = (standIn: StandIn) => expect.poll(() => standIn.connections.length);

/** The one connection of a test, once it is there. */
export async function theConnection(standIn: StandIn, index = 0): Promise<Connection> {
  await connectionCount(standIn).toBeGreaterThan(index);
  const connection = standIn.connections[index];
  if (!connection) throw new Error(`no connection ${index}`);
  return connection;
}
