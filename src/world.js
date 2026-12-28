import * as THREE from 'three';
import { TILE_SIZE, tileBoundsLatLon, tileCenter, tileCoordsForWorld, tileKey, tilePriority, latLonToWorld, hashString, seededRandom } from './geo.js';

const ROAD_WIDTHS = {
  motorway: 15, motorway_link: 8, trunk: 13, trunk_link: 8,
  primary: 11, primary_link: 7.5, secondary: 9.5, secondary_link: 7,
  tertiary: 8.5, tertiary_link: 6.5, residential: 7, unclassified: 6.5,
  living_street: 5.5, service: 4.5, pedestrian: 5, footway: 2.2,
  path: 2, cycleway: 2.4, track: 3.5, steps: 2
};
const DRIVABLE = new Set(['motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','residential','unclassified','living_street','service']);
const BUILDING_COLORS = [0xb8a58e,0xa9826b,0xc7b299,0x9c6f5d,0xb59b83,0x8f8a80,0xc0a184,0xa66a55,0xd0c2ae,0x7f746c];
const ROOF_COLORS = [0x4b403d,0x5d4038,0x3e444a,0x6b4a3d,0x51463f];

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    // Shared materials are intentionally not disposed.
  });
}

function geometryFromArrays(positions, normals, colors, uvs, indices, facades = null) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (facades) geometry.setAttribute('aFacade', new THREE.Float32BufferAttribute(facades, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function pushQuad(arrays, a, b, c, d, normal, color, uvScale = 1, facade = 1) {
  const start = arrays.positions.length / 3;
  const points = [a, b, c, d];
  const uvs = [[0,0],[1,0],[1,1],[0,1]];
  for (let i = 0; i < 4; i++) {
    arrays.positions.push(points[i].x, points[i].y, points[i].z);
    arrays.normals.push(normal.x, normal.y, normal.z);
    if (arrays.colors) arrays.colors.push(color.r, color.g, color.b);
    if (arrays.uvs) arrays.uvs.push(uvs[i][0] * uvScale, uvs[i][1] * uvScale);
    if (arrays.facades) arrays.facades.push(facade);
  }
  arrays.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

function ribbonGeometry(points, width, y) {
  const positions = [], normals = [], uvs = [], indices = [];
  let distance = 0;
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    if (i > 0) distance += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    const nx = -dz, nz = dx;
    const half = width / 2;
    positions.push(points[i].x + nx * half, y, points[i].z + nz * half);
    positions.push(points[i].x - nx * half, y, points[i].z - nz * half);
    normals.push(0,1,0, 0,1,0);
    uvs.push(0, distance / 12, 1, distance / 12);
    if (i > 0) {
      const a = (i - 1) * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  return geometryFromArrays(positions, normals, null, uvs, indices);
}

function polygonArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area / 2;
}

function cleanPolygon(points) {
  const result = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.z - last.z) > 0.35) result.push(point);
  }
  if (result.length > 1) {
    const first = result[0], last = result[result.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < 0.5) result.pop();
  }
  return result.slice(0, 96);
}

function addFlatPolygon(arrays, points, y, color) {
  const clean = cleanPolygon(points);
  if (clean.length < 3 || Math.abs(polygonArea(clean)) < 4) return;
  const contour = clean.map(p => new THREE.Vector2(p.x, p.z));
  let faces;
  try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch { return; }
  const start = arrays.positions.length / 3;
  for (const p of clean) {
    arrays.positions.push(p.x, y, p.z);
    arrays.normals.push(0, 1, 0);
    if (arrays.colors) arrays.colors.push(color.r, color.g, color.b);
    if (arrays.uvs) arrays.uvs.push(p.x / 12, p.z / 12);
    if (arrays.facades) arrays.facades.push(0);
  }
  for (const face of faces) arrays.indices.push(start + face[0], start + face[2], start + face[1]);
}

