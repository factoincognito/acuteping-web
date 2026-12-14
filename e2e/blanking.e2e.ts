import { expect, openSection, picture, settled, test } from "./helpers";

// While a section shows its message, its results are dashes and its pictures are empty; when the
// value is corrected they come back.

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await settled(page);
});

test("2D and DownScan: a depth of 0 empties the pictures, the table and both screens, and a depth of 10 brings them back", async ({
  page,
}) => {
  await openSection(page, "vs");
  const good = {
    cone: await page.locator("#o-cone").textContent(),
    screen2d: (await picture(page, "scr2d")).colours,
    screenDs: (await picture(page, "scrds")).colours,
  };
  expect(good.screen2d).toBeGreaterThan(1);
  expect(await page.locator("#cov-svg").evaluate((svg) => svg.childElementCount)).toBeGreaterThan(
    0,
  );

  await page.locator("#dep").fill("0");
  await settled(page);
  await expect(page.locator("#vs-serr")).toHaveText("Fix the depth in Settings.");
  for (const id of ["o-cone", "o-fan", "o-shown", "o-err", "o-max2d", "a-top", "ds-len"]) {
    await expect(page.locator(`#${id}`)).toHaveText("—");
  }
  for (const id of ["cov-svg", "cov-graph", "off-graph", "fq-table"]) {
    expect(await page.locator(`#${id}`).evaluate((el) => el.innerHTML)).toBe("");
  }
  expect(await page.locator("#cov-svg").getAttribute("viewBox")).toBe("0 0 320 200");
  expect((await picture(page, "scr2d")).colours).toBe(1);
  expect((await picture(page, "scrds")).colours).toBe(1);

  await page.locator("#dep").fill("10");
  await settled(page);
  await expect(page.locator("#vs-serr")).toBeHidden();
  await expect(page.locator("#o-cone")).toHaveText(good.cone ?? "");
  expect(await page.locator("#cov-svg").evaluate((svg) => svg.childElementCount)).toBeGreaterThan(
    0,
  );
  expect((await picture(page, "scr2d")).colours).toBe(good.screen2d);
  expect((await picture(page, "scrds")).colours).toBe(good.screenDs);
});

test("2D and DownScan: a target depth of 0 turns the seven results to dashes, and 8 brings them back", async ({
  page,
}) => {
  await openSection(page, "vs");
  const ids = ["o-shown", "o-err", "o-ang", "o-in2d", "o-inds", "o-max2d", "o-maxds"];
  const good = await Promise.all(ids.map((id) => page.locator(`#${id}`).textContent()));
  await page.locator("#z").fill("0");
  await settled(page);
  await expect(page.locator("#off-err")).toBeVisible();
  for (const id of ids) await expect(page.locator(`#${id}`)).toHaveText("—");
  await page.locator("#z").fill("8");
  await settled(page);
  await expect(page.locator("#off-err")).toBeHidden();
  expect(await Promise.all(ids.map((id) => page.locator(`#${id}`).textContent()))).toEqual(good);
});

test("2D and DownScan: a fish depth of 0 turns the five results to dashes in a hidden block, and 6 brings them back", async ({
  page,
}) => {
  await openSection(page, "vs");
  const ids = ["a-top", "a-end", "a-h", "a-len", "ds-len"];
  const good = await Promise.all(ids.map((id) => page.locator(`#${id}`).textContent()));
  expect(good).not.toContain("—");
  await expect(page.locator("#arch-res")).toBeVisible();
  const cone = await page.locator("#o-cone").textContent();
  await page.locator("#zf").fill("0");
  await settled(page);
  await expect(page.locator("#arch-err")).toBeVisible();
  await expect(page.locator("#arch-res")).toBeHidden();
  for (const id of ids) await expect(page.locator(`#${id}`)).toHaveText("—");
  // what the fish does not decide is as it was, and the screens are drawn (without the fish)
  await expect(page.locator("#o-cone")).toHaveText(cone ?? "");
  expect((await picture(page, "scr2d")).colours).toBeGreaterThan(1);
  await page.locator("#zf").fill("6");
  await settled(page);
  await expect(page.locator("#arch-err")).toBeHidden();
  await expect(page.locator("#arch-res")).toBeVisible();
  expect(await Promise.all(ids.map((id) => page.locator(`#${id}`).textContent()))).toEqual(good);
});

