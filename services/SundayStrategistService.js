import { supabase } from '../supabaseClient';
import { AppleHealthService } from './AppleHealthService';
import { BodyPartTrackingService } from './BodyPartTrackingService';
import { AchievementService, ACHIEVEMENTS } from './AchievementService';

export class SundayStrategistService {

    /**
     * Main entry point: Check if we need to run the analysis (Is it Sunday evening? Do we have a review?)
     * Typically called on App mount or Stats screen focus.
     */
    // Simple in-memory cache to prevent spamming DB on tab switches
    static cache = {
        data: null,
        timestamp: 0,
        expiry: 5 * 60 * 1000 // 5 minutes
    };

    static async checkAndRunSundayAnalysis(force = false, premiumOverride = false) {
        try {
            const now = new Date();

            // Check cache if not forced
            if (!force && SundayStrategistService.cache.data && (now.getTime() - SundayStrategistService.cache.timestamp < SundayStrategistService.cache.expiry)) {
                return { review: SundayStrategistService.cache.data, isNew: false };
            }

            console.log('[SundayStrategist] Checking if analysis is needed...');
            const day = now.getDay(); // 0 = Sunday
            const hour = now.getHours();

            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return { review: null, isNew: false };

            // 1. Fetch the LATEST existing review & Profile Premium status
            const [
                { data: latestReview },
                { data: profile }
            ] = await Promise.all([
                supabase
                    .from('weekly_reviews')
                    .select('*')
                    .eq('user_id', user.id)
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .maybeSingle(),
                supabase
                    .from('user_profiles')
                    .select('is_premium')
                    .eq('user_id', user.id)
                    .single()
            ]);

            // 1.5 CHECK FOUNDATION ACHIEVEMENT TRIGGER
            const foundationResult = await AchievementService.checkFoundation(user.id);

            // A "Teaser" is the very first review ever, triggered by the Foundation badge
            const isFirstReviewTeaser = foundationResult.earned && !latestReview;

            // 1.2 Premium Access Check
            const isEffectivePremium = profile?.is_premium || premiumOverride;
            console.log(`[SundayStrategist] Access Check - Premium: ${profile?.is_premium}, Dev Override: ${premiumOverride}, Teaser Eligibility: ${isFirstReviewTeaser}`);

            if (!isEffectivePremium && !isFirstReviewTeaser) {
                console.log('[SundayStrategist] Skipping analysis: User is not Premium and not eligible for teaser.');
                return { review: latestReview, isNew: false };
            }

            if (isFirstReviewTeaser) {
                console.log('[SundayStrategist] ⚡️ First 7 Days Complete -> FORCING FIRST SUNDAY INSIGHT (Free Teaser)!');
                force = true; // Trigger immediately regardless of Sunday schedule
            }

            // 2. Check if we need to Generate a NEW one
            //
            // RETIRED (Jax, 2026-07-05): the Sunday auto-trigger is OFF. The
            // agentic coach IS the strategist now — the weekly review happens
            // as a coach conversation (Sunday nudge in chat → coach walks
            // last week's episode + plans the week ahead; see
            // docs/coach-prompt-additions.md §6 WEEKLY-REVIEW). This service
            // stays callable for the manual "generate strategy" button on
            // StatsScreen (force=true) and the first-review teaser, but it
            // never fires on a schedule again.
            const isSundayLunch = false; // was: day === 0 && hour >= 12;
            void day; void hour; // retained for the manual-path logs below

            const todayStr = now.toISOString().split('T')[0];
            const sixDaysAgo = new Date(now);
            sixDaysAgo.setDate(now.getDate() - 6);
            const startStr = sixDaysAgo.toISOString().split('T')[0];

            let alreadyGeneratedToday = false;

            if (latestReview) {
                const reviewDate = new Date(latestReview.created_at);
                const reviewDateStr = reviewDate.toISOString().split('T')[0];
                if (reviewDateStr === todayStr) {
                    alreadyGeneratedToday = true;
                }
            }

            if (force || (isSundayLunch && !alreadyGeneratedToday)) {
                const { count: logCount } = await supabase
                    .from('meal_history')
                    .select('*', { count: 'exact', head: true })
                    .eq('user_id', user.id)
                    .gte('created_at', formatStartOfDay(startStr))
                    .lte('created_at', formatEndOfDay(todayStr));

                if (logCount < 3) {
                    console.log(`[SundayStrategist] Skipping analysis: Not enough activity (${logCount} logs, need 3).`);
                    return { review: latestReview, isNew: false };
                }

                console.log(`[SundayStrategist] 🚀 Triggering New Analysis (Logs: ${logCount}). Force: ${force}, Sunday Window: ${isSundayLunch && !alreadyGeneratedToday}`);
                const newReview = await this.generateWeeklyStrategy(user.id, startStr, todayStr);

                // Update Cache
                SundayStrategistService.cache = {
                    data: newReview,
                    timestamp: new Date().getTime(),
                    expiry: 5 * 60 * 1000
                };
                return { review: newReview, isNew: true };
            }

            // 3. Fallback: If not generating, return the latest one we have
            if (latestReview) {
                const reviewDate = new Date(latestReview.created_at);
                const diffTime = Math.abs(now - reviewDate);
                const diffDays = diffTime / (1000 * 60 * 60 * 24);

                if (diffDays < 7) {
                    // Update Cache
                    SundayStrategistService.cache = {
                        data: latestReview,
                        timestamp: new Date().getTime(),
                        expiry: 5 * 60 * 1000
                    };
                    return { review: latestReview, isNew: false };
                }
            }

            console.log('[SundayStrategist] No recent review exists (latest is >7 days old).');
            SundayStrategistService.cache = {
                data: null,
                timestamp: new Date().getTime(),
                expiry: 5 * 60 * 1000
            };
            return { review: null, isNew: false };

        } catch (error) {
            console.error('[SundayStrategist] Error in check logic:', error);
            return { review: null, isNew: false };
        }
    }

