/** One hidden feature (`features.cjs`). */
export interface Feature {
  /** The name in the markers of `index.html`. */
  readonly name: string;
  /** The constant the script tests, declared in `vite-env.d.ts`. */
  readonly constant: string;
  /** Whether the feature is in the build a visitor gets (a build in any mode but `preview`). */
  readonly defaultBuild: boolean;
  /** Whether the feature is in the preview build. */
  readonly previewBuild: boolean;
}

/** The Vite mode of the preview build. */
export const PREVIEW_MODE: string;

/** The features, one entry for each. */
export const FEATURES: readonly Feature[];

/** The value of each feature's constant in a build of the mode. */
export function featureValues(mode: string, features?: readonly Feature[]): Record<string, boolean>;

/** The page with the regions of the features that are off removed and every marker removed. */
export function applyRegions(
  html: string,
  on: ReadonlySet<string>,
  names: readonly string[],
): string;
