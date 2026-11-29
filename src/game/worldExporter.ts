import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { BikeStyleId, VehicleKind } from '../types';
import { createMaterialLibrary } from './models';
import { createProceduralTextures } from './textures';
import { buildUnifiedSimulatorArena } from './unifiedSimulatorArena';
import { VEHICLE_SPECS, buildVehicleExportAsset } from './vehicles';
import {
  MAP_EXPORT_MODULES,
  buildWorldMetadataJson,
  classifyWorldPointToDistrict,
  isExcludedForMapExport,
  prepareObjectForGltfExport,
  type ExportFormat,
  type ExportPrepareOptions,
  type ExportSceneStats,
  type MapExportModuleId,
  type WorldExportMetadata,
} from './worldExporterLogic';

export interface ExportArenaSession {
  modules: Record<MapExportModuleId, THREE.Group>;
  metadata: WorldExportMetadata;
  dispose: () => void;
}

function getWorldCenterXZ(obj: THREE.Object3D): [number, number] {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) {
    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    return [wp.x, wp.z];
  }
  return [(box.min.x + box.max.x) * 0.5, (box.min.z + box.max.z) * 0.5];
}

/**
 * Builds an isolated, character-free, full-detail world session partitioned into
 * modular districts + terrain + metadata ready for GLB/glTF export.
 */
export function buildExportArenaSession(): ExportArenaSession {
  const scene = new THREE.Scene();
  const textures = createProceduralTextures(8, 'high');
  const mats = createMaterialLibrary(textures, false, 'high');
  const arena = buildUnifiedSimulatorArena(scene, textures, mats, false, 'high');

  const modules: Record<MapExportModuleId, THREE.Group> = {
    mega_terrain: new THREE.Group(),
    district_downtown_central: new THREE.Group(),
    district_apex_bay: new THREE.Group(),
    district_grand_east: new THREE.Group(),
    district_grand_west: new THREE.Group(),
    district_mansion_estate: new THREE.Group(),
    district_smart_city: new THREE.Group(),
    district_science_district: new THREE.Group(),
    full_map_bundle: new THREE.Group(),
  };

  for (const modDef of MAP_EXPORT_MODULES) {
    modules[modDef.id].name = modDef.fileName;
  }

  // 1. Collect ALL 128 streamed terrain tiles using full High-LOD geometry
  const terrainGroup = modules.mega_terrain;
  const streaming = arena.worldStreaming;
  if (streaming) {
    for (const chunk of streaming.terrainChunks) {
      chunk.mesh.geometry = chunk.highGeo;
      chunk.mesh.visible = true;
      if (chunk.tileGroup.parent) {
        chunk.tileGroup.parent.remove(chunk.tileGroup);
      }
      chunk.tileGroup.visible = true;
      terrainGroup.add(chunk.tileGroup);
    }

    // 2. Collect ALL streamed districts (ignoring lowpoly_proxy_* silhouettes)
    for (const d of streaming.districts) {
      if (d.proxyGroup && d.proxyGroup.parent) {
        d.proxyGroup.parent.remove(d.proxyGroup);
      }
      if (d.group.parent) {
        d.group.parent.remove(d.group);
      }
      d.group.visible = true;
      const dName = d.group.name || '';
      let targetId: Exclude<MapExportModuleId, 'mega_terrain' | 'full_map_bundle'>;
      if (dName === 'SmartCityGlassDomeMegaProjectRoot') {
        targetId = 'district_smart_city';
      } else if (dName === 'FuturisticScienceDistrictRoot') {
        targetId = 'district_science_district';
      } else {
        targetId = classifyWorldPointToDistrict(d.x, d.z);
      }
      modules[targetId].add(d.group);
    }

    // 3. Collect ALL streamed prop chunks (high-res trees, street props, markings)
    for (const pc of streaming.propChunks) {
      if (pc.lowGroup && pc.lowGroup.parent) {
        pc.lowGroup.parent.remove(pc.lowGroup);
      }
      if (pc.highGroup.parent) {
        pc.highGroup.parent.remove(pc.highGroup);
      }
      pc.highGroup.visible = true;
      pc.highGroup.userData.isFloraOrProp = true;
      const targetId = classifyWorldPointToDistrict(pc.cx, pc.cz);
      modules[targetId].add(pc.highGroup);
    }
  }

  // 4. Partition remaining static root children from arenaGroup (roads, bridges, malls, perimeter)
  const remainingChildren = [...arena.arenaGroup.children];
  for (const child of remainingChildren) {
    if (isExcludedForMapExport(child, { includeTreesAndProps: true, includeWaterPlanes: true })) {
      continue;
    }
    if (child.name === 'MegaWorldTerrainChunks') {
      continue;
    }
    if (child.userData?.isWaterSurface) {
      // Optionally included water planes converted to clean translucent PBR planes
      const waterClone = child.clone();
      if (waterClone instanceof THREE.Mesh) {
        waterClone.material = new THREE.MeshStandardMaterial({
          name: 'water_pbr_surface',
          color: 0x0ea5e9,
          roughness: 0.14,
          metalness: 0.2,
          transparent: true,
          opacity: 0.72,
        });
        waterClone.userData.isWaterSurface = true;
        modules.mega_terrain.add(waterClone);
      }
      continue;
    }

    // Perimeter mountains belong with terrain; named transit/district roots go to their district
    const childName = child.name || '';
    if (childName.includes('Perimeter') || child === remainingChildren.find((c) => c.scale.x > 1.8 && c.children.length > 0)) {
      arena.arenaGroup.remove(child);
      modules.mega_terrain.add(child);
      continue;
    }
    if (childName === 'smart_city_transit') {
      arena.arenaGroup.remove(child);
      modules.district_smart_city.add(child);
      continue;
    }

    const [cx, cz] = getWorldCenterXZ(child);
    const targetId = classifyWorldPointToDistrict(cx, cz);
    arena.arenaGroup.remove(child);
    modules[targetId].add(child);
  }

  const metadata = buildWorldMetadataJson(arena, VEHICLE_SPECS);

  return {
    modules,
    metadata,
    dispose: () => {
      arena.dispose();
      mats.dispose();
      textures.dispose();
    },
  };
}