test("SideScan: a reading that is not a number clears the heading and the dashes stand, and a reading brings them back", async ({
  page,
}) => {
  await openSection(page, "ss");
  await page.locator("#ssR").fill("5");
  await settled(page);
  await expect(page.locator("#out-label")).toHaveText("Target is inside the water column band");
  await page.locator("#ssR").fill("abc");
  await settled(page);
  await expect(page.locator("#ssR-err")).toBeVisible();
  await expect(page.locator("#out-label")).toHaveText("");
  await expect(page.locator("#out-x")).toHaveText("—");
  await expect(page.locator("#c1")).toHaveText("—");
  await page.locator("#ssR").fill("20");
  await settled(page);
  await expect(page.locator("#out-label")).toHaveText(
    "Horizontal distance to target on the bottom",
  );
  await expect(page.locator("#c1")).toContainText("too far");
});

test("SideScan: a depth of 0 empties the reading, the shadow tools, the screen and the beam, and a depth of 10 brings them back", async ({
  page,
}) => {
  await openSection(page, "ss");
  const html = (id: string) => page.locator(`#${id}`).evaluate((el) => el.innerHTML);
  const dashed = ["out-x", "c1", "c2", "b-h", "b-x", "s-d", "s-a", "s-x"];
  const good = {
    texts: await Promise.all(dashed.map((id) => page.locator(`#${id}`).textContent())),
    sketch: await html("sketch"),
    beam: await html("ssb-top"),
    screen: (await picture(page, "sim")).digest,
    caption: await page.locator("#sim-cap").textContent(),
  };
  expect(good.sketch).not.toBe("");
  expect(good.caption).not.toBe("");
  expect((await picture(page, "sim")).colours).toBeGreaterThan(1);

  await page.locator("#dep").fill("0");
  await settled(page);
  await expect(page.locator("#ss-serr")).toHaveText("Fix the depth in Settings.");
  for (const id of dashed) await expect(page.locator(`#${id}`)).toHaveText("—");
  for (const id of ["out-label", "sim-cap"]) await expect(page.locator(`#${id}`)).toHaveText("");
  for (const id of ["out-note", "compare", "b-res", "s-res", "sim-vals"]) {
    await expect(page.locator(`#${id}`)).toBeHidden();
  }
  for (const id of ["sketch", "ssb-back", "ssb-top", "ssb-res"]) expect(await html(id)).toBe("");
  expect(await page.locator("#ssb-back").getAttribute("viewBox")).toBe("0 0 340 200");
  expect((await picture(page, "sim")).colours).toBe(1);
  // the card of Quick Boat shows what the section shows
  await expect(page.locator("#hero-x")).toHaveText("—");
  expect(await html("hero-sketch")).toBe("");

  await page.locator("#dep").fill("10");
  await settled(page);
  await expect(page.locator("#ss-serr")).toBeHidden();
  expect(await Promise.all(dashed.map((id) => page.locator(`#${id}`).textContent()))).toEqual(
    good.texts,
  );
  expect(await html("sketch")).toBe(good.sketch);
  expect(await html("ssb-top")).toBe(good.beam);
  await expect(page.locator("#sim-cap")).toHaveText(good.caption ?? "");
  expect((await picture(page, "sim")).digest).toBe(good.screen);
});

test("ActiveTarget: a depth of 0 empties the slice, the results, the lines and the eight pictures, and a depth of 10 brings them back", async ({
  page,
}) => {
  await openSection(page, "at");
  const html = (id: string) => page.locator(`#${id}`).evaluate((el) => el.innerHTML);
  const dashed = [
    "edge-err",
    "f-in",
    "f-x",
    "f-z",
    "dn-in",
    "sc-b1",
    "sc-b2",
    "sc-z",
    "sc-x",
    "sc-f",
  ];
  const lines = ["bvF-t", "bvD-t", "bvS-t", "bvW-t"];
  const canvases = ["scrF", "scrD", "scrS", "scrW", "bvF", "bvD", "bvS", "bvW"];
  // the beams are drawn a moment after the section
  await expect(page.locator("#bvS-t")).toContainText("Hits the bottom in a band ");
  const texts = (ids: string[]) =>
    Promise.all(ids.map((id) => page.locator(`#${id}`).textContent()));
  const good = {
    results: await texts([...dashed, ...lines]),
    table: await html("slice-table"),
    slice: await html("slice-svg"),
    pictures: await Promise.all(canvases.map(async (id) => (await picture(page, id)).digest)),
  };
  expect(good.table).not.toBe("");
  expect(good.slice).not.toBe("");
  for (const id of canvases) expect((await picture(page, id)).colours, id).toBeGreaterThan(1);

  await page.locator("#dep").fill("0");
  await settled(page);
  await expect(page.locator("#at-serr")).toHaveText("Fix the depth in Settings.");
  for (const id of dashed) await expect(page.locator(`#${id}`)).toHaveText("—");
  for (const id of lines) await expect(page.locator(`#${id}`)).toHaveText("");
  for (const id of ["pos-err", "sc-err"]) await expect(page.locator(`#${id}`)).toBeHidden();
  for (const id of ["slice-table", "slice-svg"]) expect(await html(id)).toBe("");
  expect(await page.locator("#slice-svg").getAttribute("viewBox")).toBe("0 0 340 170");
  for (const id of canvases) expect((await picture(page, id)).colours, id).toBe(1);

  await page.locator("#dep").fill("10");
  await settled(page);
  await expect(page.locator("#at-serr")).toBeHidden();
  // the pictures of the beams come a moment later than the rest
  await expect(page.locator("#bvS-t")).toContainText("Hits the bottom in a band ");
  expect(await texts([...dashed, ...lines])).toEqual(good.results);
  expect(await html("slice-table")).toBe(good.table);
  expect(await html("slice-svg")).toBe(good.slice);
  expect(await Promise.all(canvases.map(async (id) => (await picture(page, id)).digest))).toEqual(
    good.pictures,
  );
});

