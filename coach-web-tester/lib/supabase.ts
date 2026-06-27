import { createClient } from "@supabase/supabase-js";

// Browser client. supabase.functions.invoke() auto-attaches the signed-in user's
// access token as the Authorization header, which is exactly what the edge
// functions expect (they call auth.getUser(token)). RLS protects all table reads.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);
