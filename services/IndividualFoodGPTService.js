import { supabase } from '../supabaseClient';
import { BarcodeFoodServiceSimple } from './BarcodeFoodServiceSimple';

export class IndividualFoodGPTService {

  static async getFoodNutrition(foodName, userNotes = '') {
    try {
      if (__DEV__) console.log(`🤖 IndividualFoodGPTService: Getting nutrition for ${foodName}`);

      const servingDetection = BarcodeFoodServiceSimple.detectServingType(`1 ${foodName}`, foodName);
      const isFixedServing = servingDetection.type === 'FIXED_SERVING';

      if (__DEV__) console.log(`🔍 Is fixed serving: ${isFixedServing}`);

      let systemPrompt;
      let macros_stored_as;

      // Instructions only — the food name and user notes are supplied as DATA in a
      // separate user-role message below, never interpolated into the instructions.
      if (isFixedServing) {
        macros_stored_as = 'per_serving';
        systemPrompt = `You are a nutrition expert. Provide nutrition for the food named in the user message, per 1 full serving/unit.

Return JSON only.
CRITICAL: Estimate the actual weight of 1 standard unit in grams (e.g. 1 slice of bread is ~30g, 1 burger is ~200g). Do not use generic defaults.

Target JSON Format:
{
  "name": "<the food's name>",
  "calories": 0,
  "protein": 0,
  "carbs": 0,
  "fat": 0,
  "sugar": 0,
  "fiber": 0,
  "saturated_fat": 0,
  "sodium": 0,
  "standard_serving_weight": 0
}`;
      } else {
        macros_stored_as = 'per_100g';
        systemPrompt = `You are a nutrition expert. Provide nutrition for the food named in the user message, per 100g.

Return JSON only.
CRITICAL: Also estimate the weight of a TYPICAL serving portion in grams.
- Leafy greens (spinach/lettuce) -> ~30g to 50g
- Cereal/Chips/Popcorn -> ~30g to 40g
- Cooked Carbs (Rice/Pasta) -> ~150g to 200g
- Fruits/Vegetables -> ~80g to 120g
- Meats -> ~100g to 150g

Target JSON Format:
{
  "name": "<the food's name>",
  "calories": 0,
  "protein": 0,
  "carbs": 0,
  "fat": 0,
  "sugar": 0,
  "fiber": 0,
  "saturated_fat": 0,
  "sodium": 0,
  "standard_serving_weight": 0
}`;
      }

      // Food name + optional notes as user data, length-capped.
      const MAX_NOTES_LENGTH = 300;
      const safeNotes = (userNotes || '').slice(0, MAX_NOTES_LENGTH);
      const userMessage = `Food: ${foodName}${safeNotes ? `\nUser notes: ${safeNotes}` : ''}`;

      // USE SUPABASE SDK FOR INVOKE (Automatically handles Authorization)
      const { data, error } = await supabase.functions.invoke('openai-chat', {
        body: {
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage }
          ],
          max_tokens: 500,
          temperature: 0.1
        }
      });

      if (error) {
        console.error('❌ Supabase Edge Function Error Details:', {
          message: error.message,
          name: error.name,
          context: error.context,
          cause: error.cause
        });
        throw new Error(`GPT Service error: ${error.message || error}`);
      }

      // Function returns the OpenAI response object directly
      const content = data.choices[0].message.content;

      try {
        let cleanedContent = content.trim()
          .replace(/^```json\s*/, '')
          .replace(/^```\s*/, '')
          .replace(/\s*```$/, '');

        const macros = JSON.parse(cleanedContent);

        // Use AI provided weight, or fallback to 100 if it returned 0 or null
        const estimatedWeight = macros.standard_serving_weight || 100;

        const foodData = {
          name: macros.name || foodName,
          calories: macros.calories || 0,
          protein: macros.protein || 0,
          carbs: macros.carbs || 0,
          fat: macros.fat || 0,
          sugar: macros.sugar || 0,
          fiber: macros.fiber || 0,
          saturated_fat: macros.saturated_fat || 0,
          sodium: macros.sodium || 0,
          cholesterol: 0,

          serving_weight_grams: estimatedWeight,
          serving_unit: isFixedServing ? 'serving' : 'g',
          serving_qty: 1,

          brand_name: null,
          full_nutrients: null,
          photo_url: null,
          search_aliases: null,
          category: 'gpt_generated',
          source: 'individual_food_gpt',
          data_version: 'v1',
          macros_stored_as: macros_stored_as
        };

        if (__DEV__) console.log('✅ GPT Success. Weight:', foodData.serving_weight_grams, 'Macros Type:', macros_stored_as);
        return foodData;

      } catch (parseError) {
        if (__DEV__) console.error('❌ Parse error:', parseError.message);
        return null;
      }

    } catch (error) {
      if (__DEV__) console.error('❌ Service failed:', error);
      return null;
    }
  }

  static async saveFoodToDatabase(foodData) {
    try {
      if (__DEV__) console.log(`💾 Saving: ${foodData.name}`);

      const allowedColumns = [
        'name', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'cholesterol', 'saturated_fat',
        'serving_weight_grams', 'serving_unit', 'serving_qty', 'brand_name', 'full_nutrients', 'photo_url',
        'search_aliases', 'category', 'source', 'macros_stored_as', 'barcode', 'data_version'
      ];

      const cleanFoodData = {};
      allowedColumns.forEach(key => {
        if (foodData.hasOwnProperty(key) && foodData[key] !== undefined) {
          cleanFoodData[key] = foodData[key];
        }
      });

      cleanFoodData.barcode = null;

      const { data, error } = await supabase
        .from('food_database')
        .insert([cleanFoodData])
        .select()
        .single();

      if (error) {
        if (__DEV__) console.error('❌ DB Error:', error);
        return null;
      }

      return data;

    } catch (error) {
      if (__DEV__) console.error('❌ Save Error:', error);
      return null;
    }
  }
}