import { DurableObject } from 'cloudflare:workers';

// One Durable Object instance per chamber code. Cloudflare guarantees that
// every player using the same code reaches the same instance, anywhere in the
// world — that routing is the whole reason to use a Durable Object here rather
// than a plain Worker. A Worker is stateless and could answer from any of
// hundreds of machines; a Durable Object is a single, named place.
export class Arena extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || crypto.randomUUID().slice(0, 8)).slice(0, 32);
    const name = (url.searchParams.get('name') || 'Wanderer').slice(0, 24);

    const [client, server] = Object.values(new WebSocketPair());

    // serializeAttachment survives hibernation; a plain property would not
    server.serializeAttachment({ id, name });

    // acceptWebSocket (not server.accept()) is what enables hibernation — the
    // object sleeps between messages instead of billing for idle time
    this.ctx.acceptWebSocket(server);

    for (const peer of this.ctx.getWebSockets()) {
      if (peer === server) continue;
      const meta = peer.deserializeAttachment();
      if (!meta) continue;
      this.#send(server, { t: '__join', f: meta.id, n: meta.name });
      this.#send(peer, { t: '__join', f: id, n: name });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    if (message.length > 4096) return;          // ignore anything absurd
    if (message.includes('__ping')) return;

    for (const peer of this.ctx.getWebSockets()) {
      if (peer === ws) continue;
      try { peer.send(message); } catch { /* peer is gone; close will clean up */ }
    }
  }

  webSocketClose(ws) { this.#announceLeave(ws); }
  webSocketError(ws) { this.#announceLeave(ws); }

  #announceLeave(ws) {
    const meta = ws.deserializeAttachment();
    if (!meta) return;
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === ws) continue;
      this.#send(peer, { t: '__leave', f: meta.id });
    }
  }

  #send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch { /* ignore */ }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Hollowgate relay is running. Connect over WebSocket.', {
        status: 426,
        headers: { 'Content-Type': 'text/plain' }
      });
    }

    const room = (url.searchParams.get('room') || 'ashen-vault').slice(0, 32).toLowerCase();
    const stub = env.ARENA.get(env.ARENA.idFromName(room));
    return stub.fetch(request);
  }
};
