import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.groundskeeper',
  name: 'Groundskeeper',
  description: 'Fixes everything at camp, and keeps the old shed locked.',
  appearance: {
    bodyFrame: 'FEMININE',
    ageBand: 'MIDDLE_AGED',
    bodyType: 'STURDY',
    height: 1.76,
    skinTone: '#d9a066',
    face: 2,
    hair: { style: 'SHORT', color: '#6e6e6e' },
    facialHair: { style: 'NONE', color: '#6e6e6e' },
    clothing: { top: 'SWEATER', bottom: 'OVERALLS', footwear: 'WORK_BOOTS' },
    colors: { primary: '#3a4a5a', secondary: '#5a4a32', accent: '#c9a25a' },
  },
});
