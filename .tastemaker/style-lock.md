# Routiq style lock

Mood: "Timetable" — Japanese rail timetables and station signs. App shell, not a marketing page.
The plan table stays the core (left: the day & where you sleep, right: hour by hour).
Replaces the earlier warm "travel journal on linen" look (cream / Fraunces / terracotta), Dec 2026.

## Color contract (light / dark), contrast-checked (WCAG)
| role | light | dark |
|---|---|---|
| bg (platform paper) | #f3f5f8 | #0e1326 |
| surface | #ffffff | #151c33 |
| surface-2 | #e9edf3 | #1d2541 |
| ink (indigo) | #17203b | #e8ecf6 |
| muted | #556079 | #9aa4bf |
| line | #d5dce6 | #283152 |
| accent (indigo) | #2b44a8 / ink #fff | #93a6ff / ink #0e1326 |
| sage (rides, line green) | #0c7a53 / ink #fff | #5cc99a / ink #0e1326 |
| sign (station-sign yellow) | #f6c744 / ink #17203b | #f2c440 / ink #17203b |
| rail (the line itself) | #c9d1de | #34406a |
| good / warn / bad | #0c7a53 / #9a5400 / #c0302b | #5cc99a / #f0b24f / #ff8a80 |

Text-safe (>=4.5): ink, muted, accent, sage, good, warn, bad on bg, surface and surface-2; accent-ink on accent; sign-ink on sign.
Decorative only: line, rail.

## Type
Barlow (body/UI, tabular figures) + Barlow Condensed (headings, day numbers, times, city names). No all-caps labels.

## Signature (spend boldness here, keep the rest quiet)
- Itinerary drawn as a rail line: stops = station markers on a vertical rail, rides = thick line-green stretches.
- Each day is a yellow station-sign plate ("Day 3").
- Cities of a trip = horizontal station strip (`components/rail-strip.tsx`) in the trip header and Home.
- Yellow only for signs (day plates, date tiles, active nav marker). Not for buttons.

## Shape
Radii tightened in @theme: lg 7px, xl 9px, 2xl 12px, 3xl 16px. Flat shadow (1px line + soft drop).

## Discover
- Rank badge = station number: ink ring, filled accent once kept; the map pins are the same badge.
- Famous dots are accent, Buzz dots are sage, empty dots are rail. "Must-do" chip is ink on bg, "Trending" sage tint, "Classic" surface-2.
