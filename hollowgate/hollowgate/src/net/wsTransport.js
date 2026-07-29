import { NET } from '../config.js';

// Runtime config wins over the build-time default, so you can point the site at
// a different relay by editing one static file instead of rebuilding.
const relayUrl = () => globalThis.HG_CONFIG?.relayUrl || NET.wsUrl;

export class WsTransport {
  async connect({ room, playerId, name, onMessage, onJoin, onLeave }) {
    this.playerId = playerId;
    const base = relayUrl();

    if (!base || base.includes('YOUR-SUBDOMAIN')) {
      throw new Error('No relay configured yet — run `npx wrangler deploy` in /relay and paste the wss:// URL into config.js.');
    }

    await new Promise((resolve, reject) => {
      const url = `${base}?room=${encodeURIComponent(room)}&id=${playerId}&name=${encodeURIComponent(name)}`;
      this.ws = new WebSocket(url);
      const timeout = setTimeout(() => reject(new Error('WebSocket timed out')), 8000);

      this.ws.onopen = () => { clearTimeout(timeout); resolve(); };
      this.ws.onerror = () => { clearTimeout(timeout); reject(new Error('WebSocket failed — is the relay running?')); };
      this.ws.onclose = () => { this.ws = null; };

      this.ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === '__join') onJoin(msg.f, { name: msg.n });
        else if (msg.t === '__leave') onLeave(msg.f);
        else onMessage(msg);
      };
    });

    // keep intermediaries from closing an idle socket
    this.ping = setInterval(() => {
      if (this.ws?.readyState === 1) this.ws.send('{"t":"__ping"}');
    }, 25000);
  }

  send(payload) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(payload));
  }

  disconnect() {
    clearInterval(this.ping);
    this.ws?.close();
  }
}
