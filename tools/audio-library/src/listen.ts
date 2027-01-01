/**
 * pnpm audio:listen — write `out/listen.html`, a review page that plays every sound in the
 * library (Opus, with the AAC fallback), with its description, sources and licences. Open it in
 * a desktop browser straight from disk; it needs no server.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BLOWS } from './blows';
import { SCREAMS } from './screams';
import { outputFiles, type Sound, type SourceKey, SOUNDS, SOURCES } from './library';
import { OUT_DIR, PUBLIC_DIR } from './paths';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Listed = Pick<Sound, 'name' | 'category' | 'description' | 'loop'> & {
  length?: number;
  layers: readonly { source: SourceKey }[];
};

/** The review page; `base` is the relative path from the page to apps/client/public. */
/** Every sound there is to hear. */
export const LISTED: readonly Listed[] = [
  ...SOUNDS,
  ...BLOWS,
  ...SCREAMS.map((s) => ({ ...s, layers: [s.voice, s.over] })),
];

export function listeningPage(sounds: readonly Listed[], base: string): string {
  const rows = sounds.map((sound) => {
    const files = outputFiles(sound);
    const sources = [...new Set(sound.layers.map((l) => l.source))].map((key) => {
      const s = SOURCES[key];
      return `<a href="${esc(s.page)}">${esc(s.title)}</a> by ${esc(s.author)} (${s.license})`;
    });
    return `<section>
  <h2>${esc(sound.name)} <small>${sound.category}${sound.length ? ` · ${sound.length} s` : ''}${sound.loop ? ' · loop' : ''}</small></h2>
  <p>${esc(sound.description)}</p>
  <audio controls preload="none"${sound.loop ? ' loop' : ''}>
    <source src="${base}/${files.ogg}" type="audio/ogg; codecs=opus">
    <source src="${base}/${files.aac}" type="audio/mp4">
  </audio>
  <p class="src">From: ${sources.join('; ')}</p>
</section>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hollowman sound library</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0 auto; max-width: 760px; padding: 24px 16px; background: #0d1013; color: #d8d2c4;
    font: 15px/1.5 system-ui, sans-serif; }
  h1 { font-weight: 600; }
  section { border-top: 1px solid #2a3036; padding: 12px 0; }
  h2 { font-size: 17px; margin: 0 0 4px; }
  small { color: #8c949b; font-weight: 400; }
  p { margin: 4px 0; }
  .src { color: #8c949b; font-size: 13px; }
  a { color: #e0a96d; }
  audio { width: 100%; margin: 4px 0; }
</style>
</head>
<body>
<h1>Hollowman sound library</h1>
<p>Every sound in <code>apps/client/public/assets/audio/</code>, built from recorded CC0 sources
(issue #138, <code>docs/design/audio-direction.md</code>). Use headphones. Loops repeat so you can
hear the seam. <button id="all">Play all one-shots in order</button></p>
${rows.join('\n')}
<script>
  // Play only one sound at a time.
  const players = [...document.querySelectorAll('audio')];
  for (const a of players) a.addEventListener('play', () => players.forEach((b) => b !== a && b.pause()));
  document.getElementById('all').addEventListener('click', async () => {
    for (const a of players.filter((p) => !p.loop)) {
      a.currentTime = 0;
      await a.play();
      await new Promise((r) => a.addEventListener('ended', r, { once: true }));
    }
  });
</script>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mkdir(OUT_DIR, { recursive: true });
  const page = join(OUT_DIR, 'listen.html');
  const base = relative(OUT_DIR, PUBLIC_DIR).split('\\').join('/');
  await writeFile(page, listeningPage(LISTED, base));
  console.log(`Open ${pathToFileURL(page).href} in a browser to review every sound.`);
}
