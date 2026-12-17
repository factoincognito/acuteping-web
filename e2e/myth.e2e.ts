import { expect, gotoWith, openSection, saved, settled, test } from "./helpers";

// The myth-busting figures of SideScan (roadmap section 2): the paper-fold path over the sketch,
// the boat and rod reach against Zone 1, and the 10-second dock test.

const NOTE = "Paper-fold myth: Screen − Depth (lands 7.3 m short)";

test("the reading shows the false path on the sketch and says how short it lands", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  await openSection(page, "ss");
  await expect(page.locator("#myth-note")).toHaveText(NOTE);
  await expect(page.locator("#sketch-myth path")).toHaveCount(1);
  // The overlay lies exactly over the sketch.
  const sketch = await page.locator("#sketch").boundingBox();
  const over = await page.locator("#sketch-myth").boundingBox();
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(over?.[key]).toBeCloseTo(sketch?.[key] ?? Number.NaN, 0);
  }
  // The false path ends on the bottom, short of the dot of the target in the sketch.
  const [targetX, targetY] = await page
    .locator('#sketch circle[r="4.5"]')
    .evaluate((el) => [Number(el.getAttribute("cx")), Number(el.getAttribute("cy"))]);
  const [endX, endY] = await page
    .locator("#sketch-myth circle")
    .evaluate((el) => [Number(el.getAttribute("cx")), Number(el.getAttribute("cy"))]);
  expect(endY).toBeCloseTo(targetY, 6);
  expect(endX).toBeLessThan(targetX);
  // 10 m deep and 20 m on screen: the path ends 10 m out, the target is 17.3 m out.
  expect((targetX - 24) / (endX - 24)).toBeCloseTo(Math.sqrt(300) / 10, 3);
});

test("a target in the water column has no false path", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await openSection(page, "ss");
  // The elements are on the page and show a path for a target on the bottom ...
  await expect(page.locator("#myth-note")).toHaveCount(1);
  await expect(page.locator("#sketch-myth")).toHaveCount(1);
  await expect(page.locator("#dock-res")).toHaveCount(1);
  await expect(page.locator("#myth-note")).toBeVisible();
  await expect(page.locator("#sketch-myth path")).toHaveCount(1);
  await expect(page.locator("#dock-res")).toBeVisible();
  // ... and the same elements are emptied when the target is in the water column.
  await page.locator("#ssR").fill("5");
  await expect(page.locator("#myth-note")).toBeHidden();
  await expect(page.locator("#sketch-myth > *")).toHaveCount(0);
  await expect(page.locator("#dock-res")).toBeHidden();
});

test("the path and its words follow the depth, the distance and the unit", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await openSection(page, "ss");
  await page.locator("#ssR").fill("30");
  // √(30² − 10²) = 28.3 m against 20 m.
  await expect(page.locator("#myth-note")).toHaveText(
    "Paper-fold myth: Screen − Depth (lands 8.3 m short)",
  );
  await page.locator('[data-units="imperial"]').click();
  await settled(page);
  await expect(page.locator("#myth-note")).toHaveText(
    "Paper-fold myth: Screen − Depth (lands 27.2 ft short)",
  );
});

test("the hero card of Quick Boat shows the same path and the same words", async ({ page }) => {
  await gotoWith(page, { v: {}, ui: { mode: "quick" } }, { keepView: true });
  await expect(page.locator("#hero-myth-note")).toHaveText(NOTE);
  await expect(page.locator("#hero-sketch-myth path")).toHaveCount(1);
  const sketch = await page.locator("#hero-sketch").boundingBox();
  const over = await page.locator("#hero-sketch-myth").boundingBox();
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(over?.[key]).toBeCloseTo(sketch?.[key] ?? Number.NaN, 0);
  }
  await page.locator("#hero-ssr").fill("12");
  await expect(page.locator("#hero-myth-note")).toHaveText(
    "Paper-fold myth: Screen − Depth (lands 4.6 m short)",
  );
});

