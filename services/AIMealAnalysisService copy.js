import { supabase } from '../supabaseClient';
import { BarcodeFoodServiceSimple } from './BarcodeFoodServiceSimple';
import { IndividualFoodGPTService } from './IndividualFoodGPTService';

export class AIMealAnalysisService {
  
  // Configuration
  static SUPABASE_URL = 'https://wniuvfcykklziqvhzsyg.supabase.co';
  static SUPABASE_ANON_KEY = 'sb_publishable_k9_shEKMRZBxcD9mONKR8A_4QhzoXXc';
  
  // Consolidated GPT-4o analysis
  static async analyzeMealWithGPT4o(textInput, imageUrls) {
    try {
      console.log('🚀 ===== STARTING GPT-4O MEAL ANALYSIS =====');
      
      // 🛡️ SAFETY CHECK: Prevent 400 Error (Empty Request)
      const hasText = textInput && textInput.trim().length > 0;
      const hasImages = imageUrls && imageUrls.length > 0;

      if (!hasText && !hasImages) {
         console.warn('⚠️ No text and no images provided. Aborting.');
         throw new Error('Please provide a description or an image.');
      }

      let systemPrompt = '';

      // 🔀 DYNAMIC PROMPT SWITCHING
      if (hasImages) {
        // SCENARIO A: Vision + Text (ADDITIVE + GEOMETRIC MODE)
        systemPrompt = `You are a professional food analyst for Autriv. 
        TASK: Analyze the provided IMAGE(S) and TEXT to identify ingredients and precise portion sizes.
        
        🚨 RULES (VISION + TEXT MODE):
        1. **COMBINE SOURCES:** Output items found in the IMAGE **AND** items listed in the TEXT.
        2. **VISUAL VOLUMETRICS (CRITICAL):**
           - Do NOT default to "100g" or "1 cup". Look at the image!
           - Use reference objects (forks, plates, cups) to determine scale.
           - If a piece of chicken is the size of a deck of cards, that is ~85-100g. If it's the size of a palm, it's ~150g.
           - **AVOID ROUNDING:** A visually analyzed portion should look like "135g" or "85g", not "100g". Be precise.
        3. **DENSITY:** Account for food density. (e.g., 1 cup of spinach is light (30g), 1 cup of rice is dense (200g)).
        4. **NO ZERO GRAMS:** Never return 0g.
        5. **FORMATTING:** Use **Title Case** for all food names.
        
        OUTPUT: Return ONLY valid JSON.`;
      } else {
        // SCENARIO B: Text Only
        systemPrompt = `You are a professional food analyst for Autriv. 
        TASK: Analyze the USER DESCRIPTION to identify ingredients and portion sizes.
        
        🚨 RULES (TEXT ONLY MODE):
        1. **ESTIMATION:** Estimate portion sizes based on standard serving sizes, but adjust based on description adjectives (e.g., "Large bowl" > standard).
        2. **NO ZERO GRAMS:** Never return 0g.
        3. **FORMATTING:** Use **Title Case** for all food names.
        
        OUTPUT: Return ONLY valid JSON.`;
      }

      // Append Output Format
      systemPrompt += `
      
      USER TEXT: "${textInput || ''}"
      
      TARGET JSON:
      {
        "success": true,
        "mealName": "Short Descriptive Name",
        "ingredients": [
          { "name": "Specific Food Name", "portionGrams": 135, "confidence": 0.95 }
        ]
      }`;

      const content = [{ type: 'text', text: systemPrompt }];

      // Add Images only if they exist
      if (hasImages) {
        content.push(...imageUrls.map(url => ({
          type: 'image_url',
          image_url: { url }
        })));
      }
      
      // Prepare Request
      const requestBody = {
        model: 'gpt-4o',
        messages: [{ role: 'user', content: content }],
        max_tokens: 2048,
        temperature: 0.3
      };

      // 🔍 DIAGNOSTIC: Check Payload Size
      const payloadSize = JSON.stringify(requestBody).length;
      console.log(`📦 Request Payload Size: ${(payloadSize / 1024 / 1024).toFixed(2)} MB`);
      
      if (payloadSize > 6 * 1024 * 1024) {
         console.warn('⚠️ WARNING: Payload exceeds 6MB. This often causes "Network request failed".');
      }
      
      // 📡 SEND REQUEST
      const response = await fetch(`${this.SUPABASE_URL}/functions/v1/openai-chat`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody)
      });
      
      if (!response.ok) {
        throw new Error(`Supabase Edge Function error: ${response.status} ${response.statusText}`);
      }
      
      const data = await response.json();
      const responseContent = data.choices[0].message.content;
      console.log('🔍 GPT-4o Content:', responseContent);
      
