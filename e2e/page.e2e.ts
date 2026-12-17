import { readFileSync } from "node:fs";
import {
  eachSection,
  expect,
  gotoAllOpen,
  openSection,
  recording,
  settled,
  sidewaysOverflow,
  test,
} from "./helpers";

// The page as a whole: its wrapper, its style and its width with everything open.
// Runs at phone and desktop width, in light and dark mode (see playwright.config.ts).

// Full Lab shows one section at a time: the tests of its width look at each, shown by its tab.
test.use({ realTabs: true });

test("has the title of the project, the heading of the calculator and the licence in its footer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Acuteping - Sonar Geometry Calculator");
  await expect(page.locator("h1")).toHaveText("Sonar Geometry Calculator");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
    "content",
    "width=device-width, initial-scale=1, viewport-fit=cover",
  );
  await expect(page.locator("footer .lic")).toContainText(
    "Required Notice: Copyright 2026 Adam Smolowicz",
  );
  // The calculator's markup stands directly in the body, and the script comes after it.
  expect(await page.evaluate(() => document.body.firstElementChild?.className)).toBe("wrap");
  expect(await page.evaluate(() => document.body.lastElementChild?.localName)).toBe("script");
  expect(await page.evaluate(() => getComputedStyle(document.body).margin)).toBe("0px");
});

test("shows the version of package.json in its footer", async ({ page }) => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  await page.goto("/");
  const line = page.locator("footer .ver");
  await expect(line).toHaveCount(1);
  await expect(line).toBeVisible();
  await expect(line).toHaveText(`Version ${version}. Version history`);
  // The line holds one button, the link of the version history (docs/SPEC.md 5.6), and no link
  // of the kind the next test counts.
  await expect(line.locator("button")).toHaveCount(1);
  await expect(line.locator("a")).toHaveCount(0);
});

test("names the paragraphs of its footer, with Offline Usage between Data Sources and Source Code", async ({
  page,
}) => {
  await page.goto("/");
  // The paragraphs begin with a bold heading; the version line has none.
  const headings = await page
    .locator("footer p > b:first-child")
    .evaluateAll((bold) => bold.map((b) => b.textContent));
  expect(headings).toEqual([
    "Assumptions.",
    "Data Sources.",
    "Offline Usage.",
    "Source Code.",
    "Licence.",
    "Contact.",
  ]);
  // The section the Data Sources paragraph points to keeps its name.
  await expect(page.locator("footer p", { hasText: "Data Sources." })).toContainText(
    "in the Data and sources section.",
  );
  await expect(page.locator("#sec-data summary .st")).toHaveText("Data and sources");
});

test("offers the page for download as one file, from its own address", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  const paragraph = page.locator("footer .offline");
  await expect(paragraph).toHaveCount(1);
  await expect(paragraph).toContainText("without an internet connection");
  await expect(paragraph).toContainText("stored on your device");
  const link = paragraph.locator("a");
  await expect(link).toHaveCount(1);
  await expect(link).toHaveText("Download this page");
  // The address is relative, so the link works on any host, a preview included, and gives the
  // folder's document, which is the page itself (the site is this one file); `download` names the
  // saved file.
  await expect(link).toHaveAttribute("href", "./");
  expect(await link.evaluate((a) => (a as HTMLAnchorElement).href)).toBe(`${baseURL}/`);
  await expect(link).toHaveAttribute("download", "acuteping.html");
  // It is no link to another site: it opens no tab and names no other document.
  await expect(link).not.toHaveAttribute("target", /.*/);
});

