import { brand, type Lang, type Stage } from './analyze';
import { districtOf, type CityData } from './model';

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1350;
export const SCENE_WIDTH = 984;
export const SCENE_HEIGHT = 612;

interface PosterInput {
  city: CityData;
  scene: HTMLCanvasElement;
  stages: Stage[];
  languages: { name: string; share: number }[];
  stack: string[];
  lang: Lang;
  t?(text: string): string;
}

const copy = {
  files: { en: 'files', ur: 'files' },
  districts: { en: 'districts', ur: 'ilaqe' },
  built: { en: 'HOW THIS CITY WAS BUILT', ur: 'YEH SHEHAR KAISE BANA' },
  made: { en: 'LANGUAGES', ur: 'ZUBANEIN' },
  stack: { en: 'BUILT WITH', ur: 'KIS SE BANA' },
  cta: { en: 'Paste any GitHub repo and watch it rise as a city.', ur: 'Koi bhi GitHub repo paste karein aur use shehar banta dekhein.' }
} as const;

const mint = '#18181b';
const violet = '#f43f5e';
const palette = ['#f43f5e', '#18181b', '#71717a', '#a1a1aa', '#d4d4d8', '#fda4af', '#57534e'];

function wrap(context: CanvasRenderingContext2D, text: string, width: number, lines: number) {
  const words = text.split(/\s+/);
  const rows: string[] = [];
  let row = '';
  for (const word of words) {
    const next = row ? row + ' ' + word : word;
    if (context.measureText(next).width > width && row) {
      rows.push(row);
      row = word;
    } else row = next;
    if (rows.length === lines) break;
  }
  if (rows.length < lines && row) rows.push(row);
  if (rows.length === lines && words.join(' ').length > rows.join(' ').length) rows[lines - 1] = rows[lines - 1].replace(/[\s,.;:]*$/, '').slice(0, -1) + '…';
  return rows;
}

function pill(context: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  context.font = '600 21px ui-monospace, Menlo, Consolas, monospace';
  const width = context.measureText(text).width + 30;
  context.fillStyle = color + '1f';
  context.strokeStyle = color + '66';
  context.lineWidth = 1.5;
  context.beginPath();
  context.roundRect(x, y, width, 40, 20);
  context.fill();
  context.stroke();
  context.fillStyle = color;
  context.textBaseline = 'middle';
  context.fillText(text, x + 15, y + 21);
  return width;
}

export function posterLabels(lang: Lang) {
  return Object.values(copy).map(item => item[lang]);
}

