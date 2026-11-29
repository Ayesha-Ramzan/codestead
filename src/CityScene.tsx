import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeLayout, type Building } from './layout';
import { makeStreets } from './streets';
import { drawFrame, videoType, type VideoLabels } from './recorder';
import { districtOf, fileSize, type Activity, type CameraView, type CityFile } from './model';

export interface CityControls {
  zoom(factor: number): void;
  reset(): void;
  top(): void;
  view(): CameraView | null;
  snapshot(name: string): Promise<Blob>;
  capture(width: number, height: number): HTMLCanvasElement | null;
  buildStart(plan: BuildPlan): void;
  buildPause(paused: boolean): void;
  buildSeek(stage: number): void;
  buildSpeed(speed: number): void;
  buildFinish(): void;
  /** Starts recording the canvas with overlays. Returns a function that stops and returns the video. */
  record(labels: VideoLabels): (() => Promise<Blob>) | null;
}

export interface CityScheme { districts: string[] | null; rising: string }

export interface BuildPlan {
  stages: { paths: string[]; lead: string }[];
}

export type BuildEvent = { type: 'stage'; index: number } | { type: 'done' };

export interface BuildNote { path: string; title: string; body: string; detail: string; color: string; step: string }

interface SceneLayers {
  counts: Record<string, number>;
  matches: ReadonlySet<string> | null;
  commitPaths: ReadonlySet<string> | null;
}

interface Props {
  files: CityFile[];
  layers: SceneLayers;
  activity: Activity | null;
  active: string | null;
  focus: { path: string; key: number } | null;
  cameraView: CameraView | null;
  imports: readonly string[];
  note?: BuildNote | null;
  plan?: BuildPlan | null;
  scheme?: CityScheme | null;
  describe?(path: string): { title: string; body: string };
  onBuild?(event: BuildEvent): void;
  onZoom?(path: string | null): void;
  onHover?(path: string | null): void;
  peek?(path: string): string | undefined;
  facade?: { path: string; text: string } | null;
  onSelect(path: string): void;
}

const unit = new THREE.Matrix4();
const black = new THREE.Color('#ebebe8');
const dark = new THREE.Color('#ffffff');
const hot = new THREE.Color('#f59e0b');
const commitColor = new THREE.Color('#6366f1');
const dimColor = new THREE.Color('#d4d4d8');

function rectLines(vertices: number[], x: number, z: number, w: number, d: number, y: number) {
  const left = x - w / 2, right = x + w / 2, top = z - d / 2, bottom = z + d / 2;
  vertices.push(left, y, top, right, y, top, right, y, top, right, y, bottom,
    right, y, bottom, left, y, bottom, left, y, bottom, left, y, top);
}

function lines(vertices: number[], color: number, opacity: number) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

function makeLabel(text: string, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 72;
  const context = canvas.getContext('2d')!;
  context.font = 'bold 31px monospace';
  const label = text.length > 23 ? '…' + text.slice(-22) : text;
  const width = Math.min(505, context.measureText(label).width + 34);
  const x = (512 - width) / 2;
  context.fillStyle = '#ffffffee';
  context.fillRect(x, 9, width, 52);
  context.strokeStyle = color;
  context.globalAlpha = .48;
  context.strokeRect(x, 9, width, 52);
  context.globalAlpha = 1;
  context.fillStyle = '#18181b';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, 256, 36);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(24, 3.375, 1);
  return sprite;
}

function matrixAt(x: number, y: number, z: number, w: number, h: number, d: number) {
  return unit.makeScale(w, h, d).setPosition(x, y, z);
}

function windowLines(building: Building) {
  const { x, z, w, h, d } = building;
  const segments: number[] = [];
  const floors = Math.min(19, Math.max(1, Math.floor(h / 1.16)));
  const xCols = Math.min(5, Math.max(1, Math.floor(w / 1.1)));
  const zCols = Math.min(5, Math.max(1, Math.floor(d / 1.1)));
  const seed = building.style;
  const y0 = Math.min(.75, h / 4);
  for (let floor = 0; floor < floors; floor++) {
    const y = .34 + y0 + (floor + .45) * (h - y0 - .35) / floors;
    for (let column = 0; column < xCols; column++) {
      const a = x - w * .43 + w * .86 * column / xCols;
      const b = a + w * .53 / xCols;
      if ((seed + floor * 11 + column * 7) % 11 > 2) segments.push(a, y, z + d / 2 + .025, b, y, z + d / 2 + .025);
      if ((seed + floor * 13 + column * 3) % 11 > 3) segments.push(a, y, z - d / 2 - .025, b, y, z - d / 2 - .025);
    }
    for (let column = 0; column < zCols; column++) {
      const a = z - d * .43 + d * .86 * column / zCols;
      const b = a + d * .53 / zCols;
      if ((seed + floor * 5 + column * 17) % 11 > 3) segments.push(x + w / 2 + .025, y, a, x + w / 2 + .025, y, b);
      if ((seed + floor * 7 + column * 23) % 11 > 3) segments.push(x - w / 2 - .025, y, a, x - w / 2 - .025, y, b);
    }
  }
  return segments;
}

