import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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

    // Server-side rate limit (authoritative). Atomically increments the caller's
    // daily count and rejects once the cap is hit. The client check is advisory only —
    // this is what stops a JWT holder from looping functions.invoke directly.
    const AI_DAILY_LIMIT = 35;
    const { data: usage, error: usageError } = await supabaseClient.rpc('increment_ai_call', {
      p_limit: AI_DAILY_LIMIT,
    });
    const usageRow = Array.isArray(usage) ? usage[0] : usage;
    if (usageError) {
      console.error('openai-chat: usage RPC failed', usageError);
      return new Response(JSON.stringify({ error: 'Usage check failed' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!usageRow?.allowed) {
      return new Response(JSON.stringify({ error: 'Daily AI limit reached' }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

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
        model,
        messages,
        max_tokens,
        temperature,
      }),
    });

    if (!openaiResponse.ok) {
      const errorData = await openaiResponse.text();
      return new Response(JSON.stringify({
        error: 'OpenAI API call failed',
        details: errorData,
        status: openaiResponse.status,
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
      details: error.message,
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
