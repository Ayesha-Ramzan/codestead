const reactVersion = '18.3.1';
const jsDelivr = 'https://cdn.jsdelivr.net/npm/';
const runtimes = [
  { source: /^https:\/\/cdn\.tailwindcss\.com(?:\/(?:3\.4\.17)?)?$/, pinned: 'https://cdn.tailwindcss.com/3.4.17' },
  { source: /^https:\/\/(?:unpkg\.com\/|cdn\.jsdelivr\.net\/npm\/)react@18(?:\.3\.1)?\/umd\/react\.production\.min\.js$/, pinned: jsDelivr + 'react@' + reactVersion + '/umd/react.production.min.js' },
  { source: /^https:\/\/(?:unpkg\.com\/|cdn\.jsdelivr\.net\/npm\/)react-dom@18(?:\.3\.1)?\/umd\/react-dom\.production\.min\.js$/, pinned: jsDelivr + 'react-dom@' + reactVersion + '/umd/react-dom.production.min.js' },
  { source: /^https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js@5(?:\.1\.1)?\/dist\/tesseract\.min\.js$/, pinned: jsDelivr + 'tesseract.js@5.1.1/dist/tesseract.min.js' }
];
const cache = new Map<string, Promise<string>>();
const MAX_RUNTIME_BYTES = 600_000;

export function browserRuntime(src: string) {
  const entry = runtimes.find(runtime => runtime.source.test(src));
  if (!entry) return null;
  const existing = cache.get(entry.pinned);
  if (existing) return existing;
  const value = readRuntime(entry.pinned);
  cache.set(entry.pinned, value);
  void value.catch(() => { if (cache.get(entry.pinned) === value) cache.delete(entry.pinned); });
  return value;
}

async function readRuntime(url: string) {
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!response.ok || !response.body) throw new Error();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let source = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) return source + decoder.decode();
      bytes += value.length;
      if (bytes > MAX_RUNTIME_BYTES) {
        await reader.cancel();
        throw new Error();
      }
      source += decoder.decode(value, { stream: true });
    }
  } catch {
    throw new Error('Could not load a supported browser runtime. Try the preview again.');
  }
}
