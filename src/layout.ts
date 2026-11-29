import { districtOf, type Activity, type CityData, type CityFile } from './model';

export const palette = ['#71717a', '#a8a29e', '#52525b', '#d6d3d1', '#78716c', '#a1a1aa', '#57534e'];

export interface Bounds { x: number; z: number; w: number; d: number }
export interface Road extends Bounds { axis: 'x' | 'z'; primary: boolean }
export interface Building {
  file: CityFile;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: string;
  style: number;
}
export interface District {
  name: string;
  bounds: Bounds;
  color: string;
  buildings: Building[];
  blocks: Bounds[];
  parks: Bounds[];
}

function partition<T extends { weight: number }>(
  items: T[], bounds: Bounds, assign: (item: T, bounds: Bounds) => void, roads: Road[]
) {
  if (items.length === 1) {
    assign(items[0], bounds);
    return;
  }
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let split = 1;
  let subtotal = items[0].weight;
  while (split < items.length - 1 && subtotal + items[split].weight / 2 < total / 2) {
    subtotal += items[split++].weight;
  }
  const ratio = subtotal / total;
  const alongX = bounds.w >= bounds.d;
  const width = Math.min(6, bounds.w * .12, bounds.d * .12);
  const first = alongX
    ? { ...bounds, w: (bounds.w - width) * ratio }
    : { ...bounds, d: (bounds.d - width) * ratio };
  const second = alongX
    ? { ...bounds, x: bounds.x + first.w + width, w: bounds.w - first.w - width }
    : { ...bounds, z: bounds.z + first.d + width, d: bounds.d - first.d - width };
  roads.push(alongX
    ? { x: bounds.x + first.w, z: bounds.z, w: width, d: bounds.d, axis: 'z', primary: width >= 3.6 }
    : { x: bounds.x, z: bounds.z + first.d, w: bounds.w, d: width, axis: 'x', primary: width >= 3.6 });
  partition(items.slice(0, split), first, assign, roads);
  partition(items.slice(split), second, assign, roads);
}

function blocksFor(bounds: Bounds, count: number, roads: Road[]) {
  const cols = Math.min(4, Math.max(1, Math.min(Math.round(bounds.w / 29), Math.ceil(Math.sqrt(count / 5)))));
  const rows = Math.min(4, Math.max(1, Math.min(Math.round(bounds.d / 27), Math.ceil(count / (cols * 5)))));
  const lane = Math.min(3.65, bounds.w * .09, bounds.d * .09);
  const blockW = (bounds.w - (cols - 1) * lane) / cols;
  const blockD = (bounds.d - (rows - 1) * lane) / rows;
  for (let col = 1; col < cols; col++) {
    roads.push({ x: bounds.x + col * (blockW + lane) - lane, z: bounds.z, w: lane, d: bounds.d, axis: 'z', primary: false });
  }
  for (let row = 1; row < rows; row++) {
    roads.push({ x: bounds.x, z: bounds.z + row * (blockD + lane) - lane, w: bounds.w, d: lane, axis: 'x', primary: false });
  }
  return Array.from({ length: cols * rows }, (_, index) => ({
    x: bounds.x + (index % cols) * (blockW + lane),
    z: bounds.z + Math.floor(index / cols) * (blockD + lane),
    w: blockW, d: blockD
  }));
}

export function modelSeed(path: string) {
  let hash = 0;
  for (const character of path) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash;
}

