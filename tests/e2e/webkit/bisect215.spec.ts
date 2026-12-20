import { devices, test } from '@playwright/test';

// #215 bisect experiment (temporary, never merged): one run per variant, log the overlay.
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });
test.setTimeout(480_000);

const VARIANTS = ['quality=medium'];

for (const v of VARIANTS) {
  test(`variant ${v}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
    });
    await page.goto(`./?debug=gl&${v}`);
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-single-player').tap();
    await page.getByTestId('game-hud').waitFor({ timeout: 180_000 });
    await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 180_000 });
    const overlay = page.getByTestId('gl-debug-overlay');
    await page.waitForFunction(
      () => /frames ([2-9]\d|\d{3,})/.test(document.querySelector('[data-testid=gl-debug-overlay]')?.textContent ?? ''),
      null,
      { timeout: 180_000 },
    );
    await page.waitForTimeout(3000);
    const text = (await overlay.textContent()) ?? '';
    const luma = /luma ([\d.]+)/.exec(text)?.[1];

    const probe = await page.evaluate(() => {
      const x = (window as any).__x215;
      const r = x.renderer;
      const gl = r.getContext() as WebGL2RenderingContext;
      const read = (name: string, t: any) => {
        if (!t) return `${name}: none`;
        const fb = r.properties.get(t).__webglFramebuffer;
        const w = t.width, h = t.height;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        const f = new Float32Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, f);
        const err = gl.getError();
        let nan = 0, inf = 0, big = 0, max = 0, sum = 0, firstBad = -1;
        for (let i = 0; i < f.length; i++) {
          if ((i & 3) === 3) continue;
          const v = f[i]!;
          if (Number.isNaN(v)) { nan++; if (firstBad < 0) firstBad = i >> 2; }
          else if (!Number.isFinite(v)) { inf++; if (firstBad < 0) firstBad = i >> 2; }
          else { if (v > max) max = v; if (v > 100) big++; sum += v; }
        }
        const fx = firstBad < 0 ? '' : ` firstBad@(${firstBad % w},${Math.floor(firstBad / w)})`;
        return `${name}: ${w}x${h} samples=${t.samples} type=${t.texture.type} fbStatus=${st.toString(16)} glErr=${err} nan=${nan} inf=${inf} big=${big} max=${max.toFixed(2)} mean=${(sum / (w * h * 3)).toFixed(4)}${fx}`;
      };
      const out = [read('input', x.composer.inputBuffer), read('output', x.composer.outputBuffer)];
      const b = x.bloom;
      if (b) {
        out.push(read('lum', b.luminancePass.renderTarget));
        b.mipmapBlurPass.downsamplingMipmaps.forEach((m: any, i: number) => out.push(read(`down${i}`, m)));
        b.mipmapBlurPass.upsamplingMipmaps.forEach((m: any, i: number) => out.push(read(`up${i}`, m)));
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return out.join('\n');
    });

    const hunt = await page.evaluate(() => {
      const x = (window as any).__x215;
      const r = x.renderer;
      const gl = r.getContext() as WebGL2RenderingContext;
      const rp = x.composer.passes[0];
      const scene = rp.scene;
      const camera = rp.mainCamera ?? rp.camera;
      const target = x.composer.inputBuffer;
      const count = () => {
        r.setRenderTarget(target);
        r.clear();
        r.render(scene, camera);
        r.setRenderTarget(null);
        const fb = r.properties.get(target).__webglFramebuffer;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        const f = new Float32Array(target.width * target.height * 4);
        gl.readPixels(0, 0, target.width, target.height, gl.RGBA, gl.FLOAT, f);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        let n = 0;
        for (let i = 0; i < f.length; i += 4) if (Number.isNaN(f[i]! + f[i + 1]! + f[i + 2]!)) n++;
        return n;
      };
      const groups = new Map<string, any[]>();
      scene.traverseVisible((o: any) => {
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const m = mats[0];
        const prog = r.properties.get(m)?.currentProgram?.name ?? '';
        const key = `${m?.type}|${m?.name || '-'}|${prog}|${o.isInstancedMesh ? 'inst' : ''}${o.isSkinnedMesh ? 'skin' : ''}|${o.name || o.parent?.name || '-'}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(o);
      });
      const base = count();
      const out = [`baseline nan=${base} groups=${groups.size}`];
      const t0 = performance.now();
      for (const [key, objs] of groups) {
        if (performance.now() - t0 > 150_000) { out.push('time budget hit'); break; }
        for (const o of objs) o.visible = false;
        const n = count();
        for (const o of objs) o.visible = true;
        if (n < base) out.push(`hide [${key}] x${objs.length} -> nan=${n}`);
      }
      // Solo pass: each group alone.
      for (const [key, objs] of groups) {
        if (performance.now() - t0 > 200_000) { out.push('solo time budget hit'); break; }
        const hidden: any[] = [];
        for (const [, others] of groups) if (others !== objs) for (const o of others) { o.visible = false; hidden.push(o); }
        const n = count();
        for (const o of hidden) o.visible = true;
        if (n > 0) out.push(`solo [${key}] -> nan=${n}`);
      }
      return out.join('\n');
    });
    console.log(`HUNT\n${hunt}`);
    console.log(`PROBE [${v}]\n${probe}`);
    console.log(`RESULT [${v}] luma=${luma}\n${text}\nerrors: ${errors.slice(0, 8).join(' | ')}`);
    await page.screenshot({ path: `test-results-webkit/bisect-${v.replace(/[^a-z0-9]+/gi, '_')}.png` });
  });
}