test("links its footer to the public repository and to the licence text and the changelog in it, to the licence of the source, to the contact address and to the page's own download, and to nothing else", async ({
  page,
}) => {
  await page.goto("/");
  const links = page.locator("footer a");
  // The download link of the offline paragraph, the licence paragraph's link to the licence's own page,
  // the three links of the source code paragraph and the contact line's one.
  await expect(links).toHaveCount(6);
  const repository = "https://github.com/factoincognito/acuteping-web";
  const source = page.locator("footer .src");
  await expect(source).toHaveCount(1);
  const hrefs = await source.locator("a").evaluateAll((anchors) =>
    anchors.map((a) => ({
      href: a.getAttribute("href"),
      target: a.getAttribute("target"),
      rel: a.getAttribute("rel"),
    })),
  );
  expect(hrefs).toEqual([
    { href: repository, target: "_blank", rel: "noopener" },
    { href: `${repository}/blob/main/LICENSE`, target: "_blank", rel: "noopener" },
    { href: `${repository}/blob/main/CHANGELOG.md`, target: "_blank", rel: "noopener" },
  ]);
  // The contact line holds one link, to the address for general messages.
  const contact = page.locator("footer .contact a");
  await expect(contact).toHaveCount(1);
  await expect(contact).toHaveAttribute("href", "mailto:info@acuteping.com");
  // Every link of the footer is shown and can be reached by keyboard.
  for (const link of await links.all()) {
    await expect(link).toBeVisible();
    await expect(link).not.toHaveAttribute("tabindex", /.*/);
  }
});

test("resolves every custom property of the style to the value the earlier page had", async ({
  page,
  colorScheme,
}) => {
  await page.goto("/");
  const earlier = recording("all-open", colorScheme === "dark" ? "dark" : "light").scenario.theme;
  // The one colour the page deliberately does not keep from the earlier page: the light accent is a little darker,
  // so that the accent reaches 4.5 to 1 on its soft background (`src/contrast.test.ts`). The dark one is unchanged.
  const changed: Record<string, string> = colorScheme === "dark" ? {} : { "--accent": "#985800" };
  const theme = { ...earlier, ...changed };
  const resolved = await page.evaluate((names) => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name).trim()]));
  }, Object.keys(theme));
  expect(resolved).toEqual(theme);
  // No custom property besides those: the build adds none of its own.
  const named = await page.evaluate(() => {
    const names = new Set<string>();
    const walk = (rules: CSSRuleList): void => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
          for (const name of rule.style) if (name.startsWith("--")) names.add(name);
        }
        if (rule instanceof CSSGroupingRule) walk(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return [...names].sort();
  });
  expect(named).toEqual(Object.keys(theme).sort());
});

test("uses the fonts the style names, without a web font", async ({ page }) => {
  await page.goto("/");
  const families = await page.evaluate(() => ({
    body: getComputedStyle(document.body).fontFamily,
    heading: getComputedStyle(document.querySelector("h1") as Element).fontFamily,
    links: document.querySelectorAll('link[rel="stylesheet"], link[rel="preconnect"]').length,
  }));
  expect(families.body).toBe('Barlow, system-ui, -apple-system, "Segoe UI", sans-serif');
  expect(families.heading).toBe(
    '"Barlow Semi Condensed", "Arial Narrow", "Helvetica Neue", sans-serif',
  );
  expect(families.links).toBe(0);
});

test("stays inside the viewport with every section and card open", async ({ page }) => {
  await gotoAllOpen(page);
  // Each section is shown by its tab, and is always open.
  await eachSection(page, async (section) => {
    await expect(page.locator(`#sec-${section}`)).toHaveAttribute("open", "");
    if (section === "at") {
      // The beams of the live sonar are drawn a moment after the section.
      await expect(page.locator("#bvF-t")).not.toBeEmpty();
    }
    await settled(page);
    expect(await sidewaysOverflow(page), `page scrolls sideways in ${section}`).toBeLessThanOrEqual(
      0,
    );
  });
});

test("stays inside the viewport with the beam angles and the beam choices open", async ({
  page,
}) => {
  await gotoAllOpen(page);
  await openSection(page, "set");
  await page.locator('details[data-sub="ang-h"] > summary').click();
  await page.locator("#ang-dlg .dlg-ok").click();
  await expect(page.locator('details[data-sub="ang-h"]')).toHaveAttribute("open", "");
  await openSection(page, "cmp");
  for (const card of ["behind", "fp", "side", "v3"]) {
    await page.locator(`details[data-sub="${card}"] [data-tosel]`).click();
    await expect(page.locator(`details[data-sub="${card}"] [data-inlsel]`)).toBeVisible();
  }
  await settled(page);
  await eachSection(page, async (section) => {
    await settled(page);
    expect(await sidewaysOverflow(page), `page scrolls sideways in ${section}`).toBeLessThanOrEqual(
      0,
    );
  });
});
