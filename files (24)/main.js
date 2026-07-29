import * as THREE from 'three';
import { NET, SPELLS, MATCH } from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { RemotePlayers } from './remotePlayers.js';
import { Combat } from './combat.js';
import { Hud } from './hud.js';
import { Lobby } from './lobby.js';
import { Net } from './net/index.js';

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.05, 400);
scene.add(camera);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------------------
// Systems
// ---------------------------------------------------------------------------
const world = new World(scene);
const player = new Player(camera, world, renderer.domElement);
const remotes = new RemotePlayers(scene);
const hud = new Hud();
const net = new Net();
const combat = new Combat({ scene, camera, player, remotes, world, net, hud });

const lobby = new Lobby({
  net,
  onStart: (killTarget) => beginMatch(killTarget),
  onLeave: () => leaveLobby()
});

let phase = 'menu';        // menu | lobby | playing | results
let myName = 'Wanderer';
let killTarget = MATCH.defaultKillTarget;
const scores = new Map();  // id -> { name, kills, deaths }

function showScreen(id) {
  for (const el of document.querySelectorAll('.screen')) el.classList.remove('on');
  if (id) $(id).classList.add('on');
  $('hud').style.display = id ? 'none' : 'block';
}

function score(id, name) {
  let s = scores.get(id);
  if (!s) { s = { name: name || 'Wanderer', kills: 0, deaths: 0 }; scores.set(id, s); }
  if (name) s.name = name;
  return s;
}

function nameOf(id) {
  if (id === net.playerId) return myName;
  return remotes.get(id)?.name || scores.get(id)?.name || 'Wanderer';
}

function standings() {
  return [...scores.entries()]
    .map(([id, s]) => ({ id, ...s, you: id === net.playerId }))
    .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
}

function refreshBoard() {
  const rows = standings();
  hud.setBoard(rows);
  hud.setPresence(remotes.all().length);
  hud.setObjective(rows[0]?.kills || 0, killTarget);
}

// ---------------------------------------------------------------------------
// Network handlers
// ---------------------------------------------------------------------------
net.on('join', ({ from, name }) => {
  if (phase === 'playing') remotes.ensure(from, name);
  score(from, name);
  refreshBoard();
});

net.on('leave', ({ from }) => {
  remotes.remove(from);
  scores.delete(from);
  refreshBoard();
});

net.on('state', (msg) => {
  if (phase !== 'playing') return;
  const isNew = !remotes.get(msg.f);
  remotes.applyState(msg.f, msg.n, msg);
  score(msg.f, msg.n);
  if (isNew) refreshBoard();
});

net.on('cast', (msg) => { if (phase === 'playing') combat.applyRemoteCast(msg); });

// Damage is applied by the victim, so nobody can rewrite your health directly.
net.on('hit', (msg) => {
  if (phase !== 'playing') return;
  if (msg.t !== net.playerId || !player.alive) return;
  const died = player.damage(msg.d);
  hud.setHealth(player.health);
  hud.flashDamage();
  if (died) onLocalDeath(msg.f);
});

net.on('death', (msg) => {
  applyDeath(msg.v, msg.k);
});

function applyDeath(victim, killer) {
  score(victim).deaths++;
  if (killer && killer !== victim) score(killer).kills++;
  hud.addFeed(nameOf(killer), nameOf(victim));
  refreshBoard();

  const rec = remotes.get(victim);
  if (rec) { rec.alive = false; rec.group.visible = false; }

  if (phase === 'playing' && killer && scores.get(killer)?.kills >= killTarget) {
    endMatch();
  }
}

function onLocalDeath(killerId) {
  net.send('death', { v: net.playerId, k: killerId });
  applyDeath(net.playerId, killerId);
  hud.showBanner('Unmade', `by ${nameOf(killerId)}`);
}

// ---------------------------------------------------------------------------
// Phase transitions
// ---------------------------------------------------------------------------
async function joinLobby(room, name) {
  myName = name;
  $('menuNote').classList.remove('error');
  $('menuNote').textContent = 'Opening the gate…';
  $('createBtn').disabled = $('joinBtn').disabled = true;

  try {
    await net.connect(room, myName);
  } catch (err) {
    $('menuNote').textContent = err.message;
    $('menuNote').classList.add('error');
    $('createBtn').disabled = $('joinBtn').disabled = false;
    return;
  }

  $('createBtn').disabled = $('joinBtn').disabled = false;
  localStorage.setItem('hg.name', myName);
  history.replaceState(null, '', `?room=${encodeURIComponent(room)}`);

  scores.clear();
  score(net.playerId, myName);
  phase = 'lobby';
  lobby.enter(room, myName);
  showScreen('screenLobby');
}

function beginMatch(target) {
  killTarget = target;
  phase = 'playing';

  for (const s of scores.values()) { s.kills = 0; s.deaths = 0; }
  hud.show(lobby.room);
  hud.setHealth(100);
  hud.hideBanner();
  combat.select(0);
  player.respawn();
  hud.setHealth(player.health);
  refreshBoard();

  showScreen(null);
  renderer.domElement.requestPointerLock();
}

