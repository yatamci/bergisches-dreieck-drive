import * as THREE from 'three';
import { TileManager } from './world.js';
import { createMaterials } from './materials.js';
import { createCar, createPedestrian } from './car.js';
import { CityAudio } from './audio.js';
import { latLonToWorld } from './geo.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const menu = $('menu');
const hud = $('hud');
const toast = $('toast');

const CITIES = {
  wuppertal: { name: 'Wuppertal', lat: 51.2562, lon: 7.1508, heading: Math.PI / 2 },
  remscheid: { name: 'Remscheid', lat: 51.1792, lon: 7.1807, heading: 0.35 },
  solingen: { name: 'Solingen', lat: 51.1652, lon: 7.0671, heading: -0.4 }
};
const QUALITY = {
  ultra: { pixelRatio: 2, viewDistance: 1650, shadow: 2048, traffic: 34, pedestrians: 42 },
  high: { pixelRatio: 1.6, viewDistance: 1350, shadow: 2048, traffic: 26, pedestrians: 32 },
  balanced: { pixelRatio: 1.25, viewDistance: 1050, shadow: 1024, traffic: 18, pedestrians: 22 }
};

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    stencil: false,
    depth: true
  });
} catch (error) {
  console.error(error);
  menu.classList.add('hidden');
  $('fatal').classList.remove('hidden');
  throw error;
}

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc3e8);
scene.fog = new THREE.Fog(0xa9c9df, 520, 2100);

const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.1, 4200);
const materials = createMaterials();
const world = new TileManager(scene, materials, {
  viewDistance: QUALITY.ultra.viewDistance,
  onStatus: ({ loaded, loading, queued }) => {
    $('streamStatus').textContent = `${loaded} Stadtteile aktiv · ${loading} laden · ${queued} in Blickrichtung vorgemerkt`;
  }
});

