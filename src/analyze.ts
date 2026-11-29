import { fileKind, makeTour } from './explorer';
import { districtOf, type CityData, type CityFile } from './model';

export type Lang = 'en' | 'ur';
type Text = Record<Lang, string>;

export const brand = { name: 'Codestead', tagline: { en: 'See how any GitHub repo is built, step by step', ur: 'Dekhein koi bhi GitHub repo qadam ba qadam kaise bana' } satisfies Text };

/* ---------- build stages ---------- */

export interface Stage {
  id: string;
  color: string;
  title: Text;
  blurb: Text;
  paths: string[];
}

interface StageDef { id: string; color: string; title: Text; blurb: Text; match(path: string): boolean }

const config = /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|vite\.config\.[^/]+|webpack\.config\.[^/]+|next\.config\.[^/]+|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pubspec\.yaml|pom\.xml|build\.gradle|Dockerfile|docker-compose\.[^/]+|Makefile|\.eslintrc[^/]*|\.prettierrc[^/]*|\.github\/.+|[^/]*\.config\.[cm]?[jt]s|\.gitignore|\.env[^/]*)$/i;
const server = /(?:^|\/)(?:server|api|backend|routes|controllers|services|middleware|handlers|functions|lib|core|utils?|helpers?|models?|db|database|store|state|hooks)(?:\/|$)/i;
const ui = /(?:^|\/)(?:components?|pages?|views?|screens?|layouts?|ui|app|src)(?:\/|$)|\.(?:[jt]sx|vue|svelte|astro|html)$/i;
const style = /\.(?:css|scss|sass|less)$|(?:^|\/)(?:styles?|assets?|public|static|images?|fonts?)(?:\/|$)/i;

const defs: StageDef[] = [
  { id: 'foundation', color: '#18181b', match: path => config.test(path) || (!path.includes('/') && fileKind(path) === 'other'),
    title: { en: 'Foundation', ur: 'Buniyad' },
    blurb: { en: 'Project setup: manifest, build tools and configuration. Everything else stands on this.', ur: 'Project ka setup: manifest, build tools aur configuration. Baqi sab kuch isi par khara hai.' } },
  { id: 'engine', color: '#3f3f46', match: path => fileKind(path) === 'source' && server.test(path),
    title: { en: 'Engine room', ur: 'Engine room' },
    blurb: { en: 'The logic and data layer: servers, APIs, helpers and models that do the real work.', ur: 'Logic aur data ki layer: server, API, helpers aur models jo asal kaam karte hain.' } },
  { id: 'interface', color: '#52525b', match: path => fileKind(path) === 'source' && !style.test(path) && ui.test(path),
    title: { en: 'Interface', ur: 'Interface' },
    blurb: { en: 'Screens and components. This is the part users actually see and click.', ur: 'Screens aur components. Yeh wo hissa hai jo user ko nazar aata hai aur jis par wo click karta hai.' } },
  { id: 'looks', color: '#71717a', match: path => style.test(path),
    title: { en: 'Look & feel', ur: 'Look & feel' },
    blurb: { en: 'Styles and assets: colors, fonts, images and layout polish.', ur: 'Styles aur assets: colors, fonts, images aur layout ki khoobsurti.' } },
  { id: 'source', color: '#57534e', match: path => fileKind(path) === 'source',
    title: { en: 'More source', ur: 'Mazeed source' },
    blurb: { en: 'Additional source files that round out the project.', ur: 'Mazeed source files jo project ko mukammal karti hain.' } },
  { id: 'tests', color: '#78716c', match: path => fileKind(path) === 'tests',
    title: { en: 'Safety net', ur: 'Safety net' },
    blurb: { en: 'Tests that check the code keeps working as it grows.', ur: 'Tests jo check karte hain ke code barhne ke saath bhi theek chalta rahe.' } },
  { id: 'docs', color: '#a1a1aa', match: path => fileKind(path) === 'docs',
    title: { en: 'Documentation', ur: 'Documentation' },
    blurb: { en: 'Guides and README: how other people learn and use the project.', ur: 'Guides aur README: doosre log project ko kaise samjhein aur istemal karein.' } }
];