function disposeTree(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse(child => {
    const item = child as THREE.Mesh;
    if (child instanceof THREE.InstancedMesh) child.dispose();
    if (item.geometry) geometries.add(item.geometry);
    if (Array.isArray(item.material)) item.material.forEach(material => materials.add(material));
    else if (item.material) materials.add(item.material);
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => {
    if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
    material.dispose();
  });
}

type Runtime = {
  setSelection(path: string | null): void;
  setNote(path: string | null): void;
  setScheme(scheme: CityScheme | null): void;
  setFacade(facade: { path: string; text: string } | null): void;
  setLayers(layers: SceneLayers): void;
  drawImports(source: string | null, paths: readonly string[]): void;
  restoreView(view: CameraView): void;
  focus(path: string): void;
  controls: CityControls;
};

export const CityScene = forwardRef<CityControls, Props>(function CityScene(
  { files, layers, activity, active, focus, cameraView, imports, note, plan, scheme, describe, onBuild, onZoom, onHover, peek, facade, onSelect }, handle
) {
  const host = useRef<HTMLDivElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const select = useRef(onSelect);
  const notify = useRef(onBuild);
  notify.current = onBuild;
  const noteData = useRef(note);
  noteData.current = note;
  const describer = useRef(describe);
  describer.current = describe;
  const zoomed = useRef(onZoom);
  zoomed.current = onZoom;
  const [error, setError] = useState('');
  const [hoveredFile, setHoveredFile] = useState<CityFile | null>(null);
  const recentChanges = hoveredFile && activity && Object.hasOwn(activity.counts, hoveredFile.path)
    ? activity.counts[hoveredFile.path] : 0;
  select.current = onSelect;

  useImperativeHandle(handle, () => ({
    zoom: factor => runtime.current?.controls.zoom(factor),
    reset: () => runtime.current?.controls.reset(),
    top: () => runtime.current?.controls.top(),
    view: () => runtime.current?.controls.view() ?? null,
    snapshot: name => runtime.current?.controls.snapshot(name) ?? Promise.reject(new Error('3D map is unavailable.')),
    capture: (width, height) => runtime.current?.controls.capture(width, height) ?? null,
    buildStart: plan => runtime.current?.controls.buildStart(plan),
    buildPause: paused => runtime.current?.controls.buildPause(paused),
    buildSeek: stage => runtime.current?.controls.buildSeek(stage),
    buildSpeed: speed => runtime.current?.controls.buildSpeed(speed),
    buildFinish: () => runtime.current?.controls.buildFinish(),
    record: labels => runtime.current?.controls.record(labels) ?? null
  }), []);

  useEffect(() => {
    const container = host.current;
    if (!container || !files.length) return;
    setHoveredFile(null);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setError('This browser could not start WebGL. Enable hardware acceleration or use a WebGL-capable browser.');
      return;
    }
    setError('');
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor('#f5f5f4', 1);
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D map of repository files');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const layout = makeLayout(files);
    const { scale } = layout;
    const reach = Math.max(layout.w, layout.d);
    scene.fog = new THREE.FogExp2('#f5f5f4', .0016 / scale);
    const camera = new THREE.PerspectiveCamera(40, 1, .4, reach * 18);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = .12;
    orbit.minDistance = Math.max(9, scale * 8);
    orbit.maxDistance = reach * 4.1;
    orbit.maxPolarAngle = Math.PI * .485;
    orbit.screenSpacePanning = false;
    orbit.zoomToCursor = true;
    orbit.target.set(0, 5, 0);
    const initialTarget = new THREE.Vector3(0, 5, 0);
    let move: { camera: THREE.Vector3; target: THREE.Vector3 } | null = null;
    let viewTop = false;
    let baseline = new THREE.Vector3();
    const aspectAdjusted = () => Math.max(1, 1.32 / Math.max(camera.aspect, .42));
    const defaultPosition = () => new THREE.Vector3(146, 143, 159).multiplyScalar(scale * aspectAdjusted());
    const stopMove = () => { move = null; clearHover(); };
    orbit.addEventListener('start', stopMove);

    scene.add(new THREE.HemisphereLight('#ffffff', '#b8c4d8', 2.1));
    const light = new THREE.DirectionalLight('#ffffff', 2.3);
    light.position.set(-35, 90, 35);
    scene.add(light);

    const grid = new THREE.GridHelper(reach * 5.5, 94, 0xdcdcd8, 0xe7e7e4);
    grid.position.y = -.57;
    grid.material.transparent = true;
    grid.material.opacity = .38;
    scene.add(grid);

    const box = new THREE.BoxGeometry();
    const blocks = layout.districts.flatMap((district, di) => district.blocks.map(bounds => ({ bounds, color: district.color, di })));
    const floors = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 'white', roughness: .93 }), blocks.length);
    const borders: number[] = [];
    const foundation = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: '#ececea', roughness: .9 }));
    foundation.position.y = -.2;
    foundation.scale.set(layout.w + 15, .38, layout.d + 15);
    scene.add(foundation);
    rectLines(borders, 0, 0, layout.w + 15, layout.d + 15, .005);
    scene.add(lines(borders, 0xa1a1aa, .6));
    const streets = makeStreets(layout.roads, layout.districts.flatMap(district => district.parks), box);
    scene.add(streets.group);

    const buildings = layout.districts.flatMap(district => district.buildings);
    const entries = new Map(buildings.map((building, index) => [building.file.path, { building, index }]));
    const bodies = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 'white', roughness: .63 }), buildings.length);
    const roofs = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 'white', roughness: .47 }), buildings.length);
    const units = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: '#a1a1aa', roughness: .6 }), buildings.length);
    const lots = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 'white', roughness: .95 }), buildings.length);
    const labels = new THREE.Group();
    const accents = new THREE.Group();
    const dependencyLayer = new THREE.Group();
    const cityWindows = buildings.map(windowLines);
    const districtEdges = new Map<string, number[]>();
    blocks.forEach(({ bounds: { x, z, w, d }, color }, index) => {
      floors.setMatrixAt(index, matrixAt(x + w / 2, .082, z + d / 2, w, .156, d));
      const edge = districtEdges.get(color) ?? [];
      rectLines(edge, x + w / 2, z + d / 2, w, d, .165);
      districtEdges.set(color, edge);
    });
    layout.districts.forEach(({ bounds: { x, z, w, d }, color, name, buildings: items }, index) => {
      if (layout.districts.length <= 30 || (index < 12 && items.length > 8)) {
        const tag = makeLabel(name, color);
        const height = Math.max(...items.map(building => building.h));
        tag.position.set(x + w * .52, height + 3.8, z + d * .52);
        labels.add(tag);
      }
    });
    for (const [color, vertices] of districtEdges) scene.add(lines(vertices, new THREE.Color(color).getHex(), .3));
    // g is the construction progress (0 = empty lot, 1 = finished building).
    function placeBuilding(index: number, g: number) {
      const { x, h: fullHeight, z, w, d, style } = buildings[index];
      const h = Math.max(fullHeight * g, .001);
      const lot = Math.min(1, g * 4);
      lots.setMatrixAt(index, matrixAt(x, .215, z, w * 1.19 * lot, .17, d * 1.19 * lot));
      bodies.setMatrixAt(index, matrixAt(x, .3 + h / 2, z, w, h, d));
      const kind = style % 5;
      const raised = kind < 2 && fullHeight >= 9;
      const roof = (raised ? Math.min(2.5, fullHeight * .12) : .19) * g;
      const roofWidth = kind === 0 && raised ? .71 : raised ? .58 : .92;
      roofs.setMatrixAt(index, matrixAt(x, .3 + h + roof / 2, z, w * roofWidth, Math.max(roof, .001), d * roofWidth));
      const spire = kind === 0 && fullHeight > 14;
      const antenna = (spire ? Math.min(3.8, fullHeight * .13) : Math.min(.5, fullHeight * .08)) * g;
      units.setMatrixAt(index, matrixAt(
        x + (spire ? 0 : w * .18), .3 + h + roof + antenna / 2, z - d * .12,
        spire ? .22 : w * .26, Math.max(antenna, .001), spire ? .22 : d * .27
      ));
    }
    const districtIndex = layout.districts.flatMap((district, di) => district.buildings.map(() => di));
    let schemeColors: string[] | null = null;
    const colorFor = (index: number) => schemeColors ? schemeColors[districtIndex[index] % schemeColors.length] : buildings[index].color;
    function paintGround() {
      blocks.forEach(({ di, color }, index) => {
        floors.setColorAt(index, new THREE.Color(schemeColors ? schemeColors[di % schemeColors.length] : color).lerp(black, .86));
      });
      buildings.forEach((_, index) => lots.setColorAt(index, new THREE.Color(colorFor(index)).lerp(black, .7)));
      floors.instanceColor!.needsUpdate = true;
      lots.instanceColor!.needsUpdate = true;
    }
    buildings.forEach((_, index) => placeBuilding(index, 1));
    paintGround();
    scene.add(floors, lots, bodies, roofs, units, labels, accents, dependencyLayer);

    const cursor = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: '#18181b', transparent: true, opacity: .9 })
    );
    cursor.visible = false;
    scene.add(cursor);
    let selected: string | null = null;
    let hovered: string | null = null;

    function updateCursor() {
      const item = entries.get(hovered ?? selected ?? '')?.building;
      cursor.visible = !!item;
      if (!item) return;
      cursor.position.set(item.x, item.h / 2 + .37, item.z);
      cursor.scale.set(item.w + .18, item.h + .23, item.d + .18);
    }

    function clearLayer(layer: THREE.Group) {
      for (const child of layer.children) disposeTree(child);
      layer.clear();
    }

    let lastLayers: SceneLayers | null = null;
    function setLayers(next: SceneLayers) {
      lastLayers = next;
      const { counts, matches, commitPaths } = next;
      clearLayer(accents);
      const windows = new Map<string, number[]>();
      const outlines = new Map<string, number[]>();
      buildings.forEach((building, index) => {
        const path = building.file.path;
        const score = Object.hasOwn(counts, path) ? counts[path] : 0;
        const commitHit = commitPaths?.has(path) ?? false;
        const dimmed = !commitHit && ((matches !== null && !matches.has(path)) || commitPaths !== null);
        const highlight = commitHit || (!dimmed && score >= 3);
        const tint = new THREE.Color(colorFor(index));
        let hue = tint;
        if (dimmed) hue = dimColor;
        if (highlight) hue = commitHit ? commitColor : hot.clone().lerp(tint, score >= 6 ? .06 : .22);
        bodies.setColorAt(index, hue.clone().lerp(dimmed ? black : dark, highlight ? .12 : .52));
        roofs.setColorAt(index, hue.clone().lerp(dimmed ? black : dark, highlight ? 0 : .18));
        const color = hue.getHexString();
        const key = (highlight ? 'hot' : dimmed ? 'dim' : 'cool') + color;
        if (!windows.has(key)) windows.set(key, []);
        if (!outlines.has(key)) outlines.set(key, []);
        const target = windows.get(key)!;
        if (!dimmed) for (const vertex of cityWindows[index]) target.push(vertex);
        const edge = outlines.get(key)!;
        rectLines(edge, building.x, building.z, building.w * .92, building.d * .92, building.h + .42);
        if (highlight) rectLines(edge, building.x, building.z, building.w + .24, building.d + .24, .325);
      });
      bodies.instanceColor!.needsUpdate = true;
      roofs.instanceColor!.needsUpdate = true;
      layerColors = (bodies.instanceColor!.array as Float32Array).slice();
      grown.forEach((value, index) => { if (value > 0 && value < 1) bodies.setColorAt(index, rising); });
      for (const [key, vertices] of windows) {
        const color = Number.parseInt(key.slice(-6), 16);
        accents.add(lines(vertices, color, key.startsWith('hot') ? .89 : .48));
        const outlineOpacity = key.startsWith('hot') ? .95 : key.startsWith('dim') ? .35 : .64;
        accents.add(lines(outlines.get(key)!, color, outlineOpacity));
      }
    }

    function drawImports(path: string | null, paths: readonly string[]) {
      clearLayer(dependencyLayer);
      const origin = entries.get(path ?? '')?.building;
      if (!origin) return;
      const segments: number[] = [];
      const markers: number[] = [];
      for (const destination of paths) {
        const item = entries.get(destination)?.building;
        if (!item || item === origin) continue;
        const from = new THREE.Vector3(origin.x, origin.h + .75, origin.z);
        const to = new THREE.Vector3(item.x, item.h + .75, item.z);
        const altitude = Math.max(from.y, to.y) + Math.min(24, Math.max(6, from.distanceTo(to) * .32));
        const midpoint = new THREE.Vector3((from.x + to.x) / 2, altitude, (from.z + to.z) / 2);
        const points = new THREE.QuadraticBezierCurve3(from, midpoint, to).getPoints(24);
        for (let index = 1; index < points.length; index++) {
          segments.push(...points[index - 1].toArray(), ...points[index].toArray());
        }
        rectLines(markers, item.x, item.z, item.w + .28, item.d + .28, item.h + .56);
      }
      if (segments.length) dependencyLayer.add(lines(segments, 0xf43f5e, .95), lines(markers, 0xf43f5e, .95));
    }

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const hitTargets = [bodies, roofs, units];
    let down: { x: number; y: number } | null = null;
    function pick(event: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.set((event.clientX - rect.left) / rect.width * 2 - 1, (event.clientY - rect.top) / rect.height * -2 + 1);
      raycaster.setFromCamera(mouse, camera);
      const index = raycaster.intersectObjects(hitTargets, false)[0]?.instanceId;
      return index === undefined ? null : buildings[index].file.path;
    }
    const canvas = renderer.domElement;
    function onDown(event: PointerEvent) {
      down = event.button === 0 && event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
    }
    function onUp(event: PointerEvent) {
      if (!down || !event.isPrimary) return;
      if (Math.hypot(event.clientX - down.x, event.clientY - down.y) < 5) {
        const result = pick(event);
        if (result) select.current(result);
      }
      down = null;
    }
    function onMove(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      const hit = pick(event);
      const box = canvas.getBoundingClientRect();
      const width = Math.min(340, box.width - 16);
      const x = Math.max(8, Math.min(event.clientX - box.left + 16, box.width - width - 8));
      const y = Math.max(8, Math.min(event.clientY - box.top + 16, box.height - (peek ? 330 : 122)));
      container?.style.setProperty('--tip-x', x + 'px');
      container?.style.setProperty('--tip-y', y + 'px');
      if (hovered !== hit) {
        hovered = hit;
        setHoveredFile(entries.get(hit ?? '')?.building.file ?? null);
      }
      canvas.style.cursor = hovered ? 'pointer' : 'grab';
      updateCursor();
    }
    function clearHover() {
      if (!hovered) return;
      hovered = null;
      setHoveredFile(null);
      canvas.style.cursor = 'grab';
      updateCursor();
    }
    function onLeave() {
      down = null;
      clearHover();
    }
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointercancel', onLeave);

    // ---- Step-by-step construction -------------------------------------------------
    const RISE = 1.1, HOLD = 1.6;
    interface ActiveBuild {
      stages: BuildPlan['stages']; starts: number[]; at: Float32Array; floorAt: number[];
      end: number; t: number; paused: boolean; speed: number; stage: number; done: boolean;
    }
    let active: ActiveBuild | null = null;
    let speedSetting = 1;
    let layerColors: Float32Array | null = null;
    const rising = new THREE.Color('#f43f5e');
    const restColor = new THREE.Color();
    const grown = new Float32Array(buildings.length).fill(1);
    const floorPose = blocks.map(({ bounds: { x, z, w, d } }) => matrixAt(x + w / 2, .082, z + d / 2, w, .156, d).clone());
    const noHeight = new THREE.Matrix4().makeScale(0, 0, 0);
    let noteIndex = -1;
    const noteSpot = new THREE.Vector3();
    const softSpot = new THREE.Vector3();
    const softNotes: { index: number; born: number; element: HTMLDivElement }[] = [];
    const SOFT_LIFE = 2.6; // seconds of build time, so notes keep pace with the animation speed
    function spawnSoft(index: number) {
      if (!container || index === noteIndex || softNotes.length >= 3) return;
      // Only add a note where it will not cover another one (or the stage note).
      const taken = softNotes.map(note => note.index);
      if (noteIndex >= 0) taken.push(noteIndex);
      const screen = (target: number) => {
        const item = buildings[target];
        softSpot.set(item.x, item.h + .5, item.z).project(camera);
        return { x: (softSpot.x * .5 + .5) * container.clientWidth, y: (-softSpot.y * .5 + .5) * container.clientHeight };
      };
      const spot = screen(index);
      if (taken.some(other => {
        const position = screen(other);
        const wide = other === noteIndex ? 240 : 185;
        const tall = other === noteIndex ? 190 : 70;
        return Math.abs(position.x - spot.x) < wide && Math.abs(position.y - spot.y) < tall;
      })) return;
      const text = describer.current?.(buildings[index].file.path);
      if (!text) return;
      const element = document.createElement('div');
      element.className = 'soft-note';
      element.setAttribute('aria-hidden', 'true');
      const title = document.createElement('strong');
      title.textContent = text.title;
      const body = document.createElement('span');
      body.textContent = text.body;
      element.append(title, body);
      container.append(element);
      softNotes.push({ index, born: active?.t ?? 0, element });
    }
    function placeSoftNotes() {
      if (!container || !softNotes.length) return;
      const now = active?.t ?? Infinity;
      const width = container.clientWidth, height = container.clientHeight;
      for (let position = softNotes.length - 1; position >= 0; position--) {
        const note = softNotes[position];
        const age = now - note.born;
        if (age > SOFT_LIFE) {
          note.element.remove();
          softNotes.splice(position, 1);
          continue;
        }
        const item = buildings[note.index];
        softSpot.set(item.x, item.h * grown[note.index] + .5, item.z).project(camera);
        const x = (softSpot.x * .5 + .5) * width, y = (-softSpot.y * .5 + .5) * height;
        const fade = Math.min(1, age / .2, (SOFT_LIFE - age) / .5);
        note.element.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%, calc(-100% - 8px))';
        note.element.style.opacity = softSpot.z < 1 && x > -60 && x < width + 60 && y > 0 ? fade.toFixed(2) : '0';
      }
    }
    function clearSoftNotes() {
      for (const note of softNotes) note.element.remove();
      softNotes.length = 0;
    }
    const ease = (value: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, value)), 3);

    function applyBuild(time: number) {
      if (!active) return;
      let dirty = false;
      let paint = false;
      for (let index = 0; index < buildings.length; index++) {
        const next = ease((time - active.at[index]) / RISE);
        if (next !== grown[index]) {
          const wasRising = grown[index] > 0 && grown[index] < 1;
          if (grown[index] === 0 && next > 0 && next < 1 && !active.done) spawnSoft(index);
          grown[index] = next;
          placeBuilding(index, next);
          const isRising = next > 0 && next < 1;
          if (isRising !== wasRising || isRising) {
            if (isRising) bodies.setColorAt(index, rising);
            else if (layerColors) bodies.setColorAt(index, restColor.fromArray(layerColors, index * 3));
            paint = true;
          }
          dirty = true;
        }
      }
      if (dirty) for (const mesh of [bodies, roofs, units, lots]) mesh.instanceMatrix.needsUpdate = true;
      if (paint && bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
      blocks.forEach((_, index) => floors.setMatrixAt(index, time >= active!.floorAt[index] ? floorPose[index] : noHeight));
      floors.instanceMatrix.needsUpdate = true;
    }

    function frameStage(index: number) {
      if (!active) return;
      const items = active.stages[index].paths.map(path => entries.get(path)?.building).filter((item): item is Building => !!item);
      if (!items.length) return;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, top = 0;
      for (const item of items) {
        minX = Math.min(minX, item.x); maxX = Math.max(maxX, item.x);
        minZ = Math.min(minZ, item.z); maxZ = Math.max(maxZ, item.z);
        top = Math.max(top, item.h);
      }
      const target = new THREE.Vector3((minX + maxX) / 2, Math.min(top, 24) * .3, (minZ + maxZ) / 2);
      const extent = Math.max(maxX - minX, (maxZ - minZ) * 1.25, 16);
      const distance = THREE.MathUtils.clamp(extent * 1.28 + 26, orbit.minDistance, orbit.maxDistance);
      const direction = new THREE.Vector3(146, 143, 159).normalize();
      move = { target, camera: target.clone().addScaledVector(direction, distance) };
    }

    function enterStage(index: number) {
      if (!active) return;
      active.stage = index;
      noteIndex = entries.get(active.stages[index].lead)?.index ?? -1;
      frameStage(index);
      notify.current?.({ type: 'stage', index });
    }

    function finishBuild() {
      if (!active || active.done) return;
      active.done = true;
      active.t = active.end;
      for (let index = 0; index < buildings.length; index++) active.at[index] = -1000;
      active.floorAt.fill(-1000);
      applyBuild(active.end);
      accents.visible = true;
      labels.visible = true;
      noteIndex = -1;
      clearSoftNotes();
      move = { camera: defaultPosition(), target: initialTarget.clone() };
      notify.current?.({ type: 'done' });
    }

    function startBuild(plan: BuildPlan) {
      const at = new Float32Array(buildings.length).fill(-1000);
      const starts: number[] = [];
      let clock = .5;
      for (const stage of plan.stages) {
        starts.push(clock);
        const valid = stage.paths.filter(path => entries.has(path));
        const gap = valid.length > 1 ? Math.min(.16, 1.7 / valid.length) : 0;
        valid.forEach((path, order) => { at[entries.get(path)!.index] = clock + .45 + order * gap; });
        clock += .45 + valid.length * gap + RISE + HOLD;
      }
      const floorAt = layout.districts.map(district => {
        const times = district.buildings.map(item => at[entries.get(item.file.path)!.index]).filter(time => time > -999);
        return (times.length ? Math.min(...times) : 0) - .35;
      });
      active = {
        stages: plan.stages, starts, at, end: clock, t: 0, paused: false, speed: speedSetting, stage: -1, done: false,
        floorAt: blocks.map(block => floorAt[block.di])
      };
      accents.visible = false;
      labels.visible = false;
      cursor.visible = false;
      clearSoftNotes();
      applyBuild(0);
      if (plan.stages.length) enterStage(0);
      else finishBuild();
    }

    function stepBuild(delta: number) {
      if (!active || active.done || active.paused) return;
      active.t += Math.min(delta, .1) * active.speed;
      applyBuild(active.t);
      let index = 0;
      while (index + 1 < active.starts.length && active.t >= active.starts[index + 1]) index++;
      if (index !== active.stage) enterStage(index);
      if (active.t >= active.end) finishBuild();
    }

    function placeNote(now: boolean) {
      if (!container || noteIndex < 0) {
        if (now) container?.style.setProperty('--note-v', '0');
        return;
      }
      const item = buildings[noteIndex];
      noteSpot.set(item.x, item.h * grown[noteIndex] + .9, item.z).project(camera);
      const width = container.clientWidth, height = container.clientHeight;
      const x = THREE.MathUtils.clamp((noteSpot.x * .5 + .5) * width, 24, width - 24);
      const y = THREE.MathUtils.clamp((-noteSpot.y * .5 + .5) * height, Math.min(height * .5, 230), height - 24);
      container.style.setProperty('--note-x', x.toFixed(1) + 'px');
      container.style.setProperty('--note-y', y.toFixed(1) + 'px');
      container.style.setProperty('--note-v', noteSpot.z < 1 ? '1' : '0');
    }


    // A glowing code screen on the side of the building the camera is looking at.
    const facadeLayer = new THREE.Group();
    scene.add(facadeLayer);
    let facadeState: { index: number; mesh: THREE.Mesh; width: number; height: number } | null = null;
    function drawCode(path: string, text: string, width: number, height: number) {
      const pixelWidth = 768;
      const pixelHeight = Math.round(Math.min(1536, Math.max(384, pixelWidth * height / width)));
      const canvas = document.createElement('canvas');
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#18181b';
      context.fillRect(0, 0, pixelWidth, pixelHeight);
      context.fillStyle = '#f43f5e';
      context.fillRect(0, 0, pixelWidth, 6);
      context.font = '700 26px ui-monospace, Menlo, Consolas, monospace';
      context.fillStyle = '#fafaf9';
      context.textBaseline = 'top';
      context.fillText(path.length > 44 ? '…' + path.slice(-43) : path, 22, 22);
      context.font = '20px ui-monospace, Menlo, Consolas, monospace';
      const lines = text.replace(/\t/g, '  ').split('\n');
      const rows = Math.floor((pixelHeight - 80) / 26);
      for (let row = 0; row < Math.min(rows, lines.length); row++) {
        context.fillStyle = '#71717a';
        context.fillText(String(row + 1).padStart(3, ' '), 18, 70 + row * 26);
        context.fillStyle = /^\s*(?:\/\/|#|\*|\/\*)/.test(lines[row]) ? '#a1a1aa' : '#e4e4e7';
        context.fillText(lines[row].slice(0, 58), 72, 70 + row * 26);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return texture;
    }
    function clearFacade() {
      for (const child of facadeLayer.children) disposeTree(child);
      facadeLayer.clear();
      facadeState = null;
    }
    function orientFacade() {
      if (!facadeState) return;
      const item = buildings[facadeState.index];
      const dx = camera.position.x - item.x, dz = camera.position.z - item.z;
      const mesh = facadeState.mesh;
      const y = .3 + facadeState.height / 2;
      if (Math.abs(dx) > Math.abs(dz)) {
        mesh.position.set(item.x + Math.sign(dx) * (item.w / 2 + .06), y, item.z);
        mesh.rotation.set(0, Math.sign(dx) * Math.PI / 2, 0);
        mesh.scale.set(Math.max(item.d, 6) / facadeState.width, 1, 1);
      } else {
        mesh.position.set(item.x, y, item.z + Math.sign(dz) * (item.d / 2 + .06));
        mesh.rotation.set(0, dz < 0 ? Math.PI : 0, 0);
        mesh.scale.set(Math.max(item.w, 6) / facadeState.width, 1, 1);
      }
    }
    function setFacade(next: { path: string; text: string } | null) {
      clearFacade();
      const index = next ? entries.get(next.path)?.index : undefined;
      if (!next || index === undefined) return;
      const item = buildings[index];
      const width = Math.max(item.w, item.d, 6);
      const height = Math.max(item.h, width * 1.25);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({ map: drawCode(next.path, next.text, width, height), toneMapped: false, transparent: true, opacity: .97 }));
      facadeLayer.add(mesh);
      facadeState = { index, mesh, width, height };
      orientFacade();
    }

    // Zooming close to a building opens what is inside it.
    let frame = 0;
    let zoomPath: string | null = null;
    const center = new THREE.Vector2(0, 0);
    function checkZoom() {
      let path: string | null = null;
      if (!active || active.done) {
        raycaster.setFromCamera(center, camera);
        const hit = raycaster.intersectObjects(hitTargets, false)[0];
        if (hit?.instanceId !== undefined && hit.distance < Math.max(34, buildings[hit.instanceId].h * 1.6)) {
          path = buildings[hit.instanceId].file.path;
        }
      }
      if (path !== zoomPath) {
        zoomPath = path;
        zoomed.current?.(path);
      }
    }

    let recording: (() => void) | null = null;
    let animation = 0;
    let lastFrame = 0;
    let initialized = false;
    function resize() {
      if (!container) return;
      const width = container.clientWidth || 1, height = container.clientHeight || 1;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      const next = defaultPosition();
      if (!initialized || (!move && camera.position.distanceTo(baseline) < 2 && orbit.target.distanceTo(initialTarget) < 1)) {
        camera.position.copy(next);
        initialized = true;
      }
      baseline = next;
    }
    const observer = new ResizeObserver(resize);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    observer.observe(container);
    resize();
    orbit.update();
    function render(now: number) {
      const delta = lastFrame ? (now - lastFrame) / 1000 : 0;
      lastFrame = now;
      stepBuild(delta);
      placeNote(false);
      placeSoftNotes();
      if (++frame % 10 === 0) { checkZoom(); orientFacade(); }
      if (move) {
        orbit.target.lerp(move.target, .135);
        camera.position.lerp(move.camera, .135);
        if (camera.position.distanceTo(move.camera) < .06) {
          camera.position.copy(move.camera);
          orbit.target.copy(move.target);
          move = null;
        }
      }
      if (!reduceMotion.matches) streets.traffic(now / 1000);
      orbit.update();
      renderer.render(scene, camera);
      recording?.();
      animation = requestAnimationFrame(render);
    }
    animation = requestAnimationFrame(render);

    runtime.current = {
      setLayers,
      drawImports,
      restoreView(view) {
        move = null;
        orbit.target.fromArray(view.target);
        camera.position.fromArray(view.position);
        const offset = camera.position.clone().sub(orbit.target);
        viewTop = Math.hypot(offset.x, offset.z) < Math.abs(offset.y) * .05;
        orbit.update();
      },
      setSelection(path) {
        selected = path;
        updateCursor();
      },
      setFacade,
      setScheme(next) {
        schemeColors = next?.districts ?? null;
        rising.set(next?.rising ?? '#f43f5e');
        paintGround();
        if (lastLayers) setLayers(lastLayers);
      },
      setNote(path) {
        noteIndex = path ? entries.get(path)?.index ?? -1 : -1;
        placeNote(true);
      },
      focus(path) {
        const item = entries.get(path)?.building;
        if (!item) return;
        const direction = camera.position.clone().sub(orbit.target).normalize();
        const target = new THREE.Vector3(item.x, item.h * .52, item.z);
        move = { target, camera: target.clone().addScaledVector(direction, Math.max(23, item.h * 2.1)) };
      },
      controls: {
        record(labels) {
          const type = videoType();
          if (!type || recording) return null;
          const ratio = Math.min(1, 1280 / canvas.width);
          const output = document.createElement('canvas');
          output.width = Math.round(canvas.width * ratio / 2) * 2;
          output.height = Math.round(canvas.height * ratio / 2) * 2;
          const context = output.getContext('2d');
          if (!context || typeof output.captureStream !== 'function') return null;
          const recorder = new MediaRecorder(output.captureStream(30), { mimeType: type, videoBitsPerSecond: 6_000_000 });
          const chunks: Blob[] = [];
          recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
          recording = () => {
            const note = noteData.current ?? null;
            const anchor = note && noteIndex >= 0 && noteSpot.z < 1 ? { x: noteSpot.x * .5 + .5, y: -noteSpot.y * .5 + .5 } : null;
            drawFrame(context, canvas, note, anchor, labels);
          };
          recorder.start(500);
          return () => new Promise<Blob>(resolve => {
            recording = null;
            if (recorder.state === 'inactive') { resolve(new Blob(chunks, { type })); return; }
            recorder.onstop = () => resolve(new Blob(chunks, { type }));
            recorder.stop();
          });
        },
        buildStart: startBuild,
        buildPause(paused) { if (active) active.paused = paused; },
        buildSeek(stage) {
          if (!active || !active.stages[stage]) return;
          if (active.done) {
            active.done = false;
            accents.visible = false;
            labels.visible = false;
            startBuild({ stages: active.stages });
          }
          active.t = active.starts[stage];
          applyBuild(active.t);
          enterStage(stage);
        },
        buildSpeed(speed) { speedSetting = speed; if (active) active.speed = speed; },
        buildFinish: finishBuild,
        capture(width, height) {
          const ratio = renderer.getPixelRatio();
          const size = renderer.getSize(new THREE.Vector2());
          const savedPosition = camera.position.clone(), savedTarget = orbit.target.clone(), savedAspect = camera.aspect;
          const cursorWasVisible = cursor.visible;
          cursor.visible = false;
          renderer.setPixelRatio(1);
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          camera.position.copy(defaultPosition());
          camera.lookAt(initialTarget);
          renderer.render(scene, camera);
          const output = document.createElement('canvas');
          output.width = width;
          output.height = height;
          output.getContext('2d')?.drawImage(canvas, 0, 0);
          cursor.visible = cursorWasVisible;
          renderer.setPixelRatio(ratio);
          renderer.setSize(size.x, size.y, false);
          camera.aspect = savedAspect;
          camera.updateProjectionMatrix();
          camera.position.copy(savedPosition);
          orbit.target.copy(savedTarget);
          orbit.update();
          return output;
        },
        zoom(factor) {
          clearHover();
          move = null;
          const direction = camera.position.clone().sub(orbit.target);
          direction.setLength(THREE.MathUtils.clamp(direction.length() * factor, orbit.minDistance, orbit.maxDistance));
          camera.position.copy(orbit.target).add(direction);
        },
        reset() {
          clearHover();
          viewTop = false;
          move = { camera: defaultPosition(), target: initialTarget.clone() };
        },
        top() {
          clearHover();
          viewTop = !viewTop;
          const cameraTarget = viewTop
            ? new THREE.Vector3(0, reach * 1.34 * aspectAdjusted(), .02)
            : defaultPosition();
          move = { camera: cameraTarget, target: initialTarget.clone() };
        },
        view() {
          return { position: camera.position.toArray(), target: orbit.target.toArray() };
        },
        snapshot(name) {
          renderer.render(scene, camera);
          const output = document.createElement('canvas');
          output.width = canvas.width;
          output.height = canvas.height;
          const ctx = output.getContext('2d');
          if (!ctx) return Promise.reject(new Error('Snapshot could not be created.'));
          ctx.drawImage(canvas, 0, 0);
          const padding = Math.max(18, output.width * .035);
          const textSize = Math.max(18, output.width * .021);
          ctx.fillStyle = '#18181b';
          ctx.font = '600 ' + textSize + 'px system-ui';
          ctx.fillText(name, padding, padding + textSize, output.width - padding * 2);
          ctx.font = '600 ' + Math.max(12, textSize * .56) + 'px monospace';
          ctx.fillStyle = '#18181b';
          ctx.fillText('CODESTEAD', padding, padding + textSize * 2.06);
          return new Promise((resolve, reject) => output.toBlob(
            blob => blob ? resolve(blob) : reject(new Error('Snapshot could not be created.')), 'image/png'
          ));
        }
      }
    };

    return () => {
      runtime.current = null;
      clearSoftNotes();
      cancelAnimationFrame(animation);
      observer.disconnect();
      orbit.dispose();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointercancel', onLeave);
      disposeTree(scene);
      renderer.dispose();
      canvas.remove();
    };
  }, [files]);

  useEffect(() => { runtime.current?.setLayers(layers); }, [files, layers]);
  useEffect(() => { runtime.current?.setSelection(active); }, [files, active]);
  useEffect(() => { runtime.current?.drawImports(active, imports); }, [files, active, imports]);
  useEffect(() => { if (cameraView) runtime.current?.restoreView(cameraView); }, [files, cameraView]);
  useEffect(() => { if (focus) runtime.current?.focus(focus.path); }, [files, focus]);
  useEffect(() => { runtime.current?.setNote(note?.path ?? null); }, [files, note?.path]);
  useEffect(() => { runtime.current?.setScheme(scheme ?? null); }, [files, scheme]);
  useEffect(() => { runtime.current?.setFacade(facade ?? null); }, [files, facade]);
  useEffect(() => { onHover?.(hoveredFile?.path ?? null); }, [hoveredFile, onHover]);
  useEffect(() => { if (plan) runtime.current?.controls.buildStart(plan); }, [files, plan]);

  return <div className="canvas-host" ref={host}>
    {error && <div className="render-error" role="alert">{error}</div>}
    {note && <aside className="sticky-note" style={{ '--note-color': note.color } as React.CSSProperties} aria-live="polite">
      <span className="sticky-pin" aria-hidden="true" />
      <small>{note.step}</small>
      <strong>{note.title}</strong>
      <p>{note.body}</p>
      <p className="note-file"><code>{note.path.split('/').at(-1)}</code> {note.detail}</p>
    </aside>}
    {hoveredFile && <div className="building-tooltip" aria-hidden="true" data-testid="building-hover">
      <strong>{hoveredFile.path.split('/').at(-1)}</strong>
      <span>{districtOf(hoveredFile.path)}</span>
      <div><span>{fileSize(hoveredFile.size)}</span>
        {activity && <span>{activity.partial ? '≥' : ''}{recentChanges} recent {recentChanges === 1 ? 'change' : 'changes'}</span>}
      </div>
      {peek && (() => {
        const code = peek(hoveredFile.path);
        return code === undefined ? null : <pre className="tooltip-code">{code.split('\n').slice(0, 14).map(line => line.slice(0, 60)).join('\n') || ' '}</pre>;
      })()}
    </div>}
  </div>;
});
