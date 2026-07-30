import * as THREE from 'three';
import { ARENA } from './config.js';

// ---------------------------------------------------------------------------
// Procedural textures. No asset files to load, no CORS, no download weight.
// Each one paints noise onto a canvas and hands it to Three as a texture.
// ---------------------------------------------------------------------------

function noiseCanvas(size, base, contrast, grain) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    // layered value noise: coarse blotches + fine grain
    const x = i % size, y = (i / size) | 0;
    const coarse =
      Math.sin(x * 0.045) * Math.cos(y * 0.037) * 0.5 +
      Math.sin((x + y) * 0.017) * 0.5;
    const n = (Math.random() - 0.5) * grain + coarse * contrast;
    const v = Math.max(0, Math.min(255, base + n * 255));
    const o = i * 4;
    img.data[o] = v * 1.02;
    img.data[o + 1] = v * 0.97;
    img.data[o + 2] = v * 0.88;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // scratch some mortar lines in so flat walls read as masonry
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  for (let row = 0; row < 6; row++) {
    const y = (row + 0.5) * (size / 6);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
    const offset = row % 2 ? size / 8 : 0;
    for (let col = 0; col < 4; col++) {
      const x = offset + col * (size / 4);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + size / 6); ctx.stroke();
    }
  }
  return c;
}