    static async generateWeeklyStrategy(userId, startDate, endDate) {
        try {
            // 1. DATA AGGREGATION
            const payload = await this.aggregateWeeklyData(userId, startDate, endDate);

            if (!payload) {
                throw new Error('Failed to aggregate data');
            }

            // 2. STORE SNAPSHOT INITIAL (Optional, or wait for AI)
            // We'll store the raw data first so we have the record, then update with AI result? 
            // Or just do it all in one go. Let's do one go to keep it atomic.

            // 3. CALL AI (Generic OpenAI Wrapper)
            console.log('[SundayStrategist] Calling OpenAI via generic function...');

            // Construct the Prompt locally
            // 1b. CALCULATE INTEGRITY SCORE LOCALLY (Deduction Model)
            const avgCalories = Math.round(payload.nutrition.reduce((sum, d) => sum + d.calories, 0) / 7);
            const avgProtein = Math.round(payload.nutrition.reduce((sum, d) => sum + d.protein, 0) / 7);
            const integrityGaps = payload.nutrition.filter(d => d.hasHighProcessed).length;

            const targetCalories = payload.goals?.calorie_target || 2000;
            const targetProtein = payload.goals?.protein_target || 150;

            let integrityScore = 100;
            const penalties = [];

            // Rule 1: Junk Penalty (if large integrity gaps exist > 15%)
            // We use the count of days with gaps as a proxy for the week's "junkiness"
            if (integrityGaps > 1) { // If more than 1 day had a >15% gap
                integrityScore -= 25;
                penalties.push("Junk Penalty (-25)");
            }

            // Rule 2: Protein Penalty ( < 80% of target)
            if (avgProtein < (targetProtein * 0.8)) {
                integrityScore -= 30;
                penalties.push("Protein Penalty (-30)");
            }

            // Rule 3: Calorie Penalty ( > 110% of target)
            if (avgCalories > (targetCalories * 1.1)) {
                integrityScore -= 15;
                penalties.push("Calorie Penalty (-15)");
            }

            // Clamp score
            integrityScore = Math.max(0, integrityScore);

            console.log(`[SundayStrategist] 📉 Deduction Model: Score ${integrityScore}. Penalties: ${penalties.join(', ')}`);


            // 3. CALL AI (Generic OpenAI Wrapper)
            console.log('[SundayStrategist] Calling OpenAI via generic function...');

            // Construct the Prompt locally
            const overview = `
      User Weight: ${payload.profile?.weight || 'Unknown'}kg
      Main Goal: ${payload.profile?.goal || 'General Fitness'}
      Weeks Data:
        - Calories (Avg): ${avgCalories}
        - Protein (Avg): ${avgProtein}
        - Integrity Gaps (>15%): ${integrityGaps}/7 days
      Goals:
        - Calorie Target: ${targetCalories}
        - Protein Target: ${targetProtein}
      Training:
        - Sessions: ${payload.training.totalSessions}
        - Volume: ${payload.training.totalVolume}
      Activity:
        - Avg Steps: ${payload.activity.avgSteps}

      CALCULATED PERFORMANCE SCORE: ${integrityScore}/100
      Active Penalties: ${penalties.length > 0 ? penalties.join(', ') : 'None'}
      `;

            const systemPrompt = `You are the "Sunday Strategist", a ruthless but constructive high-performance coach for a fitness and nutrition app. 
      Analyze the athlete's weekly data against their Main Goal. Address the athlete directly as "You".
      
      CRITICAL INSTRUCTION:
      The athlete has been given an Integrity Score of ${integrityScore}/100 based on a strict deduction model.
      YOUR JOB IS TO JUSTIFY THIS SCORE.
      - If the score is low (<70), be RUTHLESS. Explain exactly why they lost points (Protein missed? Junk food? Overeating?).
      - If the score is high (>90), praise the consistency.
      
      RULES:
      1. Protein Gap: If Protein Penalty is active, this is the #1 priority. otherwise overeating carbs or fat is also important.
      2. Step Count: If steps < 4000, call them "Sedentary".
      3. Focus Points: Give 3 specific actionable commands to fix the identified penalties or any overall areas you think need imporving for their main goal.

      OUTPUT JSON ONLY. Format: { "overview": string, "integrity_score": number (pass through the provided ${integrityScore}), "focus_areas": string[] (max 3 items, actionable checklist style) }`;

            const messages = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: `Here is the week's data: ${overview}` }
            ];

