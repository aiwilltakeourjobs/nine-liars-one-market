// world.js: renderer, camera, lights, ground, decoration, resize and quality.
//
// Budget for a 4 GB Chromebook / mid-range phone:
//   * devicePixelRatio capped (1.25 on low-end, 1.75 otherwise); MSAA only on capable devices
//   * one shadow-casting directional light, 512-1024 px shadow map, tight frustum
//   * Lambert/Standard materials, flat low-poly geometry, 64 px textures
//   * repeated decoration drawn with one InstancedMesh (one draw call)
//   * adaptive: if frames stay slow, drop to DPR 1 and switch shadows off

import * as THREE from 'three';
import { ARENA } from './config.js';

export function createWorld(stage, { lowEnd }) {
  const maxDpr = lowEnd ? 1.25 : 1.75;
  const renderer = new THREE.WebGLRenderer({ antialias: !lowEnd, powerPreference: 'default' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd3ff);
  scene.fog = new THREE.Fog(0x9fd3ff, 30, 60);

  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 100);
  const camBase = new THREE.Vector3(0, 17, 13);
  const camTarget = new THREE.Vector3(0, 0, 0.8);

  scene.add(new THREE.HemisphereLight(0xdff1ff, 0x4a6b3a, 1.8));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(6, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(lowEnd ? 512 : 1024, lowEnd ? 512 : 1024);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, near: 1, far: 40 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Ground: arena tile texture + a darker border ring.
  const groundGeo = new THREE.PlaneGeometry(ARENA.halfW * 2, ARENA.halfD * 2);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);
  const outerGeo = new THREE.PlaneGeometry(80, 60);
  outerGeo.rotateX(-Math.PI / 2);
  const outer = new THREE.Mesh(outerGeo, new THREE.MeshLambertMaterial({ color: 0x3f7a45 }));
  outer.position.y = -0.02;
  scene.add(outer);

  function setGroundTexture(tex, maxAniso) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(ARENA.halfW, ARENA.halfD); // 64 px tile, 1 per 2 units
    tex.anisotropy = Math.min(4, maxAniso);
    groundMat.map = tex;
    groundMat.needsUpdate = true;
  }

  // Decoration: low-poly trees around the arena, one InstancedMesh per part.
  const TREES = 46;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 0.6, 6), new THREE.MeshLambertMaterial({ color: 0x7a5230 }), TREES);
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.7, 1.6, 7), new THREE.MeshLambertMaterial({ color: 0x2f8f4e, flatShading: true }), TREES);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  for (let i = 0; i < TREES; i++) {
    const a = (i / TREES) * Math.PI * 2;
    const rx = ARENA.halfW + 2 + (i % 3) * 1.4;
    const rz = ARENA.halfD + 2 + ((i + 1) % 3) * 1.2;
    const x = Math.cos(a) * rx;
    const z = Math.sin(a) * rz;
    const s = 0.8 + ((i * 7) % 5) * 0.12;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i);
    sc.set(s, s, s);
    trunk.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.3 * s, z), q, sc));
    crown.setMatrixAt(i, m.compose(new THREE.Vector3(x, (0.6 + 0.8) * s, z), q, sc));
  }
  scene.add(trunk, crown);

  // Resize: fill the window, keep the whole arena in view at any aspect ratio.
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    const pushBack = Math.max(1, 16 / 9 / camera.aspect); // narrower than 16:9 -> move the camera back
    camera.position.copy(camBase).multiplyScalar(pushBack);
    camera.lookAt(camTarget);
    camera.far = 100 * pushBack;
    camera.updateProjectionMatrix();
    scene.fog.near = 30 * pushBack; // fog and far plane follow the camera distance
    scene.fog.far = 60 * pushBack;
    stage.style.fontSize = 20 * Math.max(0.55, Math.min(w / 1280, h / 720)) + 'px';
  }
  window.addEventListener('resize', resize);
  resize();

  // Adaptive quality: average frame time over ~2 s of play.
  let samples = 0;
  let total = 0;
  let degraded = false;
  function sampleFrame(dt) {
    if (degraded) return;
    total += dt;
    if (++samples < 120) return;
    if (total / samples > 1 / 40) {
      degraded = true;
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = false;
      sun.castShadow = false;
      scene.traverse((o) => o.material && (o.material.needsUpdate = true));
      resize();
      console.info('[world] slow device: dropped to DPR 1, shadows off');
    }
    samples = 0;
    total = 0;
  }

  return { renderer, scene, camera, ground, setGroundTexture, sampleFrame, get degraded() { return degraded; } };
}
