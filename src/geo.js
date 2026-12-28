export const ORIGIN = Object.freeze({ lat: 51.2562, lon: 7.1508 });
export const TILE_SIZE = 700;
const METERS_PER_DEG_LAT = 111_320;
const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos(ORIGIN.lat * Math.PI / 180);

export function latLonToWorld(lat, lon) {
  return {
    x: (lon - ORIGIN.lon) * metersPerDegLon,
    z: (ORIGIN.lat - lat) * METERS_PER_DEG_LAT
  };
}

export function worldToLatLon(x, z) {
  return {
    lat: ORIGIN.lat - z / METERS_PER_DEG_LAT,
    lon: ORIGIN.lon + x / metersPerDegLon
  };
}

export function tileCoordsForWorld(x, z) {
  return { tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) };
}

export function tileKey(tx, tz) { return `${tx}:${tz}`; }

export function tileCenter(tx, tz) {
  return { x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE };
}

export function tileBoundsLatLon(tx, tz, paddingMeters = 35) {
  const minX = tx * TILE_SIZE - paddingMeters;
  const maxX = (tx + 1) * TILE_SIZE + paddingMeters;
  const minZ = tz * TILE_SIZE - paddingMeters;
  const maxZ = (tz + 1) * TILE_SIZE + paddingMeters;
  const northWest = worldToLatLon(minX, minZ);
  const southEast = worldToLatLon(maxX, maxZ);
  return {
    south: southEast.lat,
    west: northWest.lon,
    north: northWest.lat,
    east: southEast.lon
  };
}

export function tilePriority(tx, tz, player, heading, speed = 0) {
  const center = tileCenter(tx, tz);
  const dx = center.x - player.x;
  const dz = center.z - player.z;
  const distance = Math.hypot(dx, dz);
  const forwardX = Math.sin(heading);
  const forwardZ = Math.cos(heading);
  const alignment = distance < 1 ? 1 : (dx * forwardX + dz * forwardZ) / distance;
  const lookAheadBonus = Math.max(0, alignment) * (260 + Math.min(420, Math.abs(speed) * 9));
  const behindPenalty = alignment < -0.35 && distance > TILE_SIZE * 0.75 ? 520 : 0;
  return distance - lookAheadBonus + behindPenalty;
}

export function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

export function seededRandom(seed) {
  let state = Math.floor(seed * 4294967295) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}
