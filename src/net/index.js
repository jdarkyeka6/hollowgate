import { NET } from '../config.js';
import { SupabaseTransport } from './supabaseTransport.js';
import { WsTransport } from './wsTransport.js';

/**
 * Everything above this layer speaks in game terms — "cast", "hit", "state".
 * Everything below it speaks in wire terms. Swapping Supabase for your own
 * WebSocket server is a one-word change in config.js because of this seam.
 */
export class Net {
  constructor() {
    this.handlers = new Map();
    // crypto.randomUUID only exists in secure contexts — over plain http on a
    // LAN IP it is undefined, which is exactly how you'll test with a friend.
    this.playerId = crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
    this.transport = NET.transport === 'ws' ? new WsTransport() : new SupabaseTransport();
  }

  async connect(room, name) {
    this.room = room;
    this.name = name;
    await this.transport.connect({
      room,
      playerId: this.playerId,
      name,
      onMessage: (msg) => this.#route(msg),
      onJoin: (id, meta) => this.#emit('join', { from: id, name: meta?.name }),
      onLeave: (id) => this.#emit('leave', { from: id })
    });
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }

  send(type, payload) {
    this.transport.send({ t: type, f: this.playerId, n: this.name, ...payload });
  }

  #route(msg) {
    if (!msg || msg.f === this.playerId) return;   // ignore our own echo
    this.#emit(msg.t, msg);
  }

  #emit(type, msg) {
    const list = this.handlers.get(type);
    if (list) for (const fn of list) fn(msg);
  }

  disconnect() { this.transport.disconnect(); }
}
