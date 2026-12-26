/**
 * One picture of the look trial (#315) from a local build, and what the frame cost to draw:
 *   VITE_DEBUG_HANDLES=true npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 5373
 *   npx tsx scripts/look-trial/shot.ts out.png portrait|landscape DAY|NIGHT [query] [pixel ratio]
 *
 * CAMS='{"name":{"from":[x,y,z],"at":[x,y,z]}}' adds pictures from placed cameras (no HUD);
 * NOMAIN=1 skips the main one; COUNT=1 counts at the placed cameras without taking pictures; TOP=1 lists the dearest draws; WARM=1 uses the full light pool (real flashlight), much slower.
 * QUALITY=low|medium|high picks the preset. OVERDRAW=1 paints how often each pixel is drawn instead
 * of the picture (after the depth test, before post) (5/255 a layer); use it
 * with the query "look=trial&debug=gl&nopost".
 * Stop the preview afterwards: its lock makes `perf:check` and `e2e` fail to start.
 */
import { chromium } from 'playwright';

interface Cost {
  draws: number;
  triangles: number;
  shadowTriangles: number;
  /** Triangles by draw: a model's triangles x how many. */
  top?: Record<string, number>;
}
interface Handles {
  __FCH__: {
    game: {
      getState(): {
        phase: string;
        localEntityId: string;
        entities: Record<string, { transform?: { z: number } } | undefined>;
      };
      setState(s: { phase: string; phaseClock: null }): void;
      subscribe(f: () => void): void;
    };
  };
  __FCH_PHASE__?: string;
  __FCH_CAPTURE_CAMERA__?: unknown;
  __FCH_HOLD__?: boolean;
  __cost?: Cost;
}

