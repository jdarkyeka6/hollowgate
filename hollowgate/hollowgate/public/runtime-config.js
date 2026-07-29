// Static config file. Edit and redeploy — no rebuild needed.
// Anything left blank falls back to the defaults in src/config.js.
window.HG_CONFIG = {
  // Your Cloudflare Worker relay. Must be wss://, not ws://, or an https
  // site will refuse to connect to it.
  relayUrl: "",

  // Only used if NET.transport is set to 'supabase' in src/config.js.
  // The anon key is public by design — it ships in every Supabase browser
  // bundle. It is not a secret.
  supabaseUrl: "",
  supabaseAnonKey: ""
};