export function makeLayout(files: CityFile[]) {
  const grouped = new Map<string, CityFile[]>();
  for (const file of files) {
    const name = districtOf(file.path);
    const list = grouped.get(name);
    if (list) list.push(file);
    else grouped.set(name, [file]);
  }
  const groupedBySize = Array.from(grouped, ([name, list]) => ({ name, list, weight: list.length + 1.25 }))
    .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  const scale = Math.max(1, Math.sqrt((files.length + grouped.size * 1.25) / 145));
  const w = 148 * scale;
  const d = 111 * scale;
  const districts: District[] = [];
  const roads: Road[] = [
    { x: -w / 2 - 6, z: -d / 2 - 6, w: w + 12, d: 6, axis: 'x', primary: true },
    { x: -w / 2 - 6, z: d / 2, w: w + 12, d: 6, axis: 'x', primary: true },
    { x: -w / 2 - 6, z: -d / 2, w: 6, d, axis: 'z', primary: true },
    { x: w / 2, z: -d / 2, w: 6, d, axis: 'z', primary: true }
  ];
  const largest = Math.max(1, ...files.map(file => file.size));
  const heightScale = Math.min(1.45, Math.sqrt(scale));
  if (groupedBySize.length) partition(groupedBySize, { x: -w / 2, z: -d / 2, w, d }, (district, bounds) => {
    const color = palette[districts.length % palette.length];
    const blocks = blocksFor(bounds, district.list.length, roads);
    const parks: Bounds[] = [];
    if (blocks.length >= 4 && districts.length < 3) parks.push(blocks.pop()!);
    if (blocks.length === 1 && bounds.w >= 22 && bounds.d >= 15 && districts.length % 3 === 1 && district.list.length <= 9) {
      const parkW = Math.min(bounds.w * .3, 10);
      const block = blocks[0];
      parks.push({ ...block, x: block.x + block.w - parkW, w: parkW });
      blocks[0] = { ...block, w: block.w - parkW - .65 };
    }
    const buildings: Building[] = [];
    let offset = 0;
    blocks.forEach((block, blockIndex) => {
      const count = Math.ceil((district.list.length - offset) / (blocks.length - blockIndex));
      if (!count) return;
      const landing = Math.min(1.55, block.w * .12, block.d * .12);
      const cols = Math.min(count, Math.max(1, Math.round(Math.sqrt(count * block.w / block.d))));
      const rows = Math.ceil(count / cols);
      const cellW = (block.w - landing * 2) / cols;
      const cellD = (block.d - landing * 2) / rows;
      for (let index = 0; index < count; index++) {
        const file = district.list[offset + index];
        const style = modelSeed(file.path);
        const size = Math.log1p(file.size / 1024) / Math.log1p(largest / 1024);
        const ratio = .67 + (style % 19) / 100;
        const width = Math.min(10, cellW * ratio, cellD * 1.3) * (.75 + size * .25);
        const depth = Math.min(9, cellD * (.7 + (style % 11) / 100), cellW * 1.3) * (.78 + size * .22);
        buildings.push({
          file, color, style,
          x: block.x + landing + (index % cols + .5) * cellW,
          z: block.z + landing + (Math.floor(index / cols) + .5) * cellD,
          w: width, d: depth, h: (1.5 + size ** 1.8 * 36) * heightScale
        });
      }
      offset += count;
    });
    districts.push({ name: district.name, bounds, color, buildings, blocks, parks });
  }, roads);
  return { districts, roads, w, d, scale };
}