function endMatch() {
  phase = 'results';
  document.exitPointerLock?.();
  lobby.returnToLobby();

  const rows = standings();
  const winner = rows[0];
  $('winnerName').textContent = winner
    ? (winner.you ? 'You win' : `${winner.name} wins`)
    : 'Nobody wins';
  $('resultsBody').innerHTML = rows.map((r, i) => `
    <tr class="${i === 0 ? 'win' : ''}">
      <td>${escapeHtml(r.name)}${r.you ? ' &middot;' : ''}</td>
      <td>${r.kills} / ${r.deaths}</td>
    </tr>`).join('');
  $('resultsNote').textContent = `First to ${killTarget}.`;

  showScreen('screenResults');
}

function leaveLobby() {
  net.disconnect();
  lobby.destroy();
  for (const rec of remotes.all()) remotes.remove(rec.id);
  scores.clear();
  phase = 'menu';
  history.replaceState(null, '', location.pathname);
  $('menuNote').textContent = 'Make a lobby, send the code to a friend, fight.';
  $('menuNote').classList.remove('error');
  showScreen('screenMenu');
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------
const WORDS_A = ['ashen', 'hollow', 'salt', 'ember', 'grey', 'iron', 'still', 'drowned', 'amber', 'quiet'];
const WORDS_B = ['vault', 'crown', 'span', 'reach', 'gate', 'choir', 'tide', 'spire', 'hall', 'wake'];
const pick = a => a[(Math.random() * a.length) | 0];
const newCode = () => `${pick(WORDS_A)}-${pick(WORDS_B)}`;

const nameInput = $('nameInput');
const codeInput = $('codeInput');
nameInput.value = localStorage.getItem('hg.name') || '';
codeInput.value = new URLSearchParams(location.search).get('room') || '';

const cleanName = () => (nameInput.value.trim() || 'Wanderer').slice(0, 14);

$('createBtn').addEventListener('click', () => joinLobby(newCode(), cleanName()));
$('joinBtn').addEventListener('click', () => {
  const code = codeInput.value.trim().toLowerCase().slice(0, 14);
  if (!code) { codeInput.focus(); return; }
  joinLobby(code, cleanName());
});
codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });
nameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') (codeInput.value.trim() ? $('joinBtn') : $('createBtn')).click();
});

$('rematchBtn').addEventListener('click', () => {
  phase = 'lobby';
  showScreen('screenLobby');
  lobby.render();
});

// An FPS needs a mouse and keyboard. Say so rather than letting someone on a
// phone tap a button that silently does nothing.
if (!matchMedia('(pointer: fine)').matches) {
  $('menuForm').style.display = 'none';
  $('keysHint').style.display = 'none';
  $('menuNote').innerHTML = 'Hollowgate needs a mouse and keyboard. <b>Open this link on a computer</b> to play.';
}

// ---------------------------------------------------------------------------
// Gameplay input
// ---------------------------------------------------------------------------
addEventListener('mousedown', (e) => {
  if (e.button === 0 && player.locked && phase === 'playing') combat.castLocal();
});
addEventListener('keydown', (e) => {
  if (phase !== 'playing') return;
  if (e.code === 'Digit1') combat.select(0);
  if (e.code === 'Digit2') combat.select(1);
  if (e.code === 'Tab') { e.preventDefault(); hud.toggleBoard(true); }
});
addEventListener('keyup', (e) => { if (e.code === 'Tab') hud.toggleBoard(false); });
addEventListener('wheel', () => {
  if (phase === 'playing') combat.select((combat.selected + 1) % SPELLS.length);
}, { passive: true });

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let sendAccum = 0;

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  world.update(dt, clock.elapsedTime);

  if (phase === 'playing') {
    player.update(dt);
    remotes.update(dt);
    combat.update(dt);
    hud.setCooldowns(combat.cooldowns);

    if (!player.alive && player.respawnTimer <= 0) {
      player.respawn();
      hud.setHealth(player.health);
      hud.hideBanner();
    } else if (!player.alive) {
      hud.showBanner('Unmade', `Returning in ${Math.ceil(player.respawnTimer)}`);
    }

    sendAccum += dt;
    if (sendAccum >= 1 / NET.sendHz) {
      sendAccum = 0;
      net.send('state', {
        p: [+player.position.x.toFixed(2), +player.position.y.toFixed(2), +player.position.z.toFixed(2)],
        y: +player.yaw.toFixed(3),
        h: Math.round(player.health),
        a: player.alive ? 1 : 0
      });
    }
  } else {
    // slow orbit of the empty arena behind the menus
    const t = clock.elapsedTime * 0.06;
    camera.position.set(Math.cos(t) * 26, 9, Math.sin(t) * 26);
    camera.lookAt(0, 3, 0);
  }

  renderer.render(scene, camera);
}
frame();

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
