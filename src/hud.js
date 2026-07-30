import { SPELLS, PLAYER } from './config.js';

const $ = id => document.getElementById(id);

export class Hud {
  constructor() {
    this.root = $('hud');
    this.hpFill = $('hpFill');
    this.hpText = $('hpText');
    this.feed = $('feed');
    this.board = $('board');
    this.boardBody = $('boardBody');
    this.banner = $('banner');
    this.damage = $('damage');
    this.crosshair = $('crosshair');
    this.spellEls = SPELLS.map((_, i) => $('spell' + i));
    this.cools = this.spellEls.map(el => el.querySelector('.cool'));
  }

  show(roomCode) {
    this.root.style.display = 'block';
    $('roomLabel').textContent = roomCode;
  }

  setPresence(others) {
    $('roomHint').textContent = others === 0
      ? 'Alone — send your link'
      : `${others} other${others === 1 ? '' : 's'} here`;
  }

  setObjective(lead, target) {
    $('objLead').textContent = lead;
    $('objTarget').textContent = `first to ${target}`;
  }

  setHealth(hp) {
    const pct = Math.max(0, hp) / PLAYER.maxHealth * 100;
    this.hpFill.style.width = pct + '%';
    this.hpText.textContent = Math.max(0, Math.round(hp));
  }

  setSpell(index) {
    this.spellEls.forEach((el, i) => el.classList.toggle('active', i === index));
  }

  setCooldowns(cooldowns) {
    cooldowns.forEach((remaining, i) => {
      const pct = Math.max(0, remaining) / SPELLS[i].cooldown * 100;
      this.cools[i].style.height = pct + '%';
      this.spellEls[i].classList.toggle('ready', remaining <= 0);
    });
  }

  hitMarker() {
    this.crosshair.style.transform = 'translate(-50%,-50%) scale(1.5)';
    this.crosshair.style.opacity = '1';
    clearTimeout(this._hm);
    this._hm = setTimeout(() => {
      this.crosshair.style.transform = 'translate(-50%,-50%) scale(1)';
      this.crosshair.style.opacity = '.85';
    }, 90);
  }

  flashDamage() {
    this.damage.style.boxShadow = 'inset 0 0 160px rgba(120,20,14,.75)';
    clearTimeout(this._dmg);
    this._dmg = setTimeout(() => {
      this.damage.style.boxShadow = 'inset 0 0 160px rgba(120,20,14,0)';
    }, 160);
  }

  addFeed(killer, victim) {
    const row = document.createElement('div');
    row.innerHTML = `<b>${escapeHtml(killer)}</b> unmade <b>${escapeHtml(victim)}</b>`;
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild.remove();
    setTimeout(() => row.remove(), 7000);
  }

  showBanner(title, sub = '') {
    this.banner.innerHTML = `${escapeHtml(title)}${sub ? `<small>${escapeHtml(sub)}</small>` : ''}`;
    this.banner.style.opacity = '1';
  }

  hideBanner() { this.banner.style.opacity = '0'; }

  toggleBoard(on) { this.board.style.display = on ? 'block' : 'none'; }

  setBoard(rows) {
    this.boardBody.innerHTML = rows
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map(r => `<tr><td>${escapeHtml(r.name)}${r.you ? ' &middot;' : ''}</td><td>${r.kills} / ${r.deaths}</td></tr>`)
      .join('');
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
