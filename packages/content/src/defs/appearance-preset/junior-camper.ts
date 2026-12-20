import AppearancePresetType from '../../types/appearance-preset';

export default AppearancePresetType.define({
  id: 'appearance-preset.junior-camper',
  name: 'Junior Camper',
  description: 'First summer away from home. Quick, and scared of the dark.',
  appearance: {
    bodyFrame: 'MASCULINE',
    ageBand: 'TEEN',
    bodyType: 'SLIGHT',
    height: 1.58,
    skinTone: '#e0ac8a',
    face: 1,
    hair: { style: 'MESSY', color: '#6b4a2b' },
    facialHair: { style: 'NONE', color: '#6b4a2b' },
    clothing: { top: 'HOODIE', bottom: 'SHORTS', footwear: 'SNEAKERS' },
    colors: { primary: '#3f5a4a', secondary: '#4a4f57', accent: '#c9a25a' },
  },
});
