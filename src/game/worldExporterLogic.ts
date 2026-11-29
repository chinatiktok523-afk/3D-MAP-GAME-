import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SIMULATOR_POIS, type VehicleKind, type VehicleSpawnSpec } from '../types';
import type { BuiltArena } from './arena';
import type { VehicleSpec } from './vehicles';

export type ExportFormat = 'glb' | 'gltf';

export type MapExportModuleId =
  | 'mega_terrain'
  | 'district_downtown_central'
  | 'district_apex_bay'
  | 'district_grand_east'
  | 'district_grand_west'
  | 'district_mansion_estate'
  | 'district_smart_city'
  | 'district_science_district'
  | 'full_map_bundle';

export interface MapExportModuleDescriptor {
  id: MapExportModuleId;
  fileName: string;
  label: string;
  description: string;
  center: [number, number, number];
  previewRadius: number;
}

export const MAP_EXPORT_MODULES: MapExportModuleDescriptor[] = [
  {
    id: 'mega_terrain',
    fileName: 'mega_terrain',
    label: 'Mega-World Terrain (128 Tiles + Mountains)',
    description: 'Full sculpted terrain heightfield with vertex biome colors, road aprons, and perimeter peaks.',
    center: [120, 4, -120],
    previewRadius: 1100,
  },
  {
    id: 'district_downtown_central',
    fileName: 'district_downtown_central',
    label: 'Downtown Central & Seine River',
    description: 'Central avenues, elevated railway, stadium, malls, power plant, festival park, and river bridges.',
    center: [0, 12, 0],
    previewRadius: 270,
  },
  {
    id: 'district_apex_bay',
    fileName: 'district_apex_bay',
    label: 'Apex Bay East District',
    description: 'Coastal highway, bay hospital, waterfront towers, docks, and East Red Suspension Bridge.',
    center: [415, 14, 0],
    previewRadius: 230,
  },
  {
    id: 'district_grand_east',
    fileName: 'district_grand_east',
    label: 'Grand East Island (Castle, Airport & Ring)',
    description: 'Concentric ring boulevards, Grand East Airport, Chinatown plaza, Castle keep, and snow peaks.',
    center: [1120, 16, 0],
    previewRadius: 430,
  },
  {
    id: 'district_grand_west',
    fileName: 'district_grand_west',
    label: 'Grand West Island (GP Track, Pyramid & Spaceport)',
    description: 'Sky bridge, Grand Prix circuit, Sun Pyramid, Marina Cove, Eco biodomes, and Spaceport launchpad.',
    center: [-760, 16, 0],
    previewRadius: 420,
  },
  {
    id: 'district_mansion_estate',
    fileName: 'district_mansion_estate',
    label: 'Apex Luxury Mansion Estate',
    description: '4-level modern mansion, courtyard fountain, infinity pool, supercar showroom garage, and helipad.',
    center: [0, 12, -350],
    previewRadius: 130,
  },
  {
    id: 'district_smart_city',
    fileName: 'district_smart_city',
    label: 'Glass-Domed Smart City & Sky-Train',
    description: 'Bio-dome mega-structure, automated gates, repair bays, solar towers, and dome-climbing sky-train track.',
    center: [-300, 24, -460],
    previewRadius: 210,
  },
  {
    id: 'district_science_district',
    fileName: 'district_science_district',
    label: 'Futuristic Science District',
    description: 'Science museum, observatory domes, research plaza, EV parking, and interactive exhibit pavilions.',
    center: [116, 14, -567],
    previewRadius: 180,
  },
  {
    id: 'full_map_bundle',
    fileName: 'full_map_all_districts',
    label: 'Full Map Bundle (Terrain + All 7 Districts)',
    description: 'Complete static world architecture & terrain in one scene (zero characters/NPCs). Larger file size.',
    center: [120, 14, -120],
    previewRadius: 1200,
  },
];

