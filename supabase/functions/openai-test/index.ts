import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Server-side allowlist so an authenticated client can't pass an arbitrary
// (expensive) model and run up the OpenAI bill.
const ALLOWED_MODELS = ['gpt-4o', 'gpt-4o-mini'];

// Start the server
serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // 1. Verify User (Double Lock)
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response('Unauthorized - Missing Auth', { status: 401, headers: corsHeaders });
    }

    // Initialize Supabase Client to check Auth
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return new Response('Unauthorized - Invalid Token', { status: 401, headers: corsHeaders });
    }

    // Parse incoming JSON
    const { model, messages } = await req.json();

    // Validate required fields
    if (!model || !messages) {
      return new Response(JSON.stringify({
        error: 'Missing required fields: model, messages',
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Reject any model not on the allowlist (prevents budget abuse).
    if (!ALLOWED_MODELS.includes(model)) {
      return new Response(JSON.stringify({ error: 'Unsupported model' }), {
        status: 400,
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
        max_tokens: 100,
        temperature: 0.1,
      }),
    });

    if (!openaiResponse.ok) {
      // Log the upstream detail server-side only; don't leak it to the client.
      const errorData = await openaiResponse.text();
      console.error('openai-test: OpenAI API call failed', openaiResponse.status, errorData);
      return new Response(JSON.stringify({
        error: 'AI request failed',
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
    console.error('openai-test: internal error', error);
    return new Response(JSON.stringify({
      error: 'Internal server error',
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
