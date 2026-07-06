import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Cost controls (audit 2026-07-06): only these models may be requested; anything
// else silently degrades to the cheap default instead of erroring.
const ALLOWED_MODELS = ['gpt-4o', 'gpt-4o-mini'];
const DEFAULT_MODEL = 'gpt-4o-mini';
const MAX_TOKENS_CAP = 2000;
const DAILY_AI_CALL_LIMIT = 60;

// Start the server
serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // 1. JWT & Auth Verification (The Double Lock)
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
    );

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      console.error('Unauthorized access attempt:', authError);
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }

    // Parse incoming JSON
    const { model, messages, max_tokens = 2048, temperature = 0.3 } = await req.json();

    // Validate required fields
    if (!model || !messages) {
      return new Response(JSON.stringify({
        error: 'Missing required fields: model, messages',
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Model allowlist + max_tokens clamp (cost controls — degrade, don't error)
    const safeModel = ALLOWED_MODELS.includes(model) ? model : DEFAULT_MODEL;
    const safeMaxTokens = Math.min(Number(max_tokens) || MAX_TOKENS_CAP, MAX_TOKENS_CAP);

    // 2. Per-user daily metering via public.usage_limits (service client — RLS
    // bypass is fine, we only touch the caller's own row). Read-modify-write
    // has a benign race: two concurrent calls can both pass at limit-1. That's
    // acceptable for a soft daily cap; not worth an atomic RPC.
    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );
    const today = new Date().toISOString().slice(0, 10);
    const { data: usage } = await admin
      .from('usage_limits')
      .select('ai_calls_today, last_reset_date')
      .eq('user_id', user.id)
      .maybeSingle();
    let callsToday = usage?.ai_calls_today ?? 0;
    if (!usage || String(usage.last_reset_date ?? '') < today) callsToday = 0;
    if (callsToday >= DAILY_AI_CALL_LIMIT) {
      return new Response(JSON.stringify({ error: 'Daily AI limit reached' }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    await admin.from('usage_limits').upsert({
      user_id: user.id,
      ai_calls_today: callsToday + 1,
      last_reset_date: today,
    }, { onConflict: 'user_id' });

    // Get API key from environment (secure)
    const openaiApiKey = Deno.env.get('OPENAI_API_KEY');
    if (!openaiApiKey) {
      return new Response(JSON.stringify({
        error: 'OpenAI API key not configured in edge function',
      }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Call OpenAI API
    const openaiResponse = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: safeModel,
        messages,
        max_tokens: safeMaxTokens,
        temperature,
      }),
    });

    if (!openaiResponse.ok) {
      // Log upstream details server-side only — never return the OpenAI error
      // body to the client (it can leak key/org/quota internals).
      const errorData = await openaiResponse.text();
      console.error('OpenAI API call failed:', openaiResponse.status, errorData);
      return new Response(JSON.stringify({
        error: 'AI request failed',
      }), {
        status: openaiResponse.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const openaiData = await openaiResponse.json();

    return new Response(JSON.stringify(openaiData), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    return new Response(JSON.stringify({
      error: 'Internal server error',
      details: (error as Error).message,
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
