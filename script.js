// Sphères lumineuses en 3D, projetées dans toute la page par un clic.
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const canvas = document.querySelector("#sculpture");
const fallback = document.querySelector("#fallback");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const balls = [];

let renderer;
let scene;
let camera;
let sculpture;
let animationFrame = 0;
let burstTime = Number.POSITIVE_INFINITY;
let previousFrame = 0;
let isAnimating = false;

// Dégradé orange calculé dans le shader, sans image ni texture.
const gradientMaterial = new THREE.ShaderMaterial({
  uniforms: {
    colorLow: { value: new THREE.Color("#ffbd58") },
    colorHigh: { value: new THREE.Color("#e44312") },
  },
  vertexShader: `
    varying vec3 vNormal;
    varying vec3 vPosition;
    void main() {
      vNormal = normalize(normalMatrix * normal);
      vPosition = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 colorLow;
    uniform vec3 colorHigh;
    varying vec3 vNormal;
    varying vec3 vPosition;
    void main() {
      float gradient = smoothstep(-0.9, 0.9, vPosition.y);
      vec3 baseColor = mix(colorLow, colorHigh, gradient);
      vec3 lightDirection = normalize(vec3(-0.45, 0.75, 1.0));
      float diffuse = max(dot(normalize(vNormal), lightDirection), 0.0);
      float lighting = 0.72 + diffuse * 0.38;
      gl_FragColor = vec4(baseColor * lighting, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});

const palettes = [
  ["#ffd16a", "#f15a24"],
  ["#ffb84c", "#d93616"],
  ["#ffe08a", "#ef6b22"],
  ["#ffa64a", "#c93416"],
].map(([low, high]) => {
  const material = gradientMaterial.clone();
  material.uniforms.colorLow.value.set(low);
  material.uniforms.colorHigh.value.set(high);
  return material;
});

// Les boules sont immobiles au repos et occupent la partie droite de la page.
const ballLayout = [
  [-1.52, 1.18, -0.25, 0.38],
  [-0.62, 1.56, 0.35, 0.27],
  [0.34, 1.23, -0.45, 0.52],
  [1.32, 1.42, 0.18, 0.34],
  [-1.72, 0.17, 0.42, 0.29],
  [-0.67, 0.34, -0.3, 0.62],
  [0.72, 0.26, 0.35, 0.42],
  [1.72, 0.21, -0.35, 0.3],
  [-1.35, -0.83, -0.38, 0.49],
  [-0.25, -0.89, 0.36, 0.34],
  [0.88, -0.91, -0.22, 0.48],
  [1.74, -0.86, 0.4, 0.27],
  [-0.63, -1.7, -0.3, 0.26],
  [0.68, -1.64, 0.25, 0.39],
  [-1.88, 1.54, 0.1, 0.22],
  [-1.12, 1.76, -0.25, 0.2],
  [0.96, 1.82, 0.3, 0.24],
  [1.94, 1.12, -0.2, 0.21],
  [-1.96, 0.72, 0.25, 0.22],
  [0.06, 0.88, -0.4, 0.31],
  [1.98, -0.34, 0.2, 0.22],
  [-1.92, -0.35, -0.15, 0.24],
  [-1.08, -1.36, 0.35, 0.23],
  [0.18, -1.4, -0.35, 0.3],
  [1.62, -1.49, 0.12, 0.26],
  [0.02, 2.0, -0.15, 0.21],
  [-1.52, -1.64, 0.2, 0.22],
  [1.61, 0.82, -0.35, 0.21],
];

try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0, 9.5);

  sculpture = new THREE.Group();
  scene.add(sculpture);

  const geometry = new THREE.SphereGeometry(1, 28, 20);
  ballLayout.forEach(([x, y, z, size], index) => {
    const mesh = new THREE.Mesh(geometry, palettes[index % palettes.length]);
    mesh.scale.setScalar(size);
    sculpture.add(mesh);
    balls.push({
      mesh,
      base: new THREE.Vector3(x, y, z),
      phase: (index / ballLayout.length) * Math.PI * 2,
      size,
      delay: (index % 8) * 0.045,
      burstTarget: new THREE.Vector3(),
      offset: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      curve: new THREE.Vector3(),
    });
  });

  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("click", triggerBurst);
  document.addEventListener("visibilitychange", onVisibilityChange);
  renderFrame();
} catch (error) {
  console.error("Impossible d'initialiser la sculpture 3D :", error);
  fallback.hidden = false;
}

function resize() {
  if (!renderer || !camera) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  const verticalFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.z = width < 700
    ? Math.max(11, 2.25 / (verticalFov * camera.aspect))
    : 9.5;
  sculpture.position.set(width < 700 ? 0.12 : 2.1, width < 700 ? -1.35 : 0, 0);
  camera.updateProjectionMatrix();
  renderFrame();
}

function triggerBurst() {
  burstTime = 0;
  const halfHeight = camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfWidth = halfHeight * camera.aspect;
  const centerX = sculpture.position.x;
  const centerY = sculpture.position.y;

  balls.forEach(({ base, phase, size, burstTarget, offset, velocity, curve }, index) => {
    const direction = new THREE.Vector3(
      base.x + Math.sin(phase) * 0.2,
      base.y + Math.cos(phase) * 0.2,
      0,
    ).normalize();
    const horizontalLimit = direction.x === 0
      ? Infinity
      : direction.x > 0
        ? (halfWidth - centerX) / direction.x
        : (-halfWidth - centerX) / direction.x;
    const verticalLimit = direction.y === 0
      ? Infinity
      : direction.y > 0
        ? (halfHeight - centerY) / direction.y
        : (-halfHeight - centerY) / direction.y;
    const distance = Math.min(horizontalLimit, verticalLimit) - size * 1.8;
    const spread = 0.82 + ((index * 7) % balls.length) / balls.length * 0.16;
    burstTarget.set(
      direction.x * distance * spread - base.x,
      direction.y * distance * spread - base.y,
      Math.sin(phase * 2) * 0.5 - base.z,
    );
    curve.set(-direction.y, direction.x, Math.cos(phase * 2) * 0.3)
      .multiplyScalar(0.65 + (index % 4) * 0.13);

    if (reducedMotion) {
      offset.copy(burstTarget);
      velocity.set(0, 0, 0);
    }
  });

  if (reducedMotion) {
    renderFrame();
  } else if (!isAnimating) {
    isAnimating = true;
    previousFrame = 0;
    animationFrame = requestAnimationFrame(animate);
  }
}

function onVisibilityChange() {
  if (document.hidden) {
    cancelAnimationFrame(animationFrame);
  } else if (isAnimating && !reducedMotion) {
    previousFrame = 0;
    animationFrame = requestAnimationFrame(animate);
  }
}

function animate(timestamp) {
  const delta = previousFrame === 0 ? 0 : Math.min((timestamp - previousFrame) / 1000, 0.05);
  previousFrame = timestamp;
  burstTime += delta;
  const expanding = burstTime < 1;
  let settled = !expanding;

  balls.forEach(({ base, burstTarget, delay, offset, velocity }) => {
    const launching = expanding && burstTime >= delay;
    const stiffness = launching ? 42 : 20;
    const damping = launching ? 11.8 : 8.5;
    const targetX = launching ? burstTarget.x : 0;
    const targetY = launching ? burstTarget.y : 0;
    const targetZ = launching ? burstTarget.z : 0;
    velocity.x += (targetX - offset.x) * stiffness * delta;
    velocity.y += (targetY - offset.y) * stiffness * delta;
    velocity.z += (targetZ - offset.z) * stiffness * delta;
    velocity.multiplyScalar(Math.exp(-damping * delta));
    offset.addScaledVector(velocity, delta);

    if (offset.lengthSq() < 0.0004 && velocity.lengthSq() < 0.0025) {
      offset.set(0, 0, 0);
      velocity.set(0, 0, 0);
    } else {
      settled = false;
    }
  });

  renderFrame();
  if (settled) {
    isAnimating = false;
    burstTime = Number.POSITIVE_INFINITY;
    return;
  }
  animationFrame = requestAnimationFrame(animate);
}

function renderFrame() {
  const active = Number.isFinite(burstTime);
  const returnProgress = active
    ? THREE.MathUtils.clamp((burstTime - 1) / 0.95, 0, 1)
    : 0;
  balls.forEach(({ mesh, base, size, delay, phase, offset, curve }) => {
    const travel = active
      ? THREE.MathUtils.clamp((burstTime - delay) / 0.9, 0, 1)
      : 0;
    const arc = active && burstTime < 1
      ? Math.sin(travel * Math.PI)
      : Math.sin(returnProgress * Math.PI) * 0.35;
    mesh.position.copy(base).add(offset).addScaledVector(curve, arc);
    mesh.scale.setScalar(size * (1 + Math.sin(travel * Math.PI) * 0.12));
  });
  renderer.render(scene, camera);
}