export function buildStages(files: CityFile[]): Stage[] {
  const stages = defs.map(def => ({ id: def.id, color: def.color, title: def.title, blurb: def.blurb, paths: [] as string[] }));
  const rest: string[] = [];
  for (const file of files) {
    const index = defs.findIndex(def => def.match(file.path));
    if (index < 0) rest.push(file.path);
    else stages[index].paths.push(file.path);
  }
  if (rest.length) stages.push({
    id: 'extras', color: '#d4d4d8', title: { en: 'Extras', ur: 'Extras' },
    blurb: { en: 'Data files and everything that does not fit elsewhere.', ur: 'Data files aur wo sab jo kisi aur category mein nahi aata.' }, paths: rest
  });
  const sizes = new Map(files.map(file => [file.path, file.size]));
  return stages.filter(stage => stage.paths.length).map(stage => ({
    ...stage,
    paths: stage.paths.sort((a, b) => districtOf(a).localeCompare(districtOf(b)) || (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0))
  }));
}

export function leadFile(stage: Stage, files: CityFile[]) {
  const sizes = new Map(files.map(file => [file.path, file.size]));
  return stage.paths.reduce((best, path) => (sizes.get(path) ?? 0) > (sizes.get(best) ?? 0) ? path : best, stage.paths[0]);
}

/* ---------- per-file explanation ---------- */

