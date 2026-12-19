// Bundled by physics.worker.test.ts and run inside a browser Web Worker.
import { PhysicsWorld, GRAVITY } from '../src/physics/physics-world';
import { initPhysics } from '../src/physics/rapier';
import { FLAT_GROUND } from '../src/physics/static-world';

void initPhysics().then(() => {
  const physics = new PhysicsWorld(0.05);
  physics.addStaticWorld(FLAT_GROUND);
  physics.step();
  physics.addCharacter(1, { x: 0, y: 3, z: 0 });
  let vy = 0;
  let result = { x: 0, y: 0, z: 0, grounded: false };
  for (let i = 0; i < 40; i++) {
    vy += GRAVITY * 0.05;
    result = physics.moveCharacter(1, { x: 0.1, y: vy * 0.05, z: 0 });
    if (result.grounded && vy < 0) vy = 0;
    physics.step();
  }
  (globalThis as unknown as { postMessage(v: unknown): void }).postMessage(result);
});