export interface ExportPrepareOptions {
  convertLambertToStandard: boolean;
  expandInstancedMeshes: boolean;
  mergeStaticByMaterial: boolean;
  includeTreesAndProps: boolean;
  includeWaterPlanes: boolean;
  stripCustomAttributes: boolean;
  centerAtOrigin: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: ExportPrepareOptions = {
  convertLambertToStandard: true,
  expandInstancedMeshes: true,
  mergeStaticByMaterial: true,
  includeTreesAndProps: true,
  includeWaterPlanes: false,
  stripCustomAttributes: true,
  centerAtOrigin: false,
};

export interface ExportSceneStats {
  meshCount: number;
  triangleCount: number;
  materialCount: number;
  instancedExpandedCount: number;
  mergedBatchCount: number;
  bounds: {
    min: [number, number, number];
    max: [number, number, number];
    size: [number, number, number];
  };
}

export interface VehiclePartRefs {
  wheels?: THREE.Object3D[];
  frontWheelSteerPivots?: THREE.Object3D[];
  doorPivotL?: THREE.Object3D | null;
  doorPivotR?: THREE.Object3D | null;
  mainRotor?: THREE.Object3D | null;
  tailRotor?: THREE.Object3D | null;
  auxRotors?: THREE.Object3D[];
  hoverThrusters?: THREE.Object3D[];
  turretGroup?: THREE.Object3D | null;
  leanGroup?: THREE.Object3D | null;
  steerPivot?: THREE.Object3D | null;
  headlightMeshes?: THREE.Object3D[];
  taillightMeshes?: THREE.Object3D[];
  glassPanes?: Array<{ mesh: THREE.Object3D }>;
}

export interface WorldExportMetadata {
  version: string;
  exportedAt: string;
  coordinateSystem: 'ThreeJS_Y_Up_Meters_RightHanded';
  mapBounds: BuiltArena['mapBounds'];
  playableRadius: number;
  zoneCenter: BuiltArena['zoneCenter'];
  districts: Array<{
    id: MapExportModuleId;
    label: string;
    fileName: string;
    center: [number, number, number];
  }>;
  pois: typeof SIMULATOR_POIS;
  colliders: BuiltArena['colliders'];
  ramps: BuiltArena['ramps'];
  doorways: BuiltArena['doorways'];
  vehicleSpawns: VehicleSpawnSpec[];
  vehicleSpecs: Record<VehicleKind, VehicleSpec>;
}

/**
 * Classifies a world-space XZ coordinate into one of the 7 modular city districts.
 * Matches the spatial layout in unifiedSimulatorArena.ts, mansionSystems.ts,
 * smartCitySystems.ts, and scienceDistrictSystems.ts.
 */
export function classifyWorldPointToDistrict(
  x: number,
  z: number,
): Exclude<MapExportModuleId, 'mega_terrain' | 'full_map_bundle'> {
  // North-side specialized mega-districts
  if (z <= -405 && x >= -80 && x <= 340) {
    return 'district_science_district';
  }
  if (z <= -270 && x >= -560 && x <= -85) {
    return 'district_smart_city';
  }
  if (z <= -245 && x > -85 && x < 110) {
    return 'district_mansion_estate';
  }
  // West & East mega-islands + Apex Bay
  if (x < -265) {
    return 'district_grand_west';
  }
  if (x >= 740) {
    return 'district_grand_east';
  }
  if (x >= 250) {
    return 'district_apex_bay';
  }
  return 'district_downtown_central';
}

/**
 * Identifies runtime-only objects (NPCs, characters, sky dome, grass shaders, LOD proxies)
 * that should NOT be exported into static map geometry.
 */
export function isExcludedForMapExport(
  obj: THREE.Object3D,
  opts: Pick<ExportPrepareOptions, 'includeTreesAndProps' | 'includeWaterPlanes'> = {
    includeTreesAndProps: true,
    includeWaterPlanes: false,
  },
): boolean {
  const name = obj.name || '';
  if (
    name === 'SimulatorNpcRoot' ||
    name.startsWith('lowpoly_proxy_') ||
    name.startsWith('npc_') ||
    name === 'player_character'
  ) {
    return true;
  }
  if (!obj.visible) {
    return true;
  }
  if (obj.userData?.excludeFrom3dExport || obj.userData?.isNpcRoot || obj.userData?.isSkyDome) {
    return true;
  }
  if (!opts.includeTreesAndProps && obj.userData?.isFloraOrProp) {
    return true;
  }
  if (!opts.includeWaterPlanes && obj.userData?.isWaterSurface) {
    return true;
  }
  if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
    const mat = obj.material;
    const isShaderOnly = Array.isArray(mat)
      ? mat.every((m) => m instanceof THREE.ShaderMaterial)
      : mat instanceof THREE.ShaderMaterial;
    if (isShaderOnly) {
      // Custom GLSL shaders (sky dome, animated grass blades, shader water) do not map to glTF PBR
      return true;
    }
  }
  return false;
}

