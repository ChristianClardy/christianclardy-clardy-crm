import { createClient } from '@supabase/supabase-js';

// A placeholder is only used when no env is configured, so the UI can render
// in a local preview. Deployed builds always have the real values.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://preview.invalid";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "preview-anon-key";

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
  },
});
