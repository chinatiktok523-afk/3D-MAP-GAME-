# 3D Map & Vehicles (.GLB / glTF 2.0)

This `3d map/` folder contains clean, character-free 3D exports of the Mega-World terrain, all 7 city districts, all 30 vehicles, and `world_metadata.json` (colliders, ramps, doorways, POIs, and vehicle specs).

## Folder Structure
- `map/mega_terrain.glb` — 128-tile high-resolution terrain heightfield with vertex biome colors and perimeter mountains.
- `map/district_*.glb` — Modular city districts (Downtown Central, Apex Bay, Grand East, Grand West, Mansion Estate, Smart City Dome, Science District).
- `vehicle/*.glb` — All 30 vehicles centered at `(0, 0, 0)` with named rigging nodes (`wheel_*`, `steer_pivot_*`, `door_left_pivot`, `door_right_pivot`, `main_rotor`, `tail_rotor`, `turret`, `glass_pane_*`).
- `world_metadata.json` — Spatial colliders, ramps, doorways, POIs, vehicle spawns, and vehicle specs.

## Recommended Workflow for 60 FPS Optimization
1. **Blender (Editing & Texture Baking)**:
   - Open any `.glb` via **File -> Import -> glTF 2.0 (.glb/.gltf)**.
   - Combine materials into shared texture atlases, bake **Ambient Occlusion + Lightmaps**, and decimate/generate **LOD0 / LOD1 / LOD2**.
   - Export back to `.glb` with **Draco / Meshopt compression** enabled.
2. **Unreal Engine 5 / Unity / Godot**:
   - Drag and drop the `.glb` files directly into your Content Browser / Assets folder (use `world_metadata.json` for collider boxes, spawn points, and vehicle specs).
