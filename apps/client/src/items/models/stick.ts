import { defineItemModel } from '../model';

/** A stout dead branch (Poly Haven "Dry Branches Medium 01", branch C). */
export default defineItemModel({
  asset: 'models/items/stick',
  uses: ['models/items/stick'],
  build: (kit) => kit.scan('models/items/stick'),
  icon: { yaw: 90, pitch: 15, roll: -35 },
});
