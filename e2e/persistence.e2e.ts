import {
  expect,
  gotoWith,
  openSection,
  recording,
  STORAGE_KEY,
  saved,
  savedText,
  settled,
  test,
  withoutOpenCards,
} from "./helpers";

// What the page saves and what it loads again: the storage key, the fields and
// the view state stay those of the earlier page, so a state it saved still loads.

/**
 * The fields of a state the earlier page saved, with the fields the page has
 * added: the system of units, in Settings just before the depth, and the four
 * of the boat and rod reach, in SideScan just after the distance on screen, and the
 * source of the depth and of the speed, each just before its field. The released page
 * has no Signal K address field: it is in the preview build only (src/features.cjs).
 */
function withUnits(recorded: Record<string, string | boolean>): Record<string, string | boolean> {
  const fields: Record<string, string | boolean> = {};
  for (const [id, value] of Object.entries(recorded)) {
    if (id === "dep") Object.assign(fields, { units: "metric", "depth-src": "settings" });
    if (id === "sog") fields["sog-src"] = "settings";
    fields[id] = value;
    if (id === "ssR") Object.assign(fields, { rbw: "3", rtp: "0", rof: "1", rrod: "2.74" });
  }
  return fields;
}

/** The cards of the page that the earlier page did not have. */
const NEW_CARDS = ["hero-ss", "reach-h", "dock-h"];

test.describe("a visitor with nothing saved", () => {
  test.use({ firstVisit: true });

  test("saves every field and the view state under the earlier page's key", async ({ page }) => {
    await page.goto("/");
    await settled(page);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    // The version history keeps the version last seen under a key of its own (docs/SPEC.md 5.6 item 4).
    expect([...keys].sort()).toEqual(["acuteping.seen-version", STORAGE_KEY].sort());
    const state = await saved(page);
    expect(Object.keys(state)).toEqual(["v", "ui"]);
    // Every field of the page is saved, in the order of the page: a tick box as true or false.
    const fields = withUnits(recording("defaults", "light").scenario.fields);
    expect(state.v).toEqual(fields);
    expect(Object.keys(state.v)).toEqual(Object.keys(fields));
    const onPage = await page
      .locator("[data-save]")
      .evaluateAll((els) =>
        els.map((el) => [
          el.id,
          (el as HTMLInputElement).type === "checkbox"
            ? (el as HTMLInputElement).checked
            : (el as HTMLInputElement).value,
        ]),
      );
    expect(Object.fromEntries(onPage)).toEqual(fields);
    expect(Object.keys(state.ui)).toEqual([
      "open",
      "lsB",
      "lsA",
      "ssMode",
      "ssf",
      "f2d",
      "fds",
      "db",
      "relDepth",
      "errOn",
      "behind",
      "mode",
      "pins",
      "tab",
      "sub",
    ]);
    // The page opens in Quick Boat with the SideScan hero card pinned, and on the Settings tab.
    expect([state.ui.mode, state.ui.pins, state.ui.tab]).toEqual(["quick", "hero-ss", "set"]);
    // As the earlier page saved it, but for the cards that are noted as open (see `withoutOpenCards`),
    // and the view and the pins it did not have.
    const { mode: _mode, pins: _pins, tab: _tab, ...earlier } = state.ui;
    // The earlier page also saved the state `fp`, which nothing read; the page does not.
    const { fp: _fp, ...recorded } = recording("defaults", "light").scenario.ui;
    expect(withoutOpenCards(earlier)).toEqual(withoutOpenCards(recorded));
    // The cards of the earlier page; the hero card of SideScan is one it did not have.
    const cards = Object.keys(state.ui.sub as object).filter((card) => !NEW_CARDS.includes(card));
    expect(Object.keys(recorded.sub as object)).toEqual(expect.arrayContaining(cards));
  });
});