const sampleGroups: Record<string, string[]> = {
  'src/components': ['CityMap.tsx', 'BuildingPanel.tsx', 'RepoForm.tsx', 'SearchBox.tsx', 'Toolbar.tsx', 'Legend.tsx', 'ActivityLayer.tsx', 'FileList.tsx', 'Preview.tsx', 'Dialog.tsx', 'Status.tsx', 'Icon.tsx', 'Button.tsx', 'Badge.tsx', 'Breadcrumb.tsx', 'FileLink.tsx', 'Tooltip.tsx', 'OrbitControls.tsx'],
  'src/core': ['main.ts', 'layout.ts', 'geometry.ts', 'camera.ts', 'districts.ts', 'activity.ts', 'scene.ts', 'heatmap.ts', 'grid.ts', 'materials.ts', 'snapshot.ts', 'assets.ts', 'labels.ts', 'controls.ts', 'types.ts', 'theme.ts', 'utils.ts'],
  'src/styles': ['city.css', 'base.css', 'layout.css', 'dark.css', 'tokens.css', 'panel.css', 'map.css', 'toolbar.css', 'buttons.css', 'forms.css', 'typography.css', 'mobile.css'],
  'src/data': ['demo.ts', 'repos.ts', 'cache.ts', 'normalize.ts', 'files.ts', 'branches.ts', 'commits.ts', 'fixtures.ts', 'paths.ts', 'sample.json', 'metrics.ts'],
  'docs': ['architecture.md', 'quickstart.md', 'contributing.md', 'controls.md', 'data-sources.md', 'troubleshooting.md', 'faq.md', 'design.md'],
  'server': ['github.ts', 'config.ts', 'http.ts', 'limits.ts', 'query.ts', 'index.ts', 'logger.ts'],
  'tests': ['scene.test.ts', 'files.test.ts', 'layout.test.ts', 'repo.test.ts', 'controls.test.ts', 'cache.test.ts', 'fixtures.ts'],
  'scripts': ['build.ts', 'check.ts', 'prepare.ts', 'release.ts', 'assets.ts'],
  '(root)': ['README.md', 'package.json', 'vite.config.ts', 'tsconfig.json', 'index.html', 'LICENSE']
};

export const demo: CityData = {
  name: 'city-sample', fullName: 'demo/city-sample', branch: 'main', sha: '', url: '',
  files: Object.entries(sampleGroups).flatMap(([folder, names], district) => names.map((name, index) => ({
    path: folder === '(root)' ? name : folder + '/' + name,
    size: index === 0 ? 43_000 + district * 4_359 : 56 + ((index * 173 + district * 417) % 1043) ** 1.45
  }))).map(file => ({ ...file, size: Math.round(file.size) })),
  totalFiles: Object.values(sampleGroups).flat().length, partial: false
};

export const demoActivity: Activity = {
  commits: [
    ['Polish file search and camera controls', 'src/components/CityMap.tsx', 'src/components/SearchBox.tsx', 'src/core/camera.ts', 'tests/controls.test.ts'],
    ['Route layout through the city scene', 'src/core/main.ts', 'src/core/layout.ts', 'src/core/scene.ts', 'src/components/CityMap.tsx'],
    ['Add district outlines and labels', 'src/core/layout.ts', 'src/core/labels.ts', 'src/styles/city.css', 'src/components/CityMap.tsx'],
    ['Clarify the quickstart', 'README.md', 'docs/quickstart.md', 'docs/controls.md'],
    ['Improve map focus and file selection', 'src/components/CityMap.tsx', 'src/components/BuildingPanel.tsx', 'src/core/camera.ts', 'tests/controls.test.ts'],
    ['Add initial city layout', 'src/core/main.ts', 'src/core/layout.ts', 'tests/layout.test.ts', 'README.md']
  ].map(([message, ...paths], index) => ({
    sha: 'demo-' + (6 - index), message, paths, partial: false,
    date: new Date(Date.UTC(2026, 10, 27 - index, 12)).toISOString()
  })),
  counts: Object.create(null),
  scanned: 6, available: 6, partial: false
};
for (const commit of demoActivity.commits) {
  for (const path of commit.paths ?? []) demoActivity.counts[path] = (demoActivity.counts[path] ?? 0) + 1;
}

export const demoImports: Record<string, string[]> = {
  'src/core/main.ts': ['src/components/CityMap.tsx', 'src/core/layout.ts', 'src/core/scene.ts', 'src/styles/city.css'],
  'src/components/CityMap.tsx': ['src/core/layout.ts', 'src/core/scene.ts', 'src/core/camera.ts'],
  'src/core/layout.ts': ['src/core/districts.ts', 'src/core/types.ts'],
  'src/core/scene.ts': ['src/core/geometry.ts', 'src/core/materials.ts', 'src/core/labels.ts'],
  'src/components/SearchBox.tsx': ['src/core/types.ts', 'src/data/paths.ts'],
  'tests/layout.test.ts': ['src/core/layout.ts', 'tests/fixtures.ts']
};
