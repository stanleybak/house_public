# Ranch renovation model

Interactive 3D model of a 1968 Long Island ranch house and its proposed renovation schemes, generated from measured
floor-plan data. Open `index.html` (served by GitHub Pages) to walk through the house, orbit a dollhouse view or read
the plans. The version menu switches between the existing house and the two proposals; `docs/` holds the proposal,
its second-floor option and the research brief.

Planning aid only: nothing here is a construction document. The 30 staging models (furniture, bath fixtures,
appliances, a shrub and two cars) were generated for this project with Blender. The viewer draws the kitchen cabinets,
the other built-in cabinets and the rugs in code, so that each one fits its footprint in the plan. The textures, the sky,
the potted plant, the ceiling fan and the tree pictures are CC0 assets from Poly Haven. The licenses are in
`assets/models` and `assets/textures`. Built with three.js; the optional photoreal mode uses three-gpu-pathtracer.
