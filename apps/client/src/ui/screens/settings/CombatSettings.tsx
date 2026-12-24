import { IMPACT_EFFECT_LEVELS, type ImpactEffectLevel } from '../../../combat-fx/impact-feel';
import { useApp } from '../../app-context';
import { SegmentedRow, SettingsSection, SwitchRow } from './controls';

const IMPACT_OPTIONS = IMPACT_EFFECT_LEVELS.map((level) => ({
  value: level,
  label: level[0] + level.slice(1).toLowerCase(),
}));

/**
 * Combat presentation settings (#40), drawn with the Settings panel's controls (#213):
 * **Reduce gore** (minimal blood, no dismemberment and a fade when downed, for every character)
 * and **Camera shake and hit-stop** (Full, Reduced or Off). Shown on every device.
 */
export function CombatSettings() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  return (
    <SettingsSection title="Combat" testId="settings-combat">
      <SwitchRow
        label="Reduce gore"
        checked={settings.reduceGore}
        testId="settings-reduce-gore"
        onChange={(reduceGore) => update({ reduceGore })}
      />
      <SegmentedRow
        label="Camera shake and hit-stop"
        options={IMPACT_OPTIONS}
        value={settings.impactEffects}
        testId="settings-impact-effects"
        onChange={(impactEffects: ImpactEffectLevel) => update({ impactEffects })}
      />
    </SettingsSection>
  );
}
