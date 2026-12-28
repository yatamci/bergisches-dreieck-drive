import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function plateTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f7f2';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#1649a8';
  ctx.fillRect(0, 0, 58, 128);
  ctx.fillStyle = '#ffd83d';
  ctx.font = 'bold 28px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('★', 29, 48);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px Arial';
  ctx.fillText('D', 29, 98);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 7;
  ctx.strokeRect(4, 4, 504, 120);
  ctx.fillStyle = '#111';
  ctx.font = '900 64px Arial, sans-serif';
  ctx.fillText(text, 292, 87);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function createCar({ color = 0x1769d6, plate = 'W · DRIVE', taxi = false, police = false } = {}) {
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: police ? 0xf2f5f7 : color,
    roughness: 0.28,
    metalness: 0.12,
    clearcoat: 0.75,
    clearcoatRoughness: 0.18
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.62, metalness: 0.2 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x102638, roughness: 0.08, metalness: 0.05,
    transparent: true, opacity: 0.82, clearcoat: 1
  });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9d2da, roughness: 0.22, metalness: 0.9 });

  const body = new THREE.Mesh(new RoundedBoxGeometry(1.86, 0.62, 4.35, 5, 0.16), paint);
  body.position.y = 0.58;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const hood = new THREE.Mesh(new RoundedBoxGeometry(1.72, 0.28, 1.25, 4, 0.12), paint);
  hood.position.set(0, 0.83, 1.42);
  hood.rotation.x = -0.055;
  hood.castShadow = true;
  group.add(hood);

  const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.62, 0.72, 2.15, 5, 0.2), glass);
  cabin.position.set(0, 1.13, -0.18);
  cabin.castShadow = true;
  group.add(cabin);

  const roof = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.13, 1.72, 4, 0.08), paint);
  roof.position.set(0, 1.51, -0.22);
  roof.castShadow = true;
  group.add(roof);

  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.16, 0.12, 3, 0.05), paint);
    mirror.position.set(side * 1.02, 1.08, 0.72);
    mirror.castShadow = true;
    group.add(mirror);
    const handleFront = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.28), chrome);
    handleFront.position.set(side * 0.945, 0.78, 0.25);
    group.add(handleFront);
    const handleRear = handleFront.clone();
    handleRear.position.z = -0.72;
    group.add(handleRear);
  }

  const grille = new THREE.Mesh(new RoundedBoxGeometry(1.05, 0.24, 0.08, 3, 0.04), dark);
  grille.position.set(0, 0.55, 2.19);
  group.add(grille);

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff6cf, emissive: 0xffe9a8, emissiveIntensity: 0.55, roughness: 0.2
  });
  const taillightMaterial = new THREE.MeshStandardMaterial({
    color: 0x7d0710, emissive: 0xd80f1d, emissiveIntensity: 0.45, roughness: 0.25
  });
  for (const side of [-1, 1]) {
    const headlight = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.18, 0.08, 3, 0.05), headlightMaterial);
    headlight.position.set(side * 0.62, 0.72, 2.19);
    group.add(headlight);
    const taillight = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.16, 0.08, 3, 0.05), taillightMaterial);
    taillight.position.set(side * 0.6, 0.74, -2.19);
    group.add(taillight);
  }

  const plateMaterial = new THREE.MeshBasicMaterial({ map: plateTexture(plate) });
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.18), plateMaterial);
  frontPlate.position.set(0, 0.36, 2.205);
  group.add(frontPlate);
  const rearPlate = frontPlate.clone();
  rearPlate.position.z = -2.205;
  rearPlate.rotation.y = Math.PI;
  group.add(rearPlate);

  if (taxi || police) {
    const sign = new THREE.Mesh(
      new RoundedBoxGeometry(0.72, 0.22, 0.34, 3, 0.05),
      new THREE.MeshStandardMaterial({
        color: taxi ? 0xffd23f : 0x1d5fd1,
        emissive: taxi ? 0x8a6500 : 0x0a2f73,
        emissiveIntensity: 0.55
      })
    );
    sign.position.set(0, 1.72, -0.22);
    sign.castShadow = true;
    group.add(sign);
  }
  if (police) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 3.7), new THREE.MeshStandardMaterial({ color: 0x1769d6, roughness: 0.35 }));
    stripe.position.y = 0.62;
    group.add(stripe);
  }

  const wheelGeometry = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 24);
  wheelGeometry.rotateZ(Math.PI / 2);
  const tireMaterial = new THREE.MeshStandardMaterial({ color: 0x080a0c, roughness: 0.92 });
  const hubGeometry = new THREE.CylinderGeometry(0.18, 0.18, 0.275, 18);
  hubGeometry.rotateZ(Math.PI / 2);
  const wheels = [];
  const frontPivots = [];
  for (const [x, z, front] of [[-0.84,1.42,true],[0.84,1.42,true],[-0.84,-1.42,false],[0.84,-1.42,false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const wheel = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeometry, tireMaterial);
    tire.castShadow = true;
    const hub = new THREE.Mesh(hubGeometry, chrome);
    wheel.add(tire, hub);
    pivot.add(wheel);
    group.add(pivot);
    wheels.push(wheel);
    if (front) frontPivots.push(pivot);
  }

  group.userData = { wheels, frontPivots, headlightMaterial, taillightMaterial, paint };
  return group;
}

export function createPedestrian(color = 0x334155) {
  const group = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xd8a47f, roughness: 0.8 });
  const clothes = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x27313f, roughness: 0.9 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), skin);
  head.position.y = 1.62;
  const torso = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.68, 0.24, 3, 0.08), clothes);
  torso.position.y = 1.08;
  group.add(head, torso);
  const limbs = [];
  for (const side of [-1, 1]) {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.27, 1.34, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.48, 4, 8), clothes);
    arm.position.y = -0.31;
    armPivot.add(arm);
    group.add(armPivot);
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.13, 0.76, 0);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.52, 4, 8), pants);
    leg.position.y = -0.36;
    legPivot.add(leg);
    group.add(legPivot);
    limbs.push({ armPivot, legPivot, side });
  }
  group.traverse(child => { if (child.isMesh) child.castShadow = true; });
  group.userData.limbs = limbs;
  return group;
}