/**
 * Converts Three.js materials (including MeshLambertMaterial and onBeforeCompile shaders)
 * into clean, glTF 2.0 PBR-compliant MeshStandardMaterial / MeshBasicMaterial instances.
 */
export function normalizeMaterialForExport(
  mat: THREE.Material,
  convertLambertToStandard: boolean,
): THREE.Material {
  if (mat instanceof THREE.MeshStandardMaterial) {
    if (mat.onBeforeCompile && mat.onBeforeCompile.toString().length > 40) {
      // Clone without custom shader injection (e.g., splat terrain) so glTF uses clean vertexColors + map
      const cloned = new THREE.MeshStandardMaterial({
        ...(mat.name ? { name: mat.name } : {}),
        color: mat.color.clone(),
        map: mat.map,
        normalMap: mat.normalMap,
        normalScale: mat.normalScale.clone(),
        roughnessMap: mat.roughnessMap,
        roughness: mat.roughness,
        metalness: mat.metalness,
        emissive: mat.emissive.clone(),
        emissiveIntensity: mat.emissiveIntensity,
        emissiveMap: mat.emissiveMap,
        vertexColors: mat.vertexColors,
        transparent: mat.transparent,
        opacity: mat.opacity,
        alphaTest: mat.alphaTest,
        side: mat.side,
        depthWrite: mat.depthWrite,
      });
      return cloned;
    }
    return mat.clone();
  }

  if (mat instanceof THREE.MeshLambertMaterial && convertLambertToStandard) {
    return new THREE.MeshStandardMaterial({
      ...(mat.name ? { name: mat.name } : {}),
      color: mat.color.clone(),
      map: mat.map,
      emissive: mat.emissive.clone(),
      emissiveIntensity: mat.emissiveIntensity,
      emissiveMap: mat.emissiveMap,
      vertexColors: mat.vertexColors,
      transparent: mat.transparent,
      opacity: mat.opacity,
      alphaTest: mat.alphaTest,
      side: mat.side,
      depthWrite: mat.depthWrite,
      roughness: 0.85,
      metalness: 0.05,
    });
  }

  return mat.clone();
}

function sanitizeGeometryForExport(
  sourceGeo: THREE.BufferGeometry,
  stripCustomAttributes: boolean,
  needsVertexColor: boolean,
): THREE.BufferGeometry {
  const geo = sourceGeo.clone();
  if (stripCustomAttributes) {
    for (const attrName of Object.keys(geo.attributes)) {
      if (
        attrName !== 'position' &&
        attrName !== 'normal' &&
        attrName !== 'uv' &&
        attrName !== 'uv1' &&
        attrName !== 'color' &&
        attrName !== 'tangent'
      ) {
        geo.deleteAttribute(attrName);
      }
    }
  }
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  if (needsVertexColor && !geo.attributes.color) {
    const count = geo.attributes.position.count;
    const white = new Float32Array(count * 3);
    white.fill(1);
    geo.setAttribute('color', new THREE.BufferAttribute(white, 3));
  }
  return geo;
}

