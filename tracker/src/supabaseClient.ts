import { createClient } from '@supabase/supabase-js'

// The anon key is public by design (the MMX app ships the same one in index.html), so the
// defaults are hardcoded and the build needs no secrets. VITE_SUPABASE_* can still override
// them for local development.
const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || 'https://bwazurshtrpqzatmkdkj.supabase.co'
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ3YXp1cnNodHJwcXphdG1rZGtqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5MjMwMTMsImV4cCI6MjA5NTQ5OTAxM30.GLp4TEQ8geyczhNXzH8ZX3QcnAq32GntTgitXWcagdY'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
