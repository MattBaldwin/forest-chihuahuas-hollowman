import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ChatEntry } from '../src/comms/comms-store';
import { TOUCH_FEED_LINES, TOUCH_LINE_MS, idleLines } from '../src/ui/screens/comms/ChatPanel';
import { InventoryView } from '../src/ui/screens/inventory/InventoryScreen';
import { XP_QUIET_MS, XpHudView, xpAwake } from '../src/ui/screens/xp/XpHud';

/* #296 round 3: the compact touch chat feed, the XP bar's show-and-go, and the level's new home. */

const src = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), 'utf8');

const line = (messageId: number, receivedAt: number): ChatEntry => ({
  messageId,
  playerId: 'p',
  displayName: 'Bea',
  text: `line ${messageId}`,
  receivedAt,
});

describe('touch chat feed', () => {
  const lines = [1, 2, 3, 4].map((id) => line(id, 1000));

  it('shows at most two lines with touch controls, the newest', () => {
    expect(TOUCH_FEED_LINES).toBe(2);
    expect(idleLines(lines, 2000, true).map((l) => l.messageId)).toEqual([3, 4]);
    // The mouse-and-keyboard log keeps its longer list.
    expect(idleLines(lines, 2000, false).length).toBeGreaterThan(2);
  });

  it('fades old lines out of the feed', () => {
    expect(idleLines([line(1, 0), line(2, 20_000)], 21_000, true).map((l) => l.messageId)).toEqual([
      2,
    ]);
  });

  it('keeps a touch line only a few seconds (#296 round 5 review), the desktop log longer', () => {
    expect(TOUCH_LINE_MS).toBeLessThanOrEqual(6_000);
    expect(idleLines([line(1, 0)], TOUCH_LINE_MS - 1, true)).toHaveLength(1);
    expect(idleLines([line(1, 0)], TOUCH_LINE_MS, true)).toHaveLength(0);
    expect(idleLines([line(1, 0)], TOUCH_LINE_MS, false)).toHaveLength(1);
  });

  it('sits at the top left under the code and the XP bar, up to two lines a message on the panel', () => {
    const css = src('ui/screens/comms/comms.module.css');
    const feed = css.slice(css.indexOf(".hud[data-feed='top'][data-open='false']"));
    expect(feed).toMatch(/top: calc\([^;]*--hud-left-top[^;]*--hud-xp-height/);
    // Under the vitals card and the code (#337), and upright under the top-right row too.
    const hud = src('ui/screens/GameHud.module.css');
    expect(hud).toMatch(/--hud-code-top: var\(--hud-vitals-height, 0px\)/);
    expect(hud).toMatch(
      /--hud-left-top: max\(\s*calc\(var\(--hud-code-top\) \+ var\(--hud-code-height, 0px\)\),\s*var\(--hud-row-clear\)\s*\)/,
    );
    // 10 pt inside the safe area's left edge (#296 round 4).
    expect(feed).toMatch(
      /left: max\(var\(--space-5\), calc\(env\(safe-area-inset-left\) \+ var\(--hud-safe-gap\)\)\)/,
    );
    const one = feed.slice(feed.indexOf(".hud[data-feed='top'] .hudLog .line"));
    // #296 round 4: wraps to two lines (never cut off mid-word with an ellipsis), then fades.
    expect(one).toContain('-webkit-line-clamp: 2');
    expect(one).toContain('white-space: normal');
    expect(one).toMatch(/animation: feed-fade 12s/);
    expect(one).toContain('var(--hud-panel-bg)');
    // Its buttons are round, in the top-right row.
    expect(css).toMatch(/\.dockRound \.iconButton \{[^}]*border-radius: 50%/);
    expect(src('ui/screens/GameHud.tsx')).toContain(
      '<CommsHud dockSlot={touch ? commsSlot : null} />',
    );
  });
});

describe('XP bar shows when XP changes, then is gone', () => {
  it('is shown for a few seconds after waking, then not at all', () => {
    expect(xpAwake(0, 0)).toBe(true);
    expect(xpAwake(XP_QUIET_MS - 1, 0)).toBe(true);
    expect(xpAwake(XP_QUIET_MS, 0)).toBe(false);
  });

  it('no longer wakes on a key or a touch', () => {
    const hud = src('ui/screens/xp/XpHud.tsx');
    expect(hud).not.toMatch(/addEventListener\('(keydown|touchstart)'/);
  });

  it('is hidden, not faded to a ghost, when not shown', () => {
    const css = src('ui/screens/xp/XpHud.module.css');
    expect(css).toMatch(/\.xp\[data-shown='false'\] \{[^}]*opacity: 0;[^}]*visibility: hidden/);
    const html = renderToStaticMarkup(
      <XpHudView
        progression={{ xp: 132, level: 2, levelXp: 60, nextLevelXp: 180 }}
        gain={null}
        shown={false}
        touch
      />,
    );
    expect(html).toContain('data-shown="false"');
  });

  it('draws its bar inside the HUD panel, labels at least 12 px', () => {
    const html = renderToStaticMarkup(
      <XpHudView
        progression={{ xp: 132, level: 2, levelXp: 60, nextLevelXp: 180 }}
        gain={null}
        shown
        touch
      />,
    );
    expect(html).toMatch(/class="hud-legible [^"]*"[^>]*data-testid="xp-bar"/);
    const tokens = src('ui/tokens.css');
    const xs = Number(tokens.match(/--font-size-xs:\s*([\d.]+)rem/)![1]) * 16;
    expect(xs).toBeGreaterThanOrEqual(12);
  });

  it('the level lives in the pack screen', () => {
    const html = renderToStaticMarkup(
      <InventoryView
        inventory={{ capacity: 4, slots: [null, null, null, null] }}
        equipment={null}
        stats={null}
        mode="SINGLE_PLAYER"
        paused={false}
        lastRefusal={null}
        level={3}
      />,
    );
    expect(html).toContain('data-testid="inventory-level"');
    expect(html).toContain('Level 3');
  });
});

describe('one panel everywhere', () => {
  it('the HUD text panel has 12 pt sides and 8 pt above and below', () => {
    const tokens = src('ui/tokens.css');
    expect(tokens).toMatch(/--hud-panel-pad-x: 12px/);
    expect(tokens).toMatch(/--hud-panel-pad-y: 8px/);
    const global = src('ui/global.css');
    expect(global).toMatch(
      /\.hud-legible \{[^}]*padding: var\(--hud-panel-pad-y\) var\(--hud-panel-pad-x\);[^}]*background: var\(--hud-panel-bg\)/,
    );
    // The interact tag uses the same panel colour.
    expect(src('ui/screens/InteractPrompt.module.css')).toContain('var(--hud-panel-bg');
  });

  it('keeps the clock one height on touch, so the row under it never moves', () => {
    expect(src('ui/screens/GameHud.module.css')).toMatch(
      /\.topRight\[data-touch='true'\] \.clock \{[^}]*height: var\(--hud-clock-block\)/,
    );
  });
});