/**
 * Expands a THREE.InstancedMesh into individual standard Meshes preserving
 * each instance's exact transform and per-instance color tint (via vertexColors).
 */
export function expandInstancedMeshToMeshes(
  im: THREE.InstancedMesh,
  convertLambertToStandard: boolean,
  stripCustomAttributes = true,
): THREE.Group {
  const group = new THREE.Group();
  group.name = im.name ? `${im.name}_expanded` : 'instanced_expanded';
  im.updateMatrixWorld(true);

  const rawMat = Array.isArray(im.material) ? im.material[0] : im.material;
  const hasInstanceColors = Boolean(im.instanceColor);
  const baseMat = normalizeMaterialForExport(rawMat, convertLambertToStandard);
  if (hasInstanceColors && 'vertexColors' in baseMat) {
    (baseMat as THREE.MeshStandardMaterial).vertexColors = true;
    baseMat.needsUpdate = true;
  }

  const baseGeo = sanitizeGeometryForExport(im.geometry, stripCustomAttributes, hasInstanceColors);
  const instMatrix = new THREE.Matrix4();
  const worldMatrix = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, instMatrix);
    worldMatrix.multiplyMatrices(im.matrixWorld, instMatrix);
    worldMatrix.decompose(pos, quat, scale);

    let meshGeo = baseGeo;
    if (hasInstanceColors && im.instanceColor) {
      im.getColorAt(i, tmpColor);
      meshGeo = baseGeo.clone();
      const vCount = meshGeo.attributes.position.count;
      const cols = new Float32Array(vCount * 3);
      for (let v = 0; v < vCount; v++) {
        cols[v * 3] = tmpColor.r;
        cols[v * 3 + 1] = tmpColor.g;
        cols[v * 3 + 2] = tmpColor.b;
      }
      meshGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }

    const child = new THREE.Mesh(meshGeo, baseMat);
    child.name = `${group.name}_${i}`;
    child.position.copy(pos);
    child.quaternion.copy(quat);
    child.scale.copy(scale);
    group.add(child);
  }

  return group;
}

function getMaterialKey(mat: THREE.Material): string {
  const m = mat as THREE.MeshStandardMaterial;
  const parts = [
    mat.type,
    m.color ? m.color.getHexString() : 'none',
    m.emissive ? m.emissive.getHexString() : 'none',
    String(m.emissiveIntensity ?? 0),
    String(Math.round((m.roughness ?? 1) * 100)),
    String(Math.round((m.metalness ?? 0) * 100)),
    String(Boolean(m.vertexColors)),
    String(Boolean(m.transparent)),
    String(Math.round((m.opacity ?? 1) * 100)),
    String(m.side ?? THREE.FrontSide),
    m.map ? m.map.uuid : 'nomap',
    m.normalMap ? m.normalMap.uuid : 'nonorm',
    m.roughnessMap ? m.roughnessMap.uuid : 'norough',
    m.emissiveMap ? m.emissiveMap.uuid : 'noemiss',
  ];
  return parts.join('|');
}

function prepareGeometryForMerge(
  sourceGeo: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  requireUv: boolean,
  requireColor: boolean,
): THREE.BufferGeometry {
  let geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  geo.applyMatrix4(worldMatrix);

  // Keep only position, normal, and optionally uv / color with consistent layout across batch
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'color') {
      geo.deleteAttribute(attr);
    }
  }
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const vCount = geo.attributes.position.count;
  if (requireUv && !geo.attributes.uv) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
  } else if (!requireUv && geo.attributes.uv) {
    geo.deleteAttribute('uv');
  }
  if (requireColor && !geo.attributes.color) {
    const white = new Float32Array(vCount * 3);
    white.fill(1);
    geo.setAttribute('color', new THREE.BufferAttribute(white, 3));
  } else if (!requireColor && geo.attributes.color) {
    geo.deleteAttribute('color');
  }
  return geo;
}

/**
 * Merges static meshes sharing the same material inside a Group into single
 * BufferGeometry draw calls while keeping named articulated child nodes intact.
 */
