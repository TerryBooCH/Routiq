# Routiq style lock

Direction (v3, kept layout): "clear map-app" itinerary. App shell, not a marketing page.
References: Wanderlog-style itinerary (colour per day, time and distance between stops shown inline). Layout is fixed by the user: sidebar + tabs + 2-column day table.
Rejected so far: warm terracotta + serif ("too AI"), four alternative layouts, five colour-only schemes.

## Color contract (checked with tastemaker check_contrast.py)
| role | light | dark |
|---|---|---|
| bg | #f5f6f8 | #111318 |
| surface | #ffffff | #181b21 |
| surface-2 | #f0f2f5 | #1f232a |
| ink | #1a1d23 | #e8eaee |
| muted | #5f6672 (5.2:1 on surface-2) | #9aa1ad |
| line | #e3e6eb | #2a2f37 |
| accent | #1864d6, ink #fff | #5b9dff, ink #0b1220 |
| good / warn / bad | #1a7f4b / #b45309 / #c2362b | #6cc28f / #f0a84b / #ff8a7a |
Day colours (white numbers, all >= 4.5:1): #1971c2 #c2255c #0b7285 #7048e8 #b45309 #1a7f4b #c2362b.
Decorative only: line on anything.

## Type
Plus Jakarta Sans Variable for everything; headings 700-800, -0.02em. 15px base. No uppercase tracked labels.

## Shape & density
Cards radius 16px, controls 8px, hairline borders + 1px shadows (no soft glow). Timeline rail per day: numbered stop markers in the day colour, dotted rail + mode icon for travel.

## Interaction
Stops edit inline like a doc. Travel rides read as one line; click to edit, "Done" closes. Tools appear on hover (desktop) or on the row being edited (phone). Left day column is sticky while a long day scrolls.

## Motion
Short page rise only; colour/opacity transitions <= 150ms; reduced-motion handled globally in globals.css.