      // 🧼 SANITIZE & PARSE
      try {
        let cleanContent = responseContent.trim();
        // Remove markdown wrappers (handles ```json, ```JSON, or just ```)
        if (cleanContent.startsWith('```')) {
          cleanContent = cleanContent.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');
        }
        
        const parsed = JSON.parse(cleanContent);

        // 🛡️ ZERO GRAM FAILSAFE
        // If GPT ignores instructions and returns 0g, force it to 100g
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
      
      // 🛡️ FALLBACK: Retry with text only on network fail (likely image too big)
      if (error.message.includes('Network request failed') && textInput && imageUrls?.length > 0) {
        console.warn('⚠️ Network failed (likely image too big). Retrying with TEXT ONLY...');
        return this.analyzeMealWithGPT4o(textInput, []); // Recursive call with empty images
      }
      
      throw error;
    }
  }
  
  // --- ENRICHMENT LOGIC ---
  static async enrichIngredientsWithNutrition(ingredients, userNotes = '') {
    // Process ingredients in parallel for better performance
    // Each ingredient's enrichment is independent (DB lookups, API calls, calculations)
    const enrichmentPromises = ingredients.map(async (ingredient) => {
      try {
        // 1. Local DB
        let foodData = await this.findFoodInDatabase(ingredient.name);
        
        // 2. OpenFoodFacts
        if (!foodData) {
          foodData = await this.searchOpenFoodFacts(ingredient.name);
          if (foodData) await this.saveFoodToDatabase(foodData);
        }
        
        // 3. GPT Fallback
        if (!foodData) {
          foodData = await IndividualFoodGPTService.getFoodNutrition(ingredient.name, userNotes);
          if (foodData) await IndividualFoodGPTService.saveFoodToDatabase(foodData);
        }
        
        // Calculate
        const ratio = ingredient.portionGrams / 100;
        let calculatedMacros = { calories: 0, protein: 0, carbs: 0, fat: 0 };
        
        if (foodData) {
          // Handle per serving vs per 100g logic
          const servingDetection = BarcodeFoodServiceSimple.detectServingType(`1 ${ingredient.name}`, ingredient.name);
          
          if (servingDetection.type === 'FIXED_SERVING' && foodData.macros_stored_as === 'per_serving') {
             calculatedMacros = {
              calories: foodData.calories || 0,
              protein: foodData.protein || 0,
              carbs: foodData.carbs || 0,
              fat: foodData.fat || 0
             };
          } else {
             calculatedMacros = {
                calories: Math.round((foodData.calories || 0) * ratio),
                protein: Math.round((foodData.protein || 0) * ratio),
                carbs: Math.round((foodData.carbs || 0) * ratio),
                fat: Math.round((foodData.fat || 0) * ratio)
             };
          }
        }
        
        return {
          ...ingredient,
          food_id: foodData?.id || null,
          calories_per_100g: foodData?.calories || 0,
          protein_per_100g: foodData?.protein || 0,
          carbs_per_100g: foodData?.carbs || 0,
          fat_per_100g: foodData?.fat || 0,
          ...calculatedMacros
        };
        
      } catch (error) {
        // Return ingredient with zero macros on error (don't break the entire enrichment)
        return { ...ingredient, food_id: null, calories: 0, protein: 0, carbs: 0, fat: 0 };
      }
    });
    
    // Wait for all enrichments to complete in parallel
    return await Promise.all(enrichmentPromises);
  }
  
  // --- HELPERS ---
  static async findFoodInDatabase(foodName) {
    const { data } = await supabase
      .from('food_database')
      .select('*')
      .ilike('name', foodName)
      .eq('is_archived', false) // Exclude archived foods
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
            source: 'openfoodfacts',
            macros_stored_as: 'per_100g'
         };
      }
      return null;
    } catch { return null; }
  }
  
  static async saveFoodToDatabase(foodData) {
    // Whitelist of allowed columns (explicitly exclude deleted columns: alt_measures, brand_type, nix_item_id, usage_count, original_*, upc)
    const allowedColumns = [
      'name', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'cholesterol', 'saturated_fat',
      'serving_weight_grams', 'serving_unit', 'serving_qty', 'brand_name', 'full_nutrients', 'photo_url',
      'search_aliases', 'category', 'source', 'macros_stored_as', 'barcode'
    ];
    
    // Build cleanFoodData using only allowed columns
    // CRITICAL: Preserve AI-provided values, only apply defaults if data is missing
    const cleanFoodData = {};
    allowedColumns.forEach(key => {
      // 1. If the AI/API provided data, USE IT (don't overwrite!)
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
            cleanFoodData[key] = 100; // Only fallback if AI failed completely
            break;
          case 'serving_unit':
            cleanFoodData[key] = 'g';
            break;
          case 'serving_qty':
            cleanFoodData[key] = 1;
            break;
          case 'source':
            // Preserve the source from foodData if provided, otherwise use appropriate default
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
    
    // Explicitly ensure deleted columns are not present
    const deletedColumns = ['alt_measures', 'brand_type', 'nix_item_id', 'usage_count', 'original_calories', 'original_protein', 'original_carbs', 'original_fat', 'upc'];
    deletedColumns.forEach(col => {
      if (cleanFoodData.hasOwnProperty(col)) {
        delete cleanFoodData[col];
      }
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