export function mergeStaticGroupByMaterial(root: THREE.Object3D): {
  mergedRoot: THREE.Group;
  mergedBatchCount: number;
} {
  root.updateMatrixWorld(true);
  const mergedRoot = new THREE.Group();
  mergedRoot.name = root.name || 'MergedWorldExport';

  const buckets = new Map<
    string,
    { mat: THREE.Material; items: Array<{ geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }> }
  >();
  const preservedNodes: THREE.Object3D[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
    if (!obj.visible) return;
    if (obj.userData?.keepUnmerged) {
      const cloned = obj.clone();
      obj.matrixWorld.decompose(cloned.position, cloned.quaternion, cloned.scale);
      preservedNodes.push(cloned);
      return;
    }
    if (Array.isArray(obj.material)) {
      const cloned = obj.clone();
      obj.matrixWorld.decompose(cloned.position, cloned.quaternion, cloned.scale);
      preservedNodes.push(cloned);
      return;
    }

    const key = getMaterialKey(obj.material);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { mat: obj.material, items: [] };
      buckets.set(key, bucket);
    }
    bucket.items.push({ geo: obj.geometry, matrix: obj.matrixWorld.clone() });
  });

  let mergedBatchCount = 0;
  let batchIdx = 0;
  for (const [, bucket] of buckets) {
    const items = bucket.items;
    if (items.length === 0) continue;

    // Split into chunks of <= 120,000 vertices per merged mesh so 3D editors stay snappy
    const hasAnyUv = items.some((it) => Boolean(it.geo.attributes.uv));
    const hasAnyColor = items.some((it) => Boolean(it.geo.attributes.color));

    let currentBatch: THREE.BufferGeometry[] = [];
    let currentVerts = 0;

    const flushBatch = () => {
      if (currentBatch.length === 0) return;
      const merged = currentBatch.length === 1 ? currentBatch[0] : mergeGeometries(currentBatch, false);
      if (merged) {
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, bucket.mat);
        mesh.name = `${mergedRoot.name}_mat_batch_${batchIdx++}`;
        mergedRoot.add(mesh);
        mergedBatchCount += currentBatch.length > 1 ? 1 : 0;
      }
      if (currentBatch.length > 1) {
        currentBatch.forEach((g) => g.dispose());
      }
      currentBatch = [];
      currentVerts = 0;
    };

    for (const item of items) {
      const prepped = prepareGeometryForMerge(item.geo, item.matrix, hasAnyUv, hasAnyColor);
      const verts = prepped.attributes.position.count;
      if (currentBatch.length > 0 && currentVerts + verts > 120_000) {
        flushBatch();
      }
      currentBatch.push(prepped);
      currentVerts += verts;
    }
    flushBatch();
  }

  for (const node of preservedNodes) {
    mergedRoot.add(node);
  }

  return { mergedRoot, mergedBatchCount };
}

/**
 * Tags vehicle child pivots and meshes with clean, consistent names so
 * Blender, Unity, Unreal Engine, and Godot preserve riggable/animatable parts.
 */
export function tagVehicleHierarchyForExport(root: THREE.Group, refs: VehiclePartRefs): void {
  if (!root.name) root.name = 'vehicle_root';

  const mark = (obj: THREE.Object3D | null | undefined, name: string) => {
    if (!obj) return;
    obj.name = name;
  };

  refs.frontWheelSteerPivots?.forEach((p, i) => mark(p, `steer_pivot_${i}`));
  refs.wheels?.forEach((w, i) => mark(w, `wheel_${i}`));
  mark(refs.doorPivotL, 'door_left_pivot');
  mark(refs.doorPivotR, 'door_right_pivot');
  mark(refs.mainRotor, 'main_rotor');
  mark(refs.tailRotor, 'tail_rotor');
  refs.auxRotors?.forEach((r, i) => mark(r, `aux_rotor_${i}`));
  refs.hoverThrusters?.forEach((t, i) => mark(t, `hover_thruster_${i}`));
  mark(refs.turretGroup, 'turret');
  mark(refs.leanGroup, 'bike_lean_group');
  mark(refs.steerPivot, 'bike_steer_pivot');
  refs.headlightMeshes?.forEach((h, i) => mark(h, `headlight_${i}`));
  refs.taillightMeshes?.forEach((t, i) => mark(t, `taillight_${i}`));
  refs.glassPanes?.forEach((g, i) => mark(g.mesh, `glass_pane_${i}`));

  let partIdx = 0;
  root.traverse((child) => {
    if (child !== root && !child.name) {
      child.name = child instanceof THREE.Mesh ? `chassis_part_${partIdx++}` : `group_${partIdx++}`;
    }
  });
}

