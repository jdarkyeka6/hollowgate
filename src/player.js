import * as THREE from 'three';
import { PLAYER, ARENA } from './config.js';

const HALF_PI = Math.PI / 2 - 0.001;

export class Player {
  constructor(camera, world, domElement) {
    this.camera = camera;
    this.world = world;
    this.dom = domElement;

    this.position = world.randomSpawn();   // feet position
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;

    this.health = PLAYER.maxHealth;
    this.alive = true;
    this.respawnTimer = 0;

    this.keys = Object.create(null);
    this.locked = false;
    this.bob = 0;

    this.#bindInput();
    this.#viewmodel();
  }

  #bindInput() {
    addEventListener('keydown', e => {
      if (!this.locked) return;              // let the lobby form behave normally
      this.keys[e.code] = true;
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', e => { this.keys[e.code] = false; });

    this.dom.addEventListener('click', () => {
      if (!this.locked) this.dom.requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.keys = Object.create(null);   // don't let keys stick
    });
    document.addEventListener('mousemove', e => {
      if (!this.locked) return;
      const s = 0.0022;
      this.yaw -= e.movementX * s;
      this.pitch -= e.movementY * s;
      this.pitch = Math.max(-HALF_PI, Math.min(HALF_PI, this.pitch));
    });
  }

  // A pair of gloved hands cupping a rune — cheap, but it sells first-person.
  #viewmodel() {
    const g = new THREE.Group();

    const cloth = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.95 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x9c7b5c, roughness: 0.8 });

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.55, 8), cloth);
    forearm.position.set(0.3, -0.34, -0.52);
    forearm.rotation.set(1.15, 0.1, -0.25);
    g.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), skin);
    hand.position.set(0.24, -0.16, -0.72);
    g.add(hand);

    const rune = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.075),
      new THREE.MeshBasicMaterial({ color: 0x5fa8d3 })
    );
    rune.position.set(0.24, -0.05, -0.74);
    g.add(rune);

    const runeGlow = new THREE.PointLight(0x5fa8d3, 1.4, 3.5, 2);
    runeGlow.position.copy(rune.position);
    g.add(runeGlow);

    this.rune = rune;
    this.runeGlow = runeGlow;
    this.viewmodel = g;
    this.camera.add(g);
  }

  setSpellColour(hex) {
    this.rune.material.color.setHex(hex);
    this.runeGlow.color.setHex(hex);
  }

  kick(amount = 0.045) {
    this.recoil = (this.recoil || 0) + amount;
  }

  // -- collision ------------------------------------------------------------

  #aabb(out = new THREE.Box3()) {
    const r = PLAYER.radius, p = this.position;
    out.min.set(p.x - r, p.y, p.z - r);
    out.max.set(p.x + r, p.y + PLAYER.height, p.z + r);
    return out;
  }

  #resolveAxis(axis, delta) {
    const box = this.#aabb();
    for (const c of this.world.colliders) {
      if (!box.intersectsBox(c)) continue;

      if (axis === 'y') {
        if (delta <= 0) { this.position.y = c.max.y; this.onGround = true; }
        else { this.position.y = c.min.y - PLAYER.height; }
        this.velocity.y = 0;
      } else {
        // Step-up: if the blocker's top is a short hop above our feet, climb it.
        const rise = c.max.y - this.position.y;
        if (rise > 0 && rise <= PLAYER.stepHeight) {
          this.position.y = c.max.y;
          this.onGround = true;
        } else if (delta > 0) {
          this.position[axis] = (axis === 'x' ? c.min.x : c.min.z) - PLAYER.radius;
        } else {
          this.position[axis] = (axis === 'x' ? c.max.x : c.max.z) + PLAYER.radius;
        }
      }
      this.#aabb(box);
    }
  }

  // -- update ---------------------------------------------------------------

  update(dt) {
    if (!this.alive) {
      this.respawnTimer -= dt;
      this.camera.position.set(this.position.x, this.position.y + 0.5, this.position.z);
      this.camera.rotation.set(0, this.yaw, 0, 'YXZ');
      return;
    }

    const k = this.keys;
    const wish = new THREE.Vector3(
      (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0),
      0,
      (k.KeyS ? 1 : 0) - (k.KeyW ? 1 : 0)
    );
    if (wish.lengthSq() > 0) {
      wish.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    }

    const speed = (k.ShiftLeft || k.ShiftRight) ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
    const accel = this.onGround ? PLAYER.accel : PLAYER.airAccel;

    this.velocity.x += wish.x * accel * dt;
    this.velocity.z += wish.z * accel * dt;

    if (this.onGround) {
      const drop = PLAYER.friction * dt;
      const flat = new THREE.Vector2(this.velocity.x, this.velocity.z);
      const len = flat.length();
      if (len > 0) {
        const scale = Math.max(0, len - len * drop) / len;
        this.velocity.x *= scale;
        this.velocity.z *= scale;
      }
    }

    // clamp horizontal speed
    const flatLen = Math.hypot(this.velocity.x, this.velocity.z);
    if (flatLen > speed) {
      this.velocity.x *= speed / flatLen;
      this.velocity.z *= speed / flatLen;
    }

    if (k.Space && this.onGround) {
      this.velocity.y = PLAYER.jumpSpeed;
      this.onGround = false;
    }

    this.velocity.y -= PLAYER.gravity * dt;
    this.onGround = false;

    const dx = this.velocity.x * dt;
    const dy = this.velocity.y * dt;
    const dz = this.velocity.z * dt;

    this.position.x += dx; this.#resolveAxis('x', dx);
    this.position.z += dz; this.#resolveAxis('z', dz);
    this.position.y += dy; this.#resolveAxis('y', dy);

    // floor + arena boundary
    if (this.position.y <= 0) { this.position.y = 0; this.velocity.y = 0; this.onGround = true; }
    const r = Math.hypot(this.position.x, this.position.z);
    const limit = ARENA.radius - PLAYER.radius;
    if (r > limit) {
      this.position.x *= limit / r;
      this.position.z *= limit / r;
    }

    // camera: eye height + subtle head bob + recoil settle
    if (this.onGround && flatLen > 0.6) this.bob += dt * flatLen * 1.5;
    const bobY = Math.sin(this.bob) * 0.035;
    const bobX = Math.cos(this.bob * 0.5) * 0.02;

    this.recoil = (this.recoil || 0) * Math.max(0, 1 - dt * 9);

    this.camera.position.set(
      this.position.x + bobX,
      this.position.y + PLAYER.eyeHeight + bobY,
      this.position.z
    );
    this.camera.rotation.set(this.pitch + this.recoil, this.yaw, 0, 'YXZ');

    this.viewmodel.position.y = -bobY * 0.6 - this.recoil * 0.5;
    this.viewmodel.position.x = -bobX * 0.6;
  }

  damage(amount) {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - amount);
    if (this.health === 0) {
      this.alive = false;
      this.respawnTimer = PLAYER.respawnDelay;
      return true;   // died
    }
    return false;
  }

  respawn() {
    this.position.copy(this.world.randomSpawn());
    this.velocity.set(0, 0, 0);
    this.health = PLAYER.maxHealth;
    this.alive = true;
    // face the centre of the arena
    this.yaw = Math.atan2(-this.position.x, -this.position.z) + Math.PI;
    this.pitch = 0;
  }

  eyePosition(out = new THREE.Vector3()) {
    return out.set(this.position.x, this.position.y + PLAYER.eyeHeight, this.position.z);
  }

  lookDirection(out = new THREE.Vector3()) {
    return this.camera.getWorldDirection(out);
  }
}
