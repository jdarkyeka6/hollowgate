import { createClient } from '@supabase/supabase-js';

// Two ways to configure this, checked in order:
//   1. public/runtime-config.js — a static file you can edit and redeploy
//      without rebuilding. Best for a hosted site.
//   2. .env / Vercel environment variables — baked in at build time.
//      Best for local development.
function credentials() {
  const runtime = globalThis.HG_CONFIG || {};
  return {
    url: runtime.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || '',
    key: runtime.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || ''
  };
}

export class SupabaseTransport {
  async connect({ room, playerId, name, onMessage, onJoin, onLeave }) {
    const { url, key } = credentials();
    if (!url || !key) {
      throw new Error('This arena has no Supabase project attached yet — fill in public/runtime-config.js and redeploy.');
    }

    // The default client throttles to 10 events/sec. We push position updates
    // faster than that, so raise the ceiling explicitly.
    this.client = createClient(url, key, {
      realtime: { params: { eventsPerSecond: 40 } },
      auth: { persistSession: false }
    });

    this.playerId = playerId;
    this.channel = this.client.channel(`hollowgate:${room}`, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: playerId }
      }
    });

    this.channel.on('broadcast', { event: 'm' }, ({ payload }) => onMessage(payload));

    this.channel.on('presence', { event: 'join' }, ({ key, newPresences }) => {
      if (key === playerId) return;
      onJoin(key, newPresences?.[0]);
    });
    this.channel.on('presence', { event: 'leave' }, ({ key }) => {
      if (key === playerId) return;
      onLeave(key);
    });

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Realtime connection timed out')), 12000);
      this.channel.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timeout);
          await this.channel.track({ name, joinedAt: Date.now() });
          // greet anyone already in the room
          const state = this.channel.presenceState();
          for (const [key, presences] of Object.entries(state)) {
            if (key !== playerId) onJoin(key, presences?.[0]);
          }
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          clearTimeout(timeout);
          reject(err || new Error('Realtime channel error: ' + status));
        }
      });
    });
  }

  send(payload) {
    if (!this.channel) return;
    this.channel.send({ type: 'broadcast', event: 'm', payload });
  }

  disconnect() {
    this.channel?.unsubscribe();
    this.client?.removeAllChannels();
  }
}