test("keeps what a visitor set across a reload", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.locator("#dep").fill("7.5");
  await page.locator("#img-p").selectOption("hb_xm920");
  await page.locator("#img-s").selectOption("hb_xm9hw");
  await page.locator("#eq-at").uncheck();
  await page.locator("#sogu").selectOption("kmh");
  await openSection(page, "ss");
  await page.locator("#ssR").fill("18");
  await page.locator('#ssmode button[data-v="susp"]').click();
  await page.locator("#err-chips button").nth(1).click();
  await page.locator('details[data-sub="sim-h"] > summary').click();
  await openSection(page, "db");
  await page.locator('#dbt button[data-v="vs"]').click();
  await page.locator("#frac").fill("25");
  await settled(page);
  const before = await saved(page);
  expect(before.v.dep).toBe("7.5");
  expect((before.ui.sub as Record<string, boolean>)["sim-h"]).toBe(false);

  await page.reload();
  await settled(page);
  await expect(page.locator("#dep")).toHaveValue("7.5");
  await expect(page.locator("#img-p")).toHaveValue("hb_xm920");
  await expect(page.locator("#img-s")).toHaveValue("hb_xm9hw");
  await expect(page.locator("#eq-at")).not.toBeChecked();
  await expect(page.locator("#sogu")).toHaveValue("kmh");
  await expect(page.locator("#ssR")).toHaveValue("18");
  await expect(page.locator("#frac")).toHaveValue("25");
  // The tab the visitor used last is the one shown.
  await expect(page.locator("#tab-db")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#sec-at")).toBeHidden();
  await expect(page.locator("#tab-at")).toBeHidden();
  await openSection(page, "ss");
  await expect(page.locator('#ssmode button[data-v="susp"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#susp-tool")).toBeVisible();
  await expect(page.locator("#bottom-tool")).toBeHidden();
  await expect(page.locator("#err-chips button").nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('details[data-sub="sim-h"]')).not.toHaveAttribute("open", "");
  await openSection(page, "db");
  await expect(page.locator('#dbt button[data-v="vs"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#frac-l")).toHaveText("Echo's distance from the right edge");
  // The names of the brand that was chosen, and the angles of its transducers.
  await expect(page.locator('#sec-ss > summary [data-n="side"]')).toHaveText("Side Imaging");
  await expect(page.locator("#cone0")).toHaveValue("60");
  await expect(page.locator("#side3")).toHaveValue("86");
  await expect(page.locator("#ctx-db")).toContainText("SOG 2.0 km/h");
  // Loading and drawing again saves the same state.
  const after = await saved(page);
  expect(after.v).toEqual(before.v);
  expect(Object.keys(after.v)).toEqual(Object.keys(before.v));
  expect(withoutOpenCards(after.ui)).toEqual(withoutOpenCards(before.ui));
});

test("keeps a beam angle a visitor changed across a reload, and calculates with it", async ({
  page,
}) => {
  await page.goto("/");
  await settled(page);
  await page.locator('details[data-sub="ang-h"] > summary').click();
  await page.locator("#ang-dlg .dlg-ok").click();
  // An angle of the transducer, one of the live sonar, and the way the fans are aimed.
  await page.locator("#cone0").fill("33");
  await page.locator("#side1").fill("41");
  await page.locator("#atw").fill("100");
  await page.locator("#ssalign").selectOption({ index: 1 });
  const aimed = await page.locator("#ssalign").inputValue();
  await settled(page);
  const before = await saved(page);
  expect(before.v).toMatchObject({ cone0: "33", side1: "41", atw: "100", ssalign: aimed });

  await page.reload();
  await settled(page);
  await expect(page.locator("#cone0")).toHaveValue("33");
  await expect(page.locator("#side1")).toHaveValue("41");
  await expect(page.locator("#atw")).toHaveValue("100");
  await expect(page.locator("#ssalign")).toHaveValue(aimed);
  // The angles are marked as changed, and the page saves them again as they are.
  await expect(page.locator('[data-src="cone0"]')).toHaveClass("src mod");
  await expect(page.locator('[data-src="atw"]')).toHaveClass("src mod");
  const after = await saved(page);
  expect(after.v).toEqual(before.v);
  // The cone at 10 m with 33 degrees: 2 x 10 x tan(16.5 degrees) = 5.9 m.
  await openSection(page, "vs");
  await expect(page.locator("#o-cone")).toHaveText("5.9 m across");
});

test("loads the beam angles of a saved state over those of its transducers", async ({ page }) => {
  await gotoWith(page, {
    v: {
      "img-p": "hb_xm920",
      "img-s": "hb_xm9hw",
      "live-p": "ml2",
      cone0: "44",
      side3: "70",
      atw: "99",
    },
    ui: {},
  });
  await expect(page.locator("#img-s")).toHaveValue("hb_xm9hw");
  await expect(page.locator("#live-p")).toHaveValue("ml2");
  await expect(page.locator("#cone0")).toHaveValue("44");
  await expect(page.locator("#side3")).toHaveValue("70");
  await expect(page.locator("#atw")).toHaveValue("99");
  // An angle that was not saved is the transducer's own.
  await expect(page.locator("#side2")).toHaveValue("86");
  expect((await saved(page)).v).toMatchObject({ cone0: "44", side3: "70", atw: "99" });
});

test("loads a state the earlier page saved for two transducers that share a frequency, on the same rows", async ({
  page,
}) => {
  // The earlier page listed 800 kHz to the side once, as the third row, with the 55° of the XM 14 HW
  // (the XM 14 HW's 455 kHz was left out: the XM 14 CMSI has it). The state names that row by its number.
  await gotoWith(page, {
    v: { "img-p": "hb_xm14cmsi", "img-s": "hb_xm14hw", side2: "55" },
    ui: { ssf: "2", fds: "2" },
  });
  await expect(page.locator("#side2")).toHaveValue("55");
  await expect(page.locator('label[for="side2"]')).toContainText("800 kHz (XM 14 HW)");
  // The 455 kHz of the XM 14 HW is listed for it now, after the rows of the earlier page, with its own 86°.
  await expect(page.locator('label[for="side3"]')).toContainText("455 kHz (XM 14 HW)");
  await expect(page.locator("#side3")).toHaveValue("86");
  await openSection(page, "ss");
  await expect(page.locator('#ssf button[data-v="2"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#ssf button[data-v="2"]')).toContainText("800 kHz (XM 14 HW)");
  await openSection(page, "vs");
  await expect(page.locator('#fds button[data-v="2"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#fds button[data-v="2"]')).toContainText("800 kHz (XM 14 HW)");
  expect((await saved(page)).v).toMatchObject({ side2: "55" });
  expect((await saved(page)).ui).toMatchObject({ ssf: "2", fds: "2" });
});

test("saves a card that is closed at once, without waiting for a new drawing", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await settled(page);
  const card = page.locator('details[data-sub="cond-h"]');
  await expect(card).toHaveAttribute("open", "");
  // Nothing else is written while the test waits: the state is the card's own save.
  const writes = await page.evaluate(() => {
    const seen: string[] = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      seen.push(key);
      setItem.call(this, key, value);
    };
    (window as unknown as { writes: string[] }).writes = seen;
    return seen.length;
  });
  expect(writes).toBe(0);
  await card.locator("> summary").click();
  await expect(card).not.toHaveAttribute("open", "");
  await expect
    .poll(async () => ((await saved(page)).ui.sub as Record<string, boolean>)["cond-h"])
    .toBe(false);
  expect(await page.evaluate(() => (window as unknown as { writes: string[] }).writes)).toEqual([
    STORAGE_KEY,
  ]);
  await page.reload();
  await settled(page);
  await expect(page.locator('details[data-sub="cond-h"]')).not.toHaveAttribute("open", "");
  // The same for the tab that is shown.
  await openSection(page, "ss");
  await expect.poll(async () => (await saved(page)).ui.tab).toBe("ss");
  await page.reload();
  await settled(page);
  await expect(page.locator("#tab-ss")).toHaveAttribute("aria-selected", "true");
});

// Legacy writes the closed cards where a card closes (1897) and the depths of the error graph where
// one is pressed (1833): a beam, a stepper and Reset angles (lines 1861, 1942 and 1955) leave both
// as they are, and the tab that was shown.
test("a beam, a stepper and Reset angles keep the tab, the closed cards and the hidden depths across a reload", async ({
  page,
}) => {
  await page.goto("/");
  for (const section of ["set", "ss", "cmp"] as const) await openSection(page, section);
  const card = page.locator('details[data-sub="v3"]');
  await card.locator("> summary").click();
  await expect(card).not.toHaveAttribute("open", "");
  const depths = page.locator("#err-chips button");
  await depths.first().click();
  const pressed = (): Promise<(string | null)[]> =>
    depths.evaluateAll((all) => all.map((chip) => chip.getAttribute("aria-pressed")));
  const hidden = await pressed();
  expect(hidden[0]).toBe("false");
  await page.evaluate(() => document.getElementById("ang-reset")?.click());
  await settled(page);
  await page.locator('#allb-chips .tog[data-bid="cone0"]').click();
  await settled(page);
  await page.locator('#sec-set .stepper button[data-for="dep"]:last-child').click();
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(page.locator("#tab-cmp"), "the tab is still the one shown").toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(card, "the closed card is still closed").not.toHaveAttribute("open", "");
  expect(await pressed(), "the depths of the error graph").toEqual(hidden);
});

test("loads a state the earlier page saved, and saves it back unchanged", async ({ page }) => {
  const { scenario } = recording("saved-by-page", "light");
  const seed = scenario.seed;
  if (!seed) throw new Error("the recording has no saved state");
  // The earlier page had no view; the state is shown in Full Lab, where its sections are.
  // The hero card and the cards of the reach and the dock test are cards the earlier page did not
  // have: the state gives them as open, so that what the page saves does not depend on when the page
  // notes them as open.
  const sub = { ...(seed.ui.sub as object), "hero-ss": true, "reach-h": true, "dock-h": true };
  await gotoWith(page, { ...seed, ui: { ...seed.ui, sub, mode: "lab" } });
  for (const [id, value] of Object.entries(scenario.fields)) {
    const field = page.locator(`[id="${id}"]`);
    if (typeof value === "boolean") expect(await field.isChecked(), id).toBe(value);
    else await expect(field, id).toHaveValue(value);
  }
  await expect(page.locator("#tab-set")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('details[data-sub="sim-h"]')).not.toHaveAttribute("open", "");
  await openSection(page, "ss");
  await expect(page.locator("#susp-tool")).toBeVisible();
  await expect(page.locator("#out-x")).toHaveText("16.4 m");
  await openSection(page, "db");
  await expect(page.locator('#dbt button[data-v="vs"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#db-out")).toHaveText("2.8 m back");
  // The state the page saves after loading is the state it was given, key for key.
  // The earlier page saved no system of units, no source of the depth or of the speed, no view, no pins and no tab: the page adds its metric choice
  // and the two sources (in the order of the page) after the last field, the view in front of the rest (as the helper writes it), then the pins and the tab (the one the test showed last).
  // The pair this state names lists a frequency both transducers have once for each: it has two more
  // down and two more side rows than the earlier page listed, after the rows the earlier page listed
  // (the 455 and 800 kHz of the XM 9 HW). The page saves the angles of those rows
  // after the metric choice, and their choice to show them (behind) after the ones saved. The state
  // `fp` the earlier page saved stays as it was saved: the page reads none of it.
  const moreRows = {
    v: { down4: "75", down5: "45", side4: "86", side5: "86" },
    behind: { side4: true, side5: true, down4: true, down5: true },
  };
  const expectedState = {
    ...seed,
    v: {
      ...seed.v,
      units: "metric",
      "depth-src": "settings",
      "sog-src": "settings",
      ...moreRows.v,
      rbw: "3",
      rtp: "0",
      rof: "1",
      rrod: "2.74",
    },
    ui: {
      mode: "lab",
      ...seed.ui,
      behind: { ...(seed.ui.behind as object), ...moreRows.behind },
      sub,
      pins: "hero-ss",
      tab: "db",
    },
  };
  expect(await savedText(page)).toBe(JSON.stringify(expectedState));
  const { mode: _mode, pins: _pins, tab: _tab, ...earlier } = (await saved(page)).ui;
  // What the earlier page saved is what remains once the rows of the pair's shared frequencies go.
  const without = (rows: unknown, added: object) =>
    Object.fromEntries(Object.entries(rows as object).filter(([id]) => !(id in added)));
  earlier.behind = without(earlier.behind, moreRows.behind);
  const cards = Object.fromEntries(
    Object.entries(earlier.sub as Record<string, boolean>).filter(
      ([card]) => !NEW_CARDS.includes(card),
    ),
  );
  expect({ ...earlier, sub: cards }).toEqual(scenario.ui);
});

test("starts from the defaults when what is saved is no state", async ({ page }) => {
  await gotoWith(page, "{ this is not JSON");
  await expect(page.locator("#dep")).toHaveValue("10");
  await expect(page.locator("#sec-set")).toHaveAttribute("open", "");
  await expect(page.locator("#ctx-ls")).toContainText("Depth 10.0 m");
  expect((await saved(page)).v).toEqual(withUnits(recording("defaults", "light").scenario.fields));
});

test("reads a saved source that no provider has as typed here, and saves it as settings", async ({
  page,
}) => {
  await gotoWith(page, {
    v: { dep: "7", sog: "3", "depth-src": "no-such-provider", "sog-src": "" },
    ui: {},
  });
  await expect(page.locator("#depth-src")).toHaveValue("settings");
  await expect(page.locator("#sog-src")).toHaveValue("settings");
  await expect(page.locator("#dep")).toHaveValue("7");
  const state = (await saved(page)).v;
  expect(state["depth-src"]).toBe("settings");
  expect(state["sog-src"]).toBe("settings");
});

test("leaves a saved field that is empty at the value of the markup", async ({ page }) => {
  await gotoWith(page, { v: { dep: "", sog: "3", "eq-ss": false }, ui: {} });
  await expect(page.locator("#dep")).toHaveValue("10");
  await expect(page.locator("#sog")).toHaveValue("3");
  await expect(page.locator("#eq-ss")).not.toBeChecked();
});

// The Decision of 2026-12-02: a saved value that is not valid for its field is ignored and the
// field shows its default; the rest of the saved state stays and the page shows no message (the
// fixture fails the test on a console error or an uncaught error).
test("ignores each saved value that is not valid for its field and keeps the valid ones", async ({
  page,
}) => {
  await gotoWith(page, {
    v: {
      dep: "12",
      "eq-ss": "false",
      "eq-ds": false,
      "img-p": "nope",
      "img-s": "lowrance",
      "live-p": "nope",
    },
    ui: {
      lsB: "cliff",
      lsA: "STEEP",
      ssMode: "x",
      db: "x",
      f2d: "01",
      fds: " 1 ",
      ssf: true,
      sub: 5,
      behind: [true],
      relDepth: 10,
    },
  });
  // The valid neighbours stay: the depth, and the tick box saved as false.
  await expect(page.locator("#dep")).toHaveValue("12");
  await expect(page.locator("#eq-ds")).not.toBeChecked();
  // A tick box saved as the text false, and lists that hold none of the saved texts, show the page's own.
  await expect(page.locator("#eq-ss")).toBeChecked();
  await expect(page.locator("#img-p")).toHaveValue("lowrance");
  await expect(page.locator("#img-s")).toHaveValue("");
  await expect(page.locator("#live-p")).toHaveValue("at2");
  await openSection(page, "ls");
  await expect(page.locator('#lsb button[data-v="rock"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#lsa button[data-v="low"]')).toHaveAttribute("aria-pressed", "true");
  await openSection(page, "ss");
  await expect(page.locator('#ssmode button[data-v="bottom"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#bottom-tool")).toBeVisible();
  await expect(page.locator('#ssf button[data-v="0"]')).toHaveAttribute("aria-pressed", "true");
  await openSection(page, "vs");
  await expect(page.locator('#f2d button[data-v="0"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#fds button[data-v="0"]')).toHaveAttribute("aria-pressed", "true");
  await openSection(page, "db");
  await expect(page.locator('#dbt button[data-v="ss"]')).toHaveAttribute("aria-pressed", "true");
  const state = await saved(page);
  expect(state.ui).toMatchObject({
    lsB: "rock",
    lsA: "low",
    ssMode: "bottom",
    db: "ss",
    f2d: "0",
    fds: "0",
    ssf: "0",
    relDepth: 10,
    behind: expect.objectContaining({ side0: true, cone0: true }),
  });
  expect(Array.isArray(state.ui.behind)).toBe(false);
  expect(Array.isArray(state.ui.sub) || typeof state.ui.sub !== "object").toBe(false);
});

// The selects `at-n` (how many live sonar transducers) and `ssalign` (how the narrower side fans are aimed)
// take only a saved text that is one of their options: any other saved value is ignored and the select
// shows its default (docs/SPEC.md 3.1, the decision of 2026-12-08).
for (const [name, atN, align] of [
  ["a text that is no option", "nope", "nope"],
  ["a text of another case", "TWO", "INNER"],
  ["a number and a truth value", 1, true],
  ["an object and an array", {}, ["center"]],
] as const) {
  test(`shows the default of at-n and ssalign for a saved value that is none of their options: ${name}`, async ({
    page,
  }) => {
    await gotoWith(page, { v: { dep: "12", "at-n": atN, ssalign: align }, ui: {} });
    // The valid neighbour stays; the two selects show their defaults and no blank.
    // Soft, so that a failing select does not hide the other.
    await expect(page.locator("#dep")).toHaveValue("12");
    await expect.soft(page.locator("#at-n")).toHaveValue("2");
    await expect.soft(page.locator("#ssalign")).toHaveValue("inner");
    // The page saves what the selects show.
    const state = await saved(page);
    expect.soft(state.v).toMatchObject({ dep: "12", "at-n": "2", ssalign: "inner" });
  });
}

test("keeps a saved text that is one of the options of at-n and ssalign", async ({ page }) => {
  await gotoWith(page, { v: { "at-n": "1", ssalign: "center" }, ui: {} });
  await expect(page.locator("#at-n")).toHaveValue("1");
  await expect(page.locator("#ssalign")).toHaveValue("center");
  const state = await saved(page);
  expect(state.v).toMatchObject({ "at-n": "1", ssalign: "center" });
});

// The state `fp` of the earlier page was set for every beam and read by nothing; a state that holds
// one still loads, the footprints show the beams the chips show, and the page saves the `fp` as it was.
test("ignores a saved fp: the footprints follow the chips, and it is saved as it was", async ({
  page,
}) => {
  const fp = { cone0: false, cone1: false, down0: false, down1: false, down2: false, side0: true };
  await gotoWith(page, { v: {}, ui: { fp } });
  await openSection(page, "cmp");
  await expect(page.locator("#allb-cnt")).toHaveText("10 of 11 shown");
  await expect(page.locator("#fp-res dt")).toHaveCount(10);
  const state = await saved(page);
  expect(state.ui.fp).toEqual(fp);
  expect(state.ui.behind).toMatchObject({ side0: true, side1: false, cone0: true, down2: true });
});

test("keeps each saved choice that is valid for its field", async ({ page }) => {
  await gotoWith(page, {
    v: { "img-p": "hb_xm920", "img-s": "hb_xm9hw", "live-p": "ml2", "eq-ss": true, "eq-ds": false },
    ui: { lsB: "wave", lsA: "steep", ssMode: "susp", db: "vs", f2d: "1", fds: "1", ssf: "1" },
  });
  await expect(page.locator("#img-s")).toHaveValue("hb_xm9hw");
  await expect(page.locator("#live-p")).toHaveValue("ml2");
  await expect(page.locator("#eq-ss")).toBeChecked();
  await expect(page.locator("#eq-ds")).not.toBeChecked();
  await openSection(page, "ls");
  await expect(page.locator('#lsb button[data-v="wave"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#lsa button[data-v="steep"]')).toHaveAttribute("aria-pressed", "true");
  await openSection(page, "ss");
  await expect(page.locator('#ssmode button[data-v="susp"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator('#ssf button[data-v="1"]')).toHaveAttribute("aria-pressed", "true");
  await openSection(page, "vs");
  await expect(page.locator('#f2d button[data-v="1"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#fds button[data-v="1"]')).toHaveAttribute("aria-pressed", "true");
});