function addBuilding(arrays, footprint, height, seed) {
  const points = cleanPolygon(footprint);
  if (points.length < 3) return null;
  const area = polygonArea(points);
  if (Math.abs(area) < 12) return null;
  const ordered = area < 0 ? [...points].reverse() : points;
  const wallColor = new THREE.Color(BUILDING_COLORS[Math.floor(seed * BUILDING_COLORS.length) % BUILDING_COLORS.length]);
  wallColor.offsetHSL((seed - 0.5) * 0.018, 0, (seed - 0.5) * 0.055);
  const roofColor = new THREE.Color(ROOF_COLORS[Math.floor(seed * 997) % ROOF_COLORS.length]);
  let perimeter = 0;

  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % ordered.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.4) continue;
    const normal = new THREE.Vector3(dz / length, 0, -dx / length);
    const start = arrays.positions.length / 3;
    const corners = [
      { x: a.x, y: 0, z: a.z }, { x: b.x, y: 0, z: b.z },
      { x: b.x, y: height, z: b.z }, { x: a.x, y: height, z: a.z }
    ];
    const u0 = perimeter / 3.2;
    const u1 = (perimeter + length) / 3.2;
    const wallUvs = [[u0,0],[u1,0],[u1,height/3.1],[u0,height/3.1]];
    for (let j = 0; j < 4; j++) {
      arrays.positions.push(corners[j].x, corners[j].y, corners[j].z);
      arrays.normals.push(normal.x, normal.y, normal.z);
      arrays.colors.push(wallColor.r, wallColor.g, wallColor.b);
      arrays.uvs.push(wallUvs[j][0], wallUvs[j][1]);
      arrays.facades.push(1);
    }
    arrays.indices.push(start, start + 2, start + 1, start, start + 3, start + 2);
    perimeter += length;
  }

  addFlatPolygon(arrays, ordered, height, roofColor);
  const xs = ordered.map(p => p.x), zs = ordered.map(p => p.z);
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
    height
  };
}

