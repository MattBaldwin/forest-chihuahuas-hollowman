import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.backpacker',
  name: 'Backpacker',
  description: 'Was only passing through when the trail closed behind them.',
  appearance: {
    bodyFrame: 'MASCULINE',
    ageBand: 'YOUNG_ADULT',
    bodyType: 'SLIGHT',
    height: 1.69,
    skinTone: '#f1c27d',
    face: 3,
    hair: { style: 'BUN', color: '#a0522d' },
    facialHair: { style: 'NONE', color: '#a0522d' },
    clothing: { top: 'VEST', bottom: 'HIKING_PANTS', footwear: 'HIKING_BOOTS' },
    colors: { primary: '#4b5d3a', secondary: '#5a4a3a', accent: '#b5651d' },
  },
});
