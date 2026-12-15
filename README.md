# the house — renovation planning model

Planning aid for a renovation of a 1968 one-storey ranch in Stony Brook, NY. The 3D model is generated from
measured floor-plan data, not hand-modelled. **It is a planning aid only: stamped drawings from a New York
licensed architect or engineer are required for a permit, and every dimension must be field-measured before
construction use.**

## Run the viewer

No build step and no backend. Serve the folder with any static server and open `index.html`:

```
python3 -m http.server 8000
# then open http://localhost:8000/
```

Views: **Walk** (click to capture the mouse, WASD/arrows, Shift to run, Q/E to turn, Esc to release; doors open
as you approach), **Orbit** (drag, wheel, right-drag; roof and ceiling toggles give a dollhouse view),
**Plan** (2D, pan/zoom, room labels, plan sizes and areas, overall dimensions).
Controls: scheme (existing/proposed), sun hour/month/compass, furniture toggle, finish palette, tape measure
(click two points in orbit or plan view), screenshot.

URL parameters drive the same state for scripted shots, for example
`index.html?mode=walk&room=kitchen&corner=2&ui=0` or `index.html?mode=orbit&roof=0&cam=37,120,70&look=37,0,25`.

## Layout

- `data/existing.json` — measured plan (walls, openings, rooms, fixtures), Appendix A schema. Proposed schemes
  are further files in the same schema, listed in `data/schemes.json`.
- `data/config.json` — every height and roof assumption in one place (ceiling 8'0", door 6'8", window sill
  3'0", garage door 7'0", slab 8 in above grade, 4:12 pitch, 12 in overhangs, compass bearing).
- `src/` — viewer: `builder.js` (JSON to geometry), `materials.js` (procedural textures), `furniture.js`
  (parametric staging library), `walk.js`, `plan2d.js`, `sun.js`, `main.js`; `src/vendor/` holds three.js.
- `scripts/check_rooms.py` — fails if any modelled room differs from its plan label by more than 3 in.
- `scripts/screenshots.py [scheme]` — headless Chrome shots of plan, elevations, overviews and every room into
  `renders/auto/<scheme>/`; `scripts/contact_sheet.py` tiles them.
- `reference/` — floor plan PDF and the 25 listing photos; `docs/` — assumptions log, research brief, design options.

## Publishing

- **Private working repo (this one):** everything, including the survey, listing photos and renders.
- **Public site:** `scripts/publish_site.sh` copies the viewer, data, models and reader docs (not `reference/`,
  `renders/`, `scripts/`, the survey check or the assumptions log) into a sibling checkout of the public repo
  `house_public` and pushes it. Enable GitHub Pages on that repo (Settings → Pages → Deploy from a branch →
  `main`, folder `/ (root)`) and the site serves at `https://stanleybak.github.io/house_public/`.
- The same files are also published as a claude.ai artifact as a fallback.