describe('aim dot targets (#296 round 4)', () => {
  it('marks a foe with a diamond in ember, a use with the round amber dot: shape, not only colour', () => {
    const css = src('ui/screens/GameHud.module.css');
    const foe = css.slice(css.indexOf('.foeMark {'));
    const foeRule = foe.slice(0, foe.indexOf('}'));
    expect(foeRule).toMatch(/rotate\(45deg\)/);
    expect(foeRule).toMatch(/border-radius: 2px/);
    expect(foeRule).toMatch(/--color-ember/);
    const use = css.slice(css.indexOf(".reticle[data-touch='true'][data-target='use'] {"));
    const useRule = use.slice(0, use.indexOf('}'));
    expect(useRule).not.toMatch(/rotate/);
    expect(useRule).not.toMatch(/border-radius/);
  });

  it('the idle touch dot: pale, half transparent, no ring (#397 blind review, rule 3, over round 12 H)', () => {
    // Round 12 H kept a solid dark outline round it; the blind review read that as a marker's
    // end. Its colours are checked rule by rule in aim-dot-look.test.ts.
    const css = src('ui/screens/GameHud.module.css');
    const base = css.slice(css.indexOf('.reticle {'));
    const baseRule = base.slice(0, base.indexOf('}'));
    expect(baseRule).toMatch(/background: rgb\(232 236 240 \/ 55%\)/);
    expect(baseRule).toMatch(/box-shadow: none/);
    const idle = css.slice(css.indexOf(".reticle[data-touch='true'] {"));
    const rule = idle.slice(0, idle.indexOf('}'));
    // Quiet by its fill, never by fading the whole mark; no pale glow round it.
    expect(rule).toMatch(/opacity: 1;/);
    expect(rule).not.toMatch(/box-shadow/);
    expect(rule).not.toMatch(/rgb\(201 216 230/);
  });
});
