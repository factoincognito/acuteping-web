# Changelog

What a visitor to the acuteping page can see changed in each release of this
repository, newest first.

## 0.3.0 - 2026-12-01

- The page has a metric and imperial switch in the header and in Settings.
  Every length and speed follows it (m and ft, km/h, mph and kn). A first visit
  starts in metric.
- A first visit opens Quick Boat: a short view with one big card for the
  SideScan reading, where you enter the depth and the distance on the screen
  and see the true casting distance. A star on a panel pins it to Quick Boat.
  The Full Lab switch brings back every section.
- The SideScan section has three new figures: where the "screen distance minus
  depth" shortcut lands, the boat and rod reach against Zone 1, and a
  10-second dock test.
- Full Lab shows one section at a time under a row of tabs, with a line above
  it that shows your setup and an Edit button. The tab for the view from behind
  is called "Behind the boat".

## 0.2.2 - 2026-11-28

- The footer of the page now shows the version number of the release.

## 0.2.1 - 2026-11-28

- The 3D beam view now fills the footprint on the bottom of the side imaging
  fans, the down imaging fans and the live sonar's fan modes exactly. Before,
  the fill could show a darker area outside the outline. The live sonar's flat
  and wide modes are not changed and can still show it with a steep mount.

## 0.2.0 - 2026-11-27

- The page is now the sonar geometry calculator: side imaging, down imaging,
  2D and live sonar geometry, with your transducers, depth and beam angles set
  once in Settings. It replaces the starter example that showed a sum.
- The footer of the page links to this repository, its licence text and this
  changelog.
- The source holds the calculator's code, its unit tests and its browser tests.

## 0.1.0 - 2026-11-24

- First published version of the source. The page is a starter example that
  shows a sum; it does not calculate sonar geometry yet.
