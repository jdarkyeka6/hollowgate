import * as THREE from 'three';
import { SPELLS } from './config.js';

const up = new THREE.Vector3(0, 1, 0);

export class Combat {
  /**
   * @param {object} deps { scene, camera, player, remotes, world, net, hud }
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.selected = 0;
    this.cooldowns = SPELLS.map(() => 0);
    this.tracers = [];
    this.projectiles = [];
    this.impacts = [];
    this.raycaster = new THREE.Raycaster();
  }

  select(i) {
    if (i < 0 || i >= SPELLS.length) return;
    this.selected = i;
    this.player.setSpellColour(SPELLS[i].colour);
    this.hud.setSpell(i);
  }

  ready(i = this.selected) { return this.cooldowns[i] <= 0; }

  // -- casting --------------------------------------------------------------

  castLocal() {
    if (!this.player.alive) return;
    const i = this.selected;
    if (this.cooldowns[i] > 0) return;
    const spell = SPELLS[i];
    this.cooldowns[i] = spell.cooldown;

    const origin = this.player.eyePosition();
    const dir = this.player.lookDirection().clone();
    if (spell.spread) {
      dir.x += (Math.random() - 0.5) * spell.spread;
      dir.y += (Math.random() - 0.5) * spell.spread;
      dir.normalize();
    }

    this.player.kick(spell.kind === 'projectile' ? 0.055 : 0.03);

    // tell everyone else so they see the same effect
    this.net.send('cast', {
      s: spell.id,
      o: [origin.x, origin.y, origin.z],
      d: [dir.x, dir.y, dir.z]
    });

    if (spell.kind === 'hitscan') this.#fireHitscan(spell, origin, dir, true);
    else this.#spawnProjectile(spell, origin, dir, true);
  }

  // A cast that arrived over the network — visuals only, never damage.
  applyRemoteCast(msg) {
    const spell = SPELLS.find(s => s.id === msg.s);
    if (!spell) return;
    const origin = new THREE.Vector3(...msg.o);
    const dir = new THREE.Vector3(...msg.d);
    if (spell.kind === 'hitscan') this.#fireHitscan(spell, origin, dir, false);
    else this.#spawnProjectile(spell, origin, dir, false);
  }

  #fireHitscan(spell, origin, dir, mine) {
    let end = origin.clone().addScaledVector(dir, spell.range);

    if (mine) {
      this.raycaster.set(origin, dir);
      this.raycaster.far = spell.range;
      const targets = [...this.world.solids, ...this.remotes.hitboxes()];
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length) {
        const hit = hits[0];
        end = hit.point.clone();
        const victim = hit.object.userData.playerId;
        if (victim) {
          this.net.send('hit', { t: victim, d: spell.damage });
          this.hud.hitMarker();
        } else {
          this.#impact(end, spell.colour, 0.5);
        }
      }
    }

    this.#tracer(origin, end, spell.colour);
  }

  #spawnProjectile(spell, origin, dir, mine) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      new THREE.MeshBasicMaterial({ color: spell.colour })
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);

    const light = new THREE.PointLight(spell.colour, 2.2, 10, 2);
    mesh.add(light);

    this.projectiles.push({
      spell, mesh, mine,
      vel: dir.clone().multiplyScalar(spell.speed),
      life: 5
    });
  }

  // -- effects --------------------------------------------------------------

  #tracer(from, to, colour) {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.12 });
  }

  #impact(pos, colour, scale = 1) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.35 * scale, 12, 12),
      new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.85 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);

    const light = new THREE.PointLight(colour, 6 * scale, 14 * scale, 2);
    light.position.copy(pos);
    this.scene.add(light);

    this.impacts.push({ mesh, light, life: 0.35, scale });
  }

  // -- per-frame ------------------------------------------------------------

  update(dt) {
    for (let i = 0; i < this.cooldowns.length; i++) {
      if (this.cooldowns[i] > 0) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    }

    // projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.addScaledVector(up, -p.spell.gravity * dt);

      const step = p.vel.clone().multiplyScalar(dt);
      const dist = step.length();
      const dir = step.clone().normalize();

      let hitPoint = null;
      if (dist > 0) {
        this.raycaster.set(p.mesh.position, dir);
        this.raycaster.far = dist + 0.16;
        const targets = p.mine
          ? [...this.world.solids, ...this.remotes.hitboxes()]
          : this.world.solids;
        const hits = this.raycaster.intersectObjects(targets, false);
        if (hits.length) hitPoint = hits[0].point.clone();
      }

      p.mesh.position.add(step);
      if (p.mesh.position.y < 0) { hitPoint = p.mesh.position.clone(); hitPoint.y = 0; }

      if (hitPoint || p.life <= 0) {
        const at = hitPoint || p.mesh.position.clone();
        this.#impact(at, p.spell.colour, 2.2);
        if (p.mine) this.#splash(at, p.spell);
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      t.line.material.opacity = Math.max(0, t.life / 0.12) * 0.9;
      if (t.life <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        t.line.material.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // impact flashes
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const e = this.impacts[i];
      e.life -= dt;
      const f = Math.max(0, e.life / 0.35);
      e.mesh.scale.setScalar(1 + (1 - f) * 2.5);
      e.mesh.material.opacity = f * 0.85;
      e.light.intensity = f * 6 * e.scale;
      if (e.life <= 0) {
        this.scene.remove(e.mesh);
        this.scene.remove(e.light);
        e.mesh.geometry.dispose();
        e.mesh.material.dispose();
        this.impacts.splice(i, 1);
      }
    }
  }

  #splash(at, spell) {
    for (const rec of this.remotes.all()) {
      if (!rec.alive) continue;
      const centre = rec.group.position.clone();
      centre.y += 0.9;
      const d = centre.distanceTo(at);
      if (d > spell.splashRadius) continue;
      const falloff = 1 - (d / spell.splashRadius) * 0.65;
      this.net.send('hit', { t: rec.id, d: Math.round(spell.damage * falloff) });
      this.hud.hitMarker();
    }
  }
}
