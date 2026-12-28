import * as THREE from 'three';

export function createMaterials() {
  const buildingUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uSunDirection: { value: new THREE.Vector3(-0.45, 0.85, 0.35).normalize() },
      uNight: { value: 0 },
      uTime: { value: 0 }
    }
  ]);

  const building = new THREE.ShaderMaterial({
    uniforms: buildingUniforms,
    fog: true,
    vertexColors: true,
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float aFacade;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPosition;
      varying float vFacade;
      void main() {
        vColor = color;
        vUv = uv;
        vFacade = aFacade;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 uSunDirection;
      uniform float uNight;
      uniform float uTime;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPosition;
      varying float vFacade;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec3 normal = normalize(vNormal);
        float diffuse = max(dot(normal, normalize(uSunDirection)), 0.0);
        float daylight = mix(1.0, 0.16, uNight);
        vec3 base = vColor;
        vec3 lit = base * (0.34 + diffuse * 0.82) * daylight;
        lit += base * vec3(0.10, 0.13, 0.20) * uNight;

        if (vFacade > 0.5 && vWorldPosition.y > 1.15) {
          vec2 grid = vec2(vUv.x * 2.15, vUv.y * 1.55);
          vec2 cell = floor(grid);
          vec2 f = fract(grid);
          float windowMask = step(0.24, f.x) * step(f.x, 0.76) * step(0.25, f.y) * step(f.y, 0.78);
          float frame = step(0.18, f.x) * step(f.x, 0.82) * step(0.19, f.y) * step(f.y, 0.84);
          float rnd = hash(cell + floor(vWorldPosition.xz * 0.013));
          vec3 glassDay = mix(vec3(0.035, 0.075, 0.11), vec3(0.20, 0.34, 0.45), rnd);
          vec3 glassNight = rnd > 0.48 ? vec3(1.0, 0.62, 0.24) * (0.65 + rnd * 0.55) : vec3(0.015, 0.035, 0.07);
          vec3 glass = mix(glassDay, glassNight, uNight);
          lit = mix(lit, vec3(0.82, 0.84, 0.86) * daylight, frame * 0.55);
          lit = mix(lit, glass, windowMask * 0.92);
          if (vWorldPosition.y < 4.2 && rnd > 0.72) {
            lit += vec3(1.0, 0.55, 0.16) * uNight * windowMask * 0.35;
          }
        }

        if (vFacade < 0.5) {
          float roofNoise = hash(floor(vWorldPosition.xz * 0.7));
          lit *= 0.88 + roofNoise * 0.18;
        }

        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `
  });

  const roadUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    { uNight: { value: 0 }, uWet: { value: 0 } }
  ]);
  const road = new THREE.ShaderMaterial({
    uniforms: roadUniforms,
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying vec3 vWorldPosition;
      void main() {
        vUv = uv;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uNight;
      uniform float uWet;
      varying vec2 vUv;
      varying vec3 vWorldPosition;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main() {
        float noise = hash(floor(vWorldPosition.xz * 2.7));
        vec3 asphalt = mix(vec3(0.055,0.06,0.068), vec3(0.13,0.135,0.145), noise);
        asphalt *= mix(1.0, 0.58, uWet);
        float edge = smoothstep(0.018, 0.035, vUv.x) * smoothstep(0.982, 0.965, vUv.x);
        float edgeLine = (1.0 - edge) * 0.72;
        float centerBand = 1.0 - smoothstep(0.012, 0.026, abs(vUv.x - 0.5));
        float dash = step(fract(vUv.y * 0.72), 0.52);
        float laneQuarter = (1.0 - smoothstep(0.006, 0.016, abs(vUv.x - 0.25))) + (1.0 - smoothstep(0.006, 0.016, abs(vUv.x - 0.75)));
        float markings = max(edgeLine, max(centerBand * dash, laneQuarter * dash * 0.38));
        vec3 color = mix(asphalt, vec3(0.88,0.90,0.88), markings * 0.82);
        color *= mix(1.0, 0.34, uNight);
        color += vec3(0.05,0.08,0.13) * uWet * (1.0 - uNight * 0.45);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `
  });

  return {
    building,
    road,
    ground: new THREE.MeshStandardMaterial({ color: 0x77806d, roughness: 1, metalness: 0 }),
    sidewalk: new THREE.MeshStandardMaterial({ color: 0x9aa0a3, roughness: 0.96 }),
    park: new THREE.MeshStandardMaterial({ color: 0x4f7d43, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x2d6f91, roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.9 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x555b61, roughness: 0.55, metalness: 0.55 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5b4030, roughness: 1 }),
    leaves: new THREE.MeshStandardMaterial({ color: 0x3f7040, roughness: 1 }),
    lampPole: new THREE.MeshStandardMaterial({ color: 0x2d343b, roughness: 0.55, metalness: 0.65 }),
    lampHead: new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffc766, emissiveIntensity: 0.08, roughness: 0.35 })
  };
}
