/// <reference types="vite/client" />

/*
 * The constants of the features that only the preview build has (`src/features.cjs`). Each is set by
 * `vite.config.mts` to `true` or `false` in every build.
 */

/** True when the replay provider is in the page: in the preview build, and in a default build once the feature is released. */
declare const __REPLAY__: boolean;

/** True when the Signal K provider and its "Live data" group are in the page, as for the replay. */
declare const __SIGNALK__: boolean;

/** True when the instructions for measuring the beams on the water (the tab "Measure") and the link to them are in the page, as for the replay. */
declare const __BEAM_HELP__: boolean;

/**
 * The version history: the entries of the changelog, newest first, written by `vite.config.mts` in every
 * build (docs/SPEC.md 5.6). The text of each line is shown as text, never as HTML.
 */
declare const __HISTORY__: readonly {
  readonly version: string;
  readonly date: string;
  readonly lines: readonly string[];
}[];
