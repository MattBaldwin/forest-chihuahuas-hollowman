import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.camp-cook',
  name: 'Camp Cook',
  description: 'Feeds the whole camp. Swings a cleaver like they mean it.',
  appearance: {
    bodyFrame: 'MASCULINE',
    ageBand: 'ADULT',
    bodyType: 'HEAVY',
    height: 1.78,
    skinTone: '#6f4e37',
    face: 5,
    hair: { style: 'SHORT', color: '#1a1410' },
    facialHair: { style: 'BEARD', color: '#1a1410' },
    clothing: { top: 'TSHIRT', bottom: 'JEANS', footwear: 'RUBBER_BOOTS' },
    colors: { primary: '#d8d2c4', secondary: '#2f3b4a', accent: '#9b1616' },
  },
});
