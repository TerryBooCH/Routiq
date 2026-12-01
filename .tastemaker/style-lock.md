# Routiq style lock

Mood: warm / homey ("travel journal on a linen table"). App shell, not a marketing page.

## Color contract (light / dark), checked with tastemaker check_contrast.py
| role | light | dark |
|---|---|---|
| bg | #f7f1e8 | #1b1511 |
| surface | #fffcf7 | #241d17 |
| surface-2 | #f1e8dc | #2e251e |
| ink | #2b2118 | #f3e9dd |
| muted | #75665a | #b3a291 |
| line | #e3d7c6 | #3a2f26 |
| accent (terracotta) | #a34b25 / ink #fff | #e0874f / ink #1b1511 |
| sage (travel) | #47704f / ink #fff | #8db596 / ink #1b1511 |
| good / warn / bad | #3f7a4e / #a8620a / #b03a2e | #8db596 / #e7a94a / #ef8a7a |

Text-safe (>=4.5): ink, muted, accent, sage, good, warn, bad on bg, surface and surface-2; accent-ink on accent; sage-ink on sage.
Decorative only: line on anything.

## Type
Headings: Fraunces Variable (SOFT 100, WONK 0), weight 600. Body/UI: Nunito Variable, 15.5px base.
No uppercase tracked labels; sentence-case small bold labels instead.

## Shape & motion
Radius 12-24px, warm brown low shadows. Motion: short page rise only; reduced-motion handled globally in globals.css.

## Language
Plain, friendly words: "Day by day", "Getting around", "Add a stop", "Add a place", "Not booked yet", "Things to sort out". No em dashes in UI copy.

## Icons
lucide-react only (travel modes via components/mode-icon.tsx). Emoji only in exported Google Docs text.
