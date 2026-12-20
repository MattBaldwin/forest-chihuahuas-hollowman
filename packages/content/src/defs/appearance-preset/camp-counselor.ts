import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.camp-counselor',
  name: 'Camp Counselor',
  description: 'Responsible for everyone. Carries the first-aid kit.',
  appearance: {
    bodyFrame: 'FEMININE',
    ageBand: 'YOUNG_ADULT',
    bodyType: 'AVERAGE',
    height: 1.72,
    skinTone: '#c68c63',
    face: 2,
    hair: { style: 'SHORT', color: '#3b2a1e' },
    facialHair: { style: 'NONE', color: '#3b2a1e' },
    clothing: { top: 'FLANNEL', bottom: 'CARGO_PANTS', footwear: 'HIKING_BOOTS' },
    colors: { primary: '#7a3b2e', secondary: '#4a4a3a', accent: '#c9a25a' },
  },
});
