import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { Box, Boxes, Image as ImageIcon, LoaderCircle, Pause, Play, Search, X } from 'lucide-react';
import type { CityData } from './model';

// Builds a preview for repositories that have no web page to run, straight from their files:
// 3D models are rendered in the browser and images are shown as a gallery.

const blank = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const formatRank = ['glb', 'gltf', 'obj', 'fbx', 'dae', 'stl', 'ply'];
const imageExtensions = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tga', 'avif'];

function rawUrl(city: CityData, path: string) {
  return '/api/repo?' + new URLSearchParams({ repo: city.fullName, rev: city.sha, raw: path });
}

function normalize(path: string) {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(part);
  }
  return parts.join('/');
}

const extension = (path: string) => path.split('.').at(-1)!.toLowerCase();
const stem = (path: string) => (path.split('/').at(-1) ?? path).replace(/\.[^.]+$/, '');
const folder = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

/** One entry per model: the best format available for each folder + name. */
export function modelEntries(paths: string[]) {
  const best = new Map<string, string>();
  for (const path of paths) {
    const key = (folder(path) + '/' + stem(path)).toLowerCase();
    const current = best.get(key);
    if (!current || formatRank.indexOf(extension(path)) < formatRank.indexOf(extension(current))) best.set(key, path);
  }
  return [...best.values()].sort((a, b) => a.localeCompare(b));
}

function assetResolver(city: CityData) {
  const files = [...(city.preview?.assets?.images ?? []), ...(city.preview?.assets?.models ?? []), ...city.files.map(file => file.path)];
  const exact = new Map(files.map(path => [path.toLowerCase(), path]));
  const byName = new Map<string, string[]>();
  const byStem = new Map<string, string[]>();
  for (const path of files) {
    const name = (path.split('/').at(-1) ?? path).toLowerCase();
    byName.set(name, [...(byName.get(name) ?? []), path]);
    if (imageExtensions.includes(extension(path))) byStem.set(stem(path).toLowerCase(), [...(byStem.get(stem(path).toLowerCase()) ?? []), path]);
  }
  const closest = (candidates: string[], near: string) => candidates.reduce((best, path) => {
    const shared = (value: string) => { let count = 0; const a = value.split('/'), b = near.split('/'); while (count < a.length && a[count] === b[count]) count++; return count; };
    return shared(path) > shared(best) ? path : best;
  }, candidates[0]);
  return (requested: string) => {
    const wanted = normalize(decodeURIComponent(requested).replace(/^[a-z]:/i, ''));
    const direct = exact.get(wanted.toLowerCase());
    if (direct) return direct;
    const name = (wanted.split('/').at(-1) ?? wanted).toLowerCase();
    const sameName = byName.get(name);
    if (sameName) return closest(sameName, wanted);
    // Exported models often point at a .tga or .psd while the repo ships a .png or .jpg.
    const sameStem = byStem.get(stem(name));
    return sameStem ? closest(sameStem, wanted) : null;
  };
}

async function loadModel(city: CityData, path: string, resolve: (path: string) => string | null): Promise<THREE.Object3D> {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => {
    if (!url.startsWith('repo:')) return url;
    const found = resolve(url.slice(5));
    return found ? rawUrl(city, found) : blank;
  });
  const kind = extension(path);
  if (kind === 'obj') {
    const text = await (await fetch(rawUrl(city, path))).text();
    const loader = new OBJLoader(manager);
    const library = /^mtllib\s+(.+?)\s*$/m.exec(text)?.[1];
    const mtl = resolve((folder(path) ? folder(path) + '/' : '') + (library ?? stem(path) + '.mtl'));
    if (mtl) {
      try {
        const materials = await new MTLLoader(manager).setResourcePath('repo:' + (folder(mtl) ? folder(mtl) + '/' : '')).loadAsync('repo:' + mtl);
        materials.preload();
        loader.setMaterials(materials);
      } catch { /* The model still renders with a plain material. */ }
    }
    return loader.parse(text);
  }
  if (kind === 'fbx') return new FBXLoader(manager).loadAsync('repo:' + path);
  if (kind === 'glb' || kind === 'gltf') return (await new GLTFLoader(manager).loadAsync('repo:' + path)).scene;
  if (kind === 'dae') return (await new ColladaLoader(manager).loadAsync('repo:' + path))!.scene;
  const geometry = kind === 'stl' ? await new STLLoader(manager).loadAsync('repo:' + path) : await new PLYLoader(manager).loadAsync('repo:' + path);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#a1a1aa', roughness: .7 }));
}

