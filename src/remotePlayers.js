import * as THREE from 'three';
import { PLAYER, NET } from './config.js';

// A hooded figure. Robed silhouettes hide the fact that we have no animation
// rig — the body slides, the cloak sways, and at combat range it reads fine.
function buildAvatar(colour) {
  const g = new THREE.Group();

  const robe = new THREE.MeshStandardMaterial({ color: 0x3b3128, roughness: 0.95 });
  const trim = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5, metalness: 0.3 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.52, 1.32, 12), robe);
  body.position.y = 0.66;
  body.castShadow = true;
  g.add(body);

  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), robe);
  shoulders.position.y = 1.32;
  shoulders.scale.set(1.15, 0.7, 0.9);
  shoulders.castShadow = true;
  g.add(shoulders);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 1 }));
  head.position.y = 1.58;
  g.add(head);

  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.5, 12), robe);
  hood.position.set(0, 1.6, -0.03);
  hood.castShadow = true;
  g.add(hood);

  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.045, 8, 20), trim);
  sash.position.y = 1.0;
  sash.rotation.x = Math.PI / 2;
  g.add(sash);

  // faint eye-glow so you can tell which way they're facing in the dark
  const eyes = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8),
    new THREE.MeshBasicMaterial({ color: colour }));
  eyes.position.set(0, 1.57, -0.15);
  g.add(eyes);

  // single invisible box used for hit tests — cheap and predictable
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, PLAYER.height, 0.9),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitbox.position.y = PLAYER.height / 2;
  g.add(hitbox);

  return { group: g, hitbox };
}

function nameplate(name) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, depthTest: false, transparent: true
  }));
  sprite.scale.set(1.7, 0.42, 1);
  sprite.position.y = 2.15;

  const draw = (hp) => {
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    ctx.font = '600 30px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.75)';
    ctx.fillText(name, 128, 30);
    ctx.fillStyle = '#e8dfcd';
    ctx.fillText(name, 128, 28);
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(48, 40, 160, 8);
    ctx.fillStyle = '#8f2f26';
    ctx.fillRect(49, 41, 158 * Math.max(0, hp) / PLAYER.maxHealth, 6);
    tex.needsUpdate = true;
  };
  draw(PLAYER.maxHealth);
  return { sprite, draw };
}

const PALETTE = [0x5fa8d3, 0xb98a4b, 0x8f2f26, 0x7d6bb0, 0xd4a017, 0x4e9a8f, 0xc4653a, 0x9aa7b5];

export class RemotePlayers {
  constructor(scene) {
    this.scene = scene;
    this.map = new Map();  // id -> record
  }

  #colourFor(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  ensure(id, name) {
    let rec = this.map.get(id);
    if (rec) {
      if (name && rec.name !== name) { rec.name = name; }
      return rec;
    }
    const colour = this.#colourFor(id);
    const { group, hitbox } = buildAvatar(colour);
    const plate = nameplate(name || 'Wanderer');
    group.add(plate.sprite);
    this.scene.add(group);

    rec = {
      id, name: name || 'Wanderer', colour, group, hitbox, plate,
      buffer: [],            // { t, x, y, z, yaw }
      hp: PLAYER.maxHealth,
      alive: true,
      kills: 0, deaths: 0
    };
    hitbox.userData.playerId = id;
    this.map.set(id, rec);
    return rec;
  }

  applyState(id, name, msg) {
    const rec = this.ensure(id, name);
    rec.buffer.push({ t: performance.now(), x: msg.p[0], y: msg.p[1], z: msg.p[2], yaw: msg.y });
    if (rec.buffer.length > 24) rec.buffer.shift();
    if (typeof msg.h === 'number' && msg.h !== rec.hp) {
      rec.hp = msg.h;
      rec.plate.draw(rec.hp);
    }
    const alive = msg.a !== 0;
    if (alive !== rec.alive) {
      rec.alive = alive;
      rec.group.visible = alive;
    }
  }

  remove(id) {
    const rec = this.map.get(id);
    if (!rec) return;
    this.scene.remove(rec.group);
    rec.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose?.();
    });
    this.map.delete(id);
  }

  hitboxes() {
    const out = [];
    for (const rec of this.map.values()) if (rec.alive) out.push(rec.hitbox);
    return out;
  }

  get(id) { return this.map.get(id); }
  all() { return [...this.map.values()]; }

  update(dt) {
    const renderTime = performance.now() - NET.interpDelayMs;
    for (const rec of this.map.values()) {
      const b = rec.buffer;
      if (b.length === 0) continue;

      // find the two samples that straddle renderTime, then blend between them
      let a = b[0], c = b[b.length - 1];
      for (let i = 0; i < b.length - 1; i++) {
        if (b[i].t <= renderTime && b[i + 1].t >= renderTime) { a = b[i]; c = b[i + 1]; break; }
      }
      const span = c.t - a.t;
      const f = span > 0 ? Math.min(1, Math.max(0, (renderTime - a.t) / span)) : 1;

      rec.group.position.set(
        a.x + (c.x - a.x) * f,
        a.y + (c.y - a.y) * f,
        a.z + (c.z - a.z) * f
      );
      // shortest-path angle blend so they don't spin the long way round
      let dy = ((c.yaw - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      rec.group.rotation.y = a.yaw + dy * f;

      // drop stale samples
      while (b.length > 2 && b[1].t < renderTime - 500) b.shift();
    }
  }
}
