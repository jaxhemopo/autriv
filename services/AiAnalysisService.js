import { supabase } from '../supabaseClient';

/**
 * AI Analysis Service
 * Handles on-demand AI analysis for micronutrients and other health insights.
 */
export class AiAnalysisService {

    /**
     * Analyze Micronutrients On Demand
     * Fetches meal history for a given range and uses AI to estimate micronutrients.
     * @param {string} userId - User ID
     * @param {number} days - Number of days to analyze (default 7)
     * @returns {Promise<Object>} JSON object with micronutrient data
     */
    static async analyzeMicrosOnDemand(userId, days = 7) {
        try {
            // 1. Fetch Meal History
            const startDate = new Date();
            startDate.setDate(startDate.getDate() - days);

            const { data: meals, error } = await supabase
                .from('meal_history')
                .select('meal_name, description, quantity, unit, total_calories')
                .eq('user_id', userId)
                .gte('created_at', startDate.toISOString());

            if (error) throw error;

            if (!meals || meals.length === 0) {
                return {
                    sodium: 0,
                    potassium: 0,
                    iron: 0,
                    vitamin_d: 0,
                    magnesium: 0,
                    analysis_period_days: days,
                    meal_count: 0
                };
            }

            // 2. Prepare Prompt for LLM
            const mealList = meals.map(m =>
                `- ${m.meal_name} (${m.quantity || 1} ${m.unit || 'serving'})`
            ).join('\n');

            const prompt = `
        Analyze the following list of meals consumed over the last ${days} days and estimate the total intake of these 5 key micronutrients:
        1. Sodium (mg)
        2. Potassium (mg)
        3. Iron (mg)
        4. Vitamin D (IU)
        5. Magnesium (mg)

        Meals:
        ${mealList}

        Return ONLY a JSON object with the estimated total values. Do not include any markdown formatting or explanation.
        Format:
        {
          "sodium": number,
          "potassium": number,
          "iron": number,
          "vitamin_d": number,
          "magnesium": number
        }
      `;

            // 3. Call AI (Mocked for now, replace with actual LLM call)
            // In a real implementation, this would call an Edge Function or backend API that wraps OpenAI/Gemini.
            // For this demo, we'll simulate a response or use a placeholder if no AI service is configured.

            console.log('🤖 [AI Analysis] Sending prompt to AI:', prompt);

            // SIMULATED RESPONSE (Replace with actual API call)
            // const response = await callLLM(prompt); 
            const simulatedResponse = {
                sodium: 2300 * (meals.length / 3), // Rough estimate
                potassium: 3500 * (meals.length / 3),
                iron: 18 * (meals.length / 3),
                vitamin_d: 600 * (meals.length / 3),
                magnesium: 400 * (meals.length / 3)
            };

            return {
                ...simulatedResponse,
                analysis_period_days: days,
                meal_count: meals.length
            };

        } catch (error) {
            console.error('Error in analyzeMicrosOnDemand:', error);
            throw error;
        }
    }
}
