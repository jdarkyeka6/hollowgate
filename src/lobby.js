import { MATCH } from './config.js';

const $ = id => document.getElementById(id);

/**
 * The lobby has no server deciding anything. Every client announces itself on a
 * heartbeat, and every client independently builds the same roster from those
 * announcements. Host is not appointed — it is *derived*, the same way by
 * everyone, so all screens agree without anyone being in charge.
 */
export class Lobby {
  constructor({ net, onStart, onLeave }) {
    this.net = net;
    this.onStart = onStart;
    this.onLeaveLobby = onLeave;

    this.roster = new Map();          // id -> { name, ready, phase, seen }
    this.hostId = null;
    this.killTarget = MATCH.defaultKillTarget;
    this.phase = 'lobby';
    this.name = 'Wanderer';
    this.ready = false;

    this.#wireDom();
    this.#wireNet();
  }

  // -- setup ---------------------------------------------------------------

  #wireDom() {
    $('readyBtn').addEventListener('click', () => {
      this.ready = !this.ready;
      this.#beat();
      this.render();
    });

    $('startBtn').addEventListener('click', () => {
      if (!this.isHost()) return;
      this.startMatch();
    });

    $('leaveBtn').addEventListener('click', () => this.onLeaveLobby());

    $('copyCode').addEventListener('click', () => this.#copyInvite());

    for (const target of MATCH.killTargets) {
      const btn = document.createElement('button');
      btn.className = 'chip';
      btn.dataset.target = target;
      btn.textContent = target;
      btn.addEventListener('click', () => {
        if (!this.isHost()) return;
        this.killTarget = target;
        this.#beat();
        this.render();
      });
      $('targets').appendChild(btn);
    }
  }

  #wireNet() {
    // Someone told us who they are.
    this.net.on('lobby', (msg) => {
      const rec = this.roster.get(msg.f) || {};
      this.roster.set(msg.f, {
        name: msg.n || rec.name || 'Wanderer',
        ready: msg.r === 1,
        phase: msg.ph || 'lobby',
        seen: performance.now()
      });
      // The host owns the kill target; adopt whatever they last announced.
      if (msg.f === this.hostId && typeof msg.k === 'number') this.killTarget = msg.k;

      // Joined while a match is already running? Drop straight in.
      if (this.phase === 'lobby' && msg.ph === 'playing') {
        this.killTarget = msg.k || this.killTarget;
        this.#enterMatch();
      }
      this.#electHost();
      this.render();
    });

    this.net.on('start', (msg) => {
      if (this.phase === 'playing') return;
      this.killTarget = msg.k || this.killTarget;
      this.#enterMatch();
    });

    this.net.on('leave', ({ from }) => {
      this.roster.delete(from);
      this.#electHost();
      this.render();
    });

    this.net.on('join', ({ from, name }) => {
      if (!this.roster.has(from)) {
        this.roster.set(from, { name: name || 'Wanderer', ready: false, phase: 'lobby', seen: performance.now() });
      }
      this.#beat();          // introduce ourselves to the newcomer immediately
      this.#electHost();
      this.render();
    });
  }

  // -- lifecycle -----------------------------------------------------------

  enter(room, name) {
    this.room = room;
    this.name = name;
    this.phase = 'lobby';
    this.ready = false;
    this.roster.set(this.net.playerId, {
      name, ready: false, phase: 'lobby', seen: performance.now()
    });
    this.#electHost();

    $('lobbyCode').textContent = room;
    $('inviteLink').textContent = this.inviteUrl();

    clearInterval(this.timer);
    this.timer = setInterval(() => this.#tick(), MATCH.heartbeatMs);
    this.#beat();
    this.render();
  }

  inviteUrl() {
    const u = new URL(location.href);
    u.search = '';
    u.searchParams.set('room', this.room);
    return u.toString();
  }

  startMatch() {
    this.net.send('start', { k: this.killTarget });
    this.#enterMatch();
  }

  #enterMatch() {
    this.phase = 'playing';
    this.ready = false;
    this.#beat();
    this.onStart(this.killTarget);
  }

  returnToLobby() {
    this.phase = 'lobby';
    this.ready = false;
    for (const rec of this.roster.values()) rec.ready = false;
    this.#beat();
    this.render();
  }

  destroy() {
    clearInterval(this.timer);
    this.roster.clear();
  }

  // -- internals -----------------------------------------------------------

  #tick() {
    const now = performance.now();
    for (const [id, rec] of this.roster) {
      if (id !== this.net.playerId && now - rec.seen > MATCH.staleMs) this.roster.delete(id);
    }
    this.#beat();
    this.#electHost();
    this.render();
  }

  #beat() {
    this.net.send('lobby', {
      r: this.ready ? 1 : 0,
      ph: this.phase,
      k: this.killTarget
    });
    const me = this.roster.get(this.net.playerId);
    if (me) { me.ready = this.ready; me.phase = this.phase; me.seen = performance.now(); }
  }

  // Keep the current host if they're still around; otherwise the lowest id
  // wins. Deterministic, so every client picks the same person, and it doesn't
  // depend on clocks agreeing across machines.
  #electHost() {
    if (this.hostId && this.roster.has(this.hostId)) return;
    let lowest = null;
    for (const id of this.roster.keys()) {
      if (lowest === null || id < lowest) lowest = id;
    }
    this.hostId = lowest;
  }

  isHost() { return this.hostId === this.net.playerId; }

  async #copyInvite() {
    const btn = $('copyCode');
    try {
      await navigator.clipboard.writeText(this.inviteUrl());
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Select it';
    }
    setTimeout(() => { btn.textContent = 'Copy link'; }, 1800);
  }

  // -- render --------------------------------------------------------------

  render() {
    const players = [...this.roster.entries()]
      .map(([id, r]) => ({ id, ...r }))
      .sort((a, b) => (a.id === this.hostId ? -1 : b.id === this.hostId ? 1 : a.name.localeCompare(b.name)));

    $('playerList').innerHTML = players.map(p => `
      <li>
        <span class="dot${p.ready ? ' on' : ''}"></span>
        <span class="pname">${esc(p.name)}${p.id === this.net.playerId ? ' <em>you</em>' : ''}</span>
        <span class="tag">${p.id === this.hostId ? 'Host' : p.ready ? 'Ready' : ''}</span>
      </li>`).join('');

    $('playerCount').textContent = players.length === 1
      ? '1 wanderer'
      : `${players.length} wanderers`;

    const host = this.isHost();
    $('hostControls').style.display = host ? 'block' : 'none';
    $('guestNote').style.display = host ? 'none' : 'block';

    const hostName = this.roster.get(this.hostId)?.name || 'the host';
    $('guestNote').textContent = `Waiting for ${hostName} to start the match.`;

    for (const chip of $('targets').children) {
      chip.classList.toggle('on', Number(chip.dataset.target) === this.killTarget);
      chip.disabled = !host;
    }

    const readyCount = players.filter(p => p.ready).length;
    $('startBtn').textContent = players.length < 2
      ? 'Start solo'
      : `Start match (${readyCount}/${players.length} ready)`;

    $('readyBtn').textContent = this.ready ? 'Not ready' : 'Ready up';
    $('readyBtn').classList.toggle('on', this.ready);
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
