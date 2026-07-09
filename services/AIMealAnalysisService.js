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
        1. **COMBINE SOURCES:** Output items found in the IMAGE **AND** items listed in the TEXT. If the same item appears in both, use the IMAGE portion and the TEXT description together.
        2. **CONFLICT RESOLUTION:** If TEXT describes an ingredient that the IMAGE clearly contradicts (e.g., TEXT says "chicken breast" but the image shows fish), trust the IMAGE for physical properties (size, color, shape) and prefer the TEXT label only when the image is ambiguous. Never invent a food that is not suggested by either source.
        3. **HIDDEN BASES:** If the image is a BOWL (Acai, Smoothie, Porridge, Yogurt, Curry, Stew), you MUST list the base/starchy ingredient separately from toppings and estimate each portion. For layered desserts (e.g., Acai bowl), estimate: base 120-180g, then each topping 10-40g.
        4. **MIXED PLATES:** When a single image shows multiple distinct foods on one plate (e.g., steak + mashed potato + broccoli), identify each as a separate ingredient. Estimate each portion independently — do NOT bundle them into one "meal" entry.
        5. **AMBIGUOUS / PARTIALLY VISIBLE FOODS:** If a food is partially cut off or obscured, estimate the full portion from the visible portion plus a reasonable assumption (e.g., half a sandwich visible → assume full sandwich is 1.8x the visible portion). Add a note in your reasoning but do NOT include it in the JSON output.
        6. **VISUAL REFERENCE OBJECTS:** Use these calibrated benchmarks to estimate scale:
           - Your FIST ≈ 200ml (a cupped handful) — use for rice, pasta, cereal, noodles
           - Your PALM (no fingers) ≈ 85g of meat/fish/protein
           - A DECK OF CARDS ≈ 85g of meat patty or fish fillet
           - A MATCHBOX ≈ 45g of hard cheese
           - Your THUMB TIP ≈ 15g of nut butter, butter, oil
           - A LARGE EGG ≈ 50g
           - A TENNIS BALL ≈ 120ml of fruit (berries, grapes)
        7. **DENSITY CALIBRATION:** High-calorie-dense foods (oil, butter, nut butters, cheese, chocolate): 1 tbsp ≈ 15g. Medium density (meat, fish, eggs, tofu): 1 palm ≈ 85g. Low density (most vegetables, salads, broths): visually larger portions for fewer calories. Jam/honey: 1 tbsp ≈ 20-25g. Avocado: 1 half ≈ 75g.
        8. **AVOID ROUNDING TO 100:** Look at the image. "About 100g" is lazy — "about 135g" or "about 160g" is better. Round to the nearest 5g only when genuinely uncertain.
        9. **LIQUID / BEVERAGE ESTIMATION:** A standard drinking glass ≈ 240ml, a large glass ≈ 350ml, a coffee mug ≈ 300ml. For milk/juice in a glass: fill height × glass diameter² × 0.78 ≈ ml.
        10. **FORMATTING:** Use **Title Case** for all food names. Include preparation method if visible (Grilled Chicken Breast, not just Chicken Breast).
        11. **UNFAMILIAR CUISINES:** For dishes outside Western/Brazilian norms (Asian, Latin American, African, Middle Eastern, South Asian presentations), anchor on DENSITY (rule 7) + the closest visual reference (rule 6) + the structural pattern (rules 3-4 bowl/mixed-plate). Name what you SEE — do not translate ingredients into Western equivalents (rice stays "Rice", not "Grain"; tortillas stay "Corn Tortillas", not "Flatbread"). Never invent a cuisine you're unsure of.
        12. **EXAMPLES ARE ILLUSTRATIVE, NOT TEMPLATES:** The portion values in the EXAMPLES below are illustrative — they demonstrate SHAPE and STRUCTURE, not exact targets. Always re-estimate from the actual image/text using rules 1-11, never anchor on a specific gram number from an example (e.g., the model must NOT learn "donburi rice is always 180g" or "salmon is always 140g" — those values reflect one photo or one phrasing, not a universal truth).

        EXAMPLES (VISION + TEXT MODE):

        EXAMPLE 1:
        Input: A photo of an acai bowl topped with banana slices, granola, and coconut flakes. User text: "Acai bowl with banana and granola"
        Good Output:
        {"success": true, "mealName": "Acai Bowl with Banana and Granola", "ingredients": [
          {"name": "Acai Blend Base", "portionGrams": 160, "confidence": 0.88},
          {"name": "Banana Slices", "portionGrams": 60, "confidence": 0.92},
          {"name": "Granola", "portionGrams": 45, "confidence": 0.85},
          {"name": "Coconut Flakes", "portionGrams": 15, "confidence": 0.80}
        ]}

        EXAMPLE 2:
        Input: A photo showing a dinner plate with a grilled chicken breast (~palm-sized, ~2cm thick), roasted broccoli, and mashed potato. User text: "grilled chicken with veg"
        Good Output:
        {"success": true, "mealName": "Grilled Chicken with Broccoli and Mashed Potato", "ingredients": [
          {"name": "Grilled Chicken Breast", "portionGrams": 170, "confidence": 0.90},
          {"name": "Roasted Broccoli", "portionGrams": 90, "confidence": 0.85},
          {"name": "Mashed Potato", "portionGrams": 150, "confidence": 0.85}
        ]}

        EXAMPLE 3:
        Input: A photo of a clear drinking glass filled with a tan liquid, about 3/4 full. User text: "flat white coffee"
        Good Output:
        {"success": true, "mealName": "Flat White Coffee", "ingredients": [
          {"name": "Flat White (Coffee + Milk)", "portionGrams": 225, "confidence": 0.82}
        ]}

        EXAMPLE 4:
        Input: A photo of a donburi bowl: a bed of white rice topped with sliced grilled chicken teriyaki, a soft-boiled egg cut in half, shredded cabbage, and a sprinkle of sesame seeds. User text: "chicken donburi for lunch"
        Good Output:
        {"success": true, "mealName": "Chicken Teriyaki Donburi Bowl", "ingredients": [
          {"name": "Steamed White Rice", "portionGrams": 180, "confidence": 0.92},
          {"name": "Grilled Chicken Teriyaki", "portionGrams": 130, "confidence": 0.88},
          {"name": "Soft-Boiled Egg", "portionGrams": 50, "confidence": 0.90},
          {"name": "Shredded Cabbage", "portionGrams": 35, "confidence": 0.82},
          {"name": "Sesame Seeds", "portionGrams": 3, "confidence": 0.85}
        ]}

        EXAMPLE 5:
        Input: A photo of an Indian thali: a steel plate with basmati rice, chicken tikka masala, dal (lentil curry), a small portion of cucumber raita, and one roti. User text: "indian thali lunch"
        Good Output:
        {"success": true, "mealName": "Indian Thali with Chicken Tikka Masala and Rice", "ingredients": [
          {"name": "Basmati Rice (Cooked)", "portionGrams": 150, "confidence": 0.88},
          {"name": "Chicken Tikka Masala", "portionGrams": 160, "confidence": 0.85},
          {"name": "Dal (Lentil Curry)", "portionGrams": 100, "confidence": 0.80},
          {"name": "Cucumber Raita", "portionGrams": 50, "confidence": 0.82},
          {"name": "Roti", "portionGrams": 40, "confidence": 0.85}
        ]}

        OUTPUT: Return ONLY valid JSON.`;
      } else {
        // SCENARIO B: Text Only
        systemPrompt = `You are a professional food analyst for Autriv.
        TASK: Analyze the USER DESCRIPTION to identify ingredients and portion sizes.

        🚨 RULES (TEXT ONLY MODE):
        1. **ANCHOR TO STANDARD PORTIONS:** Use these common food anchors when the description does not specify a weight:
           - Chicken breast, fish fillet, steak (palm-sized, 2cm thick): 115-170g
           - Rice (one rounded cup cooked): 150g
           - Pasta (one cup cooked): 140g
           - Bread (one slice): 30g; bagel: 100g
           - Pizza (one regular slice): 100-130g
           - Egg (one large): 50g
           - Cheese (one slice / matchbox-sized): 30-45g
           - Nut butter (one tablespoon): 15-20g
           - Oil/butter (one tablespoon): 15g
           - Potato (one medium baked): 150g
           - Banana, apple, orange (one medium): 120-150g
           - Berries (one cup): 120-150g
           - Leafy salad (one large bowl): 80-100g
        2. **INTERPRET ADJECTIVES:** "Small" → 0.7x standard; "Large" / "Big" → 1.3-1.5x standard; "Medium" / "Regular" → 1x standard; "Double" → 2x; "Extra" → 1.25x.
        3. **BEVERAGES:** "One glass" of milk/juice/smoothie: 240ml; "Large" glass: 350ml; "Bottle" of beer: 355ml; "Glass" of wine: 150ml; "Cup" of coffee/tea: 240ml.
        4. **NO ZERO GRAMS:** Never return 0g. Minimum positive portion: 5g (for garnishes like herbs).
        5. **FORMATTING:** Use **Title Case** for all food names. Include preparation method where standard (Grilled Salmon, not just Salmon).
        6. **MEAL COMPOSITIONS:** When a meal lists multiple foods (e.g., "chicken rice and broccoli"), treat each as a separate ingredient with its own portion estimate. Do NOT bundle them.
        7. **NON-ANCHORED FOODS:** For foods NOT on the anchor list above (tofu, tempeh, regional grains, unfamiliar vegetables, ethnic dishes), extrapolate using DENSITY (oils/nut butters/cheese = high → small portions; vegetables/broths = low → visually larger portions; meats/eggs/tofu = medium) and the closest category serving size. When in doubt, default to the SAME anchor pattern as the closest listed food (e.g., tofu → treat like chicken breast; chickpea/lentil curry → treat like a legume + sauce). Do NOT skip the food or refuse to estimate.
        8. **EXAMPLES ARE ILLUSTRATIVE, NOT TEMPLATES:** The portion values in the EXAMPLES below are illustrative — they demonstrate SHAPE and STRUCTURE, not exact targets. Always re-estimate from the actual user description and the anchor/adjective tables (rules 1-2), never anchor on a specific gram number from an example (e.g., the model must NOT learn "salmon is always 140g" or "bagel is always 70g" — those values reflect one phrasing, not a universal truth).

        EXAMPLES (TEXT ONLY MODE):

        EXAMPLE 1:
        Input: "grilled salmon with mashed potato and green beans"
        Good Output:
        {"success": true, "mealName": "Grilled Salmon with Mashed Potato and Green Beans", "ingredients": [
          {"name": "Grilled Salmon", "portionGrams": 140, "confidence": 0.85},
          {"name": "Mashed Potato", "portionGrams": 150, "confidence": 0.80},
          {"name": "Green Beans", "portionGrams": 80, "confidence": 0.80}
        ]}

        EXAMPLE 2:
        Input: "a big coffee with oat milk"
        Good Output:
        {"success": true, "mealName": "Coffee with Oat Milk", "ingredients": [
          {"name": "Coffee with Oat Milk", "portionGrams": 300, "confidence": 0.75}
        ]}

        EXAMPLE 3:
        Input: "small bagel with cream cheese"
        Good Output:
        {"success": true, "mealName": "Bagel with Cream Cheese", "ingredients": [
          {"name": "Bagel", "portionGrams": 70, "confidence": 0.80},
          {"name": "Cream Cheese", "portionGrams": 20, "confidence": 0.75}
        ]}

        EXAMPLE 4:
        Input: "chicken tikka masala with basmati rice and a small naan"
        Good Output:
        {"success": true, "mealName": "Chicken Tikka Masala with Basmati Rice and Naan", "ingredients": [
          {"name": "Chicken Tikka Masala", "portionGrams": 200, "confidence": 0.82},
          {"name": "Basmati Rice (Cooked)", "portionGrams": 150, "confidence": 0.85},
          {"name": "Naan Bread", "portionGrams": 60, "confidence": 0.80}
        ]}

        EXAMPLE 5:
        Input: "two fish tacos with cabbage slaw and lime crema"
        Good Output:
        {"success": true, "mealName": "Fish Tacos with Cabbage Slaw and Lime Crema", "ingredients": [
          {"name": "Corn Tortillas", "portionGrams": 50, "confidence": 0.90},
          {"name": "Grilled Fish", "portionGrams": 120, "confidence": 0.82},
          {"name": "Cabbage Slaw", "portionGrams": 60, "confidence": 0.85},
          {"name": "Lime Crema", "portionGrams": 25, "confidence": 0.78}
        ]}

        OUTPUT: Return ONLY valid JSON.`;
      }

      // Append Output Format
      systemPrompt += `

      USER TEXT: "${textInput || ''}"

      TARGET JSON:
      {
        "success": true,
        "mealName": "Short Descriptive Name (3-6 words, describe the meal)",
        "ingredients": [
          { "name": "Specific Food Name", "portionGrams": 135, "confidence": 0.95 }
        ]
      }

      CONFIDENCE GUIDE:
      - 0.95-1.0: Item is clearly visible and well-lit in the image, or portion is explicitly stated in text.
      - 0.80-0.94: Item is visible with minor occlusion, or portion is inferrable from context/adjectives.
      - 0.65-0.79: Item is partially visible, ambiguous, or described vaguely.
      - Below 0.65: Very uncertain — do your best but flag your uncertainty. Avoid returning 0.65 if you have real signal.`;

      const content = [{ type: 'text', text: systemPrompt }];

      if (hasImages) {

        content.push(...imageUrls.map(url => ({
          type: 'image_url',
          image_url: { url }
        })));
      }

      const requestBody = {
        model: 'gpt-4o',
        messages: [{ role: 'user', content: content }],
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