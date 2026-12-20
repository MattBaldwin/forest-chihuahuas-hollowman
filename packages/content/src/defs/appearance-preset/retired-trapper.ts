import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.retired-trapper',
  name: 'Retired Trapper',
  description: 'Remembers the last time the forest went quiet like this.',
  appearance: {
    bodyFrame: 'MASCULINE',
    ageBand: 'ELDERLY',
    bodyType: 'SLIGHT',
    height: 1.7,
    skinTone: '#e8b796',
    face: 1,
    hair: { style: 'LONG', color: '#d6d6d6' },
    facialHair: { style: 'FULL_BEARD', color: '#d6d6d6' },
    clothing: { top: 'RAIN_JACKET', bottom: 'HIKING_PANTS', footwear: 'RUBBER_BOOTS' },
    colors: { primary: '#3d4a3a', secondary: '#4a3f35', accent: '#8a6a3a' },
  },
});