test("Light and shadow: a depth of 0 empties the picture, legend, strip and results, and 10 brings them back", async ({
  page,
}) => {
  await openSection(page, "ls");
  const html = (id: string) => page.locator(`#${id}`).evaluate((el) => el.innerHTML);
  const good = { svg: await html("ls-svg"), res: await html("ls-res") };
  expect(good.svg).not.toBe("");
  await page.locator("#dep").fill("0");
  await settled(page);
  await expect(page.locator("#ls-err")).toHaveText("Fix the depth in Settings.");
  for (const id of ["ls-svg", "ls-leg", "ls-scr", "ls-res"]) expect(await html(id)).toBe("");
  expect(await page.locator("#ls-svg").getAttribute("viewBox")).toBe("0 0 340 220");
  await page.locator("#dep").fill("10");
  await settled(page);
  expect(await html("ls-svg")).toBe(good.svg);
  expect(await html("ls-res")).toBe(good.res);
});

test("Light and shadow: a wrong fish distance or height leaves nothing of the good fish, and a good one brings it back", async ({
  page,
}) => {
  await openSection(page, "ls");
  const html = (id: string) => page.locator(`#${id}`).evaluate((el) => el.innerHTML);
  const good = { svg: await html("ls-svg"), scr: await html("ls-scr"), res: await html("ls-res") };
  expect(good.svg).toContain("<ellipse");
  expect(good.res).toContain("Fish echo on the screen");
  for (const [field, wrong, right] of [
    ["lsfx", "99", "12"],
    ["lsfh", "-1", "3"],
  ]) {
    await page.locator(`#${field}`).fill(wrong ?? "");
    await settled(page);
    await expect(page.locator("#ls-err")).toBeVisible();
    expect(await html("ls-svg")).not.toContain("<ellipse");
    expect(await html("ls-scr")).not.toContain(">fish<");
    expect(await html("ls-res")).not.toContain("Fish echo on the screen");
    await page.locator(`#${field}`).fill(right ?? "");
    await settled(page);
    await expect(page.locator("#ls-err")).toBeHidden();
    expect(await html("ls-svg")).toBe(good.svg);
    expect(await html("ls-scr")).toBe(good.scr);
    expect(await html("ls-res")).toBe(good.res);
  }
});

test("All beams compared: a depth of 0 empties the three views and the 3D view, and 10 brings them back", async ({
  page,
}) => {
  await openSection(page, "cmp");
  const html = (id: string) => page.locator(`#${id}`).evaluate((el) => el.innerHTML);
  const good = await picture(page, "b3d");
  expect(good.colours).toBeGreaterThan(1);
  expect(await html("fp-svg")).not.toBe("");
  await page.locator("#dep").fill("0");
  await settled(page);
  await expect(page.locator("#cmp-serr")).toHaveText("Fix the depth in Settings.");
  for (const id of ["ssb-all", "allb-res", "fp-svg", "fp-res", "side-svg", "side-res"]) {
    expect(await html(id)).toBe("");
  }
  expect(await page.locator("#ssb-all").getAttribute("viewBox")).toBe("0 0 340 200");
  expect(await page.locator("#side-svg").getAttribute("viewBox")).toBe("0 0 340 200");
  expect((await picture(page, "b3d")).colours).toBe(1);
  await page.locator("#dep").fill("10");
  await settled(page);
  expect(await html("fp-svg")).not.toBe("");
  expect((await picture(page, "b3d")).digest).toBe(good.digest);
});
