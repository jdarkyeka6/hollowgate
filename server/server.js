// Optional relay. Only needed if you set NET.transport = 'ws' in src/config.js.
// It forwards messages between everyone in the same room and does nothing else —
// no game state, no validation. Run:  cd server && npm i && npm start
import { WebSocketServer } from 'ws';

const PORT = process.env.PORT || 8787;
const wss = new WebSocketServer({ port: PORT });
const rooms = new Map();   // room -> Map(id -> { ws, name })

console.log(`Hollowgate relay listening on ws://localhost:${PORT}`);

wss.on('connection', (ws, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  const room = (params.get('room') || 'hale').slice(0, 32);
  const id = (params.get('id') || Math.random().toString(36).slice(2, 10)).slice(0, 32);
  const name = (params.get('name') || 'Wanderer').slice(0, 24);

  if (!rooms.has(room)) rooms.set(room, new Map());
  const peers = rooms.get(room);

  // tell the newcomer who is already here, and tell everyone else about them
  for (const [peerId, peer] of peers) {
    ws.send(JSON.stringify({ t: '__join', f: peerId, n: peer.name }));
    if (peer.ws.readyState === 1) {
      peer.ws.send(JSON.stringify({ t: '__join', f: id, n: name }));
    }
  }
  peers.set(id, { ws, name });
  console.log(`[${room}] + ${name} (${peers.size} in room)`);

  ws.on('message', (data) => {
    const text = data.toString();
    if (text.includes('__ping')) return;
    if (text.length > 4096) return;                 // ignore anything absurd
    for (const [peerId, peer] of peers) {
      if (peerId === id) continue;
      if (peer.ws.readyState === 1) peer.ws.send(text);
    }
  });

  ws.on('close', () => {
    peers.delete(id);
    for (const peer of peers.values()) {
      if (peer.ws.readyState === 1) peer.ws.send(JSON.stringify({ t: '__leave', f: id }));
    }
    if (peers.size === 0) rooms.delete(room);
    console.log(`[${room}] - ${name} (${peers.size} in room)`);
  });
});
