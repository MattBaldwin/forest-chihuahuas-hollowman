import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.park-ranger',
  name: 'Park Ranger',
  description: 'Has walked these woods for years and never liked them at night.',
  appearance: {
    bodyFrame: 'FEMININE',
    ageBand: 'ADULT',
    bodyType: 'STURDY',
    height: 1.82,
    skinTone: '#a86b4c',
    face: 0,
    hair: { style: 'BUZZ', color: '#2a2a2a' },
    facialHair: { style: 'NONE', color: '#2a2a2a' },
    clothing: { top: 'FLANNEL', bottom: 'CARGO_PANTS', footwear: 'WORK_BOOTS' },
    colors: { primary: '#5b5a3a', secondary: '#3a3f35', accent: '#c9a25a' },
  },
});