test.describe("the boat and rod reach", () => {
  test("starts from the boat of the roadmap and puts Zone 1 against the rod tip", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await expect(page.locator("#rbw")).toHaveValue("3");
    await expect(page.locator("#rtp")).toHaveValue("0");
    await expect(page.locator("#rof")).toHaveValue("1");
    await expect(page.locator("#rrod")).toHaveValue("2.74");
    await expect(page.locator("#reach-res")).toContainText("3.7 m");
    await expect(page.locator("#reach-res")).toContainText("7.5 m");
    await expect(page.locator("#reach-note")).toContainText("beyond your rod tip");
    await expect(page.locator("#reach-cast")).toHaveText(
      "Your reading is 17.3 m from the transducer: cast 13.6 m past your rod tip.",
    );
    await expect(page.locator('#reach-svg [data-part="border"]')).toHaveCount(1);
    await expect(page.locator('#reach-svg [data-zone="zone1"]')).toHaveCount(1);
    await expect(page.locator('#reach-svg [data-zone="zone2"]')).toHaveCount(1);
    await expect(page.locator('#reach-svg [data-part="depth-line"]')).toHaveCount(1);
    await expect(page.locator("#reach-svg")).toContainText("depth 10.0 m");
    await expect(page.locator("#reach-svg")).toContainText("down: not to scale");
    await expect(page.locator("#reach-svg")).toContainText(
      "Zone 1: paper-fold error is the smaller",
    );
    await expect(page.locator("#reach-svg")).toContainText(
      "Zone 2: horizontal error is the smaller",
    );
    await expect(page.locator("#reach-svg")).toHaveAttribute("aria-label", /seen from behind/);
    await expect(page.locator("#reach-err")).toBeHidden();
  });

  test("shows all of Zone 1 under the rod tip in shallow water", async ({ page }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator("#dep").fill("4");
    await expect(page.locator("#reach-note")).toContainText("under your rod tip");
    await expect(page.locator("#reach-res")).toContainText("none");
  });

  test("tells a field that fails and draws nothing until it is right", async ({ page }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator("#rof").fill("2");
    await expect(page.locator("#reach-err")).toHaveText(
      "The standing offset cannot be more than half the boat width.",
    );
    await expect(page.locator("#reach-svg > *")).toHaveCount(0);
    await page.locator("#rof").fill("1.5");
    await expect(page.locator("#reach-err")).toBeHidden();
    await expect(page.locator("#reach-svg > *")).not.toHaveCount(0);
  });

  test("measures the rod tip from a transducer off the centreline, and marks it in the picture", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    const svg = page.locator("#reach-svg");
    // On the centreline by default: one mark, at the centreline, and the figures of today.
    await expect(svg.locator('[data-part="transducer"]')).toHaveCount(1);
    await expect(svg).toContainText("transducer");
    const markX = async (): Promise<number> =>
      svg
        .locator('[data-part="transducer"]')
        .evaluate((el) => (el as SVGGraphicsElement).getBBox().x);
    const centreX = async (): Promise<number> =>
      Number(await svg.locator('[data-part="centreline"]').getAttribute("x1"));
    const before = await markX();
    // The transducer half a metre to the scanned side: the tip is 0.5 m nearer to it, 3.2 m, from the transducer.
    await page.locator("#rtp").fill("0.5");
    await expect(page.locator("#reach-err")).toBeHidden();
    await expect(page.locator("#reach-res")).toContainText("Rod tip, from the transducer");
    await expect(page.locator("#reach-res")).toContainText("3.2 m");
    await expect(page.locator("#reach-cast")).toHaveText(
      "Your reading is 17.3 m from the transducer: cast 14.1 m past your rod tip.",
    );
    expect(await markX()).toBeGreaterThan(before);
    expect(await centreX()).toBe(24);
    await expect(svg.locator('[data-part="transducer"]')).toHaveCount(1);
    // On the far side of the centreline the picture draws the whole boat, and the tip is farther from the transducer.
    await page.locator("#rtp").fill("-0.5");
    await expect(page.locator("#reach-err")).toBeHidden();
    await expect(page.locator("#reach-res")).toContainText("4.2 m");
    expect(await centreX()).toBeGreaterThan(24);
    await expect(svg.locator('[data-part="transducer"]')).toHaveCount(1);
  });

  test("takes a standing offset on the far side of the centreline, and tells a position that fails", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator("#rof").fill("-1");
    await expect(page.locator("#reach-err")).toBeHidden();
    // The tip is -1 m plus the 2.74 m rod from the centreline.
    await expect(page.locator("#reach-res")).toContainText("1.7 m");
    await expect(page.locator("#reach-svg [data-part='torso']")).toHaveCount(1);
    await page.locator("#rof").fill("-2");
    await expect(page.locator("#reach-err")).toHaveText(
      "The standing offset cannot be more than half the boat width.",
    );
    await page.locator("#rof").fill("1");
    await page.locator("#rtp").fill("2");
    await expect(page.locator("#reach-err")).toHaveText(
      "The transducer position cannot be more than half the boat width from the centreline.",
    );
    await expect(page.locator("#reach-svg > *")).toHaveCount(0);
    await page.locator("#rtp").fill("1.5");
    await expect(page.locator("#reach-err")).toBeHidden();
    await expect(page.locator("#reach-svg > *")).not.toHaveCount(0);
  });

  test("keeps every text of the picture inside its frame, in feet and in metres", async ({
    page,
  }) => {
    const outside = async (): Promise<string[]> =>
      page.locator("#reach-svg text").evaluateAll((texts) =>
        texts.flatMap((el) => {
          const box = (el as SVGGraphicsElement).getBBox();
          return box.x < 0 || box.x + box.width > 320
            ? [`${el.textContent}: ${box.x.toFixed(1)} to ${(box.x + box.width).toFixed(1)}`]
            : [];
        }),
      );
    // 22.1 ft deep with the 9 ft rod put the label "rod tip 12.3 ft" across the edge.
    await gotoWith(page, { v: { units: "imperial", dep: "22.1" } });
    await openSection(page, "ss");
    await expect(page.locator("#reach-svg")).toContainText("rod tip 12.3 ft");
    expect(await outside()).toEqual([]);
    // A tip of 10 m or more does the same in metres.
    await page.locator('[data-units="metric"]').click();
    await settled(page);
    await page.locator("#dep").fill("17.8");
    await page.locator("#rrod").fill("9");
    await expect(page.locator("#reach-svg")).toContainText("rod tip 10.0 m");
    expect(await outside()).toEqual([]);
  });

  test("draws the angler as an outlined figure with a rod, and nothing of the rod past the tip", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    const svg = page.locator("#reach-svg");
    const count = async (part: string): Promise<number> =>
      svg.locator(`[data-part="${part}"]`).count();
    // The figure of the angler and the rod, with the defaults of the page.
    const whole: [string, number][] = [
      ["angler", 1],
      ["torso", 1],
      ["legs", 2],
      ["arms", 3],
      ["handle", 1],
      ["rod", 1],
      ["guide", 3],
      ["reel", 1],
      ["tip", 1],
    ];
    for (const [part, n] of whole) expect([part, await count(part)]).toEqual([part, n]);
    expect(await count("body")).toBe(0);
    // The outline is in the foreground colour and the inside in the colour of the surface, in light and dark.
    const colours = await page.evaluate(() => {
      const probe = (name: string): string => {
        const el = document.createElement("span");
        el.style.color = `var(${name})`;
        document.body.append(el);
        const colour = getComputedStyle(el).color;
        el.remove();
        return colour;
      };
      const style = (part: string) => {
        const el = document.querySelector(`#reach-svg [data-part="${part}"]`);
        const st = el ? getComputedStyle(el) : null;
        return { fill: st?.fill, stroke: st?.stroke };
      };
      return {
        surface: probe("--surface"),
        fg: probe("--fg"),
        head: style("angler"),
        torso: style("torso"),
      };
    });
    for (const part of [colours.head, colours.torso]) {
      expect(part.fill).toBe(colours.surface);
      expect(part.stroke).toBe(colours.fg);
    }
    expect(colours.surface).not.toBe(colours.fg);
    // No part of the rod is past the dot of the tip and every part of the figure is inside the frame.
    const reach = async (): Promise<{ past: string[]; outside: string[] }> =>
      page.evaluate(() => {
        const tip = document.querySelector('#reach-svg [data-part="tip"]');
        const tipX = Number(tip?.getAttribute("cx"));
        const past: string[] = [];
        const outside: string[] = [];
        const parts = ["angler", "torso", "legs", "arms", "handle", "rod", "guide", "reel", "tip"];
        for (const part of parts) {
          for (const el of Array.from(
            document.querySelectorAll(`#reach-svg [data-part="${part}"]`),
          )) {
            const box = (el as SVGGraphicsElement).getBBox();
            if (
              ["handle", "rod", "guide", "reel"].includes(part) &&
              box.x + box.width > tipX + 0.01
            )
              past.push(`${part} ${(box.x + box.width).toFixed(2)} past ${tipX}`);
            if (box.x < 0 || box.x + box.width > 320) outside.push(part);
          }
        }
        return { past, outside };
      });
    expect(await reach()).toEqual({ past: [], outside: [] });
    // At 40 m the rod is 18.6 px: the handle and the reel fit, the blank and the guides do not.
    await page.locator("#dep").fill("40");
    await expect(svg.locator('[data-part="handle"]')).toHaveCount(1);
    await expect(svg.locator('[data-part="reel"]')).toHaveCount(1);
    await expect(svg.locator('[data-part="rod"]')).toHaveCount(0);
    await expect(svg.locator('[data-part="guide"]')).toHaveCount(0);
    expect(await reach()).toEqual({ past: [], outside: [] });
    // At 12 000 m the rod is a fraction of a pixel: the figure stands, with the dot of the tip, and no part of the rod.
    await page.locator("#dep").fill("12000");
    await expect(svg.locator('[data-part="handle"]')).toHaveCount(0);
    await expect(svg.locator('[data-part="reel"]')).toHaveCount(0);
    await expect(svg.locator('[data-part="rod"]')).toHaveCount(0);
    await expect(svg.locator('[data-part="guide"]')).toHaveCount(0);
    await expect(svg.locator('[data-part="torso"]')).toHaveCount(1);
    await expect(svg.locator('[data-part="tip"]')).toHaveCount(1);
    expect(await reach()).toEqual({ past: [], outside: [] });
  });

  test("names a stretch beyond the rod tip only as the difference of the figures it shows", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator("#dep").fill("5");
    // Zone 1 ends at 3.75 m, shown 3.8 m, and the tip at 3.74 m, shown 3.7 m.
    await expect(page.locator("#reach-note")).toContainText("the last 0.1 m of Zone 1 is beyond");
    await expect(page.locator("#reach-note")).not.toContainText("0.0");
    const until = page.locator("#reach-res > div", { hasText: "down to about" });
    await expect(until.locator("dd")).toHaveText("5.0 m");
  });

  test("counts its fields in feet on an imperial page and keeps them over a reload", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator('[data-units="imperial"]').click();
    await settled(page);
    // 3 m, 1 m and 2.74 m to a tenth of a foot.
    await expect(page.locator("#rbw")).toHaveValue("9.8");
    await expect(page.locator("#rof")).toHaveValue("3.3");
    await expect(page.locator("#rrod")).toHaveValue("9");
    await expect(page.locator(".stepper:has(#rrod) .unit")).toHaveText("ft");
    await expect(page.locator("#reach-res")).toContainText("12.3 ft");
    await page.locator("#rrod").fill("10");
    await expect
      .poll(async () => ((await saved(page)).v as Record<string, string>).rrod)
      .toBe("10");
    await page.reload();
    await settled(page);
    await expect(page.locator("#rrod")).toHaveValue("10");
    await expect(page.locator("#reach-res")).toContainText("13.3 ft");
  });

  test("a state saved by the page without these fields shows its defaults in feet", async ({
    page,
  }) => {
    await gotoWith(page, { v: { units: "imperial", dep: "32.8" } });
    await openSection(page, "ss");
    await expect(page.locator("#rbw")).toHaveValue("9.8");
    await expect(page.locator("#rtp")).toHaveValue("0");
    await expect(page.locator("#rof")).toHaveValue("3.3");
    await expect(page.locator("#rrod")).toHaveValue("9");
  });

  test("counts the transducer position in feet on an imperial page and keeps it over a reload", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator("#rtp").fill("0.9");
    await page.locator('[data-units="imperial"]').click();
    await settled(page);
    // 0.9 m is 2.95 ft, shown to a tenth of a foot as 3.
    await expect(page.locator("#rtp")).toHaveValue("3");
    await expect(page.locator(".stepper:has(#rtp) .unit")).toHaveText("ft");
    // The tip from the transducer is 3.3 ft - 3 ft + 9 ft, 9.3 ft.
    await expect(page.locator("#reach-res")).toContainText("9.3 ft");
    await expect.poll(async () => ((await saved(page)).v as Record<string, string>).rtp).toBe("3");
    await page.reload();
    await settled(page);
    await expect(page.locator("#rtp")).toHaveValue("3");
    await expect(page.locator("#reach-res")).toContainText("9.3 ft");
  });

  test("steps the transducer position and the standing offset below 0 with the buttons, and the boat width not", async ({
    page,
  }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.getByRole("button", { name: "Decrease transducer position" }).click();
    await expect(page.locator("#rtp")).toHaveValue("-0.1");
    await page.getByRole("button", { name: "Decrease transducer position" }).click();
    await expect(page.locator("#rtp")).toHaveValue("-0.2");
    await page.getByRole("button", { name: "Increase transducer position" }).click();
    await expect(page.locator("#rtp")).toHaveValue("-0.1");
    await page.getByRole("button", { name: "Increase transducer position" }).click();
    // Back at the centreline the value reads 0, not -0.
    await expect(page.locator("#rtp")).toHaveValue("0");
    await page.locator("#rof").fill("-0.3");
    await page.getByRole("button", { name: "Increase standing offset" }).click();
    await expect(page.locator("#rof")).toHaveValue("-0.2");
    await page.getByRole("button", { name: "Decrease standing offset" }).click();
    await page.getByRole("button", { name: "Decrease standing offset" }).click();
    await expect(page.locator("#rof")).toHaveValue("-0.4");
    await expect(page.locator("#reach-err")).toBeHidden();
    // A length that cannot be negative still stops at 0.
    await page.locator("#rbw").fill("0.2");
    await page.getByRole("button", { name: "Decrease boat width" }).click();
    await expect(page.locator("#rbw")).toHaveValue("0");
  });

  test("steps the signed fields below 0 on an imperial page too", async ({ page }) => {
    await gotoWith(page, { v: {} });
    await openSection(page, "ss");
    await page.locator('[data-units="imperial"]').click();
    await settled(page);
    await page.getByRole("button", { name: "Decrease transducer position" }).click();
    const value = await page.locator("#rtp").inputValue();
    expect(Number.parseFloat(value.replace("−", "-"))).toBeLessThan(0);
    await page.getByRole("button", { name: "Increase transducer position" }).click();
    await expect(page.locator("#rtp")).toHaveValue("0");
  });

  test.describe("in a locale with decimal commas", () => {
    test.use({ locale: "sv-SE" });

    test("a signed field stepped below 0 reads back as the number it shows", async ({ page }) => {
      await gotoWith(page, { v: {} });
      await openSection(page, "ss");
      await page.getByRole("button", { name: "Decrease standing offset" }).click();
      await page.locator("#rof").fill("0");
      await page.getByRole("button", { name: "Decrease standing offset" }).click();
      const shown = await page.locator("#rof").inputValue();
      expect(shown.replace("−", "-")).toBe("-0,1");
      // The page reads what it wrote: a second step goes on from it, and no message appears.
      await page.getByRole("button", { name: "Decrease standing offset" }).click();
      expect((await page.locator("#rof").inputValue()).replace("−", "-")).toBe("-0,2");
      await expect(page.locator("#reach-err")).toBeHidden();
    });
  });

  test("shows the default of a transducer position that was saved as no number, and keeps the rest", async ({
    page,
  }) => {
    await gotoWith(page, { v: { rtp: "", rbw: "4" } });
    await openSection(page, "ss");
    await expect(page.locator("#rtp")).toHaveValue("0");
    await expect(page.locator("#rbw")).toHaveValue("4");
    await expect(page.locator("#reach-err")).toBeHidden();
  });
});