export function drawPoster({ city, scene, stages, languages, stack, lang, t = value => value }: PosterInput) {
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const context = canvas.getContext('2d')!;
  const sans = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

  const background = context.createLinearGradient(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  background.addColorStop(0, '#ffffff');
  background.addColorStop(.6, '#fafaf9');
  background.addColorStop(1, '#f4f4f5');
  context.fillStyle = background;
  context.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  for (const [x, y, radius, color] of [[120, 160, 520, '#f43f5e'], [980, 1180, 560, '#a1a1aa']] as const) {
    const glow = context.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, color + '1a');
    glow.addColorStop(1, color + '00');
    context.fillStyle = glow;
    context.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  }
  context.fillStyle = '#18181b0d';
  for (let x = 48; x < POSTER_WIDTH; x += 36) for (let y = 48; y < POSTER_HEIGHT; y += 36) context.fillRect(x, y, 2, 2);

  // Brand row
  const margin = 48;
  const mark = context.createLinearGradient(margin, 48, margin + 44, 92);
  mark.addColorStop(0, '#18181b');
  mark.addColorStop(1, '#3f3f46');
  context.fillStyle = mark;
  context.beginPath();
  context.roundRect(margin, 48, 44, 44, 12);
  context.fill();
  context.fillStyle = '#ffffff';
  for (const [dx, dy, h] of [[9, 20, 15], [19, 11, 24], [29, 17, 18]]) context.fillRect(margin + dx, 48 + dy + (24 - h), 8, h);
  context.fillStyle = '#18181b';
  context.textBaseline = 'alphabetic';
  context.font = '800 30px ' + sans;
  context.fillText(brand.name.toUpperCase(), margin + 60, 82);
  context.textAlign = 'right';
  context.font = '600 20px ui-monospace, Menlo, Consolas, monospace';
  context.fillStyle = '#71717a';
  context.fillText(city.branch + ' · ' + city.sha.slice(0, 7), POSTER_WIDTH - margin, 78);
  context.textAlign = 'left';

  // Title
  const [owner, name] = city.fullName.includes('/') ? city.fullName.split('/') : ['', city.fullName];
  context.fillStyle = violet;
  context.font = '600 24px ui-monospace, Menlo, Consolas, monospace';
  if (owner) context.fillText(owner + ' /', margin, 158);
  let size = 78;
  context.font = '800 ' + size + 'px ' + sans;
  while (context.measureText(name).width > POSTER_WIDTH - margin * 2 && size > 40) context.font = '800 ' + (size -= 4) + 'px ' + sans;
  context.fillStyle = '#18181b';
  context.fillText(name, margin, 158 + size * .98);
  const description = city.preview?.description || '';
  context.fillStyle = '#52525b';
  context.font = '400 26px ' + sans;
  const top = 158 + size * .98 + 26;
  wrap(context, description, POSTER_WIDTH - margin * 2, 2).forEach((row, index) => context.fillText(row, margin, top + 24 + index * 36));

  // City frame
  const frameY = 340;
  const frameX = (POSTER_WIDTH - SCENE_WIDTH) / 2;
  const border = context.createLinearGradient(frameX, frameY, frameX + SCENE_WIDTH, frameY + SCENE_HEIGHT);
  border.addColorStop(0, mint);
  border.addColorStop(1, violet);
  context.save();
  context.shadowColor = '#18181b2e';
  context.shadowBlur = 40;
  context.shadowOffsetY = 14;
  context.fillStyle = '#f5f5f4';
  context.beginPath();
  context.roundRect(frameX - 4, frameY - 4, SCENE_WIDTH + 8, SCENE_HEIGHT + 8, 28);
  context.fill();
  context.restore();
  context.save();
  context.beginPath();
  context.roundRect(frameX, frameY, SCENE_WIDTH, SCENE_HEIGHT, 24);
  context.clip();
  context.drawImage(scene, frameX, frameY, SCENE_WIDTH, SCENE_HEIGHT);
  context.restore();
  context.strokeStyle = border;
  context.lineWidth = 3;
  context.beginPath();
  context.roundRect(frameX - 1.5, frameY - 1.5, SCENE_WIDTH + 3, SCENE_HEIGHT + 3, 25);
  context.stroke();

  // Stat chips over the frame
  const districts = new Set(city.files.map(file => districtOf(file.path))).size;
  let chipX = frameX + 20;
  for (const [text, color] of [
    [city.totalFiles.toLocaleString() + (city.partial ? '+' : '') + ' ' + t(copy.files[lang]), mint],
    [districts + ' ' + t(copy.districts[lang]), violet]
  ] as const) chipX += pill(context, text, chipX, frameY + SCENE_HEIGHT - 60, color) + 12;

  // Build stages
  let y = frameY + SCENE_HEIGHT + 62;
  context.fillStyle = '#71717a';
  context.font = '700 20px ' + sans;
  context.letterSpacing = '3px';
  context.fillText(t(copy.built[lang]), margin, y);
  context.letterSpacing = '0px';
  y += 26;
  const columnWidth = (POSTER_WIDTH - margin * 2 - 24) / 2;
  const shown = stages.slice(0, 8);
  shown.forEach((stage, index) => {
    const x = margin + (index % 2) * (columnWidth + 24);
    const rowY = y + Math.floor(index / 2) * 56;
    context.fillStyle = '#f4f4f5';
    context.beginPath();
    context.roundRect(x, rowY, columnWidth, 46, 14);
    context.fill();
    context.fillStyle = stage.color;
    context.beginPath();
    context.roundRect(x + 10, rowY + 9, 28, 28, 9);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = '800 16px ' + sans;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(index + 1), x + 24, rowY + 24);
    context.textAlign = 'left';
    context.fillStyle = '#18181b';
    context.font = '600 22px ' + sans;
    context.fillText(t(stage.title[lang]), x + 52, rowY + 24);
    context.textAlign = 'right';
    context.fillStyle = '#71717a';
    context.font = '500 19px ui-monospace, Menlo, Consolas, monospace';
    context.fillText(String(stage.paths.length), x + columnWidth - 16, rowY + 24);
    context.textAlign = 'left';
  });
  y += Math.ceil(shown.length / 2) * 56 + 22;

  // Language bar
  if (languages.length && y < POSTER_HEIGHT - 190) {
    context.textBaseline = 'alphabetic';
    context.fillStyle = '#71717a';
    context.font = '700 20px ' + sans;
    context.letterSpacing = '3px';
    context.fillText(t(copy.made[lang]), margin, y + 10);
    context.letterSpacing = '0px';
    let barX = margin;
    const barWidth = POSTER_WIDTH - margin * 2;
    languages.forEach((language, index) => {
      const width = Math.max(6, barWidth * language.share);
      context.fillStyle = palette[index % palette.length];
      context.beginPath();
      context.roundRect(barX, y + 26, width - 3, 14, 7);
      context.fill();
      barX += width;
    });
    let legendX = margin;
    context.font = '600 20px ' + sans;
    languages.slice(0, 5).forEach((language, index) => {
      const label = language.name + ' ' + Math.round(language.share * 100) + '%';
      context.fillStyle = palette[index % palette.length];
      context.fillRect(legendX, y + 62, 12, 12);
      context.fillStyle = '#3f3f46';
      context.fillText(label, legendX + 20, y + 74);
      legendX += context.measureText(label).width + 52;
    });
    y += 98;
  }

  // Stack chips
  if (stack.length && y < POSTER_HEIGHT - 140) {
    let x = margin;
    for (const item of stack.slice(0, 7)) {
      context.font = '600 21px ui-monospace, Menlo, Consolas, monospace';
      const width = context.measureText(item).width + 30;
      if (x + width > POSTER_WIDTH - margin) break;
      pill(context, item, x, y, '#27272a');
      x += width + 10;
    }
  }

  // Footer
  context.textBaseline = 'alphabetic';
  context.fillStyle = '#e4e4e7';
  context.fillRect(margin, POSTER_HEIGHT - 92, POSTER_WIDTH - margin * 2, 1.5);
  context.fillStyle = '#18181b';
  context.font = '700 22px ' + sans;
  context.fillText(brand.name + ' · ' + t(brand.tagline[lang]), margin, POSTER_HEIGHT - 52);
  context.fillStyle = '#71717a';
  context.font = '500 19px ui-monospace, Menlo, Consolas, monospace';
  context.fillText(city.url.replace(/^https?:\/\//, ''), margin, POSTER_HEIGHT - 22);
  return canvas;
}
