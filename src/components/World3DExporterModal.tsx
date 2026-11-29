import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Box,
  Car,
  CheckCircle2,
  Download,
  FileJson,
  FolderOutput,
  Layers,
  Loader2,
  Map as MapIcon,
  X,
} from 'lucide-react';
import { BIKE_STYLES, type BikeStyleId, type VehicleKind } from '../types';
import { VEHICLE_SPECS } from '../game/vehicles';
import {
  DEFAULT_EXPORT_OPTIONS,
  MAP_EXPORT_MODULES,
  prepareObjectForGltfExport,
  type ExportFormat,
  type ExportPrepareOptions,
  type ExportSceneStats,
  type MapExportModuleId,
} from '../game/worldExporterLogic';
import {
  buildExportArenaSession,
  buildVehicleForPreviewAndExport,
  downloadExportInBrowser,
  exportObject3DToGltf,
  getModuleExportObject,
  saveExportToRepo,
  type ExportArenaSession,
} from '../game/worldExporter';

interface World3DExporterModalProps {
  onClose?: () => void;
  standalone?: boolean;
}

type ExporterTab = 'map' | 'vehicles' | 'metadata';

const ALL_VEHICLE_KINDS = Object.keys(VEHICLE_SPECS) as VehicleKind[];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function detectSoftwareGlContext(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const r = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
      if (r.includes('swiftshader') || r.includes('llvmpipe') || r.includes('software')) {
        return true;
      }
    }
  } catch {
    // Ignore GL introspection errors
  }
  return false;
}