/** Centre the model on the ground and scale it to roughly `size` units across. */
function fit(object: THREE.Object3D, size: number) {
  const box = new THREE.Box3().setFromObject(object);
  const extent = box.getSize(new THREE.Vector3());
  const largest = Math.max(extent.x, extent.y, extent.z) || 1;
  const scale = size / largest;
  object.scale.multiplyScalar(scale);
  box.setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  object.position.x -= center.x;
  object.position.z -= center.z;
  object.position.y -= box.min.y;
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if ('side' in material) material.side = THREE.DoubleSide;
    }
  });
  return object;
}

function ModelStage({ city, paths, layout }: { city: CityData; paths: string[]; layout: 'single' | 'all' }) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState({ loaded: 0, failed: 0 });
  const [spin, setSpin] = useState(true);
  const spinRef = useRef(spin);
  spinRef.current = spin;
  const resolve = useMemo(() => assetResolver(city), [city]);

  useEffect(() => {
    const container = host.current;
    if (!container || !paths.length) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    } catch {
      setStatus({ loaded: 0, failed: paths.length });
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    renderer.setClearColor('#f5f5f4');
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#c4c4bc', 2.2));
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(30, 50, 20);
    scene.add(sun);
    const columns = Math.ceil(Math.sqrt(paths.length));
    const spacing = 14;
    const span = layout === 'all' ? columns * spacing : 12;
    const grid = new THREE.GridHelper(span * 2.2, layout === 'all' ? columns * 4 : 24, 0xd4d4d8, 0xe7e5e4);
    scene.add(grid);
    const camera = new THREE.PerspectiveCamera(40, 1, .1, 4000);
    camera.position.set(span * .9, span * .7, span * 1.05);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.target.set(0, layout === 'all' ? 2 : 4, 0);
    orbit.autoRotateSpeed = 1.2;
    const holder = new THREE.Group();
    scene.add(holder);
    let cancelled = false;
    setStatus({ loaded: 0, failed: 0 });
    void (async () => {
      for (const [index, path] of paths.entries()) {
        if (cancelled) return;
        try {
          const object = fit(await loadModel(city, path, resolve), 10);
          if (cancelled) return;
          if (layout === 'all') {
            object.position.x += (index % columns - (columns - 1) / 2) * spacing;
            object.position.z += (Math.floor(index / columns) - (Math.ceil(paths.length / columns) - 1) / 2) * spacing;
          }
          holder.add(object);
          setStatus(previous => ({ ...previous, loaded: previous.loaded + 1 }));
        } catch {
          if (!cancelled) setStatus(previous => ({ ...previous, failed: previous.failed + 1 }));
        }
      }
    })();
    const resize = () => {
      const width = container.clientWidth || 1, height = container.clientHeight || 1;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    let frame = 0;
    const render = () => {
      orbit.autoRotate = spinRef.current;
      orbit.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      orbit.dispose();
      scene.traverse(child => {
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) {
          for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
          material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [city, paths, layout, resolve]);

  const done = status.loaded + status.failed >= paths.length;
  return <div className="model-stage" ref={host}>
    <div className="model-stage-status" role="status">
      {!done && <><LoaderCircle className="spin" size={14} /> Building {status.loaded + status.failed + 1} of {paths.length}…</>}
      {done && status.failed > 0 && <>{status.loaded} loaded · {status.failed} could not be read</>}
      {done && !status.failed && <>{status.loaded} {status.loaded === 1 ? 'model' : 'models'} · drag to rotate, scroll to zoom</>}
    </div>
    <button type="button" className="icon-button model-spin" onClick={() => setSpin(!spin)} aria-label={spin ? 'Stop rotating' : 'Rotate'}>
      {spin ? <Pause size={16} /> : <Play size={16} />}
    </button>
  </div>;
}

export function GeneratedPreview({ city }: { city: CityData }) {
  const models = useMemo(() => modelEntries(city.preview?.assets?.models ?? []), [city]);
  const images = city.preview?.assets?.images ?? [];
  const [tab, setTab] = useState<'models' | 'images'>(models.length ? 'models' : 'images');
  const [selected, setSelected] = useState<string | 'all'>(models.length > 1 ? 'all' : models[0] ?? 'all');
  const [query, setQuery] = useState('');
  const [zoomed, setZoomed] = useState<string | null>(null);
  const stagePaths = useMemo(() => selected === 'all' ? models.slice(0, 25) : [selected], [selected, models]);
  const needle = query.trim().toLowerCase();
  const shownModels = models.filter(path => path.toLowerCase().includes(needle));
  const shownImages = images.filter(path => path.toLowerCase().includes(needle)).slice(0, 160);

  return <div className="generated-preview">
    <div className="generated-head">
      <div>
        <span className="eyebrow">Generated preview</span>
        <p>This repository has no web page to run, so Codestead built this preview by reading its files.</p>
      </div>
      <div className="generated-tabs" role="group" aria-label="Generated preview content">
        {models.length > 0 && <button type="button" aria-pressed={tab === 'models'} onClick={() => setTab('models')}><Boxes size={15} /> 3D models · {models.length}</button>}
        {images.length > 0 && <button type="button" aria-pressed={tab === 'images'} onClick={() => setTab('images')}><ImageIcon size={15} /> Images · {images.length}</button>}
      </div>
    </div>
    <div className={'generated-body ' + tab}>
      <aside className="generated-list">
        <label className="code-search"><Search size={15} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a file" aria-label="Find a file" /></label>
        {tab === 'models' ? <div className="generated-items">
          {models.length > 1 && !needle && <button type="button" aria-pressed={selected === 'all'} onClick={() => setSelected('all')}><Boxes size={15} /><span>All models{models.length > 25 ? ' (first 25)' : ''}</span></button>}
          {shownModels.map(path => <button type="button" key={path} aria-pressed={selected === path} onClick={() => setSelected(path)} title={path}>
            <Box size={15} /><span><strong>{stem(path)}</strong><em>{folder(path) || '(root)'} · {extension(path).toUpperCase()}</em></span>
          </button>)}
          {!shownModels.length && <p className="code-note">No models match.</p>}
        </div> : <p className="code-note">{shownImages.length < images.filter(path => path.toLowerCase().includes(needle)).length ? 'Showing the first 160 images. Search to find others.' : shownImages.length + ' images'}</p>}
      </aside>
      {tab === 'models' ? <ModelStage key={selected} city={city} paths={stagePaths} layout={selected === 'all' ? 'all' : 'single'} />
        : <div className="image-grid">
          {shownImages.map(path => <button type="button" key={path} onClick={() => setZoomed(path)} title={path}>
            <img src={rawUrl(city, path)} alt={stem(path)} loading="lazy" decoding="async" />
            <span>{path.split('/').at(-1)}</span>
          </button>)}
          {!shownImages.length && <p className="code-note">No images match.</p>}
        </div>}
    </div>
    {zoomed && <div className="image-lightbox" role="dialog" aria-modal="true" aria-label={zoomed} onClick={() => setZoomed(null)}>
      <img src={rawUrl(city, zoomed)} alt={stem(zoomed)} />
      <span>{zoomed}</span>
      <button type="button" className="icon-button" aria-label="Close" onClick={() => setZoomed(null)}><X size={18} /></button>
    </div>}
  </div>;
}
