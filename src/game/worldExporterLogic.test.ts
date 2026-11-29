import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  DEFAULT_EXPORT_OPTIONS,
  classifyWorldPointToDistrict,
  expandInstancedMeshToMeshes,
  isExcludedForMapExport,
  mergeStaticGroupByMaterial,
  normalizeMaterialForExport,
  prepareObjectForGltfExport,
  tagVehicleHierarchyForExport,
} from './worldExporterLogic';

test('classifyWorldPointToDistrict maps all 7 mega-world districts accurately', () => {
  assert.equal(classifyWorldPointToDistrict(0, 0), 'district_downtown_central');
  assert.equal(classifyWorldPointToDistrict(415, 0), 'district_apex_bay');
  assert.equal(classifyWorldPointToDistrict(1120, 0), 'district_grand_east');
  assert.equal(classifyWorldPointToDistrict(-760, 0), 'district_grand_west');
  assert.equal(classifyWorldPointToDistrict(0, -350), 'district_mansion_estate');
  assert.equal(classifyWorldPointToDistrict(-300, -460), 'district_smart_city');
  assert.equal(classifyWorldPointToDistrict(116, -567), 'district_science_district');
});

test('isExcludedForMapExport strips NPCs, characters, LOD proxies, and shader sky/grass', () => {
  const npcRoot = new THREE.Group();
  npcRoot.name = 'SimulatorNpcRoot';
  assert.equal(isExcludedForMapExport(npcRoot), true);

  const proxy = new THREE.Group();
  proxy.name = 'lowpoly_proxy_0';
  assert.equal(isExcludedForMapExport(proxy), true);

  const skyShaderMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.ShaderMaterial(),
  );
  assert.equal(isExcludedForMapExport(skyShaderMesh), true);

  const buildingMesh = new THREE.Mesh(
    new THREE.BoxGeometry(10, 20, 10),
    new THREE.MeshStandardMaterial({ color: 0xcccccc }),
  );
  buildingMesh.name = 'TowerBlock';
  assert.equal(isExcludedForMapExport(buildingMesh), false);

  const hiddenBeam = new THREE.Mesh(
    new THREE.CircleGeometry(1, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  hiddenBeam.visible = false;
  assert.equal(isExcludedForMapExport(hiddenBeam), true);
});

test('normalizeMaterialForExport converts MeshLambertMaterial to PBR MeshStandardMaterial', () => {
  const lambert = new THREE.MeshLambertMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.4,
    vertexColors: true,
  });
  const converted = normalizeMaterialForExport(lambert, true);
  assert.ok(converted instanceof THREE.MeshStandardMaterial);
  assert.equal(converted.color.getHex(), 0x38bdf8);
  assert.equal(converted.vertexColors, true);
  assert.equal(converted.roughness, 0.85);
  lambert.dispose();
  converted.dispose();
});

test('expandInstancedMeshToMeshes preserves instance transforms and colors', () => {
  const geo = new THREE.BoxGeometry(1, 2, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const im = new THREE.InstancedMesh(geo, mat, 2);
  im.name = 'pine_trees';

  const m0 = new THREE.Matrix4().makeTranslation(10, 0, 20);
  const m1 = new THREE.Matrix4().makeTranslation(-15, 5, 30);
  im.setMatrixAt(0, m0);
  im.setMatrixAt(1, m1);
  im.setColorAt(0, new THREE.Color(0x22c55e));
  im.setColorAt(1, new THREE.Color(0xf59e0b));

  const expanded = expandInstancedMeshToMeshes(im, true, true);
  assert.equal(expanded.children.length, 2);
  const c0 = expanded.children[0] as THREE.Mesh;
  const c1 = expanded.children[1] as THREE.Mesh;
  assert.equal(Math.round(c0.position.x), 10);
  assert.equal(Math.round(c0.position.z), 20);
  assert.equal(Math.round(c1.position.x), -15);
  assert.equal(Math.round(c1.position.y), 5);
  assert.ok(c0.material instanceof THREE.MeshStandardMaterial);
  assert.equal(c0.material.vertexColors, true);
  assert.ok(c0.geometry.attributes.color);

  geo.dispose();
  mat.dispose();
});

test('mergeStaticGroupByMaterial combines shared-material meshes into single draw call', () => {
  const group = new THREE.Group();
  group.name = 'CityBlock';
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8 });

  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), sharedMat);
    b.position.set(i * 5, 2, 0);
    group.add(b);
  }
  const glass = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 1), accentMat);
  glass.position.set(0, 6, 0);
  group.add(glass);

  const { mergedRoot, mergedBatchCount } = mergeStaticGroupByMaterial(group);
  assert.equal(mergedBatchCount, 1);
  assert.equal(mergedRoot.children.length, 2);

  sharedMat.dispose();
  accentMat.dispose();
});

test('prepareObjectForGltfExport strips custom attributes, excludes NPCs, and computes stats', () => {
  const root = new THREE.Group();
  root.name = 'TestDistrict';

  const terrainGeo = new THREE.PlaneGeometry(20, 20, 2, 2);
  terrainGeo.setAttribute(
    'aRoadMask',
    new THREE.BufferAttribute(new Float32Array(terrainGeo.attributes.position.count), 1),
  );
  const terrainMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: false });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  root.add(terrainMesh);

  const npcGroup = new THREE.Group();
  npcGroup.name = 'SimulatorNpcRoot';
  npcGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial()));
  root.add(npcGroup);

  const { exportRoot, stats, dispose } = prepareObjectForGltfExport(root, {
    ...DEFAULT_EXPORT_OPTIONS,
    mergeStaticByMaterial: false,
  });

  assert.equal(stats.meshCount, 1);
  assert.equal(stats.triangleCount, 8);
  let foundRoadMask = false;
  exportRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry.attributes.aRoadMask) {
      foundRoadMask = true;
    }
  });
  assert.equal(foundRoadMask, false);
  dispose();
  terrainGeo.dispose();
  terrainMat.dispose();
});

test('tagVehicleHierarchyForExport assigns predictable Blender/Engine node names', () => {
  const root = new THREE.Group();
  const w0 = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12));
  const doorL = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4));
  root.add(w0, doorL, chassis);

  tagVehicleHierarchyForExport(root, {
    wheels: [w0],
    doorPivotL: doorL,
  });

  assert.equal(root.name, 'vehicle_root');
  assert.equal(w0.name, 'wheel_0');
  assert.equal(doorL.name, 'door_left_pivot');
  assert.ok(chassis.name.startsWith('chassis_part_'));
});
