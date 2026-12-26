import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import LightType from '../src/types/light';
import SoundType from '../src/types/sound';
import StartScenarioType from '../src/types/start-scenario';

/** A light that falters before it dies (#380), as content declares it. */
describe('lights that run low (#380)', () => {
  const content = loadGameContent();

  it('only a light with fuel declares a low line', () => {
    for (const light of content.all(LightType)) {
      if (light.low) expect(light.fuel, light.id).toBeDefined();
    }
  });

  it('the flashlight falters for its last minute, well inside a full battery', () => {
    const flashlight = content.require(LightType, 'light.flashlight');
    const lasts = flashlight.fuel!.capacity / flashlight.fuel!.drainPerSecond;
    expect(flashlight.low?.secondsLeft).toBe(60);
    expect(flashlight.low!.secondsLeft).toBeLessThan(lasts / 10);
  });

  it('its cues reuse the switch recording, lower', () => {
    const click = content.require(SoundType, 'sound.flashlight-click');
    for (const id of ['sound.flashlight-low', 'sound.flashlight-dies']) {
      const cue = content.require(SoundType, id);
      expect(cue.variations.map((v) => v.asset)).toEqual(click.variations.map((v) => v.asset));
      expect(cue.rate).toBeLessThan(1);
    }
  });

  it('the failing-flashlight start shines a few seconds, then falters for the whole low line', () => {
    const start = content.require(StartScenarioType, 'start-scenario.failing-flashlight');
    const flashlight = content.require(LightType, 'light.flashlight');
    const { capacity, drainPerSecond } = flashlight.fuel!;
    const seconds = (start.flashlightCharge * capacity) / drainPerSecond;
    const beforeLow = seconds - flashlight.low!.secondsLeft;
    // The sim runs while the game loads (about 10 s): enough left to see it turn low after.
    expect(beforeLow).toBeGreaterThan(12);
    expect(beforeLow).toBeLessThan(20);
    expect(start.phase).toBe('NIGHT');
  });
});