const hemisphere = new THREE.HemisphereLight(0xcfe8ff, 0x5f6b55, 1.55);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.65);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -180;
sun.shadow.camera.right = 180;
sun.shadow.camera.top = 180;
sun.shadow.camera.bottom = -180;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 650;
sun.shadow.bias = -0.00018;
scene.add(sun, sun.target);

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(3600, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x4f9fd8) },
      uHorizon: { value: new THREE.Color(0xd8edf7) },
      uNight: { value: 0 }
    },
    vertexShader: `varying vec3 vWorld; void main(){ vWorld=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 uTop; uniform vec3 uHorizon; uniform float uNight; varying vec3 vWorld;
      float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){
        float h=clamp(normalize(vWorld-cameraPosition).y*1.7+0.18,0.0,1.0);
        vec3 color=mix(uHorizon,uTop,pow(h,0.72));
        vec3 cell=floor(normalize(vWorld-cameraPosition)*260.0);
        float star=step(0.9975,hash(cell))*uNight*smoothstep(0.08,0.45,h);
        color+=vec3(star);
        gl_FragColor=vec4(color,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
);
scene.add(sky);

// Distant Bergisches Land hills. They are cheap, static and outside the streamed city.
{
  const hillMaterial = new THREE.MeshStandardMaterial({ color: 0x5d7d5a, roughness: 1 });
  const hillGeometry = new THREE.ConeGeometry(1, 1, 7);
  const hills = new THREE.InstancedMesh(hillGeometry, hillMaterial, 90);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  for (let i = 0; i < 90; i++) {
    const angle = i / 90 * Math.PI * 2;
    const radius = 2500 + (i % 9) * 95;
    const height = 170 + ((i * 37) % 180);
    matrix.compose(
      new THREE.Vector3(Math.cos(angle) * radius, height / 2 - 18, Math.sin(angle) * radius),
      quaternion,
      new THREE.Vector3(420 + (i % 7) * 70, height, 420 + (i % 5) * 80)
    );
    hills.setMatrixAt(i, matrix);
  }
  scene.add(hills);
}

const playerCar = createCar({ color: 0x1769d6, plate: 'RS · YASIN' });
scene.add(playerCar);
const headlight = new THREE.SpotLight(0xffe9b0, 0, 95, Math.PI / 5.2, 0.42, 1.15);
headlight.castShadow = false;
scene.add(headlight, headlight.target);

const audio = new CityAudio();
const state = {
  started: false,
  cityKey: 'wuppertal',
  qualityKey: 'ultra',
  quality: QUALITY.ultra,
  position: new THREE.Vector3(),
  velocity: new THREE.Vector3(),
  heading: CITIES.wuppertal.heading,
  steering: 0,
  cameraMode: 0,
  cameraYawOffset: 0,
  night: false,
  nightFactor: 0,
  raining: false,
  sound: true,
  lastSafe: { x: 0, z: 0, heading: 0 },
  crashCooldown: 0,
  fpsEma: 60,
  lowFpsTime: 0,
  autoQualityStep: 0,
  elapsed: 0
};

const keys = new Set();
const touch = { gas: false, brake: false, left: false, right: false };
let toastTimer = 0;
function showToast(message, duration = 3200) {
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), duration);
}

function setQuality(key) {
  state.qualityKey = key;
  state.quality = QUALITY[key] ?? QUALITY.ultra;
  state.autoQualityStep = 0;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, state.quality.pixelRatio));
  renderer.setSize(innerWidth, innerHeight, false);
  world.setViewDistance(state.quality.viewDistance);
  scene.fog.far = state.quality.viewDistance + 520;
  if (sun.shadow.mapSize.x !== state.quality.shadow) {
    sun.shadow.mapSize.set(state.quality.shadow, state.quality.shadow);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }
}

function teleportToCity(key) {
  const city = CITIES[key] ?? CITIES.wuppertal;
  const point = latLonToWorld(city.lat, city.lon);
  state.cityKey = key;
  state.position.set(point.x, 0, point.z);
  state.velocity.set(0, 0, 0);
  state.heading = city.heading;
  state.lastSafe = { x: point.x, z: point.z, heading: city.heading };
  $('cityName').textContent = city.name;
  world.update(state.position, state.heading, 0);
}

function resetCar(toRoad = true) {
  let x = state.lastSafe.x;
  let z = state.lastSafe.z;
  let heading = state.lastSafe.heading;
  if (toRoad) {
    const road = world.nearestRoad(state.position);
    if (road) {
      x = road.x;
      z = road.z;
      heading = road.heading;
      if (Math.abs(THREE.MathUtils.euclideanModulo(heading - state.heading + Math.PI, Math.PI * 2) - Math.PI) > Math.PI / 2) heading += Math.PI;
    }
  }
  state.position.set(x, 0, z);
  state.velocity.set(0, 0, 0);
  state.heading = heading;
  state.steering = 0;
  showToast('Auto wurde auf die Straße zurückgesetzt.');
}

function inputValue() {
  const gas = keys.has('KeyW') || keys.has('ArrowUp') || touch.gas;
  const brake = keys.has('KeyS') || keys.has('ArrowDown') || touch.brake;
  const left = keys.has('KeyA') || keys.has('ArrowLeft') || touch.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || touch.right;
  return {
    throttle: (gas ? 1 : 0) - (brake ? 1 : 0),
    steer: (left ? 1 : 0) - (right ? 1 : 0),
    handbrake: keys.has('Space')
  };
}

addEventListener('keydown', (event) => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (!state.started) return;
  if (event.code === 'KeyC') cycleCamera();
  if (event.code === 'KeyR') resetCar(true);
  if (event.code === 'KeyH') audio.horn();
  if (event.code === 'KeyM') toggleSound();
  if (event.code === 'KeyN') toggleNight();
});
addEventListener('keyup', (event) => keys.delete(event.code));
addEventListener('blur', () => { keys.clear(); Object.keys(touch).forEach(k => touch[k] = false); });

for (const button of document.querySelectorAll('[data-control]')) {
  const control = button.dataset.control;
  const on = (event) => { event.preventDefault(); touch[control] = true; button.setPointerCapture?.(event.pointerId); };
  const off = (event) => { event.preventDefault(); touch[control] = false; };
  button.addEventListener('pointerdown', on);
  button.addEventListener('pointerup', off);
  button.addEventListener('pointercancel', off);
  button.addEventListener('lostpointercapture', off);
}

let dragging = false;
let lastPointerX = 0;
canvas.addEventListener('pointerdown', (event) => { dragging = true; lastPointerX = event.clientX; });
addEventListener('pointermove', (event) => {
  if (!dragging) return;
  state.cameraYawOffset -= (event.clientX - lastPointerX) * 0.005;
  state.cameraYawOffset = THREE.MathUtils.clamp(state.cameraYawOffset, -1.25, 1.25);
  lastPointerX = event.clientX;
});
addEventListener('pointerup', () => { dragging = false; });

function cycleCamera() {
  state.cameraMode = (state.cameraMode + 1) % 3;
  showToast(['Verfolgerkamera', 'Motorhauben-Kamera', 'Übersichtskamera'][state.cameraMode]);
}
function toggleSound() {
  state.sound = !state.sound;
  audio.setEnabled(state.sound);
  $('soundButton').classList.toggle('active', !state.sound);
  showToast(state.sound ? 'Ton an' : 'Ton aus');
}
function toggleNight() {
  state.night = !state.night;
  $('timeButton').textContent = state.night ? 'Tag' : 'Nacht';
  $('timeButton').classList.toggle('active', state.night);
}
function toggleRain() {
  state.raining = !state.raining;
  $('rainButton').classList.toggle('active', state.raining);
  rain.visible = state.raining;
  showToast(state.raining ? 'Regen an – Fahrbahn ist rutschiger' : 'Regen aus');
}

$('cameraButton').addEventListener('click', cycleCamera);
$('soundButton').addEventListener('click', toggleSound);
$('timeButton').addEventListener('click', toggleNight);
$('rainButton').addEventListener('click', toggleRain);
$('resetButton').addEventListener('click', () => resetCar(true));

$('startButton').addEventListener('click', async () => {
  setQuality($('quality').value);
  teleportToCity($('startCity').value);
  menu.classList.add('hidden');
  hud.classList.remove('hidden');
  state.started = true;
  try { await audio.start(); } catch (error) { console.warn('Audio konnte nicht gestartet werden', error); }
  showToast('Willkommen im Bergischen Dreieck. Die Umgebung lädt in Blickrichtung nach.', 4200);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, state.quality.pixelRatio / (1 + state.autoQualityStep * 0.18)));
  renderer.setSize(innerWidth, innerHeight, false);
});
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  showToast('Grafikkontext verloren – der Browser stellt ihn wieder her …', 6000);
});
canvas.addEventListener('webglcontextrestored', () => showToast('Grafik wiederhergestellt.'));
addEventListener('error', (event) => {
  console.error(event.error ?? event.message);
  if (state.started) showToast('Ein nicht kritischer Fehler wurde abgefangen. Das Spiel läuft weiter.', 3600);
});

// Rain is one recycled point cloud around the camera: no per-drop objects.
const rainCount = 2600;
const rainPositions = new Float32Array(rainCount * 3);
for (let i = 0; i < rainCount; i++) {
  rainPositions[i * 3] = (Math.random() - 0.5) * 130;
  rainPositions[i * 3 + 1] = Math.random() * 55;
  rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 130;
}
const rainGeometry = new THREE.BufferGeometry();
rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
const rain = new THREE.Points(rainGeometry, new THREE.PointsMaterial({
  color: 0xcfe8ff, size: 0.11, transparent: true, opacity: 0.62, depthWrite: false
}));
rain.visible = false;
rain.frustumCulled = false;
scene.add(rain);

const TRAFFIC_COLORS = [0xd8dde2,0x222a33,0x9e1b1b,0x2456a6,0x5b6770,0xe0a51a,0x2f7d5b,0x7042a8];
class TrafficCar {
  constructor(index) {
    this.index = index;
    this.mesh = createCar({
      color: TRAFFIC_COLORS[index % TRAFFIC_COLORS.length],
      plate: ['W · B7','RS · CITY','SG · DRIVE','W · TAL'][index % 4],
      taxi: index % 11 === 0,
      police: index % 17 === 0
    });
    this.way = null;
    this.distance = 0;
    this.direction = 1;
    this.speed = 7 + Math.random() * 7;
    this.length = 0;
    this.respawnTimer = Math.random() * 2;
    scene.add(this.mesh);
  }
  assign(way) {
    this.way = way;
    this.length = 0;
    this.cumulative = [0];
    for (let i = 1; i < way.points.length; i++) {
      this.length += Math.hypot(way.points[i].x - way.points[i - 1].x, way.points[i].z - way.points[i - 1].z);
      this.cumulative.push(this.length);
    }
    if (this.length < 35) { this.way = null; return false; }
    this.direction = way.oneway ? 1 : (Math.random() < 0.5 ? 1 : -1);
    this.distance = Math.random() * this.length;
    this.speed = 6.5 + Math.random() * 8.5;
    return true;
  }
  sample(distance) {
    const d = THREE.MathUtils.clamp(distance, 0, this.length);
    let segment = 1;
    while (segment < this.cumulative.length - 1 && this.cumulative[segment] < d) segment++;
    const a = this.way.points[segment - 1];
    const b = this.way.points[segment];
    const segmentLength = Math.max(0.001, this.cumulative[segment] - this.cumulative[segment - 1]);
    const t = (d - this.cumulative[segment - 1]) / segmentLength;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    return {
      x: a.x + dx * t,
      z: a.z + dz * t,
      heading: Math.atan2(dx * this.direction, dz * this.direction),
      nx: -dz / len,
      nz: dx / len
    };
  }
  update(dt, playerPosition, ways) {
    if (!this.way) {
      this.respawnTimer -= dt;
      this.mesh.visible = false;
      if (this.respawnTimer <= 0 && ways.length) {
        for (let attempt = 0; attempt < 12 && !this.way; attempt++) {
          const candidate = ways[Math.floor(Math.random() * ways.length)];
          const middle = candidate.points[Math.floor(candidate.points.length / 2)];
          const distanceToPlayer = Math.hypot(middle.x - playerPosition.x, middle.z - playerPosition.z);
          if (distanceToPlayer > 70 && distanceToPlayer < 620) this.assign(candidate);
        }
        this.respawnTimer = 1.5 + Math.random() * 2;
      }
      return;
    }
    this.distance += this.speed * this.direction * dt;
    if (this.distance < 0 || this.distance > this.length) {
      if (this.way.oneway) { this.way = null; return; }
      this.direction *= -1;
      this.distance = THREE.MathUtils.clamp(this.distance, 0, this.length);
    }
    const point = this.sample(this.distance);
    const laneOffset = Math.min(2.15, Math.max(1.25, this.way.width * 0.24)) * this.direction;
    const x = point.x + point.nx * laneOffset;
    const z = point.z + point.nz * laneOffset;
    if (Math.hypot(x - playerPosition.x, z - playerPosition.z) > 760) {
      this.way = null;
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.set(x, 0, z);
    this.mesh.rotation.y = point.heading;
    for (const wheel of this.mesh.userData.wheels) wheel.rotation.x += this.speed * dt / 0.34;
  }
}

class Pedestrian {
  constructor(index) {
    this.mesh = createPedestrian(TRAFFIC_COLORS[(index * 3) % TRAFFIC_COLORS.length]);
    this.way = null;
    this.distance = 0;
    this.direction = 1;
    this.speed = 1.05 + Math.random() * 0.75;
    this.phase = Math.random() * Math.PI * 2;
    this.respawnTimer = Math.random() * 3;
    scene.add(this.mesh);
  }
  assign(way) {
    this.way = way;
    this.cumulative = [0];
    this.length = 0;
    for (let i = 1; i < way.points.length; i++) {
      this.length += Math.hypot(way.points[i].x - way.points[i - 1].x, way.points[i].z - way.points[i - 1].z);
      this.cumulative.push(this.length);
    }
    if (this.length < 30) { this.way = null; return false; }
    this.direction = Math.random() < 0.5 ? 1 : -1;
    this.distance = Math.random() * this.length;
    return true;
  }
  update(dt, playerPosition, ways) {
    if (!this.way) {
      this.mesh.visible = false;
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0 && ways.length) {
        for (let attempt = 0; attempt < 10 && !this.way; attempt++) {
          const candidate = ways[Math.floor(Math.random() * ways.length)];
          const middle = candidate.points[Math.floor(candidate.points.length / 2)];
          const distance = Math.hypot(middle.x - playerPosition.x, middle.z - playerPosition.z);
          if (distance > 18 && distance < 330) this.assign(candidate);
        }
        this.respawnTimer = 1 + Math.random() * 2;
      }
      return;
    }
    this.distance += this.speed * this.direction * dt;
    if (this.distance < 0 || this.distance > this.length) {
      this.direction *= -1;
      this.distance = THREE.MathUtils.clamp(this.distance, 0, this.length);
    }
    let segment = 1;
    while (segment < this.cumulative.length - 1 && this.cumulative[segment] < this.distance) segment++;
    const a = this.way.points[segment - 1], b = this.way.points[segment];
    const segmentLength = Math.max(0.001, this.cumulative[segment] - this.cumulative[segment - 1]);
    const t = (this.distance - this.cumulative[segment - 1]) / segmentLength;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const side = this.direction > 0 ? 1 : -1;
    const offset = this.way.width / 2 + 1.15;
    const x = a.x + dx * t + (-dz / len) * offset * side;
    const z = a.z + dz * t + (dx / len) * offset * side;
    if (Math.hypot(x - playerPosition.x, z - playerPosition.z) > 420) {
      this.way = null;
      this.mesh.visible = false;
      return;
    }
    this.phase += dt * 7.2;
    this.mesh.visible = true;
    this.mesh.position.set(x, Math.abs(Math.sin(this.phase)) * 0.035, z);
    this.mesh.rotation.y = Math.atan2(dx * this.direction, dz * this.direction);
    for (const limb of this.mesh.userData.limbs) {
      const swing = Math.sin(this.phase) * 0.58 * limb.side;
      limb.legPivot.rotation.x = swing;
      limb.armPivot.rotation.x = -swing * 0.72;
    }
  }
}

const traffic = Array.from({ length: QUALITY.ultra.traffic }, (_, i) => new TrafficCar(i));
const pedestrians = Array.from({ length: QUALITY.ultra.pedestrians }, (_, i) => new Pedestrian(i));

function updatePlayer(dt) {
  const input = inputValue();
  const forward = new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
  const right = new THREE.Vector3(forward.z, 0, -forward.x);
  let forwardSpeed = state.velocity.dot(forward);
  let lateralSpeed = state.velocity.dot(right);

  const steeringTarget = input.steer * 0.58;
  state.steering = THREE.MathUtils.damp(state.steering, steeringTarget, input.steer ? 7.5 : 10, dt);
  const speedFactor = THREE.MathUtils.clamp(Math.abs(forwardSpeed) / 9, 0, 1);
  const yawRate = state.steering * 1.72 * speedFactor / (1 + Math.abs(forwardSpeed) * 0.028);
  state.heading += yawRate * dt * Math.sign(forwardSpeed || 1);

  const grip = state.raining ? 5.2 : 8.5;
  lateralSpeed = THREE.MathUtils.damp(lateralSpeed, 0, input.handbrake ? 1.35 : grip, dt);
  const engineForce = input.throttle > 0 ? 15.5 : input.throttle < 0 ? (forwardSpeed > 1 ? -24 : -8.5) : 0;
  forwardSpeed += engineForce * dt;
  forwardSpeed -= forwardSpeed * (input.handbrake ? 0.72 : 0.16) * dt;
  forwardSpeed -= Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed), 0.55 * dt);
  forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -13, 58);

  const newForward = new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
  const newRight = new THREE.Vector3(newForward.z, 0, -newForward.x);
  state.velocity.copy(newForward).multiplyScalar(forwardSpeed).addScaledVector(newRight, lateralSpeed);
  state.position.addScaledVector(state.velocity, dt);
  state.position.y = 0;

  resolveCollisions(forwardSpeed);
  playerCar.position.copy(state.position);
  playerCar.rotation.y = state.heading;
  playerCar.rotation.z = THREE.MathUtils.damp(playerCar.rotation.z, -state.steering * Math.min(0.055, Math.abs(forwardSpeed) * 0.0015), 7, dt);
  playerCar.rotation.x = THREE.MathUtils.damp(playerCar.rotation.x, input.throttle * -0.012, 6, dt);
  for (const wheel of playerCar.userData.wheels) wheel.rotation.x += forwardSpeed * dt / 0.34;
  for (const pivot of playerCar.userData.frontPivots) pivot.rotation.y = state.steering * 0.72;
  playerCar.userData.taillightMaterial.emissiveIntensity = input.throttle < 0 || input.handbrake ? 2.6 : 0.55 + state.nightFactor * 0.8;
  playerCar.userData.headlightMaterial.emissiveIntensity = 0.55 + state.nightFactor * 2.4;

  if (Math.abs(forwardSpeed) < 2.5 && !input.throttle) {
    state.lastSafe = { x: state.position.x, z: state.position.z, heading: state.heading };
  }
  return { input, forwardSpeed, lateralSpeed };
}

function resolveCollisions(forwardSpeed) {
  const radius = 1.18;
  let collided = false;
  for (const box of world.collidersNear(state.position, 16)) {
    const closestX = THREE.MathUtils.clamp(state.position.x, box.minX, box.maxX);
    const closestZ = THREE.MathUtils.clamp(state.position.z, box.minZ, box.maxZ);
    let dx = state.position.x - closestX;
    let dz = state.position.z - closestZ;
    let distance = Math.hypot(dx, dz);
    if (distance >= radius) continue;
    collided = true;
    if (distance < 0.001) {
      const left = Math.abs(state.position.x - box.minX);
      const right = Math.abs(box.maxX - state.position.x);
      const top = Math.abs(state.position.z - box.minZ);
      const bottom = Math.abs(box.maxZ - state.position.z);
      const min = Math.min(left, right, top, bottom);
      if (min === left) { dx = -1; dz = 0; state.position.x = box.minX - radius; }
      else if (min === right) { dx = 1; dz = 0; state.position.x = box.maxX + radius; }
      else if (min === top) { dx = 0; dz = -1; state.position.z = box.minZ - radius; }
      else { dx = 0; dz = 1; state.position.z = box.maxZ + radius; }
      distance = 1;
    } else {
      state.position.x = closestX + dx / distance * radius;
      state.position.z = closestZ + dz / distance * radius;
    }
    const normal = new THREE.Vector3(dx / distance, 0, dz / distance);
    const velocityIntoWall = state.velocity.dot(normal);
    if (velocityIntoWall < 0) {
      state.velocity.addScaledVector(normal, -velocityIntoWall * 1.22);
      state.velocity.multiplyScalar(0.58);
    }
  }
  if (collided && Math.abs(forwardSpeed) > 4 && state.crashCooldown <= 0) {
    audio.crash(Math.min(1, Math.abs(forwardSpeed) / 28));
    state.crashCooldown = 0.65;
  }
}

const dayColors = {
  skyTop: new THREE.Color(0x4f9fd8), horizon: new THREE.Color(0xd8edf7),
  fog: new THREE.Color(0xa9c9df), sun: new THREE.Color(0xfff1d6)
};
const nightColors = {
  skyTop: new THREE.Color(0x030914), horizon: new THREE.Color(0x12233d),
  fog: new THREE.Color(0x0b1626), sun: new THREE.Color(0x8fb7ff)
};

function updateEnvironment(dt) {
  state.nightFactor = THREE.MathUtils.damp(state.nightFactor, state.night ? 1 : 0, 1.8, dt);
  const n = state.nightFactor;
  sky.material.uniforms.uNight.value = n;
  sky.material.uniforms.uTop.value.copy(dayColors.skyTop).lerp(nightColors.skyTop, n);
  sky.material.uniforms.uHorizon.value.copy(dayColors.horizon).lerp(nightColors.horizon, n);
  scene.background.copy(dayColors.horizon).lerp(nightColors.horizon, n);
  scene.fog.color.copy(dayColors.fog).lerp(nightColors.fog, n);
  scene.fog.near = THREE.MathUtils.lerp(520, 260, n);
  hemisphere.intensity = THREE.MathUtils.lerp(1.55, 0.34, n);
  sun.intensity = THREE.MathUtils.lerp(2.65, 0.28, n);
  sun.color.copy(dayColors.sun).lerp(nightColors.sun, n);
  materials.building.uniforms.uNight.value = n;
  materials.building.uniforms.uTime.value = state.elapsed;
  materials.road.uniforms.uNight.value = n;
  materials.road.uniforms.uWet.value = THREE.MathUtils.damp(materials.road.uniforms.uWet.value, state.raining ? 1 : 0, 1.4, dt);
  materials.lampHead.emissiveIntensity = 0.08 + n * 3.2;
  headlight.intensity = n * 260;

  const sunOffset = new THREE.Vector3(-260, 380, 190);
  const snapped = state.position.clone();
  snapped.x = Math.round(snapped.x / 24) * 24;
  snapped.z = Math.round(snapped.z / 24) * 24;
  sun.position.copy(snapped).add(sunOffset);
  sun.target.position.copy(snapped);
  sky.position.copy(camera.position);

  const forward = new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading));
  headlight.position.copy(state.position).addScaledVector(forward, 2.1).add(new THREE.Vector3(0, 0.85, 0));
  headlight.target.position.copy(state.position).addScaledVector(forward, 48).add(new THREE.Vector3(0, 0.2, 0));

  if (rain.visible) {
    rain.position.set(state.position.x, 0, state.position.z);
    const positions = rainGeometry.attributes.position.array;
    for (let i = 0; i < rainCount; i++) {
      positions[i * 3 + 1] -= dt * 34;
      positions[i * 3] += dt * 3.2;
      if (positions[i * 3 + 1] < 0) {
        positions[i * 3] = (Math.random() - 0.5) * 130;
        positions[i * 3 + 1] = 48 + Math.random() * 12;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 130;
      }
    }
    rainGeometry.attributes.position.needsUpdate = true;
  }
}

const cameraTarget = new THREE.Vector3();
const desiredCamera = new THREE.Vector3();
function updateCamera(dt, speed) {
  if (!state.started) {
    const t = state.elapsed * 0.045;
    desiredCamera.set(state.position.x + Math.sin(t) * 42, 22, state.position.z + Math.cos(t) * 42);
    camera.position.lerp(desiredCamera, 1 - Math.exp(-dt * 1.8));
    cameraTarget.copy(state.position).add(new THREE.Vector3(0, 2.2, 0));
    camera.lookAt(cameraTarget);
    return;
  }
  state.cameraYawOffset = THREE.MathUtils.damp(state.cameraYawOffset, 0, dragging ? 0 : 0.55, dt);
  const heading = state.heading + state.cameraYawOffset;
  const forward = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  if (state.cameraMode === 1) {
    desiredCamera.copy(state.position).addScaledVector(forward, 0.45).add(new THREE.Vector3(0, 1.42, 0));
    camera.position.lerp(desiredCamera, 1 - Math.exp(-dt * 18));
    cameraTarget.copy(state.position).addScaledVector(new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading)), 42).add(new THREE.Vector3(0, 1.15, 0));
  } else if (state.cameraMode === 2) {
    desiredCamera.copy(state.position).addScaledVector(forward, -34).add(new THREE.Vector3(0, 58, 0));
    camera.position.lerp(desiredCamera, 1 - Math.exp(-dt * 3.2));
    cameraTarget.copy(state.position).addScaledVector(forward, 18);
  } else {
    const distance = 10.5 + Math.min(5.5, Math.abs(speed) * 0.11);
    desiredCamera.copy(state.position).addScaledVector(forward, -distance).add(new THREE.Vector3(0, 4.6 + Math.abs(speed) * 0.018, 0));
    camera.position.lerp(desiredCamera, 1 - Math.exp(-dt * 5.2));
    cameraTarget.copy(state.position).addScaledVector(new THREE.Vector3(Math.sin(state.heading), 0, Math.cos(state.heading)), 11).add(new THREE.Vector3(0, 1.45, 0));
  }
  camera.lookAt(cameraTarget);
  const targetFov = state.cameraMode === 1 ? 72 : 64 + Math.min(8, Math.abs(speed) * 0.12);
  camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 4, dt);
  camera.updateProjectionMatrix();
}

const minimap = $('minimap');
const minimapCtx = minimap.getContext('2d');
function drawMinimap() {
  const size = minimap.width;
  const center = size / 2;
  const scale = size / 760;
  minimapCtx.clearRect(0, 0, size, size);
  minimapCtx.save();
  minimapCtx.beginPath();
  minimapCtx.arc(center, center, center - 2, 0, Math.PI * 2);
  minimapCtx.clip();
  minimapCtx.fillStyle = state.night ? 'rgba(5,13,26,0.92)' : 'rgba(18,34,52,0.88)';
  minimapCtx.fillRect(0, 0, size, size);
  minimapCtx.translate(center, center);
  minimapCtx.rotate(state.heading + Math.PI);
  minimapCtx.lineCap = 'round';
  for (const segment of world.segmentsForMinimap(state.position, 430)) {
    minimapCtx.strokeStyle = segment.width >= 10 ? 'rgba(255,190,70,0.95)' : 'rgba(220,232,245,0.72)';
    minimapCtx.lineWidth = Math.max(1.2, segment.width * scale * 0.72);
    minimapCtx.beginPath();
    minimapCtx.moveTo((segment.a.x - state.position.x) * scale, (segment.a.z - state.position.z) * scale);
    minimapCtx.lineTo((segment.b.x - state.position.x) * scale, (segment.b.z - state.position.z) * scale);
    minimapCtx.stroke();
  }
  minimapCtx.restore();
  minimapCtx.save();
  minimapCtx.translate(center, center);
  minimapCtx.fillStyle = '#ffb020';
  minimapCtx.strokeStyle = '#fff';
  minimapCtx.lineWidth = 2;
  minimapCtx.beginPath();
  minimapCtx.moveTo(0, -11);
  minimapCtx.lineTo(7, 9);
  minimapCtx.lineTo(0, 5);
  minimapCtx.lineTo(-7, 9);
  minimapCtx.closePath();
  minimapCtx.fill();
  minimapCtx.stroke();
  minimapCtx.restore();
}

function nearestCityName() {
  let best = null;
  for (const city of Object.values(CITIES)) {
    const point = latLonToWorld(city.lat, city.lon);
    const distance = Math.hypot(point.x - state.position.x, point.z - state.position.z);
    if (!best || distance < best.distance) best = { name: city.name, distance };
  }
  return best?.name ?? 'Bergisches Land';
}

let hudTimer = 0;
function updateHud(dt, speedKmh) {
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.22;
  $('speedValue').textContent = String(Math.round(Math.abs(speedKmh)));
  $('fpsValue').textContent = `${Math.round(state.fpsEma)} FPS`;
  const road = world.nearestRoad(state.position);
  $('streetName').textContent = road && road.distance < 42 ? road.name : 'Freie Fahrt';
  $('cityName').textContent = nearestCityName();
  if (state.started) drawMinimap();
}

function adaptQuality(dt) {
  const fps = 1 / Math.max(dt, 0.0001);
  state.fpsEma = THREE.MathUtils.lerp(state.fpsEma, Math.min(fps, 240), 0.045);
  if (!state.started || state.elapsed < 8) return;
  if (state.fpsEma < 42) state.lowFpsTime += dt;
  else state.lowFpsTime = Math.max(0, state.lowFpsTime - dt * 0.5);
  if (state.lowFpsTime > 5 && state.autoQualityStep < 3) {
    state.autoQualityStep++;
    state.lowFpsTime = 0;
    const ratio = Math.min(devicePixelRatio || 1, state.quality.pixelRatio / (1 + state.autoQualityStep * 0.18));
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    world.setViewDistance(Math.max(850, state.quality.viewDistance - state.autoQualityStep * 170));
    showToast('Automatische Optimierung aktiv, damit die Fahrt flüssig bleibt.', 3800);
  }
}

setQuality('ultra');
teleportToCity('wuppertal');
playerCar.position.copy(state.position);
playerCar.rotation.y = state.heading;
camera.position.set(state.position.x - 34, 20, state.position.z - 34);

const clock = new THREE.Clock();
let actorWayTimer = 0;
let cachedWays = [];
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  state.elapsed += dt;
  state.crashCooldown = Math.max(0, state.crashCooldown - dt);
  adaptQuality(dt);

  let speed = 0;
  let throttle = 0;
  if (state.started) {
    const result = updatePlayer(dt);
    speed = result.forwardSpeed;
    throttle = result.input.throttle;
  } else {
    playerCar.position.copy(state.position);
    playerCar.rotation.y = state.heading;
  }

  world.update(state.position, state.heading, speed);
  actorWayTimer -= dt;
  if (actorWayTimer <= 0) {
    cachedWays = world.roadWaysNear(state.position, 650);
    actorWayTimer = 1.25;
  }
  const activeTraffic = Math.min(traffic.length, state.quality.traffic);
  traffic.forEach((car, index) => {
    if (index < activeTraffic) car.update(dt, state.position, cachedWays);
    else car.mesh.visible = false;
  });
  const activePedestrians = Math.min(pedestrians.length, state.quality.pedestrians);
  pedestrians.forEach((person, index) => {
    if (index < activePedestrians) person.update(dt, state.position, cachedWays);
    else person.mesh.visible = false;
  });

  updateCamera(dt, speed);
  updateEnvironment(dt);
  updateHud(dt, speed * 3.6);
  if (state.started) audio.update(speed * 3.6, throttle, state.raining, cachedWays.length > 24 ? 0.9 : 0.45);
  renderer.render(scene, camera);
}
animate();
