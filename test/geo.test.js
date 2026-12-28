import test from 'node:test';
import assert from 'node:assert/strict';
import { latLonToWorld, worldToLatLon, tileCoordsForWorld, tileBoundsLatLon, tilePriority } from '../src/geo.js';

test('lat/lon conversion round-trips', () => {
  const world = latLonToWorld(51.1792, 7.1807);
  const back = worldToLatLon(world.x, world.z);
  assert.ok(Math.abs(back.lat - 51.1792) < 1e-9);
  assert.ok(Math.abs(back.lon - 7.1807) < 1e-9);
});

test('tile coordinates use floor for negative positions', () => {
  assert.deepEqual(tileCoordsForWorld(-1, 701), { tx: -1, tz: 1 });
});

test('tile bounds are ordered', () => {
  const b = tileBoundsLatLon(-2, 3);
  assert.ok(b.south < b.north);
  assert.ok(b.west < b.east);
});

test('tiles in driving direction are prioritized', () => {
  const player = { x: 0, z: 0 };
  const ahead = tilePriority(0, 2, player, 0, 20);
  const behind = tilePriority(0, -3, player, 0, 20);
  assert.ok(ahead < behind);
});
