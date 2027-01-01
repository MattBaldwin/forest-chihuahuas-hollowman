import BuildingType from '../../types/building';

/**
 * The generator cabin (#485): four rooms round a middle wall, a front door and a back door, a
 * hiding place in every room. Coordinates are the building's own (metres, +z its front); the
 * forest lane's model (part B) is built to them.
 *
 *        z +5  ┌──────────────┬─────────┐
 *              │ living       │ kitchen │
 *   front door ╡  (-2, 5)     ┆ (1, 2.5)│
 *              ├──┄──────────┬┴──┄──────┤
 *              │ bedroom     ┆ back room╞ back door (5, -2.5)
 *        z -5  └─────────────┴──────────┘
 *             x -5           0          5
 */
export default BuildingType.define({
  id: 'building.generator-cabin',
  name: 'Generator Cabin',
  rooms: [
    { id: 'living', x: -2, z: 2.5, hx: 3, hz: 2.5 },
    { id: 'kitchen', x: 3, z: 2.5, hx: 2, hz: 2.5 },
    { id: 'bedroom', x: -2.5, z: -2.5, hx: 2.5, hz: 2.5 },
    { id: 'back-room', x: 2.5, z: -2.5, hx: 2.5, hz: 2.5 },
  ],
  doorways: [
    { a: 'outside', b: 'living', x: -2, z: 5 },
    { a: 'outside', b: 'back-room', x: 5, z: -2.5 },
    { a: 'living', b: 'kitchen', x: 1, z: 2.5 },
    { a: 'living', b: 'bedroom', x: -2.5, z: 0 },
    { a: 'kitchen', b: 'back-room', x: 3, z: 0 },
    { a: 'bedroom', b: 'back-room', x: 0, z: -2.5 },
  ],
  hides: [
    { room: 'living', x: -4.4, z: 4.2, form: 'CURTAIN' },
    { room: 'kitchen', x: 4.4, z: 4.4, form: 'WARDROBE' },
    { room: 'bedroom', x: -4, z: -4, form: 'UNDER_BED' },
    { room: 'bedroom', x: -0.7, z: -4.4, form: 'WARDROBE' },
    { room: 'back-room', x: 4.4, z: -4.4, form: 'CURTAIN' },
  ],
  task: 'building-task.generator',
  socket: { room: 'back-room', x: 2.5, z: -4.2 },
  itemSpots: [
    { room: 'kitchen', x: 4.2, z: 1 },
    { room: 'bedroom', x: -4.2, z: -1 },
    { room: 'living', x: -4.2, z: 1 },
    { room: 'kitchen', x: 2, z: 4.4 },
  ],
  chest: { room: 'bedroom', x: -1.2, z: -1, table: 'loot-table.cabin-chest' },
  stalker: 'enemy.cabin-stalker',
  outside: { x: -2, z: 8 },
  crewWait: { x: -3.5, z: 7.5 },
});
