// App configuration — public, client-side values only.
// Secrets (OpenAI, etc.) live in Supabase Edge Functions, never here.
// Environment values come from .env (EXPO_PUBLIC_* are inlined at build time).

export const AppConfig = {
  // Supabase
  SUPABASE: {
    URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY
  },

  // RevenueCat — publishable iOS SDK key (safe on the client). Prefer the env
  // var; the literal fallback keeps existing builds working if it's unset.
  REVENUECAT: {
    API_KEY: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY || 'appl_CkYopTbFWNCyypBbSDTnNwgRbLy',
    ENTITLEMENT_ID: 'Autriv Premium'
  }
};

// Named exports for existing import sites (e.g. supabaseClient.js).
export const { SUPABASE, REVENUECAT } = AppConfig;
