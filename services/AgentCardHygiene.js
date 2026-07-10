// services/AgentCardHygiene.js
//
// Stale-card guardrail: any agent_workout_cards row still 'planned' with a
// card_date before today is quietly retired to 'skipped'. Fire-and-forget by
// design — callers kick it off without awaiting before render, then refetch
// quietly if anything changed. Errors degrade to a console.warn, never a crash.
//
// A module-level once-per-day guard keeps this to one DB round-trip per
// user+day per JS session (both TrainingScreen and CoachScreen call it).

let lastRunKey = null;

/**
 * Retire stale planned cards for a user.
 *
 * @param {object} supabase - the shared supabase client
 * @param {string} userId - auth user id (RLS also scopes, but we filter explicitly)
 * @param {string} todayLocalYYYYMMDD - LOCAL (not UTC) YYYY-MM-DD
 * @returns {Promise<{retired: number}|null>} count retired, or null (skipped/error)
 */
export async function retireStaleCards(supabase, userId, todayLocalYYYYMMDD) {
  try {
    if (!supabase || !userId || typeof todayLocalYYYYMMDD !== 'string') return null;

    const key = `${userId}:${todayLocalYYYYMMDD}`;
    if (lastRunKey === key) return null; // already ran for this user+day this session
    lastRunKey = key;

    const { data, error } = await supabase
      .from('agent_workout_cards')
      .update({ status: 'skipped', updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('status', 'planned')
      .lt('card_date', todayLocalYYYYMMDD)
      .select('id');

    if (error) {
      console.warn('[AgentCardHygiene] retireStaleCards error:', error.message);
      return null;
    }
    return { retired: Array.isArray(data) ? data.length : 0 };
  } catch (err) {
    console.warn('[AgentCardHygiene] retireStaleCards threw:', err?.message || err);
    return null;
  }
}
