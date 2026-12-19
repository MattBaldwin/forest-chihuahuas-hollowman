import type { LookSettings } from '../engine/look/look-settings';
import { DEFAULT_LOOK, mergeLook } from '../engine/look/look-settings';

/**
 * lil-gui panel over the live look settings, with JSON export/import.
 * Loaded only in the dev-only look-dev scene.
 */
/** Copy every value of `source` into `target` in place (the panel is bound to `target`'s objects). */
function assignDeep(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(source)) {
    if (typeof v === 'object' && v !== null)
      assignDeep(target[k] as Record<string, unknown>, v as Record<string, unknown>);
    else target[k] = v;
  }
}

export async function createTweakPanel(look: LookSettings) {
  const replace = (next: LookSettings) =>
    assignDeep(
      look as unknown as Record<string, unknown>,
      next as unknown as Record<string, unknown>,
    );
  const { default: GUI } = await import('lil-gui');
  const gui = new GUI({ title: 'Look-dev (H to hide)' });
  const fog = gui.addFolder('Fog');
  fog.add(look.fog, 'density', 0, 0.2, 0.001);
  fog.add(look.fog, 'heightFalloff', 0, 2, 0.01).name('height falloff');
  fog.add(look.fog, 'brightness', 0, 1, 0.01);
  fog.add(look.fog, 'fireTint', 0, 1, 0.01).name('amber in light');
  const moon = gui.addFolder('Moonlight');
  moon.add(look.moon, 'kelvin', 4000, 12000, 50);
  moon.add(look.moon, 'intensity', 0, 3, 0.01);
  moon.add(look.moon, 'skyIntensity', 0, 1, 0.01).name('sky (cold)');
  moon.add(look.moon, 'cloudShade', 0, 1, 0.01).name('cloud shade');
  const sky = gui.addFolder('Sky');
  sky.add(look.sky, 'cloudCover', 0, 1, 0.01).name('cloud cover');
  sky.add(look.sky, 'cloudSpeed', 0, 0.1, 0.001).name('cloud speed');
  sky.add(look.sky, 'stars', 0, 2, 0.01);
  sky.add(look.sky, 'moonBrightness', 0, 0.84, 0.01).name('moon');
  sky.add(look.sky, 'horizon', 0, 3, 0.01).name('treeline band');
  const fire = gui.addFolder('Fire');
  fire.add(look.fire, 'kelvin', 1000, 4000, 50);
  fire.add(look.fire, 'intensity', 0, 100, 0.5);
  fire.add(look.fire, 'radius', 2, 30, 0.5).name('light radius (m)');
  fire.add(look.fire, 'flicker', 0, 2, 0.05);
  const flash = gui.addFolder('Flashlight');
  flash.add(look.flashlight, 'intensity', 0, 5000, 10).name('intensity (cd)');
  flash.add(look.flashlight, 'angleDeg', 5, 45, 0.5).name('cone (deg)');
  flash.add(look.flashlight, 'range', 5, 60, 1);
  flash.add(look.flashlight, 'dust', 0, 1, 0.05).name('dust motes');
  const post = gui.addFolder('Post');
  post.add(look.post, 'bloomIntensity', 0, 3, 0.01).name('bloom');
  post.add(look.post, 'bloomThreshold', 0, 3, 0.01).name('bloom threshold');
  post.add(look.post, 'grain', 0, 0.5, 0.005);
  post.add(look.post, 'vignette', 0, 1, 0.01);
  post.add(look.post, 'scareAberration', 0, 0.03, 0.0005).name('scare aberration');
  post.add(look.post, 'exposure', 0.2, 3, 0.01);
  const grade = post.addFolder('Grade (LUT)');
  grade.add(look.post.grade, 'saturation', 0, 1.5, 0.01);
  grade.add(look.post.grade, 'contrast', 0.5, 1.5, 0.01);
  for (const c of ['r', 'g', 'b'] as const)
    grade.add(look.post.grade.shadowTint, c, -0.1, 0.1, 0.001).name(`shadow ${c}`);
  for (const c of ['r', 'g', 'b'] as const)
    grade.add(look.post.grade.highlightTint, c, 0.7, 1.3, 0.005).name(`highlight ${c}`);

  const actions = {
    exportJson: () => {
      const json = JSON.stringify(look, null, 2);
      void navigator.clipboard?.writeText(json).catch(() => {});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = 'look.json';
      a.click();
      URL.revokeObjectURL(a.href);
    },
    importJson: () => {
      const text = prompt('Paste look JSON');
      if (!text) return;
      try {
        replace(mergeLook(look, JSON.parse(text)));
        gui.controllersRecursive().forEach((c) => c.updateDisplay());
      } catch {
        alert('That is not valid JSON.');
      }
    },
    reset: () => {
      replace(mergeLook(look, DEFAULT_LOOK));
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    },
  };
  gui.add(actions, 'exportJson').name('Export JSON (copy + download)');
  gui.add(actions, 'importJson').name('Import JSON');
  gui.add(actions, 'reset').name('Reset to defaults');
  return gui;
}
