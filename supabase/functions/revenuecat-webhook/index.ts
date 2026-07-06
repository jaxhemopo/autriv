import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    try {
        // 1. Verify RevenueCat Auth Header — FAIL CLOSED (TestFlight audit
        // 2026-07-06): the previous check passed ALL requests when the secret
        // env var was unset, and this function runs --no-verify-jwt — anyone
        // could flip is_premium for any user_id. Never log the header/secret.
        const authHeader = req.headers.get('Authorization')?.trim();
        const rawSecret = Deno.env.get('REVENUECAT_WEBHOOK_AUTH_HEADER')?.trim();
        if (!rawSecret) {
            console.error('[RevenueCat Webhook] REVENUECAT_WEBHOOK_AUTH_HEADER not configured — rejecting all requests');
            return new Response("Unauthorized", { status: 401 });
        }
        if (authHeader !== `Bearer ${rawSecret}`) {
            console.warn('[RevenueCat Webhook] Unauthorized attempt: header does not match secret');
            return new Response("Unauthorized", { status: 401 });
        }

        // 2. Parse the RevenueCat Event (guarded — malformed body must 400,
        // not TypeError-500 and trigger RevenueCat retry storms).
        const body = await req.json().catch(() => null);
        const eventType = body?.event?.type;
        const userId = body?.event?.app_user_id;
        if (!eventType) return new Response("Bad Request: missing event", { status: 400 });
        console.log('[RevenueCat Webhook] Event received:', eventType, 'for user:', userId);

        if (!userId) {
            return new Response("Missing app_user_id", { status: 400 });
        }

        // 3. Initialize Supabase Admin Client
        const supabaseAdmin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        );

        // 4. Update is_premium based on event type
        let isPremium = false;

        switch (eventType) {
            case 'INITIAL_PURCHASE':
            case 'RENEWAL':
            case 'PRODUCT_CHANGE':
            case 'UNCANCELLATION':
            case 'SUBSCRIPTION_EXTENDED':
                isPremium = true;
                break;
            case 'EXPIRATION':
            case 'CANCELLATION': // Note: RC CANCELLATION is often just 'turned off auto-renew', EXPIRATION is the actual end.
            case 'BILLING_ERROR':
            case 'REFUND':
                isPremium = false;
                break;
            default:
                console.log('Unhandled event type:', eventType);
                return new Response("Ignored event type", { status: 200 });
        }

        console.log(`Updating user ${userId} premium status to: ${isPremium}`);

        const { error } = await supabaseAdmin
            .from('user_profiles')
            .update({ is_premium: isPremium })
            .eq('user_id', userId);

        if (error) {
            console.error('Error updating user profile:', error);
            throw error;
        }

        return new Response(JSON.stringify({ success: true, updated: isPremium }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });

    } catch (error) {
        console.error('Webhook processing error:', error);
        return new Response(JSON.stringify({ error: (error as Error).message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    }
});
