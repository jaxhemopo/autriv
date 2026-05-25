import { supabase } from '../supabaseClient';
import { BarcodeFoodServiceSimple } from './BarcodeFoodServiceSimple';
import { IndividualFoodGPTService } from './IndividualFoodGPTService';

export class AIMealAnalysisService {

  // Configuration
  // Consolidated GPT-4o analysis
  static async analyzeMealWithGPT4o(textInput, imageUrls) {
    try {
      console.log('🚀 ===== STARTING GPT-4O MEAL ANALYSIS =====');

      const hasText = textInput && textInput.trim().length > 0;
      const hasImages = imageUrls && imageUrls.length > 0;

      if (!hasText && !hasImages) {
        throw new Error('Please provide a description or an image.');
      }

      let systemPrompt = '';

      if (hasImages) {
        // SCENARIO A: Vision + Text
        systemPrompt = `You are a professional food analyst for Autriv. 
        TASK: Analyze the provided IMAGE(S) and TEXT to identify ingredients and precise portion sizes.
        
        🚨 RULES (VISION + TEXT MODE):
        1. **COMBINE SOURCES:** Output items found in the IMAGE **AND** items listed in the TEXT.
        2. **HIDDEN BASES:** If the image is a BOWL (Acai, Smoothie, Porridge, Yogurt), you MUST explicitly list the base ingredient (e.g., "Acai Blend", "Greek Yogurt", "Oats") and estimate its portion, even if it is covered by toppings.
        3. **VISUAL VOLUMETRICS:**
           - Do NOT default to "100g". Look at the image!
           - Use reference objects to determine scale.
           - **AVOID ROUNDING:** Be precise (e.g. "135g", not "100g").
        4. **DENSITY:** Account for food density.
        5. **FORMATTING:** Use **Title Case** for all food names.
        
        OUTPUT: Return ONLY valid JSON.`;
      } else {
        // SCENARIO B: Text Only
        systemPrompt = `You are a professional food analyst for Autriv. 
        TASK: Analyze the USER DESCRIPTION to identify ingredients and portion sizes.
        
        🚨 RULES (TEXT ONLY MODE):
        1. **ESTIMATION:** Estimate portion sizes based on standard serving sizes and adjectives.
        2. **NO ZERO GRAMS:** Never return 0g.
        3. **FORMATTING:** Use **Title Case** for all food names.
        
        OUTPUT: Return ONLY valid JSON.`;
      }

      // Append Output Format (instructions only — the user's text is NOT interpolated
      // here; it goes in a separate user message below so it can't hijack the prompt).
      systemPrompt += `

      TARGET JSON:
      {
        "success": true,
        "mealName": "Short Descriptive Name",
        "ingredients": [
          { "name": "Specific Food Name", "portionGrams": 135, "confidence": 0.95 }
        ]
      }`;

      // The user's free text is data, not instructions: keep it in a user-role message
      // and cap its length (a meal description doesn't need more than a few hundred chars).
      const MAX_TEXT_LENGTH = 500;
      const safeText = (textInput || '').slice(0, MAX_TEXT_LENGTH);

      const userContent = [];
      if (hasText) {
        userContent.push({ type: 'text', text: `Meal description: ${safeText}` });
      }
      if (hasImages) {
        userContent.push(...imageUrls.map(url => ({
          type: 'image_url',
          image_url: { url }
        })));
      }

      const requestBody = {
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ],
        max_tokens: 2048,
        temperature: 0.3
      };


      // USE SUPABASE SDK FOR INVOKE (Automatically handles Authorization)
      const { data, error } = await supabase.functions.invoke('openai-chat', {
        body: requestBody
      });

      if (error) {
        console.error('❌ Supabase Edge Function Error Details:', {
          message: error.message,
          name: error.name,
          context: error.context, // Often contains the response
          cause: error.cause
        });

        // Try to extract status from context if available
        let status = 'Unknown';
        let body = '';
        if (error.context && error.context.response) {
          status = error.context.response.status;
          try {
            body = await error.context.response.text();
          } catch (e) { body = 'Could not read body'; }
        }

        console.error('❌ Edge Function Response:', { status, body });

        throw new Error(`Supabase Edge Function error: ${status} - ${body || error.message}`);
      }

      // Function returns the OpenAI response object directly
      const responseContent = data.choices[0].message.content;


      try {
        let cleanContent = responseContent.trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/, '');

        const parsed = JSON.parse(cleanContent);

        // 🛡️ ZERO GRAM FAILSAFE
        if (parsed.ingredients && Array.isArray(parsed.ingredients)) {
          parsed.ingredients.forEach(ing => {
            if (!ing.portionGrams || ing.portionGrams <= 0) {
              console.warn(`⚠️ Correcting 0g portion for ${ing.name} to 100g`);
              ing.portionGrams = 100;
            }
          });
        }

        return parsed;

      } catch (parseError) {
        console.error('❌ Failed to parse GPT-4o response:', responseContent);
        throw new Error('Invalid JSON response from GPT-4o');
      }

    } catch (error) {
      console.error('❌ GPT-4o analysis failed:', error);

      if (error.message.includes('Network request failed') && textInput && imageUrls?.length > 0) {
        console.warn('⚠️ Network failed (likely image too big). Retrying with TEXT ONLY...');
        return this.analyzeMealWithGPT4o(textInput, []);
      }

      throw error;
    }
  }

  // --- ENRICHMENT LOGIC ---
  static async enrichIngredientsWithNutrition(ingredients, userNotes = '') {
    // Process ingredients in parallel
    const enrichmentPromises = ingredients.map(async (ingredient) => {
      try {
        // 1. Local DB
        let foodData = await this.findFoodInDatabase(ingredient.name);

        // 2. OpenFoodFacts
        if (!foodData) {
          foodData = await this.searchOpenFoodFacts(ingredient.name);
          if (foodData) {
            const saved = await this.saveFoodToDatabase(foodData);
            if (saved) foodData = saved;
          }
        }

        // 3. GPT Fallback
        if (!foodData) {
          foodData = await IndividualFoodGPTService.getFoodNutrition(ingredient.name, userNotes);
          if (foodData) {
            const saved = await IndividualFoodGPTService.saveFoodToDatabase(foodData);
            if (saved) foodData = saved;
          }
        }

        let calculatedMacros = { calories: 0, protein: 0, carbs: 0, fat: 0 };

        if (foodData) {
          // Handle per serving vs per 100g logic
          const isPerServingModel = foodData.macros_stored_as === 'per_serving';

          // CRITICAL LOGIC CHANGE: 
          // If serving_weight_grams > 1, assume it's a weight-measurable serving (like 100g of tongue, 30g slice).
          // If serving_weight_grams is 1 (or missing), assume it's a pure count/unit (like 1 cup, 1 burger).
          const isUnitServing = isPerServingModel && (!foodData.serving_weight_grams || foodData.serving_weight_grams <= 1);

          if (isUnitServing) {
            // Case 1: Unit/Count based (e.g. 1 slice, 1 cup, serving weight 1g/null).
            // portionGrams from AI is treated as COUNT.
            const count = ingredient.portionGrams || 1;

            calculatedMacros = {
              calories: Math.round((foodData.calories || 0) * count),
              protein: Math.round((foodData.protein || 0) * count),
              carbs: Math.round((foodData.carbs || 0) * count),
              fat: Math.round((foodData.fat || 0) * count)
            };
          } else {
            // Case 2 & 3: Weight based (either standard per_100g OR per_serving with defined weight > 1g)

            let effectiveCalories = foodData.calories || 0;
            let effectiveProtein = foodData.protein || 0;
            let effectiveCarbs = foodData.carbs || 0;
            let effectiveFat = foodData.fat || 0;

            // If it's a per-serving item with weight > 1, we must normalize macros to per-100g for the ratio calculation
            if (isPerServingModel && foodData.serving_weight_grams > 1) {
              const normalizationRatio = 100 / foodData.serving_weight_grams;
              effectiveCalories *= normalizationRatio;
              effectiveProtein *= normalizationRatio;
              effectiveCarbs *= normalizationRatio;
              effectiveFat *= normalizationRatio;

              // IMPORTANT: We also want the UI to treat this as weight-based, so we override metadata
              // This ensures portionGrams is treated as weight (g) not count
              foodData.macros_stored_as = 'per_100g';
              foodData.calories = effectiveCalories; // Update for return object
              foodData.protein = effectiveProtein;
              foodData.carbs = effectiveCarbs;
              foodData.fat = effectiveFat;
            }

            // Standard Weight-based calculation
            const ratio = ingredient.portionGrams / 100;
            calculatedMacros = {
              calories: Math.round(effectiveCalories * ratio),
              protein: Math.round(effectiveProtein * ratio),
              carbs: Math.round(effectiveCarbs * ratio),
              fat: Math.round(effectiveFat * ratio)
            };
          }
        }

        return {
          ...ingredient,
          food_id: foodData?.id || null,
          caloriesPer100g: foodData?.calories || 0,
          proteinPer100g: foodData?.protein || 0,
          carbsPer100g: foodData?.carbs || 0,
          fatPer100g: foodData?.fat || 0,
          serving_type: foodData?.serving_type,
          macros_stored_as: foodData?.macros_stored_as,
          serving_weight_grams: foodData?.serving_weight_grams,
          serving_unit: foodData?.serving_unit,
          serving_qty: foodData?.serving_qty,
          brand_name: foodData?.brand_name,
          ...calculatedMacros
        };

      } catch (error) {
        return { ...ingredient, food_id: null, calories: 0, protein: 0, carbs: 0, fat: 0 };
      }
    });

    return await Promise.all(enrichmentPromises);
  }

  // --- HELPERS ---
  static async findFoodInDatabase(foodName) {
    const { data } = await supabase
      .from('food_database')
      .select('*')
      .ilike('name', foodName)
      .eq('is_archived', false)
      .limit(1);
    return data?.[0] || null;
  }

  static async searchOpenFoodFacts(foodName) {
    try {
      const cleanName = foodName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
      const response = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(cleanName)}&search_simple=1&action=process&json=1&page_size=1`);
      if (!response.ok) return null;
      const data = await response.json();
      const exactMatch = data.products?.find(p => (p.product_name || '').toLowerCase() === cleanName);
      if (exactMatch) {
        return {
          name: exactMatch.product_name,
          calories: exactMatch.nutriments?.['energy-kcal_100g'] || 0,
          protein: exactMatch.nutriments?.['proteins_100g'] || 0,
          carbs: exactMatch.nutriments?.['carbohydrates_100g'] || 0,
          fat: exactMatch.nutriments?.['fat_100g'] || 0,
          serving_weight_grams: 100,
          serving_unit: 'g',
          source: 'openfoodfacts',
          macros_stored_as: 'per_100g'
        };
      }
      return null;
    } catch { return null; }
  }

  // Logic to prevent overwriting AI data with defaults
  static async saveFoodToDatabase(foodData) {
    const allowedColumns = [
      'name', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'cholesterol', 'saturated_fat',
      'serving_weight_grams', 'serving_unit', 'serving_qty', 'brand_name', 'full_nutrients', 'photo_url',
      'search_aliases', 'category', 'source', 'macros_stored_as', 'barcode'
    ];

    const cleanFoodData = {};
    allowedColumns.forEach(key => {
      // 1. If the AI/API provided data, USE IT.
      if (foodData.hasOwnProperty(key) && foodData[key] !== undefined && foodData[key] !== null) {
        cleanFoodData[key] = foodData[key];
      }
      // 2. Only apply defaults if data is MISSING
      else {
        switch (key) {
          case 'fiber':
          case 'sugar':
          case 'sodium':
          case 'cholesterol':
          case 'saturated_fat':
            cleanFoodData[key] = 0;
            break;
          case 'serving_weight_grams':
            cleanFoodData[key] = 100; // Only fallback if AI failed
            break;
          case 'serving_unit':
            cleanFoodData[key] = 'g';
            break;
          case 'serving_qty':
            cleanFoodData[key] = 1;
            break;
          case 'source':
            cleanFoodData[key] = foodData.source || 'openfoodfacts';
            break;
          case 'macros_stored_as':
            cleanFoodData[key] = foodData.macros_stored_as || 'per_100g';
            break;
          case 'barcode':
            cleanFoodData[key] = null;
            break;
          default:
            cleanFoodData[key] = null;
        }
      }
    });

    const deletedColumns = ['alt_measures', 'brand_type', 'nix_item_id', 'usage_count', 'original_calories', 'original_protein', 'original_carbs', 'original_fat', 'upc'];
    deletedColumns.forEach(col => {
      delete cleanFoodData[col];
    });

    const { data, error } = await supabase.from('food_database').insert([cleanFoodData]).select().single();

    if (error) {
      if (__DEV__) console.error('Error saving food to database:', error);
      return null;
    }

    return data;
  }

  static calculateTotalMacros(ingredients) {
    return ingredients.reduce((total, ing) => ({
      calories: total.calories + (ing.calories || 0),
      protein: total.protein + (ing.protein || 0),
      carbs: total.carbs + (ing.carbs || 0),
      fat: total.fat + (ing.fat || 0)
    }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  }
}