export function computeObjectExportStats(
  root: THREE.Object3D,
  instancedExpandedCount = 0,
  mergedBatchCount = 0,
): ExportSceneStats {
  root.updateMatrixWorld(true);
  let meshCount = 0;
  let triangleCount = 0;
  const matIds = new Set<string>();
  const box = new THREE.Box3().setFromObject(root);

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
      const geo = obj.geometry;
      if (geo) {
        if (geo.index) {
          triangleCount += Math.floor(geo.index.count / 3);
        } else if (geo.attributes.position) {
          triangleCount += Math.floor(geo.attributes.position.count / 3);
        }
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (m) matIds.add(m.uuid);
      });
    }
  });

  if (box.isEmpty()) {
    box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0));
  }
  const size = new THREE.Vector3();
  box.getSize(size);

  return {
    meshCount,
    triangleCount,
    materialCount: matIds.size,
    instancedExpandedCount,
    mergedBatchCount,
    bounds: {
      min: [
        Math.round(box.min.x * 100) / 100,
        Math.round(box.min.y * 100) / 100,
        Math.round(box.min.z * 100) / 100,
      ],
      max: [
        Math.round(box.max.x * 100) / 100,
        Math.round(box.max.y * 100) / 100,
        Math.round(box.max.z * 100) / 100,
      ],
      size: [
        Math.round(size.x * 100) / 100,
        Math.round(size.y * 100) / 100,
        Math.round(size.z * 100) / 100,
      ],
    },
  };
}

/**
 * Prepares any Three.js Object3D (map district, terrain, or vehicle) into a clean,
 * self-contained hierarchy ready for GLTFExporter.
 */