const known: [RegExp, Text][] = [
  [/(?:^|\/)package\.json$/i, { en: 'Lists the project name, scripts and dependencies.', ur: 'Project ka naam, scripts aur dependencies ki list.' }],
  [/(?:^|\/)readme(?:\.[a-z]+)?$/i, { en: 'The front page: what the project is and how to run it.', ur: 'Pehla safha: project kya hai aur isay kaise chalayein.' }],
  [/(?:^|\/)license/i, { en: 'The license: what others may do with this code.', ur: 'License: doosre is code ke saath kya kar sakte hain.' }],
  [/(?:^|\/)tsconfig[^/]*\.json$/i, { en: 'TypeScript compiler settings.', ur: 'TypeScript compiler ki settings.' }],
  [/(?:^|\/)(?:vite|webpack|next|rollup)\.config\./i, { en: 'Build tool configuration.', ur: 'Build tool ki configuration.' }],
  [/(?:^|\/)dockerfile$/i, { en: 'Recipe to package the app in a container.', ur: 'App ko container mein pack karne ka nuskha.' }],
  [/(?:^|\/)\.github\/workflows\//i, { en: 'Automation that runs on GitHub (tests, deploys).', ur: 'GitHub par chalne wali automation (tests, deploy).' }],
  [/(?:^|\/)index\.html?$/i, { en: 'The web page the browser opens first.', ur: 'Wo web page jo browser sab se pehle kholta hai.' }],
  [/(?:^|\/)(?:main|index|app|server)\.[cm]?[jt]sx?$|(?:^|\/)(?:main|__main__)\.(?:py|go|rs|dart)$/i, { en: 'Entry point: where the program starts running.', ur: 'Entry point: yahan se program chalna shuru hota hai.' }]
];

export function describeFile(path: string, lang: Lang): string {
  for (const [pattern, text] of known) if (pattern.test(path)) return text[lang];
  const name = path.split('/').at(-1) ?? path;
  const base = name.replace(/\.[^.]+$/, '');
  const kind = fileKind(path);
  if (kind === 'tests') return lang === 'en' ? 'A test that checks ' + base.replace(/[._-]?(?:test|spec)$/i, '') + ' works.' : base.replace(/[._-]?(?:test|spec)$/i, '') + ' sahi chal raha hai ya nahi, yeh test check karta hai.';
  if (kind === 'docs') return lang === 'en' ? 'Documentation: ' + base + '.' : 'Documentation: ' + base + '.';
  if (/\.(?:css|scss|sass|less)$/i.test(path)) return lang === 'en' ? 'Styles for ' + base + '.' : base + ' ki styling.';
  if (/\.[jt]sx$|\.vue$|\.svelte$/i.test(path)) return lang === 'en' ? 'UI component: ' + base + '.' : 'UI component: ' + base + '.';
  if (kind === 'source') {
    const note = folderNote(districtOf(path), lang);
    if (lang === 'en') return 'Source code for ' + base + (note ? ', part of the ' + note : '') + '.';
    return base + ' ka source code' + (note ? ', ' + note + ' ka hissa' : '') + '.';
  }
  return lang === 'en' ? 'Project file: ' + name + '.' : 'Project file: ' + name + '.';
}

const folderNotes: [RegExp, Text][] = [
  [/^(?:src|app|lib)$/i, { en: 'main application code', ur: 'asal application ka code' }],
  [/^(?:components?|ui)$/i, { en: 'reusable interface pieces', ur: 'dobara istemal hone wale interface ke tukde' }],
  [/^(?:server|api|backend|routes|controllers)$/i, { en: 'backend / API logic', ur: 'backend / API ka logic' }],
  [/^(?:tests?|__tests__|specs?|e2e)$/i, { en: 'automated tests', ur: 'khud kaar tests' }],
  [/^(?:docs?|documentation)$/i, { en: 'documentation', ur: 'documentation' }],
  [/^(?:public|static|assets?|images?)$/i, { en: 'static files and images', ur: 'static files aur images' }],
  [/^(?:styles?|css)$/i, { en: 'styling', ur: 'styling' }],
  [/^(?:scripts?|tools?|bin)$/i, { en: 'helper scripts', ur: 'madadgar scripts' }],
  [/^(?:utils?|helpers?|lib)$/i, { en: 'shared helpers', ur: 'mushtarka helpers' }],
  [/^(?:data|db|models?|store)$/i, { en: 'data and state', ur: 'data aur state' }],
  [/^(?:hooks?)$/i, { en: 'reusable logic hooks', ur: 'dobara istemal hone wale logic hooks' }]
];

export function folderNote(folder: string, lang: Lang) {
  const last = folder.split('/').at(-1) ?? folder;
  return folderNotes.find(([pattern]) => pattern.test(last))?.[1][lang] ?? '';
}

/* ---------- tech detection ---------- */

const languages: [string, RegExp][] = [
  ['TypeScript', /\.tsx?$/i], ['JavaScript', /\.(?:jsx?|mjs|cjs)$/i], ['Python', /\.py$/i], ['CSS', /\.(?:css|scss|sass|less)$/i],
  ['HTML', /\.html?$/i], ['Go', /\.go$/i], ['Rust', /\.rs$/i], ['Java', /\.java$/i], ['Kotlin', /\.kts?$/i], ['Swift', /\.swift$/i],
  ['C/C++', /\.(?:c|cc|cpp|h|hpp)$/i], ['C#', /\.cs$/i], ['PHP', /\.php$/i], ['Ruby', /\.rb$/i], ['Dart', /\.dart$/i], ['Vue', /\.vue$/i],
  ['Svelte', /\.svelte$/i], ['Shell', /\.sh$/i], ['Markdown', /\.mdx?$/i]
];

export function languageShare(files: CityFile[]) {
  const totals = new Map<string, number>();
  for (const file of files) {
    const hit = languages.find(([, pattern]) => pattern.test(file.path));
    if (hit) totals.set(hit[0], (totals.get(hit[0]) ?? 0) + Math.max(file.size, 200));
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0) || 1;
  return [...totals].map(([name, bytes]) => ({ name, share: bytes / sum })).sort((a, b) => b.share - a.share).slice(0, 6);
}

const libraries: [string, RegExp][] = [
  ['React', /^react$/], ['Next.js', /^next$/], ['Vue', /^vue$/], ['Svelte', /^svelte$/], ['Angular', /^@angular\/core$/],
  ['Three.js', /^three$/], ['Vite', /^vite$/], ['Express', /^express$/], ['Fastify', /^fastify$/], ['Tailwind CSS', /^tailwindcss$/],
  ['TypeScript', /^typescript$/], ['Prisma', /^@?prisma/], ['MongoDB', /^(?:mongodb|mongoose)$/], ['PostgreSQL', /^(?:pg|postgres)$/],
  ['Firebase', /^firebase/], ['Supabase', /^@supabase\//], ['Redux', /^(?:redux|@reduxjs\/toolkit)$/], ['GraphQL', /^graphql/],
  ['Socket.IO', /^socket\.io/], ['Electron', /^electron$/], ['Jest', /^jest$/], ['Vitest', /^vitest$/], ['Playwright', /^@?playwright/],
  ['OpenAI / Claude API', /^(?:openai|@anthropic-ai\/sdk)$/], ['D3', /^d3/], ['Lucide icons', /^lucide/], ['Discord.js', /^discord\.js$/], ['Telegraf', /^(?:telegraf|node-telegram-bot-api)$/]
];

export function detectLibraries(manifests: Record<string, string>) {
  const names = new Set<string>();
  const raw = manifests['package.json'];
  if (raw) {
    try {
      const pkg = JSON.parse(raw) as { dependencies?: object; devDependencies?: object };
      for (const key of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) names.add(key);
    } catch { /* A partial manifest still lists the files that exist. */ }
  }
  const other = Object.entries(manifests).filter(([name]) => name !== 'package.json').map(([, text]) => text.toLowerCase()).join('\n');
  const found = libraries.filter(([, pattern]) => [...names].some(name => pattern.test(name))).map(([label]) => label);
  for (const [label, hint] of [['Flask', 'flask'], ['Django', 'django'], ['FastAPI', 'fastapi'], ['PyTorch', 'torch'], ['TensorFlow', 'tensorflow'], ['Pandas', 'pandas'], ['Flutter', 'flutter'], ['Axum / Actix', 'actix']] as const) {
    if (new RegExp('(?:^|[\\s"\'/])' + hint, 'm').test(other)) found.push(label);
  }
  return found;
}

/* ---------- README reading ---------- */

export function readmeFacts(text: string) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '').replace(/```[^\n]*\n[\s\S]*?(?:```|$)/g, '');
  const strip = (value: string) => value.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/[*_`~]/g, '').trim();
  const lines = clean.split(/\r?\n/);
  let intro = '';
  let section = '';
  const features: string[] = [];
  const fallback: string[] = [];
  // Bullets under these headings are setup steps, links or legal text, not features.
  const unrelated = /related|install|setup|getting started|licen[cs]e|contribut|credit|sponsor|support|api|usage|option|faq|changelog|author|maintainer|see also|requirement|prerequisite|todo|roadmap/;
  for (const raw of lines) {
    const line = raw.trim();
    const heading = /^#{1,4}\s+(.+?)\s*#*$/.exec(line);
    if (heading) { section = strip(heading[1]).toLowerCase(); continue; }
    const bullet = /^(?:[-*+]|\d+\.)\s+(.+)$/.exec(line);
    if (bullet) {
      const item = strip(bullet[1]);
      const usable = item.length > 8 && item.length < 200;
      if (/feature|highlight|capabilit|what.*(?:do|can)|key|include/.test(section)) {
        if (usable && features.length < 8) features.push(item);
      } else if (usable && !unrelated.test(section) && fallback.length < 5) fallback.push(item);
    }
    if (!intro && !heading && line.length > 40 && !/^[|>!\[<-]/.test(line) && !/^https?:/.test(line)) intro = strip(line).slice(0, 320);
  }
  return { intro, features: features.length ? features : fallback };
}

/* ---------- the summary ---------- */

export interface Summary {
  headline: Text;
  oneLiner: Text;
  stack: string[];
  languages: { name: string; share: number }[];
  how: Text[];
  structure: { folder: string; count: number; note: Text }[];
  capabilities: Text[];
  readmeFeatures: string[];
  entry: string | null;
}

function cap(en: string, ur: string): Text { return { en, ur }; }

export function summarize(city: CityData, readme: string, manifests: Record<string, string>): Summary {
  const files = city.files;
  const paths = files.map(file => file.path);
  const has = (pattern: RegExp) => paths.some(path => pattern.test(path));
  const facts = readmeFacts(readme);
  const libs = detectLibraries(manifests);
  const stack = [...new Set([...(city.preview?.stack ?? []), ...libs])];
  const counts = new Map<string, number>();
  for (const file of files) {
    const top = file.path.includes('/') ? file.path.split('/')[0] : '(root)';
    counts.set(top, (counts.get(top) ?? 0) + 1);
  }
  const structure = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([folder, count]) => ({
    folder, count, note: { en: folderNote(folder, 'en'), ur: folderNote(folder, 'ur') }
  }));
  const entry = makeTour(files).find(stop => /entry/i.test(stop.title))?.path ?? null;
  const languagesUsed = languageShare(files);
  const lead = languagesUsed.filter(item => item.name !== 'Markdown').slice(0, 3).map(item => item.name);
  const capabilities: Text[] = [];
  if (city.preview?.pages.length) capabilities.push(cap('Runs in the browser as a web app.', 'Browser mein web app ki tarah chalta hai.'));
  if (has(/(?:^|\/)(?:server|api|backend|routes)\//i)) capabilities.push(cap('Has a backend / API layer.', 'Is mein backend / API ki layer hai.'));
  if (libs.includes('Three.js')) capabilities.push(cap('Shows 3D graphics (Three.js).', '3D graphics dikhata hai (Three.js).'));
  if (libs.some(item => /MongoDB|PostgreSQL|Prisma|Firebase|Supabase/.test(item)) || has(/(?:^|\/)(?:schema\.prisma|migrations?)\//i)) capabilities.push(cap('Stores data in a database.', 'Data database mein mehfooz karta hai.'));
  if (libs.includes('OpenAI / Claude API')) capabilities.push(cap('Uses an AI model through an API.', 'API ke zariye AI model istemal karta hai.'));
  if (libs.some(item => /Telegraf|Discord/.test(item))) capabilities.push(cap('Works as a chat bot.', 'Chat bot ki tarah kaam karta hai.'));
  if (has(/Dockerfile|docker-compose/i)) capabilities.push(cap('Ships with Docker support.', 'Docker ki support ke saath aata hai.'));
  if (has(/^\.github\/workflows\//)) capabilities.push(cap('Automated checks run on GitHub (CI).', 'GitHub par khud kaar checks chalte hain (CI).'));
  if (files.some(file => fileKind(file.path) === 'tests')) capabilities.push(cap('Includes automated tests.', 'Khud kaar tests shamil hain.'));
  if (has(/(?:^|\/)(?:docs?)\//i)) capabilities.push(cap('Has a documentation folder.', 'Documentation ka folder maujood hai.'));
  const folders = new Set(files.map(file => districtOf(file.path))).size;
  const described = city.preview?.description || facts.intro;
  return {
    headline: { en: city.name, ur: city.name },
    oneLiner: {
      en: described || 'A ' + (lead[0] ?? 'software') + ' project with ' + files.length + ' files.',
      ur: (described ? described + ' ' : '') + '(' + (lead[0] ?? 'Software') + ' project, ' + files.length + ' files.)'
    },
    stack, languages: languagesUsed,
    how: [
      cap('The project has ' + files.length.toLocaleString() + ' files in ' + folders + ' folders' + (lead.length ? ', mostly ' + lead.join(', ') : '') + '.',
        'Project mein ' + folders + ' folders ke andar ' + files.length.toLocaleString() + ' files hain' + (lead.length ? ', zyada tar ' + lead.join(', ') : '') + '.'),
      entry ? cap('It most likely starts from ' + entry + ' and the rest of the code is called from there.', 'Yeh ghaliban ' + entry + ' se shuru hota hai aur baqi code wahin se bulaya jata hai.')
        : cap('No obvious entry file was found; start with the README.', 'Koi wazeh entry file nahi mili; README se shuru karein.'),
      cap('Folders act as districts of the city: the more files a folder has, the bigger its district.', 'Folders shehar ke ilaqe hain: jis folder mein zyada files hon, uska ilaqa utna bara hota hai.')
    ],
    structure, capabilities, readmeFeatures: facts.features, entry
  };
}

export const manifestFiles = ['package.json', 'requirements.txt', 'pyproject.toml', 'pubspec.yaml', 'Cargo.toml', 'go.mod'];