test("the dock test says what the unit's cursor distance should read", async ({ page }) => {
  await gotoWith(page, { v: {} });
  await openSection(page, "ss");
  const card = page.locator('details.sub[data-sub="dock-h"]');
  await expect(card).toContainText("10-second dock test");
  await expect(page.locator("#dock-res")).toBeVisible();
  await expect(page.locator("#dock-res")).toContainText("17.3 m");
  await expect(page.locator("#dock-res")).toContainText("10.0 m");
  await expect(page.locator("#dock-res")).toContainText("7.3 m");
  await page.locator("#ssR").fill("30");
  await expect(page.locator("#dock-res")).toContainText("28.3 m");
});

test("the new panels are pinnable like the rest, and work where they are pinned", async ({
  page,
}) => {
  await gotoWith(
    page,
    { v: {}, ui: { mode: "quick", pins: "hero-ss,reach-h,dock-h" } },
    { keepView: true },
  );
  await expect(page.locator("#qb-count")).toHaveText("3 panels pinned");
  const keys = await page
    .locator("#qb-stack > section.panel > details.sub")
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-sub")));
  expect(keys).toEqual(["hero-ss", "reach-h", "dock-h"]);
  await page.locator("#qb-stack #rrod").fill("3");
  await expect(page.locator("#qb-stack #reach-res")).toContainText("4.0 m");
  await expect(page.locator("#qb-stack #dock-res")).toContainText("17.3 m");
  const ids = await page.evaluate(() => {
    const seen = new Map<string, number>();
    for (const el of Array.from(document.querySelectorAll("[id]")))
      seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
    return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
  });
  expect(ids).toEqual([]);
});

test("the dock test states its condition and the error of the unit's position", async ({
  page,
}) => {
  await gotoWith(page, { v: {} });
  await openSection(page, "ss");
  const card = page.locator('details.sub[data-sub="dock-h"]');
  const steps = card.locator("ol");
  // The figure is the true horizontal distance only with the target abeam.
  await expect(steps).toContainText("abeam");
  await expect(steps).toContainText("has not moved");
  await expect(steps).toContainText("transducer line");
  await expect(card.locator("#dock-note")).toContainText("GPS error");
  await expect(card.locator("#dock-note")).toContainText("antenna");
});