export function prepareObjectForGltfExport(
  source: THREE.Object3D,
  options: ExportPrepareOptions,
): { exportRoot: THREE.Group; stats: ExportSceneStats; dispose: () => void } {
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  let instancedExpandedCount = 0;

  const clonedRoot = new THREE.Group();
  clonedRoot.name = source.name || 'ExportRoot';

  const copyRecursive = (src: THREE.Object3D, destParent: THREE.Object3D) => {
    if (isExcludedForMapExport(src, options)) return;

    if (src instanceof THREE.InstancedMesh) {
      if (options.expandInstancedMeshes) {
        const expanded = expandInstancedMeshToMeshes(
          src,
          options.convertLambertToStandard,
          options.stripCustomAttributes,
        );
        instancedExpandedCount += src.count;
        expanded.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            disposableGeos.push(c.geometry);
            const mats = Array.isArray(c.material) ? c.material : [c.material];
            mats.forEach((m) => disposableMats.push(m));
          }
        });
        destParent.add(expanded);
      } else {
        const imMat = Array.isArray(src.material)
          ? src.material.map((m) => normalizeMaterialForExport(m, options.convertLambertToStandard))
          : normalizeMaterialForExport(src.material, options.convertLambertToStandard);
        const imGeo = sanitizeGeometryForExport(
          src.geometry,
          options.stripCustomAttributes,
          Boolean(src.instanceColor),
        );
        const imClone = new THREE.InstancedMesh(imGeo, imMat, src.count);
        imClone.name = src.name;
        imClone.position.copy(src.position);
        imClone.quaternion.copy(src.quaternion);
        imClone.scale.copy(src.scale);
        imClone.instanceMatrix.copy(src.instanceMatrix);
        if (src.instanceColor) {
          imClone.instanceColor = new THREE.InstancedBufferAttribute(
            new Float32Array(src.instanceColor.array),
            src.instanceColor.itemSize,
          );
        }
        disposableGeos.push(imGeo);
        (Array.isArray(imMat) ? imMat : [imMat]).forEach((m) => disposableMats.push(m));
        destParent.add(imClone);
      }
      return;
    }

    if (src instanceof THREE.Mesh) {
      const matList = Array.isArray(src.material) ? src.material : [src.material];
      const normMats = matList.map((m) =>
        normalizeMaterialForExport(m, options.convertLambertToStandard),
      );
      const needsColor = normMats.some((m) => Boolean((m as THREE.MeshStandardMaterial).vertexColors));
      const geo = sanitizeGeometryForExport(
        src.geometry,
        options.stripCustomAttributes,
        needsColor,
      );
      const mesh = new THREE.Mesh(geo, Array.isArray(src.material) ? normMats : normMats[0]);
      mesh.name = src.name;
      mesh.position.copy(src.position);
      mesh.quaternion.copy(src.quaternion);
      mesh.scale.copy(src.scale);
      mesh.visible = src.visible;
      disposableGeos.push(geo);
      normMats.forEach((m) => disposableMats.push(m));
      destParent.add(mesh);
      return;
    }

    const group = new THREE.Group();
    group.name = src.name;
    group.position.copy(src.position);
    group.quaternion.copy(src.quaternion);
    group.scale.copy(src.scale);
    group.visible = src.visible;
    destParent.add(group);
    for (const child of src.children) {
      copyRecursive(child, group);
    }
  };

  source.updateMatrixWorld(true);
  for (const child of source.children) {
    copyRecursive(child, clonedRoot);
  }
  if (source instanceof THREE.Mesh) {
    copyRecursive(source, clonedRoot);
  }

  let finalRoot = clonedRoot;
  let mergedBatchCount = 0;

  if (options.mergeStaticByMaterial) {
    const merged = mergeStaticGroupByMaterial(clonedRoot);
    finalRoot = merged.mergedRoot;
    mergedBatchCount = merged.mergedBatchCount;
    finalRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        disposableGeos.push(obj.geometry);
      }
    });
  }

  if (options.centerAtOrigin) {
    finalRoot.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(finalRoot);
    if (!b.isEmpty()) {
      const cx = (b.min.x + b.max.x) * 0.5;
      const cz = (b.min.z + b.max.z) * 0.5;
      const minY = b.min.y;
      finalRoot.position.set(-cx, -minY, -cz);
    }
  }

  const stats = computeObjectExportStats(finalRoot, instancedExpandedCount, mergedBatchCount);

  return {
    exportRoot: finalRoot,
    stats,
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
    },
  };
}

export function buildWorldMetadataJson(
  arena: BuiltArena,
  vehicleSpecs: Record<VehicleKind, VehicleSpec>,
): WorldExportMetadata {
  return {
    version: '1.5.0',
    exportedAt: new Date().toISOString(),
    coordinateSystem: 'ThreeJS_Y_Up_Meters_RightHanded',
    mapBounds: arena.mapBounds,
    playableRadius: arena.playableRadius,
    zoneCenter: arena.zoneCenter,
    districts: MAP_EXPORT_MODULES.filter(
      (m) => m.id !== 'mega_terrain' && m.id !== 'full_map_bundle',
    ).map((m) => ({
      id: m.id,
      label: m.label,
      fileName: `${m.fileName}.glb`,
      center: m.center,
    })),
    pois: SIMULATOR_POIS,
    colliders: arena.colliders,
    ramps: arena.ramps,
    doorways: arena.doorways,
    vehicleSpawns: arena.vehicleSpawns ?? [],
    vehicleSpecs,
  };
}