function mergeGeometries(geometries) {
  const valid = geometries.filter(Boolean);
  if (!valid.length) return null;
  let vertexCount = 0, indexCount = 0;
  for (const geometry of valid) {
    vertexCount += geometry.attributes.position.count;
    indexCount += geometry.index ? geometry.index.count : geometry.attributes.position.count;
  }
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(indexCount);
  let vertexOffset = 0, indexOffset = 0;
  for (const geometry of valid) {
    const count = geometry.attributes.position.count;
    positions.set(geometry.attributes.position.array, vertexOffset * 3);
    normals.set(geometry.attributes.normal.array, vertexOffset * 3);
    if (geometry.attributes.uv) uvs.set(geometry.attributes.uv.array, vertexOffset * 2);
    if (geometry.index) {
      const source = geometry.index.array;
      for (let i = 0; i < source.length; i++) indices[indexOffset + i] = source[i] + vertexOffset;
      indexOffset += source.length;
    } else {
      for (let i = 0; i < count; i++) indices[indexOffset + i] = i + vertexOffset;
      indexOffset += count;
    }
    vertexOffset += count;
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  return merged;
}

export class TileManager {
  constructor(scene, materials, options = {}) {
    this.scene = scene;
    this.materials = materials;
    this.viewDistance = options.viewDistance ?? 1500;
    this.onStatus = options.onStatus ?? (() => {});
    this.tiles = new Map();
    this.queue = [];
    this.queued = new Set();
    this.loading = new Set();
    this.failedAt = new Map();
    this.maxConcurrent = 2;
    this.lastCenterKey = '';
    this.frame = 0;
    this.endpoints = [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter'
    ];
  }

  setViewDistance(value) {
    this.viewDistance = value;
    this.lastCenterKey = '';
  }

  update(player, heading, speed) {
    this.frame++;
    const { tx, tz } = tileCoordsForWorld(player.x, player.z);
    const centerKey = `${tx}:${tz}:${Math.round(this.viewDistance / 100)}`;
    if (centerKey !== this.lastCenterKey || this.frame % 90 === 0) {
      this.lastCenterKey = centerKey;
      this.#refreshQueue(tx, tz, player, heading, speed);
    } else if (this.queue.length > 1 && this.frame % 18 === 0) {
      this.queue.sort((a, b) => tilePriority(a.tx, a.tz, player, heading, speed) - tilePriority(b.tx, b.tz, player, heading, speed));
    }

    while (this.loading.size < this.maxConcurrent && this.queue.length) {
      const next = this.queue.shift();
      this.queued.delete(next.key);
      if (this.tiles.has(next.key) || this.loading.has(next.key)) continue;
      this.loading.add(next.key);
      this.#loadTile(next.tx, next.tz)
        .catch((error) => console.warn('Tile konnte nicht geladen werden', next.key, error))
        .finally(() => {
          this.loading.delete(next.key);
          this.#emitStatus();
        });
    }

    const unloadDistance = this.viewDistance + TILE_SIZE * 1.15;
    for (const [key, tile] of this.tiles) {
      const center = tileCenter(tile.tx, tile.tz);
      const distance = Math.hypot(center.x - player.x, center.z - player.z);
      tile.group.visible = distance < this.viewDistance + TILE_SIZE * 0.72;
      if (distance > unloadDistance) {
        this.scene.remove(tile.group);
        disposeObject(tile.group);
        this.tiles.delete(key);
      }
    }
  }

  #refreshQueue(centerTx, centerTz, player, heading, speed) {
    const radius = Math.max(1, Math.ceil(this.viewDistance / TILE_SIZE));
    const desired = [];
    for (let tx = centerTx - radius; tx <= centerTx + radius; tx++) {
      for (let tz = centerTz - radius; tz <= centerTz + radius; tz++) {
        const center = tileCenter(tx, tz);
        const distance = Math.hypot(center.x - player.x, center.z - player.z);
        const priority = tilePriority(tx, tz, player, heading, speed);
        // Behind the player only the immediate surroundings are kept; ahead is preloaded.
        if (distance > this.viewDistance && priority > this.viewDistance) continue;
        desired.push({ tx, tz, key: tileKey(tx, tz), priority });
      }
    }
    desired.sort((a, b) => a.priority - b.priority);
    this.queue = [];
    this.queued.clear();
    const now = performance.now();
    for (const item of desired) {
      if (this.tiles.has(item.key) || this.loading.has(item.key)) continue;
      const failed = this.failedAt.get(item.key);
      if (failed && now - failed < 45000) continue;
      this.queue.push(item);
      this.queued.add(item.key);
    }
    this.#emitStatus();
  }

  #emitStatus() {
    this.onStatus({
      loaded: this.tiles.size,
      loading: this.loading.size,
      queued: this.queue.length
    });
  }

  async #loadTile(tx, tz) {
    const key = tileKey(tx, tz);
    let data = null;
    let source = 'OpenStreetMap';
    try {
      data = await this.#fetchOsm(tx, tz);
    } catch (error) {
      console.warn('OSM nicht erreichbar, Ersatzwelt wird erzeugt', key, error);
      source = 'Offline-Ersatz';
      this.failedAt.set(key, performance.now());
    }
    const tile = data ? this.#buildOsmTile(tx, tz, data) : this.#buildFallbackTile(tx, tz);
    tile.source = source;
    this.tiles.set(key, tile);
    this.scene.add(tile.group);
    this.#emitStatus();
  }

  async #fetchOsm(tx, tz) {
    const bounds = tileBoundsLatLon(tx, tz, 45);
    const bbox = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
    const query = `[out:json][timeout:25];(
      way["highway"](${bbox});
      way["building"](${bbox});
      way["leisure"~"park|pitch|playground|garden"](${bbox});
      way["landuse"~"grass|forest|meadow|residential|commercial|industrial"](${bbox});
      way["natural"~"water|wood|grassland"](${bbox});
      way["waterway"](${bbox});
      way["railway"](${bbox});
      node["natural"="tree"](${bbox});
      node["highway"="street_lamp"](${bbox});
    );out geom tags;`;
    const cacheKey = `https://bergisches-dreieck-drive.local/osm/${tx}/${tz}/v3`;

    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await caches.open('bergisches-dreieck-osm-v3');
        const cached = await cache.match(cacheKey);
        if (cached) return await cached.json();
      } catch { /* Cache is optional. */ }
    }

    let lastError = null;
    for (const endpoint of this.endpoints) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 18000);
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: new URLSearchParams({ data: query }),
          signal: controller.signal
        });
        if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
        const data = await response.json();
        if (!data || !Array.isArray(data.elements)) throw new Error('Ungültige OSM-Antwort');
        if (typeof window !== 'undefined' && 'caches' in window) {
          try {
            const cache = await caches.open('bergisches-dreieck-osm-v3');
            await cache.put(cacheKey, new Response(JSON.stringify(data), {
              headers: { 'Content-Type': 'application/json' }
            }));
          } catch { /* Cache is optional. */ }
        }
        return data;
      } catch (error) {
        lastError = error;
      } finally {
        clearTimeout(timeout);
      }
    }
    throw lastError ?? new Error('OSM nicht erreichbar');
  }

  #baseTile(tx, tz) {
    const group = new THREE.Group();
    group.name = `tile-${tx}-${tz}`;
    const center = tileCenter(tx, tz);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(TILE_SIZE + 2, TILE_SIZE + 2),
      this.materials.ground
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(center.x, -0.04, center.z);
    ground.receiveShadow = true;
    group.add(ground);
    return {
      tx, tz, group,
      colliders: [],
      roadSegments: [],
      roadWays: [],
      trees: [],
      lamps: []
    };
  }

  #finishTile(tile) {
    if (tile.trees.length) {
      const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6);
      trunkGeometry.translate(0, 1.2, 0);
      const canopyGeometry = new THREE.IcosahedronGeometry(1.65, 1);
      canopyGeometry.scale(1, 1.28, 1);
      canopyGeometry.translate(0, 3.65, 0);
      const trunks = new THREE.InstancedMesh(trunkGeometry, this.materials.trunk, tile.trees.length);
      const canopies = new THREE.InstancedMesh(canopyGeometry, this.materials.leaves, tile.trees.length);
      const matrix = new THREE.Matrix4();
      const quaternion = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      tile.trees.forEach((tree, index) => {
        quaternion.setFromAxisAngle(new THREE.Vector3(0,1,0), tree.rotation);
        scale.setScalar(tree.scale);
        matrix.compose(new THREE.Vector3(tree.x, 0, tree.z), quaternion, scale);
        trunks.setMatrixAt(index, matrix);
        canopies.setMatrixAt(index, matrix);
      });
      trunks.castShadow = true;
      canopies.castShadow = true;
      tile.group.add(trunks, canopies);
    }

    if (tile.lamps.length) {
      const poleGeometry = new THREE.CylinderGeometry(0.07, 0.1, 5.8, 6);
      poleGeometry.translate(0, 2.9, 0);
      const headGeometry = new THREE.SphereGeometry(0.24, 10, 7);
      headGeometry.translate(0, 5.85, 0);
      const poles = new THREE.InstancedMesh(poleGeometry, this.materials.lampPole, tile.lamps.length);
      const heads = new THREE.InstancedMesh(headGeometry, this.materials.lampHead, tile.lamps.length);
      const matrix = new THREE.Matrix4();
      tile.lamps.forEach((lamp, index) => {
        matrix.makeTranslation(lamp.x, 0, lamp.z);
        poles.setMatrixAt(index, matrix);
        heads.setMatrixAt(index, matrix);
      });
      tile.group.add(poles, heads);
    }
    return tile;
  }

  #buildOsmTile(tx, tz, data) {
    const tile = this.#baseTile(tx, tz);
    const buildingArrays = { positions: [], normals: [], colors: [], uvs: [], facades: [], indices: [] };
    const parkArrays = { positions: [], normals: [], colors: [], uvs: [], facades: [], indices: [] };
    const waterArrays = { positions: [], normals: [], colors: [], uvs: [], facades: [], indices: [] };
    const roadGeometries = [];
    const sidewalkGeometries = [];
    const railGeometries = [];
    const parkColor = new THREE.Color(0x4f7d43);
    const waterColor = new THREE.Color(0x2d6f91);

    for (const element of data.elements) {
      const tags = element.tags ?? {};
      if (element.type === 'node' && Number.isFinite(element.lat) && Number.isFinite(element.lon)) {
        const point = latLonToWorld(element.lat, element.lon);
        if (tags.natural === 'tree' && tile.trees.length < 650) {
          tile.trees.push({ ...point, rotation: hashString(`tree-${element.id}`) * Math.PI * 2, scale: 0.82 + hashString(`tree-scale-${element.id}`) * 0.55 });
        }
        if (tags.highway === 'street_lamp' && tile.lamps.length < 500) tile.lamps.push(point);
        continue;
      }
      if (element.type !== 'way' || !Array.isArray(element.geometry) || element.geometry.length < 2) continue;
      const points = element.geometry
        .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .map(p => latLonToWorld(p.lat, p.lon));
      if (points.length < 2) continue;

      if (tags.building && tags.building !== 'no') {
        const levels = Number.parseFloat(tags['building:levels']);
        const taggedHeight = Number.parseFloat(tags.height);
        const seed = hashString(`building-${element.id}`);
        const height = Number.isFinite(taggedHeight)
          ? THREE.MathUtils.clamp(taggedHeight, 3, 95)
          : Number.isFinite(levels)
            ? THREE.MathUtils.clamp(levels * 3.15, 3.2, 80)
            : 7 + seed * 15;
        const collider = addBuilding(buildingArrays, points, height, seed);
        if (collider) tile.colliders.push(collider);
        continue;
      }

      if (tags.highway) {
        const width = ROAD_WIDTHS[tags.highway] ?? 5;
        const drivable = DRIVABLE.has(tags.highway);
        if (drivable) sidewalkGeometries.push(ribbonGeometry(points, width + 3.2, 0.025));
        roadGeometries.push(ribbonGeometry(points, width, drivable ? 0.065 : 0.045));
        if (drivable) {
          const way = {
            id: element.id,
            name: tags.name || tags.ref || 'Straße',
            width,
            oneway: tags.oneway === 'yes' || tags.junction === 'roundabout',
            points
          };
          tile.roadWays.push(way);
          for (let i = 1; i < points.length; i++) {
            tile.roadSegments.push({ a: points[i - 1], b: points[i], name: way.name, width, wayId: element.id });
          }
          this.#addStreetFurniture(tile, points, width, element.id);
        }
        continue;
      }

      if (tags.railway) {
        railGeometries.push(ribbonGeometry(points, 3.4, 0.055));
        continue;
      }
      if (tags.waterway || tags.natural === 'water') {
        if (points.length > 2 && Math.hypot(points[0].x - points.at(-1).x, points[0].z - points.at(-1).z) < 3) {
          addFlatPolygon(waterArrays, points, 0.035, waterColor);
        } else {
          const waterRibbon = ribbonGeometry(points, tags.waterway === 'river' ? 18 : 7, 0.035);
          const mesh = new THREE.Mesh(waterRibbon, this.materials.water);
          mesh.receiveShadow = true;
          tile.group.add(mesh);
        }
        continue;
      }
      if (tags.leisure || tags.landuse || tags.natural === 'wood' || tags.natural === 'grassland') {
        addFlatPolygon(parkArrays, points, 0.018, parkColor);
      }
    }

    const sidewalkGeometry = mergeGeometries(sidewalkGeometries);
    if (sidewalkGeometry) {
      const sidewalks = new THREE.Mesh(sidewalkGeometry, this.materials.sidewalk);
      sidewalks.receiveShadow = true;
      tile.group.add(sidewalks);
    }
    const roadGeometry = mergeGeometries(roadGeometries);
    if (roadGeometry) {
      const roads = new THREE.Mesh(roadGeometry, this.materials.road);
      roads.receiveShadow = true;
      tile.group.add(roads);
    }
    const railGeometry = mergeGeometries(railGeometries);
    if (railGeometry) tile.group.add(new THREE.Mesh(railGeometry, this.materials.rail));

    if (parkArrays.indices.length) {
      const parks = new THREE.Mesh(
        geometryFromArrays(parkArrays.positions, parkArrays.normals, null, parkArrays.uvs, parkArrays.indices),
        this.materials.park
      );
      parks.receiveShadow = true;
      tile.group.add(parks);
    }
    if (waterArrays.indices.length) {
      const water = new THREE.Mesh(
        geometryFromArrays(waterArrays.positions, waterArrays.normals, null, waterArrays.uvs, waterArrays.indices),
        this.materials.water
      );
      water.receiveShadow = true;
      tile.group.add(water);
    }
    if (buildingArrays.indices.length) {
      const buildings = new THREE.Mesh(
        geometryFromArrays(
          buildingArrays.positions, buildingArrays.normals, buildingArrays.colors,
          buildingArrays.uvs, buildingArrays.indices, buildingArrays.facades
        ),
        this.materials.building
      );
      buildings.castShadow = true;
      buildings.receiveShadow = true;
      tile.group.add(buildings);
    }
    return this.#finishTile(tile);
  }

  #addStreetFurniture(tile, points, width, id) {
    let travelled = 0;
    let nextLamp = 18 + hashString(`lamp-${id}`) * 18;
    let nextTree = 32 + hashString(`street-tree-${id}`) * 35;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 0.1) continue;
      const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
      const nx = -dz, nz = dx;
      while (nextLamp < travelled + length && tile.lamps.length < 520) {
        const t = (nextLamp - travelled) / length;
        const side = Math.floor(nextLamp / 38) % 2 ? 1 : -1;
        tile.lamps.push({
          x: a.x + (b.x - a.x) * t + nx * side * (width / 2 + 1.15),
          z: a.z + (b.z - a.z) * t + nz * side * (width / 2 + 1.15)
        });
        nextLamp += 38;
      }
      while (nextTree < travelled + length && tile.trees.length < 650) {
        const t = (nextTree - travelled) / length;
        const side = Math.floor(nextTree / 57) % 2 ? -1 : 1;
        tile.trees.push({
          x: a.x + (b.x - a.x) * t + nx * side * (width / 2 + 2.5),
          z: a.z + (b.z - a.z) * t + nz * side * (width / 2 + 2.5),
          rotation: hashString(`procedural-tree-${id}-${Math.round(nextTree)}`) * Math.PI * 2,
          scale: 0.78 + hashString(`procedural-tree-scale-${id}-${Math.round(nextTree)}`) * 0.5
        });
        nextTree += 57;
      }
      travelled += length;
    }
  }

  #buildFallbackTile(tx, tz) {
    const tile = this.#baseTile(tx, tz);
    const random = seededRandom(hashString(`fallback-${tx}-${tz}`));
    const originX = tx * TILE_SIZE, originZ = tz * TILE_SIZE;
    const buildingArrays = { positions: [], normals: [], colors: [], uvs: [], facades: [], indices: [] };
    const roadGeometries = [], sidewalkGeometries = [];
    const spacing = 116;
    for (let offset = 0; offset <= TILE_SIZE; offset += spacing) {
      const vertical = [{ x: originX + offset, z: originZ }, { x: originX + offset, z: originZ + TILE_SIZE }];
      const horizontal = [{ x: originX, z: originZ + offset }, { x: originX + TILE_SIZE, z: originZ + offset }];
      for (const points of [vertical, horizontal]) {
        sidewalkGeometries.push(ribbonGeometry(points, 11, 0.025));
        roadGeometries.push(ribbonGeometry(points, 8, 0.065));
        tile.roadWays.push({ id: `fallback-${tx}-${tz}-${offset}-${points[0].x}`, name: 'Offline-Ersatzstraße', width: 8, oneway: false, points });
        tile.roadSegments.push({ a: points[0], b: points[1], name: 'Offline-Ersatzstraße', width: 8, wayId: 'fallback' });
        this.#addStreetFurniture(tile, points, 8, `fallback-${tx}-${tz}-${offset}`);
      }
    }
    for (let gx = 0; gx < TILE_SIZE / spacing; gx++) {
      for (let gz = 0; gz < TILE_SIZE / spacing; gz++) {
        const buildings = 2 + Math.floor(random() * 3);
        for (let i = 0; i < buildings; i++) {
          const w = 18 + random() * 24;
          const d = 16 + random() * 24;
          const x = originX + gx * spacing + 18 + random() * Math.max(8, spacing - w - 36);
          const z = originZ + gz * spacing + 18 + random() * Math.max(8, spacing - d - 36);
          const footprint = [{x,z},{x:x+w,z},{x:x+w,z:z+d},{x,z:z+d}];
          const collider = addBuilding(buildingArrays, footprint, 9 + random() * 22, random());
          if (collider) tile.colliders.push(collider);
        }
      }
    }
    const sidewalks = new THREE.Mesh(mergeGeometries(sidewalkGeometries), this.materials.sidewalk);
    sidewalks.receiveShadow = true;
    const roads = new THREE.Mesh(mergeGeometries(roadGeometries), this.materials.road);
    roads.receiveShadow = true;
    const buildings = new THREE.Mesh(
      geometryFromArrays(buildingArrays.positions, buildingArrays.normals, buildingArrays.colors, buildingArrays.uvs, buildingArrays.indices, buildingArrays.facades),
      this.materials.building
    );
    buildings.castShadow = true;
    buildings.receiveShadow = true;
    tile.group.add(sidewalks, roads, buildings);
    return this.#finishTile(tile);
  }

  collidersNear(position, radius = 18) {
    const result = [];
    const { tx, tz } = tileCoordsForWorld(position.x, position.z);
    for (let x = tx - 1; x <= tx + 1; x++) {
      for (let z = tz - 1; z <= tz + 1; z++) {
        const tile = this.tiles.get(tileKey(x, z));
        if (!tile) continue;
        for (const collider of tile.colliders) {
          if (collider.maxX >= position.x - radius && collider.minX <= position.x + radius &&
              collider.maxZ >= position.z - radius && collider.minZ <= position.z + radius) {
            result.push(collider);
          }
        }
      }
    }
    return result;
  }

  roadWaysNear(position, radius = 520) {
    const result = [];
    for (const tile of this.tiles.values()) {
      const center = tileCenter(tile.tx, tile.tz);
      if (Math.hypot(center.x - position.x, center.z - position.z) > radius + TILE_SIZE) continue;
      result.push(...tile.roadWays);
    }
    return result;
  }

  nearestRoad(position) {
    let best = null;
    for (const tile of this.tiles.values()) {
      const center = tileCenter(tile.tx, tile.tz);
      if (Math.hypot(center.x - position.x, center.z - position.z) > TILE_SIZE * 1.35) continue;
      for (const segment of tile.roadSegments) {
        const abx = segment.b.x - segment.a.x;
        const abz = segment.b.z - segment.a.z;
        const lengthSq = abx * abx + abz * abz;
        if (!lengthSq) continue;
        const t = THREE.MathUtils.clamp(((position.x - segment.a.x) * abx + (position.z - segment.a.z) * abz) / lengthSq, 0, 1);
        const x = segment.a.x + abx * t;
        const z = segment.a.z + abz * t;
        const distance = Math.hypot(position.x - x, position.z - z);
        if (!best || distance < best.distance) best = { ...segment, x, z, distance, heading: Math.atan2(abx, abz) };
      }
    }
    return best;
  }

  segmentsForMinimap(position, radius = 650) {
    const result = [];
    for (const tile of this.tiles.values()) {
      const center = tileCenter(tile.tx, tile.tz);
      if (Math.hypot(center.x - position.x, center.z - position.z) > radius + TILE_SIZE) continue;
      for (const segment of tile.roadSegments) {
        const mx = (segment.a.x + segment.b.x) / 2;
        const mz = (segment.a.z + segment.b.z) / 2;
        if (Math.hypot(mx - position.x, mz - position.z) <= radius) result.push(segment);
        if (result.length >= 2600) return result;
      }
    }
    return result;
  }
}
