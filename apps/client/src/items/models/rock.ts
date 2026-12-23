import { defineItemModel } from '../model';

/** A jagged, fist-sized chunk of rock (Poly Haven "Rock Moss Set 02", rock 08). */
export default defineItemModel({
  asset: 'models/items/rock',
  uses: ['models/items/rock'],
  build: (kit) => kit.scan('models/items/rock'),
  icon: { yaw: 290, pitch: 25, roll: 0 },
});
