// Supabase browser configuration. The publishable key is designed for client-side use.
// Database security MUST be enforced by Row Level Security policies (see supabase-setup.sql).
window.SUPABASE_URL = "https://yirgkiwlacbqxxoufxdn.supabase.co";
window.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_2vIn2fXHx4zuWCtUdDIv2A_tjzVAnsG";
window.supabaseClient = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_PUBLISHABLE_KEY
);
