// One place for every number you will want to tweak.
// Change values here rather than hunting through the game files.

export const NET = {
  // 'ws'       = Cloudflare Worker relay in /relay. Free, and the default.
  // 'supabase' = Supabase Realtime broadcast. Costs a project slot.
  transport: 'ws',

  // After `wrangler deploy`, paste the URL it prints here.
  // Must be wss:// (not ws://) or an https site will refuse to connect to it.
  wsUrl: 'wss://hollowgate-relay.YOUR-SUBDOMAIN.workers.dev',

  sendHz: 15,          // position updates per second
  interpDelayMs: 110   // render remote players this far in the past (smoothing)
};

export const PLAYER = {
  radius: 0.42,
  height: 1.8,
  eyeHeight: 1.62,
  walkSpeed: 6.2,
  sprintSpeed: 9.0,
  accel: 55,
  airAccel: 12,
  friction: 11,
  gravity: 26,
  jumpSpeed: 8.4,
  stepHeight: 0.55,
  maxHealth: 100,
  respawnDelay: 3.0
};

export const SPELLS = [
  {
    id: 'bolt',
    name: 'Bolt',
    kind: 'hitscan',
    damage: 26,
    cooldown: 0.34,
    range: 90,
    colour: 0x5fa8d3,
    spread: 0.006
  },
  {
    id: 'ember',
    name: 'Ember',
    kind: 'projectile',
    damage: 58,
    splashRadius: 4.2,
    cooldown: 1.3,
    speed: 34,
    gravity: 12,
    colour: 0xd4762a
  }
];

export const ARENA = {
  radius: 42,       // playable circle
  wallHeight: 11
};

export const MATCH = {
  killTargets: [10, 15, 25],
  defaultKillTarget: 15,
  resultsSeconds: 10,
  heartbeatMs: 1200,   // how often each player announces itself in the lobby
  staleMs: 5000        // drop a player we haven't heard from in this long
};