            console.log('[SundayStrategist] 📤 Sending to OpenAI:', JSON.stringify(messages, null, 2));

            const { data: aiResponse, error: aiError } = await supabase.functions.invoke('openai-chat', {
                body: {
                    model: 'gpt-4o',
                    messages: messages,
                    temperature: 0.7
                }
            });

            if (aiError) {
                console.error('[SundayStrategist] AI Edge Function failed:', aiError);
                throw aiError;
            }

            // 3b. PARSE RESPONSE (Generic function returns raw OpenAI format)
            let parsedStrategy;
            try {
                const content = aiResponse.choices[0].message.content;
                // Clean markdown code blocks if present
                const jsonContent = content.replace(/```json/g, '').replace(/```/g, '').trim();
                parsedStrategy = JSON.parse(jsonContent);
            } catch (parseError) {
                console.error('[SundayStrategist] Failed to parse AI response:', parseError);
                // Fallback
                parsedStrategy = {
                    overview: "Analysis complete, but format was irregular. Focus on consistency.",
                    integrity_score: 70,
                    focus_areas: ["Review data manually", "Keep training"]
                };
            }

            console.log('[SundayStrategist] AI Strategy Parsed:', parsedStrategy);

            // 4. UPSERT TO DB (Overwrites if user/week combination exists)
            const { data: savedReview, error: saveError } = await supabase
                .from('weekly_reviews')
                .upsert({
                    user_id: userId,
                    week_start_date: startDate,
                    week_end_date: endDate,
                    data_snapshot: payload,
                    analysis_payload: parsedStrategy
                }, {
                    onConflict: 'user_id, week_start_date'
                })
                .select()
                .single();

            if (saveError) throw saveError;

            // CHECK "CLEAN SWEEP" ACHIEVEMENT
            if (parsedStrategy?.integrity_score >= 100) {
                await AchievementService.checkCleanSweep(userId, parsedStrategy.integrity_score);
            }

