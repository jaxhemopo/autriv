import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// This is a machine-to-machine webhook: RevenueCat's servers POST here. No browser
// ever calls it, so there is no permissive CORS — only an authenticated POST is accepted.
const jsonHeaders = { 'Content-Type': 'application/json' };

// Constant-time comparison so a caller can't learn the secret byte-by-byte via timing.
function timingSafeEqual(a: string, b: string): boolean {
    const enc = new TextEncoder();
    const aBytes = enc.encode(a);
    const bBytes = enc.encode(b);
    if (aBytes.length !== bBytes.length) return false;
    let diff = 0;
    for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ bBytes[i];
    return diff === 0;
}

serve(async (req) => {
    if (req.method !== 'POST') {
        return new Response('Method Not Allowed', { status: 405, headers: jsonHeaders });
    }

    try {
        // 1. Authenticate the caller against the RevenueCat shared secret.
        // Fail closed: if the secret is not configured, reject rather than accept everything.
        const configuredSecret = Deno.env.get('REVENUECAT_WEBHOOK_AUTH_HEADER')?.trim();
        if (!configuredSecret) {
            console.error('💎 [RevenueCat Webhook] REVENUECAT_WEBHOOK_AUTH_HEADER is not set; rejecting request.');
            return new Response('Server misconfigured', { status: 500, headers: jsonHeaders });
        }

        const authHeader = req.headers.get('Authorization')?.trim() ?? '';
        if (!timingSafeEqual(authHeader, `Bearer ${configuredSecret}`)) {
            console.warn('💎 [RevenueCat Webhook] Unauthorized attempt: Authorization header did not match.');
            return new Response('Unauthorized', { status: 401, headers: jsonHeaders });
        }

        // 2. Parse and validate the event.
        const body = await req.json().catch(() => null);
        const event = body?.event;
        const eventId: string | undefined = event?.id;
        const eventType: string | undefined = event?.type;
        const userId: string | undefined = event?.app_user_id;
        if (!eventId || !eventType || !userId) {
            return new Response('Malformed event', { status: 400, headers: jsonHeaders });
        }
        console.log('💎 [RevenueCat Webhook] Event:', eventType, 'id:', eventId, 'for user:', userId);

        // 3. Map the event type to premium status.
        let isPremium: boolean;
        switch (eventType) {
            case 'INITIAL_PURCHASE':
            case 'RENEWAL':
            case 'PRODUCT_CHANGE':
            case 'UNCANCELLATION':
            case 'SUBSCRIPTION_EXTENDED':
                isPremium = true;
                break;
            case 'EXPIRATION':
            case 'CANCELLATION': // RC CANCELLATION = auto-renew off; EXPIRATION is the actual end.
            case 'BILLING_ERROR':
            case 'REFUND':
                isPremium = false;
                break;
            default:
                console.log('💎 [RevenueCat Webhook] Unhandled event type:', eventType);
                return new Response('Ignored event type', { status: 200, headers: jsonHeaders });
        }

        // 4. Apply the change with the service-role client.
        const supabaseAdmin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        );

        // 4a. Idempotency: RevenueCat retries and can replay events. Skip ones we've
        // already processed so a replayed INITIAL_PURCHASE can't re-flip is_premium.
        const { data: seen, error: seenError } = await supabaseAdmin
            .from('revenuecat_events')
            .select('event_id')
            .eq('event_id', eventId)
            .maybeSingle();
        if (seenError) {
            console.error('💎 [RevenueCat Webhook] Idempotency lookup failed:', seenError);
            throw seenError;
        }
        if (seen) {
            console.log('💎 [RevenueCat Webhook] Duplicate event ignored:', eventId);
            return new Response(JSON.stringify({ success: true, duplicate: true }), {
                status: 200,
                headers: jsonHeaders,
            });
        }

        // 4b. Verify the user exists. app_user_id is whatever the client passed to
        // Purchases.configure(), so never mutate a row for an unknown / spoofed id.
        const { data: profile, error: profileError } = await supabaseAdmin
            .from('user_profiles')
            .select('user_id')
            .eq('user_id', userId)
            .maybeSingle();
        if (profileError) {
            console.error('💎 [RevenueCat Webhook] User lookup failed:', profileError);
            throw profileError;
        }
        if (!profile) {
            console.warn('💎 [RevenueCat Webhook] Unknown app_user_id; ignoring.');
            return new Response('Unknown user', { status: 404, headers: jsonHeaders });
        }

        // 4c. Update premium status.
        const { error: updateError } = await supabaseAdmin
            .from('user_profiles')
            .update({ is_premium: isPremium })
            .eq('user_id', userId);
        if (updateError) {
            console.error('💎 [RevenueCat Webhook] DB update failed:', updateError);
            throw updateError;
        }

        // 4d. Record the event so any later replay is a no-op. The premium update has
        // already succeeded; a failure to record only risks re-applying the same
        // (idempotent) state, so log rather than fail the request.
        const { error: recordError } = await supabaseAdmin
            .from('revenuecat_events')
            .insert({ event_id: eventId, event_type: eventType, app_user_id: userId });
        if (recordError) {
            console.error('💎 [RevenueCat Webhook] Failed to record event id:', recordError);
        }

        return new Response(JSON.stringify({ success: true, updated: isPremium }), {
            status: 200,
            headers: jsonHeaders,
        });
    } catch (error) {
        // Log the detail server-side only; don't leak internals to the caller.
        console.error('💎 [RevenueCat Webhook] Processing error:', error);
        return new Response('Internal error', { status: 500, headers: jsonHeaders });
    }
});