const ALL_SUB_MODULE_IDS: Array<Exclude<MapExportModuleId, 'full_map_bundle'>> = [
  'mega_terrain',
  'district_downtown_central',
  'district_apex_bay',
  'district_grand_east',
  'district_grand_west',
  'district_mansion_estate',
  'district_smart_city',
  'district_science_district',
];

export function getModuleExportObject(
  session: ExportArenaSession,
  moduleId: MapExportModuleId,
): THREE.Group {
  if (moduleId !== 'full_map_bundle') {
    return session.modules[moduleId];
  }
  const bundle = session.modules.full_map_bundle;
  bundle.clear();
  for (const id of ALL_SUB_MODULE_IDS) {
    bundle.add(session.modules[id]);
  }
  return bundle;
}

export async function exportObject3DToGltf(
  source: THREE.Object3D,
  options: ExportPrepareOptions & { format: ExportFormat },
): Promise<{
  data: ArrayBuffer | string;
  byteLength: number;
  stats: ExportSceneStats;
}> {
  const { exportRoot, stats, dispose } = prepareObjectForGltfExport(source, options);
  const exporter = new GLTFExporter();
  const binary = options.format === 'glb';

  try {
    const result = await new Promise<ArrayBuffer | Record<string, unknown>>((resolve, reject) => {
      exporter.parse(
        exportRoot,
        (output) => resolve(output as ArrayBuffer | Record<string, unknown>),
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
        {
          binary,
          onlyVisible: false,
          truncateDrawRange: true,
        },
      );
    });

    if (result instanceof ArrayBuffer) {
      return { data: result, byteLength: result.byteLength, stats };
    }
    const jsonText = JSON.stringify(result, null, 2);
    return {
      data: jsonText,
      byteLength: new TextEncoder().encode(jsonText).byteLength,
      stats,
    };
  } finally {
    dispose();
  }
}

export function buildVehicleForPreviewAndExport(
  kind: VehicleKind,
  bikeStyle: BikeStyleId = 'volt_green',
) {
  return buildVehicleExportAsset(kind, bikeStyle);
}

export async function saveExportToRepo(
  relativePath: string,
  data: ArrayBuffer | string,
): Promise<{ ok: boolean; savedPath: string; bytes: number }> {
  const isBinary = data instanceof ArrayBuffer;
  const body = isBinary ? data : new TextEncoder().encode(data);
  const res = await fetch('/api/export-3d', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Export-Path': relativePath,
    },
    body,
  });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(msg || `Export save failed (${res.status})`);
  }
  return (await res.json()) as { ok: boolean; savedPath: string; bytes: number };
}

export function downloadExportInBrowser(
  filename: string,
  data: ArrayBuffer | string,
  format: ExportFormat | 'json' | 'md',
): void {
  const mime =
    format === 'glb'
      ? 'model/gltf-binary'
      : format === 'gltf'
        ? 'model/gltf+json'
        : format === 'json'
          ? 'application/json'
          : 'text/markdown';
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildExportsReadme(): string {
  return `# 3D Map & Vehicles (.GLB / glTF 2.0)

This \`3d map/\` folder contains clean, character-free 3D exports of the Mega-World terrain, all 7 city districts, all 30 vehicles, and \`world_metadata.json\` (colliders, ramps, doorways, POIs, and vehicle specs).

## Folder Structure
- \`map/mega_terrain.glb\` — 128-tile high-resolution terrain heightfield with vertex biome colors and perimeter mountains.
- \`map/district_*.glb\` — Modular city districts (Downtown Central, Apex Bay, Grand East, Grand West, Mansion Estate, Smart City Dome, Science District).
- \`vehicle/*.glb\` — All 30 vehicles centered at \`(0, 0, 0)\` with named rigging nodes (\`wheel_*\`, \`steer_pivot_*\`, \`door_left_pivot\`, \`door_right_pivot\`, \`main_rotor\`, \`tail_rotor\`, \`turret\`, \`glass_pane_*\`).
- \`world_metadata.json\` — Spatial colliders, ramps, doorways, POIs, vehicle spawns, and vehicle specs.

## Recommended Workflow for 60 FPS Optimization
1. **Blender (Editing & Texture Baking)**:
   - Open any \`.glb\` via **File -> Import -> glTF 2.0 (.glb/.gltf)**.
   - Combine materials into shared texture atlases, bake **Ambient Occlusion + Lightmaps**, and decimate/generate **LOD0 / LOD1 / LOD2**.
   - Export back to \`.glb\` with **Draco / Meshopt compression** enabled.
2. **Unreal Engine 5 / Unity / Godot**:
   - Drag and drop the \`.glb\` files directly into your Content Browser / Assets folder (use \`world_metadata.json\` for collider boxes, spawn points, and vehicle specs).
`;
}