const support = new URL('../../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(support)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const [out, device = 'portrait', phase = 'DAY', query = 'look=trial', ratio = '1.2'] =
  process.argv.slice(2);
if (!out) throw new Error('Usage: shot.ts <out.png> [device] [phase] [query] [pixel ratio]');

/** Counts what the page draws. A square viewport is a shadow map: no canvas here is square. */
const COUNT = `(() => {
  const P = WebGL2RenderingContext.prototype;
  let now = { draws: 0, triangles: 0, shadowTriangles: 0, top: {} };
  let shadow = false;
  const viewport = P.viewport;
  P.viewport = function (x, y, w, h) { shadow = w === h; return viewport.call(this, x, y, w, h); };
  for (const name of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) {
    const draw = P[name];
    const indexed = name.startsWith('drawElements');
    P[name] = function (...a) {
      if (a[0] === 4) {
        const copies = name.endsWith('Instanced') ? a[indexed ? 4 : 3] : 1;
        const n = (a[indexed ? 1 : 2] / 3) * copies;
        now.draws++;
        now.triangles += n;
        if (shadow) now.shadowTriangles += n;
        const kind = (shadow ? 'shadow ' : '') + a[indexed ? 1 : 2] / 3 + ' x ' + copies;
        now.top[kind] = (now.top[kind] || 0) + n;
      }
      return draw.apply(this, a);
    };
  }
  const frame = () => {
    if (now.draws) window.__cost = now;
    now = { draws: 0, triangles: 0, shadowTriangles: 0, top: {} };
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})()`;

/** Each pass over a pixel adds one step of 5/255, with the shaders' own discards kept. */
const OVERDRAW = `(() => {
  const P = WebGL2RenderingContext.prototype;
  const source = P.shaderSource;
  P.shaderSource = function (s, text) {
    if (/pc_fragColor/.test(text) && /void main\\s*\\(/.test(text))
      text = text.replace(/void main\\s*\\(\\s*(void)?\\s*\\)/, 'void drawnMain()') +
        '\\nvoid main() { drawnMain(); pc_fragColor = vec4( vec3( 5.0 / 255.0 ), 1.0 ); }';
    return source.call(this, s, text);
  };
  const clear = P.clearColor;
  P.clearColor = function () { return clear.call(this, 0, 0, 0, 1); };
  for (const name of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) {
    const draw = P[name];
    P[name] = function (...a) {
      const v = this.getParameter(this.VIEWPORT);
      const was = this.isEnabled(this.BLEND);
      if (v[2] !== v[3]) { this.enable(this.BLEND); this.blendFunc(this.ONE, this.ONE); }
      const out = draw.apply(this, a);
      if (!was) this.disable(this.BLEND);
      return out;
    };
  }
})()`;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({
  deviceScaleFactor: Number(ratio),
  isMobile: true,
  hasTouch: true,
  viewport: device === 'portrait' ? { width: 390, height: 844 } : { width: 844, height: 390 },
});
await context.addInitScript(
  `window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = ${process.env.WARM ? 'true' : 'false'};`,
);
await context.addInitScript(COUNT);
// While the player walks to UNTIL_Z nothing is drawn: at a software renderer's few frames a second
// they would run past the spot between two frames.
await context.addInitScript(`for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
  const draw = WebGL2RenderingContext.prototype[name];
  WebGL2RenderingContext.prototype[name] = function (...a) { if (!window.__blind) return draw.apply(this, a); };
}`);
if (process.env.OVERDRAW) await context.addInitScript(OVERDRAW);
await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
const page = await context.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
// A shader that fails to build draws nothing at all: easy to miss in a picture.
page.on('console', (m) => {
  if (/shader error|not compiled|not linked/i.test(m.text()))
    console.log('SHADER ERROR:', m.text().slice(0, 600));
});
await page.goto(
  `http://localhost:${process.env.PORT ?? 5373}/?quality=${process.env.QUALITY ?? 'medium'}&dynres=0&${query}`,
);
await page.getByTestId('age-confirm').click();
await page.getByTestId('display-name').fill('Ana');
await page.getByTestId('menu-single-player').click();
await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
await page.evaluate((wanted) => {
  const w = window as unknown as Handles;
  const { game } = w.__FCH__;
  w.__FCH_PHASE__ = wanted;
  const hold = () => {
    if (game.getState().phase !== wanted) game.setState({ phase: wanted, phaseClock: null });
  };
  game.subscribe(hold);
  hold();
}, phase);
await page.waitForTimeout(4500);
// TOUCH='[[x0,y0,x1,y1,ms],...]' drags a finger and holds it there, one gesture after another (the
// stick, a swipe to look round, a tap); UNTIL_Z=-9 lets go once the player is that far up the trail. FRAMES=1 saves a picture about every half second meanwhile.
const cdp = await context.newCDPSession(page);
let frame = 0;
const playerZ = () =>
  page.evaluate(() => {
    const s = (window as unknown as Handles).__FCH__.game.getState();
    return s.entities[s.localEntityId]?.transform?.z ?? 0;
  });
const blind = (on: boolean) =>
  page.evaluate((b) => void ((window as unknown as { __blind: boolean }).__blind = b), on);
if (process.env.UNTIL_Z) {
  // Until the shaders are built the page stalls, and a held finger would run on meanwhile.
  await page.waitForTimeout(15_000);
  await blind(true);
  await page.waitForTimeout(1500);
}
for (const [x0, y0, x1, y1, ms] of JSON.parse(process.env.TOUCH ?? '[]') as number[][]) {
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number[][]) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at.map(([x, y]) => ({ x: x!, y: y! })),
    });
  await touch('touchStart', [[x0!, y0!]]);
  for (let i = 1; i <= 8; i++)
    await touch('touchMove', [[x0! + ((x1! - x0!) * i) / 8, y0! + ((y1! - y0!) * i) / 8]]);
  const until = Date.now() + ms!;
  while (Date.now() < until) {
    if (process.env.UNTIL_Z && (await playerZ()) < Number(process.env.UNTIL_Z)) {
      // Held still while the first pictures draw; the camera catches up meanwhile.
      await page.evaluate(() => void ((window as unknown as Handles).__FCH_HOLD__ = true));
      console.log('let go at', await playerZ());
      await blind(false);
      // Still moving: the picture comes before the finger lifts.
      if (process.env.FRAMES)
        await page.screenshot({ path: out.replace('.png', '-f0.png'), timeout: 300_000 });
      break;
    }
    await page.waitForTimeout(process.env.UNTIL_Z ? 60 : 400);
    if (process.env.FRAMES && !process.env.UNTIL_Z)
      await page.screenshot({ path: out.replace('.png', `-f${frame++}.png`), timeout: 300_000 });
  }
  await touch('touchEnd', []);
  await page.waitForTimeout(600);
}
if (process.env.UNTIL_Z) {
  await blind(false);
  await page.waitForTimeout(4000);
}
if (process.env.TOUCH)
  console.log(
    'player at',
    await page.evaluate(() => {
      const s = (window as unknown as Handles).__FCH__.game.getState();
      return JSON.stringify(s.entities[s.localEntityId]?.transform);
    }),
  );
const { top, ...cost } = await page.evaluate(() => (window as unknown as Handles).__cost!);
console.log(out, JSON.stringify(cost));
dearest(top);
/** TOP=1 lists the dearest draws. */
function dearest(draws: Record<string, number> = {}): void {
  if (!process.env.TOP) return;
  const most = Object.entries(draws).sort((a, b) => b[1] - a[1]);
  for (const [kind, n] of most.slice(0, 26)) console.log(String(n).padStart(8), kind);
}
if (!process.env.NOMAIN) await page.screenshot({ path: out, timeout: 300_000 });
for (const [name, camera] of Object.entries(
  JSON.parse(process.env.CAMS ?? '{}') as Record<string, unknown>,
)) {
  await page.evaluate((c) => {
    const w = window as unknown as Handles;
    w.__FCH_CAPTURE_CAMERA__ = c;
    w.__FCH_HOLD__ = true;
  }, camera);
  await page.addStyleTag({
    content: '[data-testid=game-hud],[class*=touch],[class*=Touch]{visibility:hidden!important}',
  });
  await page.waitForTimeout(700);
  const { top, ...cost } = await page.evaluate(() => (window as unknown as Handles).__cost!);
  console.log(name, JSON.stringify(cost));
  dearest(top);
  if (process.env.COUNT) continue;
  await page.screenshot({ path: out.replace('.png', `-${name}.png`), timeout: 300_000 });
}
await browser.close();