export const World3DExporterModal: React.FC<World3DExporterModalProps> = ({
  onClose,
  standalone = false,
}) => {
  const [activeTab, setActiveTab] = useState<ExporterTab>('map');
  const [format, setFormat] = useState<ExportFormat>('glb');
  const [selectedModuleId, setSelectedModuleId] = useState<MapExportModuleId>('district_mansion_estate');
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleKind>('revuelto_red');
  const [bikeStyle, setBikeStyle] = useState<BikeStyleId>('volt_green');
  const [options, setOptions] = useState<ExportPrepareOptions>(DEFAULT_EXPORT_OPTIONS);

  const [arenaSession, setArenaSession] = useState<ExportArenaSession | null>(null);
  const [arenaBuilding, setArenaBuilding] = useState<boolean>(true);
  const [arenaError, setArenaError] = useState<string | null>(null);

  const [previewStats, setPreviewStats] = useState<ExportSceneStats | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [repoFiles, setRepoFiles] = useState<Array<{ path: string; bytes: number }>>([]);
  const [canSaveToRepo, setCanSaveToRepo] = useState<boolean>(false);

  const previewMountRef = useRef<HTMLDivElement | null>(null);
  const previewEngineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    stageGroup: THREE.Group;
    disposeCurrent: (() => void) | null;
    orbit: { yaw: number; pitch: number; dist: number; target: THREE.Vector3; dirty: boolean };
    renderOnce: () => void;
  } | null>(null);
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);

  const refreshRepoStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/export-3d/status');
      if (res.ok) {
        const json = (await res.json()) as {
          ok: boolean;
          canWriteRepo: boolean;
          files: Array<{ path: string; bytes: number }>;
        };
        setCanSaveToRepo(Boolean(json.canWriteRepo));
        setRepoFiles(json.files || []);
      }
    } catch {
      setCanSaveToRepo(false);
    }
  }, []);

  useEffect(() => {
    void refreshRepoStatus();
  }, [refreshRepoStatus]);

  // Build isolated map arena asynchronously right after mount so UI stays responsive
  useEffect(() => {
    let cancelled = false;
    setArenaBuilding(true);
    setArenaError(null);

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const session = buildExportArenaSession();
        if (cancelled) {
          session.dispose();
          return;
        }
        setArenaSession(session);
        setArenaBuilding(false);
      } catch (err) {
        if (!cancelled) {
          setArenaError(err instanceof Error ? err.message : 'Failed to initialize 3D map exporter');
          setArenaBuilding(false);
        }
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    return () => {
      arenaSession?.dispose();
    };
  }, [arenaSession]);

  // Mount isolated 3D preview renderer once
  useEffect(() => {
    const container = previewMountRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const isSwGl = detectSoftwareGlContext(renderer);
    renderer.setPixelRatio(isSwGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(container.clientWidth || 480, container.clientHeight || 320);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);

    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || 480) / Math.max(1, container.clientHeight || 320),
      0.2,
      4500,
    );

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.35);
    const key = new THREE.DirectionalLight(0xfff7ed, 2.2);
    key.position.set(140, 220, 120);
    const fill = new THREE.DirectionalLight(0x38bdf8, 0.85);
    fill.position.set(-140, 80, -100);
    const grid = new THREE.GridHelper(60, 24, 0x334155, 0x1e293b);
    grid.position.y = -0.02;
    scene.add(hemi, key, fill, grid);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const orbit = {
      yaw: 0.72,
      pitch: 0.42,
      dist: 120,
      target: new THREE.Vector3(0, 4, 0),
      dirty: true,
    };

    const renderOnce = () => {
      const cosP = Math.cos(orbit.pitch);
      const x = orbit.target.x + orbit.dist * cosP * Math.sin(orbit.yaw);
      const y = orbit.target.y + orbit.dist * Math.sin(orbit.pitch);
      const z = orbit.target.z + orbit.dist * cosP * Math.cos(orbit.yaw);
      camera.position.set(x, y, z);
      camera.lookAt(orbit.target);
      renderer.render(scene, camera);
      orbit.dirty = false;
    };

    let rafId = 0;
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (orbit.dirty) {
        renderOnce();
      }
    };
    rafId = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth || 480;
      const h = Math.max(1, container.clientHeight || 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      orbit.dirty = true;
    });
    ro.observe(container);

    previewEngineRef.current = {
      renderer,
      scene,
      camera,
      stageGroup,
      disposeCurrent: null,
      orbit,
      renderOnce,
    };

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      previewEngineRef.current?.disposeCurrent?.();
      renderer.dispose();
      renderer.domElement.remove();
      previewEngineRef.current = null;
    };
  }, []);

  // Update 3D preview mesh & stats whenever selection or options change
  useEffect(() => {
    const engine = previewEngineRef.current;
    if (!engine) return;

    engine.disposeCurrent?.();
    engine.disposeCurrent = null;
    engine.stageGroup.clear();

    if (activeTab === 'vehicles') {
      const built = buildVehicleForPreviewAndExport(selectedVehicle, bikeStyle);
      const prepared = prepareObjectForGltfExport(built.group, {
        ...options,
        mergeStaticByMaterial: false, // Keep vehicle node hierarchy intact in preview & export
        centerAtOrigin: true,
      });
      engine.stageGroup.add(prepared.exportRoot);
      setPreviewStats(prepared.stats);

      const maxDim = Math.max(
        4,
        prepared.stats.bounds.size[0],
        prepared.stats.bounds.size[1],
        prepared.stats.bounds.size[2],
      );
      engine.orbit.target.set(0, prepared.stats.bounds.size[1] * 0.42, 0);
      engine.orbit.dist = maxDim * 1.65;
      engine.orbit.pitch = 0.34;
      engine.orbit.yaw = 0.78;
      engine.orbit.dirty = true;

      engine.disposeCurrent = () => {
        prepared.dispose();
        built.dispose();
      };
      return;
    }

    if (activeTab === 'map' && arenaSession) {
      const sourceObj = getModuleExportObject(arenaSession, selectedModuleId);
      const prepared = prepareObjectForGltfExport(sourceObj, {
        ...options,
        centerAtOrigin: false,
      });
      engine.stageGroup.add(prepared.exportRoot);
      setPreviewStats(prepared.stats);

      const bMin = prepared.stats.bounds.min;
      const bMax = prepared.stats.bounds.max;
      const cx = (bMin[0] + bMax[0]) * 0.5;
      const cy = (bMin[1] + bMax[1]) * 0.35;
      const cz = (bMin[2] + bMax[2]) * 0.5;
      const maxSpan = Math.max(
        35,
        prepared.stats.bounds.size[0],
        prepared.stats.bounds.size[2],
      );
      engine.orbit.target.set(cx, cy, cz);
      engine.orbit.dist = Math.min(2200, maxSpan * 0.85);
      engine.orbit.pitch = 0.48;
      engine.orbit.yaw = 0.72;
      engine.orbit.dirty = true;

      engine.disposeCurrent = () => {
        prepared.dispose();
      };
      return;
    }

    setPreviewStats(null);
    engine.orbit.dirty = true;
  }, [activeTab, arenaSession, bikeStyle, options, selectedModuleId, selectedVehicle]);

  const activeModuleMeta = useMemo(
    () => MAP_EXPORT_MODULES.find((m) => m.id === selectedModuleId) ?? MAP_EXPORT_MODULES[0],
    [selectedModuleId],
  );

  const activeVehicleSpec = VEHICLE_SPECS[selectedVehicle];

  const handleExportCurrent = async (target: 'download' | 'repo') => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsExporting(true);

    try {
      const ext = format;
      if (activeTab === 'metadata') {
        if (!arenaSession) throw new Error('Map metadata is still building.');
        const jsonStr = JSON.stringify(arenaSession.metadata, null, 2);
        if (target === 'download') {
          downloadExportInBrowser('world_metadata.json', jsonStr, 'json');
          setStatusMessage('Downloaded world_metadata.json');
        } else {
          const res = await saveExportToRepo('world_metadata.json', jsonStr);
          setStatusMessage(`Saved ${res.savedPath} (${formatBytes(res.bytes)})`);
          await refreshRepoStatus();
        }
        return;
      }

      if (activeTab === 'vehicles') {
        const built = buildVehicleForPreviewAndExport(selectedVehicle, bikeStyle);
        try {
          const result = await exportObject3DToGltf(built.group, {
            ...options,
            mergeStaticByMaterial: false,
            centerAtOrigin: true,
            format,
          });
          const fileName = `${selectedVehicle}.${ext}`;
          if (target === 'download') {
            downloadExportInBrowser(fileName, result.data, format);
            setStatusMessage(
              `Downloaded ${fileName} (${formatBytes(result.byteLength)} · ${result.stats.triangleCount.toLocaleString()} tris)`,
            );
          } else {
            const res = await saveExportToRepo(`vehicle/${fileName}`, result.data);
            setStatusMessage(
              `Saved ${res.savedPath} (${formatBytes(res.bytes)} · ${result.stats.triangleCount.toLocaleString()} tris)`,
            );
            await refreshRepoStatus();
          }
        } finally {
          built.dispose();
        }
        return;
      }

      if (!arenaSession) {
        throw new Error('Map districts are still initializing—please wait a moment.');
      }
      const sourceObj = getModuleExportObject(arenaSession, selectedModuleId);
      const result = await exportObject3DToGltf(sourceObj, {
        ...options,
        format,
      });
      const fileName = `${activeModuleMeta.fileName}.${ext}`;
      if (target === 'download') {
        downloadExportInBrowser(fileName, result.data, format);
        setStatusMessage(
          `Downloaded ${fileName} (${formatBytes(result.byteLength)} · ${result.stats.triangleCount.toLocaleString()} tris)`,
        );
      } else {
        const res = await saveExportToRepo(`map/${fileName}`, result.data);
        setStatusMessage(
          `Saved ${res.savedPath} (${formatBytes(res.bytes)} · ${result.stats.triangleCount.toLocaleString()} tris)`,
        );
        await refreshRepoStatus();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      data-testid="world-3d-exporter-modal"
      role={standalone ? 'main' : 'dialog'}
      aria-modal={standalone ? undefined : true}
      aria-label="3D Map, Terrain and Vehicle Exporter"
      className={
        standalone
          ? 'fixed inset-0 z-10 bg-slate-950 flex flex-col text-slate-100'
          : 'fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-2.5 sm:p-5'
      }
    >
      <div
        className={
          standalone
            ? 'w-full h-full bg-slate-900 flex flex-col overflow-hidden text-slate-100'
            : 'w-full max-w-[1160px] max-h-[94vh] bg-slate-900 border border-cyan-400/35 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-100'
        }
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-slate-950/80">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
              <Box className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
                3D Map, Terrain &amp; Vehicle Exporter (.GLB / glTF 2.0)
              </h1>
              <p className="text-xs text-slate-400 truncate">
                128-tile terrain, 7 modular districts &amp; 30 vehicles (zero characters/NPCs/game runtime)
              </p>
            </div>
          </div>

          {!standalone && onClose && (
            <button
              type="button"
              data-testid="close-3d-exporter-btn"
              aria-label="Close 3D Exporter"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation & Format Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-slate-900/90">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="exporter-tab-map"
              onClick={() => setActiveTab('map')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                activeTab === 'map'
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                  : 'bg-slate-950/50 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Map &amp; Terrain ({MAP_EXPORT_MODULES.length})</span>
            </button>

            <button
              type="button"
              data-testid="exporter-tab-vehicles"
              onClick={() => setActiveTab('vehicles')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                activeTab === 'vehicles'
                  ? 'bg-orange-500/25 border-orange-400 text-orange-100'
                  : 'bg-slate-950/50 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <Car className="w-3.5 h-3.5" />
              <span>Vehicles ({ALL_VEHICLE_KINDS.length})</span>
            </button>

            <button
              type="button"
              data-testid="exporter-tab-metadata"
              onClick={() => setActiveTab('metadata')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                activeTab === 'metadata'
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-slate-950/50 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Metadata JSON</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="export-format-select" className="text-xs text-slate-300 font-medium">
              Format:
            </label>
            <select
              id="export-format-select"
              data-testid="export-format-select"
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
              className="px-2.5 py-1 rounded-lg bg-slate-950 border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="glb">.GLB (Binary glTF 2.0 · Recommended)</option>
              <option value="gltf">.glTF (JSON Text)</option>
            </select>
          </div>
        </div>

        {/* Main Split Content */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto">
          {/* Left Column: Asset Selector & Optimization Options */}
          <div className="lg:col-span-5 p-4 border-b lg:border-b-0 lg:border-r border-white/10 space-y-4 overflow-y-auto">
            {activeTab === 'map' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                    Select Map Module
                  </span>
                  {arenaBuilding && (
                    <span className="text-[11px] text-amber-300 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Building 128 tiles...
                    </span>
                  )}
                </div>

                {arenaError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-200">
                    {arenaError}
                  </div>
                )}

                <div className="space-y-1.5 max-h-[250px] overflow-y-auto pr-1">
                  {MAP_EXPORT_MODULES.map((mod) => {
                    const active = selectedModuleId === mod.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        data-testid={`map-module-${mod.id}`}
                        onClick={() => setSelectedModuleId(mod.id)}
                        className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-400 text-white'
                            : 'bg-slate-950/55 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="text-xs font-semibold flex items-center justify-between gap-2">
                          <span>{mod.label}</span>
                          <span className="text-[10px] font-mono text-cyan-300/90">
                            .{format}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                          {mod.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'vehicles' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-orange-300">
                    Select Vehicle ({ALL_VEHICLE_KINDS.length})
                  </span>
                  {(selectedVehicle === 'digital_bike' || selectedVehicle === 'future_bike') && (
                    <select
                      aria-label="Cyber Bike Variant"
                      value={bikeStyle}
                      onChange={(e) => setBikeStyle(e.target.value as BikeStyleId)}
                      className="px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-[11px] text-white"
                    >
                      {BIKE_STYLES.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 max-h-[270px] overflow-y-auto pr-1">
                  {ALL_VEHICLE_KINDS.map((kind) => {
                    const spec = VEHICLE_SPECS[kind];
                    const active = selectedVehicle === kind;
                    return (
                      <button
                        key={kind}
                        type="button"
                        data-testid={`vehicle-item-${kind}`}
                        onClick={() => setSelectedVehicle(kind)}
                        className={`w-full text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-orange-500/20 border-orange-400 text-white'
                            : 'bg-slate-950/55 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{spec.name}</div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {kind}.{format} · doors: {spec.doorStyle}
                          </div>
                        </div>
                        <span className="text-[10px] text-orange-300 shrink-0">
                          {spec.isHelicopter ? 'AIR' : 'LAND'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'metadata' && (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  World Physics &amp; Spawn Metadata
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Exports <code className="text-emerald-300">world_metadata.json</code> alongside your
                  <code className="text-cyan-300"> .{format}</code> meshes so you preserve every
                  collider box, ramp, doorway, POI, vehicle spawn coordinate, and vehicle speed/dimension spec
                  when integrating into Blender, Unity, Unreal, or back into Three.js.
                </p>
                {arenaSession && (
                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-white/10">
                      <div className="text-slate-400 text-[10px]">Colliders</div>
                      <div className="font-bold text-white tabular-nums">
                        {arenaSession.metadata.colliders.length.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-white/10">
                      <div className="text-slate-400 text-[10px]">Ramps &amp; Bridges</div>
                      <div className="font-bold text-white tabular-nums">
                        {arenaSession.metadata.ramps.length.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-white/10">
                      <div className="text-slate-400 text-[10px]">Vehicle Spawns</div>
                      <div className="font-bold text-white tabular-nums">
                        {arenaSession.metadata.vehicleSpawns.length.toLocaleString()}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950/70 border border-white/10">
                      <div className="text-slate-400 text-[10px]">District POIs</div>
                      <div className="font-bold text-white tabular-nums">
                        {arenaSession.metadata.pois.length.toLocaleString()}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Geometry Optimization Settings */}
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-cyan-300" />
                <span>3D Engine Optimization</span>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.mergeStaticByMaterial}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, mergeStaticByMaterial: e.target.checked }))
                  }
                  className="rounded border-white/20"
                />
                <span>Merge static map meshes by material (cuts draw calls)</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.convertLambertToStandard}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, convertLambertToStandard: e.target.checked }))
                  }
                  className="rounded border-white/20"
                />
                <span>Convert Lambert to PBR Standard materials</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.expandInstancedMeshes}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, expandInstancedMeshes: e.target.checked }))
                  }
                  className="rounded border-white/20"
                />
                <span>Bake InstancedMesh trees &amp; props for Blender/UE/Unity</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.includeTreesAndProps}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, includeTreesAndProps: e.target.checked }))
                  }
                  className="rounded border-white/20"
                />
                <span>Include trees &amp; street props</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.includeWaterPlanes}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, includeWaterPlanes: e.target.checked }))
                  }
                  className="rounded border-white/20"
                />
                <span>Include translucent PBR water planes</span>
              </label>
            </div>
          </div>

          {/* Right Column: Live 3D Inspection Viewport + Export Actions */}
          <div className="lg:col-span-7 p-4 flex flex-col gap-3 min-h-[380px]">
            <div className="relative flex-1 min-h-[240px] rounded-xl overflow-hidden border border-white/15 bg-slate-950">
              <div
                ref={previewMountRef}
                data-testid="exporter-preview-canvas"
                onPointerDown={(e) => {
                  dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const ptr = dragRef.current;
                  const engine = previewEngineRef.current;
                  if (!ptr || ptr.id !== e.pointerId || !engine) return;
                  const dx = e.clientX - ptr.x;
                  const dy = e.clientY - ptr.y;
                  ptr.x = e.clientX;
                  ptr.y = e.clientY;
                  engine.orbit.yaw -= dx * 0.009;
                  engine.orbit.pitch = Math.max(0.06, Math.min(1.42, engine.orbit.pitch + dy * 0.008));
                  engine.orbit.dirty = true;
                }}
                onPointerUp={(e) => {
                  if (dragRef.current?.id === e.pointerId) {
                    dragRef.current = null;
                  }
                }}
                onWheel={(e) => {
                  const engine = previewEngineRef.current;
                  if (!engine) return;
                  const factor = e.deltaY > 0 ? 1.12 : 0.89;
                  engine.orbit.dist = Math.max(2.2, Math.min(2600, engine.orbit.dist * factor));
                  engine.orbit.dirty = true;
                }}
                className="w-full h-full cursor-grab active:cursor-grabbing"
              />

              {/* Viewport Overlay Info */}
              <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-white/15 text-[11px] font-semibold text-white">
                  {activeTab === 'vehicles'
                    ? `${activeVehicleSpec.name} (Rigged Hierarchy)`
                    : activeTab === 'metadata'
                      ? 'World Metadata Preview'
                      : activeModuleMeta.label}
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-white/15 text-[10px] text-slate-300">
                  Drag to orbit · Scroll to zoom · Characters excluded
                </div>
              </div>

              {activeTab === 'map' && arenaBuilding && (
                <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 text-sm text-cyan-200">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span>Building 128 terrain tiles &amp; 7 modular districts...</span>
                </div>
              )}
            </div>

            {/* Geometry Telemetry */}
            {previewStats && activeTab !== 'metadata' && (
              <div
                data-testid="exporter-stats-bar"
                className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"
              >
                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[10px] text-slate-400">Draw Calls (Meshes)</div>
                  <div className="font-bold text-cyan-200 tabular-nums">
                    {previewStats.meshCount.toLocaleString()}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[10px] text-slate-400">Triangles</div>
                  <div className="font-bold text-white tabular-nums">
                    {previewStats.triangleCount.toLocaleString()}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[10px] text-slate-400">Materials</div>
                  <div className="font-bold text-white tabular-nums">
                    {previewStats.materialCount.toLocaleString()}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[10px] text-slate-400">Bounds (m)</div>
                  <div className="font-bold text-slate-200 tabular-nums truncate">
                    {previewStats.bounds.size[0]}×{previewStats.bounds.size[1]}×{previewStats.bounds.size[2]}
                  </div>
                </div>
              </div>
            )}

            {/* Status / Errors */}

            {statusMessage && (
              <div
                data-testid="exporter-status-msg"
                className="p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-xs text-emerald-100 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div
                data-testid="exporter-error-msg"
                className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-200"
              >
                {errorMessage}
              </div>
            )}

            {/* Primary Export Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="download-export-btn"
                disabled={isExporting || (activeTab !== 'vehicles' && arenaBuilding)}
                onClick={() => void handleExportCurrent('download')}
                className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>
                  {activeTab === 'metadata'
                    ? 'Download world_metadata.json'
                    : `Download .${format.toUpperCase()}`}
                </span>
              </button>

              {canSaveToRepo && (
                <button
                  type="button"
                  data-testid="save-repo-export-btn"
                  disabled={isExporting || (activeTab !== 'vehicles' && arenaBuilding)}
                  onClick={() => void handleExportCurrent('repo')}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-cyan-400/45 disabled:opacity-50 text-cyan-100 font-semibold text-xs sm:text-sm flex items-center gap-2 cursor-pointer"
                >
                  <FolderOutput className="w-4 h-4 text-cyan-300" />
                  <span>Save Selected to /3d map/</span>
                </button>
              )}
            </div>

            {repoFiles.length > 0 && (
              <div className="text-[11px] text-slate-400 pt-1 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Ready in <code className="text-cyan-300">/3d map/</code> ({repoFiles.length} files: <code className="text-slate-300">map/</code> &amp; <code className="text-slate-300">vehicle/</code>)
                </span>
                <span className="font-mono text-slate-300">
                  Latest: {repoFiles[repoFiles.length - 1]?.path} (
                  {formatBytes(repoFiles[repoFiles.length - 1]?.bytes ?? 0)})
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
