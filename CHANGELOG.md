# Changelog

What a visitor to the acuteping page can see changed in each release of this
repository, newest first.

## 0.4.2 - 2026-12-17

- The reach picture shows the depth: an arrow at its left edge from the water
  line to the bottom and the depth written above the bottom, in the unit of
  the page. The note under it now says "down: not to scale", and the
  description of the picture for screen readers says that the depth is
  written in it.
- The orange accent colour of the light colour scheme is a little darker, so
  that the e-mail link in the warning above the beam angles is easier to read.

## 0.4.1 - 2026-12-16

- The reach picture refuses a rod longer than 10 m and a boat wider than 30
  m, with a message that names the limit in the unit of the page.
- The help picture for a speed of 0 says that the speed is 0.
- The text under the ping picture no longer says that the boat moves on
  between the pings, and the description of the picture for screen readers
  says that the dashed outline of the shadow is drawn when there is a fish in
  the beam and its shadow falls within the range.

## 0.4.0 - 2026-12-14

- Presets: Garmin LiveScope 2 (Forward, Down and Perspective modes), Accuphy
  PingLive and Accuphy PingLive Mini are added. The DownScan angles of the
  Recon Active Imaging nose cone, taken from the Blue Bottle Marine dealer
  guide, are now rated 2 of 5 instead of 3. The texts on which beam angles
  Lowrance and Garmin publish are more careful.
- Light and shadow draws what one ping draws as five consecutive pings in one
  continuous view with a key, and ties that picture to the flashlight picture
  by the same beam name and colour.
- The rod tip picture is drawn from behind the boat with the borders of Zone 1
  and Zone 2, and shows the angler and the rod as a figure. A new field,
  "Transducer position across the boat", takes where the transducer sits.
- The footer has a Version history link, an Offline Usage paragraph with a
  Download link, and separate addresses for disputes and for questions. A text
  under the title explains Quick Boat and Full Lab.
- A box whose value you changed has an orange background.
- Many fixes. The depth, range, speed and angle fields refuse more bad values,
  with messages that agree. Results no longer show NaN or a minus sign before
  a zero. Axis labels no longer overlap up to 12,000 m. The footprint is right
  for a mount past straight down. The page runs on browsers that lack
  Array.at or the HTML dialog.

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
