# Player portraits

Real player headshots come from the official ESPN roster API and ESPN image CDN.
`SOURCES.json` records each exact provider ID, official athlete ID, name, roster
source, and portrait URL. The Derrick White, Payton Pritchard, and Jayson Tatum
files are unmodified copies of those official PNGs for the supplied design.
Other verified portraits load directly from the official CDN.

The NBA mapping was verified on November 27 and extended on November 29, 2026. The NFL snapshot was
verified on November 29, 2026 from public prop and review IDs paired with ESPN
roster entries. New or unverified IDs keep the outline until corroborated.
Thumbnails in closed prop summaries are decorative; team-only cards do not
show a player portrait.

The catalog is a presentation lookup,
not a roster, event-identity, injury, or betting clearance source. Unknown IDs
and failed image loads use the vendored Heroicons user outline; no initials or
generated faces are substituted. Names are not matched at runtime. URLs from
live data cannot redirect a player's image to an unverified athlete or host.

Portrait copyrights remain with their respective rights holders; the MIT
license in `../icons` applies only to the Heroicons SVG assets.
