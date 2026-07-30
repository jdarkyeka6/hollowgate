# Hollowgate

A browser multiplayer arena FPS — hooded casters, a ruined temple, two spells.
Three.js for rendering, Supabase Realtime (or your own relay) for networking.

## Run it locally

```bash
npm install
cp .env.example .env      # your Supabase URL + anon key
npm run dev
```

## Put it online

Two pieces: the relay (Cloudflare) and the site (Vercel).

### 1. The relay

```bash
cd relay
npx wrangler deploy
```

Copy the `*.workers.dev` URL it prints into `NET.wsUrl` in `src/config.js`,
changing `https://` to `wss://`.

This runs on the Workers **free** plan. Durable Objects became available there
in 2025, and incoming WebSocket messages are billed at 20:1 — twenty messages
count as one request — so a few friends playing costs nothing.

### 2. The site

```bash
npx vercel --prod
```

No environment variables needed. The relay URL is the only configuration, and
it lives in `config.js`.

## Why not Supabase

The Supabase free plan allows two active projects. If yours are already spoken
for, a third costs $25/month. Realtime also has no equivalent of the 20:1
WebSocket discount, so a shooter burns quota far faster than a chat app does.

The Supabase transport is still in `src/net/supabaseTransport.js` if you ever
want it — set `NET.transport = 'supabase'` and fill in `public/runtime-config.js`.
Nothing else changes, because the game code never talks to either service directly.

## Controls

| Input | Action |
|---|---|
| WASD | Move |
| Shift | Sprint |
| Space | Jump |
| Left click | Cast |
| 1 / 2 / scroll | Switch spell |
| Tab | Standings |
| Esc | Release cursor |

## How the multiplayer works

Every client runs its own full copy of the game. Nobody is in charge. Think of it
like a group chat rather than a shop counter: there's no single till that everyone
queues at, people just shout what they did and everyone else updates their picture.

Four message types travel over the wire:

| Type | Sent by | Meaning |
|---|---|---|
| `state` | everyone, 15×/sec | where I am, which way I'm facing, my health |
| `cast` | the caster | I fired this spell from here in this direction (visual only) |
| `hit` | the shooter | I believe I hit you for N damage |
| `death` | the victim | I died, and this person killed me |

Two deliberate choices worth knowing:

**The shooter decides hits; the victim decides damage.** When you fire, *your* client
raycasts and sends "I hit you for 26". The victim's client is the one that subtracts
health and announces its own death. This keeps shooting feel instant (no waiting for a
server to agree) while making it impossible for someone to set *your* health directly.

**Remote players render ~110ms in the past.** Positions arrive 15 times a second, but
you render 60+. So each remote player keeps a short buffer of recent positions and
gets drawn *between* two of them, slightly behind live. It's the same trick a sports
broadcast uses with a few seconds of delay — a tiny lag buys you smoothness instead
of stutter. Tune it with `NET.interpDelayMs` in `src/config.js`.

## Swapping the transport

`src/config.js` → `NET.transport`. Two options:

- `'supabase'` (default) — nothing to host. Great for testing and small games.
  Be aware every position update is a billable Realtime message: 6 players at 15Hz
  is roughly 320k messages an hour, which will eat a free-tier allowance quickly.
- `'ws'` — run the relay in `/server` (`cd server && npm i && npm start`). No
  per-message cost, deployable to Fly.io or Railway for a few dollars a month.

The game code never knows which one is in use. `src/net/index.js` is the seam —
it speaks in game words (`cast`, `hit`), and the transport files translate to the wire.

## Where to take it next

Roughly in order of how much they'd improve the game:

1. **Lag compensation** — right now if you shoot someone sprinting, you hit where
   they *were* 110ms ago. Rewinding hitboxes by that amount when testing is the fix.
2. **A third spell with a different job** — a mobility cast (blink/leap) changes the
   feel of the arena more than a third damage spell would.
3. **Match structure** — first to 15 kills, a scoreboard screen, a rematch button.
4. **Sound.** An FPS with no audio feels broken in a way that's hard to name.
   Footsteps, cast, impact, death. Even four samples transforms it.
5. **Map geometry pass** — the arena is symmetric and readable, which is the right
   starting point, but sightlines and cover are what make an arena good.

## Files

```
src/config.js          every tunable number
src/world.js           arena geometry, procedural stone textures, torches
src/player.js          local controller: look, move, collide, jump, health
src/remotePlayers.js   other players: avatars, interpolation, nameplates
src/combat.js          spells, raycasts, projectiles, splash, impact effects
src/hud.js             health, cooldowns, kill feed, standings
src/net/index.js       transport-agnostic message routing
src/net/*Transport.js  Cloudflare relay / Supabase Realtime implementations
relay/src/index.js     Cloudflare Worker + Durable Object (one per chamber)
relay/wrangler.toml    relay deploy config
```
