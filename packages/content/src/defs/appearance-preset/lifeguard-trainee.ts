import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.lifeguard-trainee',
  name: 'Lifeguard Trainee',
  description: 'Knows the lake trails and swims better than anyone in camp.',
  appearance: {
    bodyFrame: 'FEMININE',
    ageBand: 'TEEN',
    bodyType: 'AVERAGE',
    height: 1.66,
    skinTone: '#8d5524',
    face: 4,
    hair: { style: 'PONYTAIL', color: '#1f1612' },
    facialHair: { style: 'NONE', color: '#1f1612' },
    clothing: { top: 'RAIN_JACKET', bottom: 'SHORTS', footwear: 'SNEAKERS' },
    colors: { primary: '#8a2f2a', secondary: '#2f3b4a', accent: '#e4e8ea' },
  },
});