function stoneTexture(repeat, base = 118, contrast = 0.1, grain = 0.16) {
  const tex = new THREE.CanvasTexture(noiseCanvas(256, base, contrast, grain));
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------------------

export class World {
  constructor(scene) {
    this.scene = scene;
    this.colliders = [];      // THREE.Box3, used by the player controller
    this.solids = [];         // meshes, used by spell raycasts
    this.torches = [];        // { light, base } for flicker
    this.spawns = [];

    this.#lights();
    this.#ground();
    this.#outerWall();
    this.#pillars();
    this.#platforms();
    this.#altar();
    this.#embers();
    this.#spawnPoints();
  }

  #lights() {
    this.scene.background = new THREE.Color(0x14120f);
    this.scene.fog = new THREE.FogExp2(0x14120f, 0.016);

    this.scene.add(new THREE.HemisphereLight(0x5a6a7a, 0x241c14, 0.55));

    const moon = new THREE.DirectionalLight(0x9fb6cc, 0.9);
    moon.position.set(-38, 54, 26);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const d = 55;
    moon.shadow.camera.left = -d;
    moon.shadow.camera.right = d;
    moon.shadow.camera.top = d;
    moon.shadow.camera.bottom = -d;
    moon.shadow.camera.far = 140;
    moon.shadow.bias = -0.0009;
    this.scene.add(moon);
  }

  #ground() {
    const mat = new THREE.MeshStandardMaterial({
      map: stoneTexture(22, 104, 0.12, 0.2),
      roughness: 0.95,
      metalness: 0.02
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA.radius + 3, 72), mat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.solids.push(floor);
  }

  #outerWall() {
    const mat = new THREE.MeshStandardMaterial({
      map: stoneTexture(14, 92, 0.14, 0.18),
      roughness: 0.92,
      side: THREE.BackSide
    });
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA.radius + 3, ARENA.radius + 3, ARENA.wallHeight, 64, 1, true),
      mat
    );
    wall.position.y = ARENA.wallHeight / 2;
    wall.receiveShadow = true;
    this.scene.add(wall);
    this.solids.push(wall);
    // The boundary is enforced as a radial clamp in player.js, not a collider box.
  }

  #box(w, h, d, x, y, z, mat, solid = true, rotY = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.solids.push(mesh);
    if (solid) {
      this.colliders.push(new THREE.Box3().setFromObject(mesh));
    }
    return mesh;
  }

  #torch(x, y, z) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2119, roughness: 0.9 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.1, 8), mat);
    post.position.set(x, y + 0.55, z);
    post.castShadow = true;
    this.scene.add(post);

    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffb15c })
    );
    flame.position.set(x, y + 1.2, z);
    this.scene.add(flame);

    const light = new THREE.PointLight(0xff9a45, 3.2, 22, 2);
    light.position.set(x, y + 1.3, z);
    this.scene.add(light);
    this.torches.push({ light, flame, base: 3.2, seed: Math.random() * 10 });
  }

  #pillars() {
    const mat = new THREE.MeshStandardMaterial({
      map: stoneTexture(3, 112, 0.11, 0.15),
      roughness: 0.9
    });
    const count = 12;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = 30;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      // some pillars are snapped off — ruins, not a colonnade
      const broken = i % 4 === 1;
      const h = broken ? 3.2 + Math.random() * 1.5 : 8.5;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, h, 12), mat);
      mesh.position.set(x, h / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.solids.push(mesh);
      this.colliders.push(new THREE.Box3().setFromObject(mesh));

      if (!broken) {
        this.#box(2.4, 0.5, 2.4, x, h, z, mat, false, a);
        this.#torch(x * 0.88, 0, z * 0.88);
      }
    }
  }

  #platforms() {
    const mat = new THREE.MeshStandardMaterial({
      map: stoneTexture(4, 100, 0.12, 0.16),
      roughness: 0.94
    });
    // Four raised corners with stepped approaches. Steps are just short boxes —
    // the player controller steps up anything under PLAYER.stepHeight.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const r = 19;
      const cx = Math.cos(a) * r, cz = Math.sin(a) * r;

      this.#box(9, 2.6, 9, cx - 4.5, 0, cz - 4.5, mat, true, 0);

      // stair run leading outward
      const dx = Math.cos(a), dz = Math.sin(a);
      for (let s = 0; s < 6; s++) {
        const h = 2.6 - s * 0.43;
        const sx = cx + dx * (5.2 + s * 1.0);
        const sz = cz + dz * (5.2 + s * 1.0);
        this.#box(3.4, Math.max(h, 0.2), 1.1, sx - 1.7, 0, sz - 0.55, mat, true, 0);
      }
    }
  }

  #altar() {
    const mat = new THREE.MeshStandardMaterial({
      map: stoneTexture(2, 126, 0.1, 0.14),
      roughness: 0.8
    });
    this.#box(7, 1.2, 7, -3.5, 0, -3.5, mat);
    this.#box(4.6, 1.0, 4.6, -2.3, 1.2, -2.3, mat);

    const crown = new THREE.Mesh(
      new THREE.TorusGeometry(1.1, 0.16, 10, 28),
      new THREE.MeshStandardMaterial({
        color: 0xb98a4b, roughness: 0.35, metalness: 0.85,
        emissive: 0x2a1a06, emissiveIntensity: 1
      })
    );
    crown.position.set(0, 3.0, 0);
    crown.rotation.x = Math.PI / 2;
    crown.castShadow = true;
    this.scene.add(crown);
    this.crown = crown;

    const glow = new THREE.PointLight(0xd8a45a, 2.4, 16, 2);
    glow.position.set(0, 3.2, 0);
    this.scene.add(glow);
  }

  #embers() {
    const n = 320;
    const pos = new Float32Array(n * 3);
    this.emberSeed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * ARENA.radius;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * 9;
      pos[i * 3 + 2] = Math.sin(a) * r;
      this.emberSeed[i] = Math.random() * 6.28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.embers = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0xffa860, size: 0.09, transparent: true, opacity: 0.55, depthWrite: false
      })
    );
    this.scene.add(this.embers);
  }

  #spawnPoints() {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.spawns.push(new THREE.Vector3(Math.cos(a) * 34, 0.2, Math.sin(a) * 34));
    }
  }

  randomSpawn() {
    return this.spawns[(Math.random() * this.spawns.length) | 0].clone();
  }

  update(dt, elapsed) {
    for (const t of this.torches) {
      const f = 0.78 + Math.sin(elapsed * 9 + t.seed) * 0.12 + Math.random() * 0.12;
      t.light.intensity = t.base * f;
      t.flame.scale.setScalar(0.85 + f * 0.3);
    }
    if (this.crown) this.crown.rotation.z += dt * 0.35;

    const p = this.embers.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * 0.35;
      if (y > 10) y = 0;
      p.setY(i, y);
      p.setX(i, p.getX(i) + Math.sin(elapsed * 0.6 + this.emberSeed[i]) * dt * 0.25);
    }
    p.needsUpdate = true;
  }
}
