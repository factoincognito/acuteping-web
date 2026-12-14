/**
 * The features that only the preview build has (docs/design/live-data-providers.md 8), and the
 * building of the page from them. `vite.config.mts` reads this file when it builds; the page's script
 * does not import it. The file is CommonJS, with its types in `features.d.cts`: Vite's loader of
 * the config that is to become the default (`configLoader: 'native'`) reads an import of a
 * TypeScript file with no extension, or of ES module syntax in a CommonJS package, as an error, and
 * the unit tests, which are CommonJS, can load it.
 *
 * Each feature is a constant that `vite.config.mts` defines as `true` or `false` in every build, and
 * a name that bounds its regions in `index.html`:
 *
 *     <!-- feature:NAME begin --> ... <!-- feature:NAME end -->      in the markup
 *     / * feature:NAME begin * / ... / * feature:NAME end * /        in the style (without the spaces)
 *
 * A build in which the feature is off removes the region, markers and content; a build in which it
 * is on removes only the markers. The script tests the constant, and the build drops the branch it
 * guards, with the code only that branch used, when the constant is `false`.
 *
 * Whether a feature is in the released page is the value `defaultBuild` of its entry: a change of
 * that value is the release of the feature. The mode `preview` is given on the command line only
 * (`npm run build:preview`), so no variable of the environment turns a feature on in the release.
 */

"use strict";

/** The Vite mode of the preview build. */
const PREVIEW_MODE = "preview";

/** The features, one entry for each. */
const FEATURES = [
  { name: "replay", constant: "__REPLAY__", defaultBuild: false, previewBuild: true },
  { name: "signalk", constant: "__SIGNALK__", defaultBuild: false, previewBuild: true },
  { name: "beam-help", constant: "__BEAM_HELP__", defaultBuild: false, previewBuild: true },
];

/** The value of each feature's constant in a build of the mode: the preview value in the mode `preview`, the default value in every other. */
function featureValues(mode, features = FEATURES) {
  return Object.fromEntries(
    features.map((f) => [f.constant, mode === PREVIEW_MODE ? f.previewBuild : f.defaultBuild]),
  );
}

// A marker in either form: a comment of the markup or of the style, `feature:NAME begin` or `end`.
const MARKER = /(?:<!--|\/\*)[ \t]*feature:([A-Za-z0-9_-]+)[ \t]+(begin|end)[ \t]*(?:-->|\*\/)/g;

/**
 * The page with the regions of the features that are off removed and every marker removed. `on`
 * holds the names of the features that are on, `names` the names of all features. A marker of a
 * name that is not in `names`, a region that is not closed or is closed by a marker of another
 * name, and a region inside a region of the same name stop the build with an error.
 */
function applyRegions(html, on, names) {
  const open = [];
  let out = "";
  let last = 0;
  // How many regions of features that are off enclose the position.
  let hidden = 0;
  for (const match of html.matchAll(MARKER)) {
    const name = match[1];
    const edge = match[2];
    if (!names.includes(name)) {
      throw new Error(`the page has a region of the feature "${name}", which is not in the list`);
    }
    if (hidden === 0) out += html.slice(last, match.index);
    last = match.index + match[0].length;
    if (edge === "begin") {
      if (open.includes(name))
        throw new Error(`the feature "${name}" has a region inside its own region`);
      open.push(name);
      if (!on.has(name)) hidden += 1;
    } else {
      if (open[open.length - 1] !== name) {
        throw new Error(`the end of the region of the feature "${name}" has no begin`);
      }
      open.pop();
      if (!on.has(name)) hidden -= 1;
    }
  }
  if (open.length > 0) {
    throw new Error(`the region of the feature "${open[open.length - 1]}" is not closed`);
  }
  return out + html.slice(last);
}

module.exports = { PREVIEW_MODE, FEATURES, featureValues, applyRegions };