            return savedReview;

        } catch (error) {
            console.error('[SundayStrategist] Error generating strategy:', error);
            throw error;
        }
    }

    static async aggregateWeeklyData(userId, startDate, endDate) {
        try {
            // A. NUTRITION (Last 7 Days)
            // Need Kcal, P, C, F per day
            const { data: nutritionData, error: nutritionError } = await supabase
                .from('meal_history')
                .select('created_at, total_calories, total_protein, total_carbs, total_fat')
                .eq('user_id', userId)
                .gte('created_at', formatStartOfDay(startDate))
                .lte('created_at', formatEndOfDay(endDate)); // Make sure to get full last day

            if (nutritionError) throw nutritionError;

            // Compress into 7 daily totals and calculate Integrity
            const dailyNutrition = {};
            // Initialize days
            let currentDate = new Date(startDate);
            const end = new Date(endDate);
            while (currentDate <= end) {
                dailyNutrition[currentDate.toISOString().split('T')[0]] = {
                    calories: 0, protein: 0, carbs: 0, fat: 0,
                    calculatedEnergy: 0, integrityGap: 0, hasHighProcessed: false
                };
                currentDate.setDate(currentDate.getDate() + 1);
            }

            nutritionData.forEach(meal => {
                const date = meal.created_at.split('T')[0];
                if (dailyNutrition[date]) {
                    const cal = Number(meal.total_calories) || 0;
                    const p = Number(meal.total_protein) || 0;
                    const c = Number(meal.total_carbs) || 0;
                    const f = Number(meal.total_fat) || 0;

                    dailyNutrition[date].calories += cal;
                    dailyNutrition[date].protein += p;
                    dailyNutrition[date].carbs += c;
                    dailyNutrition[date].fat += f;
                }
            });

            // Calculate Integrity
            Object.keys(dailyNutrition).forEach(date => {
                const d = dailyNutrition[date];
                d.calculatedEnergy = (d.protein * 4) + (d.carbs * 4) + (d.fat * 9);
                // Difference logic: if Total Calories reported is much higher than macro sum
                if (d.calories > 0) {
                    const diff = d.calories - d.calculatedEnergy;
                    const pct = (diff / d.calories) * 100;
                    d.integrityGap = pct;
                    d.hasHighProcessed = pct > 15; // Threshold from user request
                }
            });

            // B. TRAINING VOLUME
            // Fetch from training_sessions (total volume) and body_part_tracking (detailed if needed, but summary requests general)
            // Let's get sessions for consistency count and volume
            const { data: sessions, error: trainingError } = await supabase
                .from('training_sessions')
                .select('session_date, volume, duration_minutes, intensity')
                .eq('user_id', userId)
                .gte('session_date', startDate)
                .lte('session_date', endDate);

            if (trainingError) throw trainingError;

            const trainingSummary = {
                totalSessions: sessions.length,
                totalVolume: sessions.reduce((sum, s) => sum + (s.volume || 0), 0),
                totalDuration: sessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0),
                highIntensityCount: sessions.filter(s => s.intensity === 'high').length
            };

            // C. STEPS (Apple Health)
            // This will run on the client, so we can access AppleHealthService
            const stepsData = await AppleHealthService.getWeeklySteps(startDate);
            const totalSteps = stepsData.reduce((sum, d) => sum + d.steps, 0);
            const avgSteps = stepsData.length > 0 ? Math.round(totalSteps / stepsData.length) : 0;

            console.log(`[SundayStrategist] 📊 Aggregation Complete:
            - Nutrition: ${nutritionData?.length || 0} meals
            - Training: ${sessions?.length || 0} sessions
            - Steps (Avg): ${avgSteps}`);

            // D. CURRENT PROFILE WEIGHT & GOAL (for context)
            const { data: profile } = await supabase
                .from('user_profiles')
                .select('weight, goal')
                .eq('user_id', userId)
                .single();

            // E. NUTRITION TARGETS
            const { data: goals } = await supabase
                .from('nutrition_targets')
                .select('calorie_target, protein_target')
                .eq('user_id', userId)
                .order('active_from', { ascending: false })
                .limit(1)
                .maybeSingle();

            return {
                period: { start: startDate, end: endDate },
                profile: { weight: profile?.weight, goal: profile?.goal },
                goals: goals,
                nutrition: Object.entries(dailyNutrition).map(([date, data]) => ({ date, ...data })),
                training: trainingSummary,
                activity: { totalSteps, avgSteps, daily: stepsData }
            };

        } catch (error) {
            console.error('[SundayStrategist] Aggregation Failed:', error);
            throw error;
        }
    }
}

// Helpers
function formatStartOfDay(dateStr) {
    return `${dateStr}T00:00:00.000Z`;
}

function formatEndOfDay(dateStr) {
    return `${dateStr}T23:59:59.999Z`; // imprecise but works for filtering usually
}
