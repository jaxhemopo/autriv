import { supabase } from '../supabaseClient';

export class BarcodeFoodServiceSimple {

  // Configuration
  static OPENFOODFACTS_RATE_LIMIT = 100;
  static OPENFOODFACTS_MIN_INTERVAL = 60000 / 100; // 600ms

  // State
  static lastOpenFoodFactsRequest = 0;
  static openFoodFactsRequestCount = 0;
  static cacheOperationInProgress = new Set();

  // ==========================================
  // MAIN SEARCH FLOW
  // ==========================================

  static async searchByBarcode(barcode, retryCount = 0) {
    const maxRetries = 2;

    try {
      if (!barcode || typeof barcode !== 'string') throw new Error('Invalid barcode format');

      const cleanBarcode = barcode.trim();
      if (cleanBarcode.length < 8) throw new Error('Barcode too short');

      if (__DEV__) console.log(`🔍 Search: ${cleanBarcode} (Attempt ${retryCount + 1})`);

      // 1. Local DB Search
      const localFood = await this.searchLocalDatabase(cleanBarcode);
      if (localFood) return localFood;

      // 2. External API Search
      const openFoodFactsFood = await this.searchOpenFoodFacts(cleanBarcode);
      if (openFoodFactsFood) {
        // Fire and forget caching (don't await unless necessary for UI consistency)
        await this.cacheFoodData(openFoodFactsFood, cleanBarcode);
        return openFoodFactsFood;
      }

      return null;

    } catch (error) {
      if (__DEV__) console.error(`❌ Search error:`, error);

      const isNetworkError = error.message.match(/Network request failed|fetch|timeout/i);
      if (retryCount < maxRetries && isNetworkError) {
        const delay = (retryCount + 1) * 1000;
        if (__DEV__) console.log(`🔄 Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        return this.searchByBarcode(barcode, retryCount + 1);
      }

      throw error;
    }
  }

  // ==========================================
  // DATABASE OPERATIONS
  // ==========================================

  static async searchLocalDatabase(barcode) {
    try {
      // Try exact match
      let { data, error } = await supabase
        .from('food_database')
        .select('*')
        .eq('barcode', barcode)
        .eq('is_archived', false) // Exclude archived foods
        .limit(1)
        .maybeSingle();

      // Retry with trimmed if failed
      const trimmedBarcode = barcode.trim();
      if (!data && !error && trimmedBarcode !== barcode) {
        const res = await supabase
          .from('food_database')
          .select('*')
          .eq('barcode', trimmedBarcode)
          .eq('is_archived', false) // Exclude archived foods
          .limit(1)
          .maybeSingle();
        data = res.data;
        error = res.error;
      }

      if (error) {
        console.error('❌ DB Error:', error);
        return null;
      }

      if (data) {
        // Check for minimal valid nutrition
        const hasNutrition = data.calories !== null || data.protein !== null;

        if (hasNutrition) {
          // Construct a serving string based on storage method
          // Use actual database values, don't default to 100g
          // serving_qty should always be 1 for food items, so we use serving_weight_grams for actual size
          const servingString = data.macros_stored_as === 'per_serving'
            ? `${data.serving_weight_grams || 100}g` // Use serving_weight_grams for per-serving items too
            : (data.serving_weight_grams ? `${data.serving_weight_grams}g` : '100g');

          return this.formatFoodDataWithSmartServing(data, servingString);
        }
      }

      return null;
    } catch (err) {
      console.error('❌ Local search exception:', err);
      return null;
    }
  }

  /**
   * Cache or Save Manual Entry
   */
  static async cacheFoodData(foodData, barcode) {
    if (this.cacheOperationInProgress.has(barcode)) return;

    this.cacheOperationInProgress.add(barcode);

    try {
      // Ensure we have safe defaults
      const safeCalories = parseFloat(foodData.calories) || 0;
      const safeProtein = parseFloat(foodData.protein) || 0;
      const safeServingWeight = parseFloat(foodData.serving_weight_grams) || 100;

      // Prepare object for Supabase
      const foodToCache = {
        name: foodData.name,
        brand_name: foodData.brand || '',
        // Store standard per 100g/ml values
        calories: safeCalories,
        protein: safeProtein,
        carbs: parseFloat(foodData.carbs) || 0,
        fat: parseFloat(foodData.fat) || 0,
        fiber: parseFloat(foodData.fiber) || 0,
        sugar: parseFloat(foodData.sugar) || 0,
        sodium: parseFloat(foodData.sodium) || 0,
        cholesterol: parseFloat(foodData.cholesterol) || 0,
        saturated_fat: parseFloat(foodData.saturated_fat) || 0,

        // Serving info
        serving_weight_grams: safeServingWeight,
        serving_unit: foodData.serving_unit || 'g',
        serving_qty: 1, // Always 1 for a food item definition (represents "1 serving")

        photo_url: foodData.image_url || '',
        barcode: barcode,
        source: foodData.source || 'manual_barcode_entry', // Default to manual if not specified

        // Explicitly handle macros_stored_as
        macros_stored_as: foodData.macros_stored_as || 'per_100g',

        updated_at: new Date().toISOString()
      };

      // Check if barcode already exists
      const { data: existingFood, error: checkError } = await supabase
        .from('food_database')
        .select('id')
        .eq('barcode', barcode)
        .maybeSingle();

      if (checkError) {
        if (__DEV__) console.error('❌ Error checking existing food:', checkError);
        return;
      }

      let error;
      if (existingFood) {
        // Update existing record
        const { error: updateError } = await supabase
          .from('food_database')
          .update(foodToCache)
          .eq('barcode', barcode);
        error = updateError;
      } else {
        // Insert new record
        const { error: insertError } = await supabase
          .from('food_database')
          .insert([foodToCache]);
        error = insertError;
      }

      if (error) {
        if (__DEV__) {
          console.error('❌ Cache error:', error);
          console.error('Details:', error.message, error.details, error.hint);
        }
      } else {
        if (__DEV__) console.log('✅ Saved/Cached:', foodData.name);
      }

    } catch (error) {
      if (__DEV__) console.error('❌ Cache exception:', error);
    } finally {
      this.cacheOperationInProgress.delete(barcode);
    }
  }

  // Explicit alias for manual saving from UI
  static async saveManualProduct(foodData) {
    return this.cacheFoodData({
      ...foodData,
      source: 'manual_barcode_entry'
    }, foodData.barcode);
  }

  // ==========================================
  // EXTERNAL API (Open Food Facts)
  // ==========================================

  static async searchOpenFoodFacts(barcode) {
    try {
      // Rate limiting
      const now = Date.now();
      const timeSinceLast = now - this.lastOpenFoodFactsRequest;
      if (timeSinceLast < this.OPENFOODFACTS_MIN_INTERVAL) {
        await new Promise(resolve => setTimeout(resolve, this.OPENFOODFACTS_MIN_INTERVAL - timeSinceLast));
      }

      this.lastOpenFoodFactsRequest = Date.now();
      this.openFoodFactsRequestCount++;

      const url = `https://world.openfoodfacts.org/api/v2/product/${barcode}.json`;
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Autriv/1.0 (nutrition@autriv.app)' }
      });

      if (!response.ok) return null;
      const data = await response.json();

      if (data.status === 1 && data.product) {
        return this.processOpenFoodFactsResponse(data.product, barcode);
      }
      return null;

    } catch (error) {
      if (__DEV__) console.error('❌ OFF API Error:', error);
      return null;
    }
  }

  static processOpenFoodFactsResponse(product, barcode) {
    const nutriments = product.nutriments || {};

    // 1. Extract base values (Per 100g)
    const caloriesPer100g = this.extractNutrient(nutriments, 'energy-kcal_100g') ||
      (this.extractNutrient(nutriments, 'energy_100g') / 4.184);

    // 2. Parse Serving info ONCE
    const servingRaw = product.serving_size || product.quantity || '100g';
    const servingInfo = this.parseServingInput(servingRaw);
    const actualServingWeight = servingInfo.grams;
    const servingRatio = actualServingWeight / 100;

    // 3. Determine Name
    let productName = product.product_name || product.product_name_en || product.generic_name;
    if (!productName) {
      productName = product.brands ? `${product.brands}` : `Unknown (${barcode})`;
    }

    return {
      name: productName,
      brand: product.brands || '',
      // Base values
      calories: caloriesPer100g,
      protein: this.extractNutrient(nutriments, 'proteins_100g'),
      carbs: this.extractNutrient(nutriments, 'carbohydrates_100g'),
      fat: this.extractNutrient(nutriments, 'fat_100g'),
      fiber: this.extractNutrient(nutriments, 'fiber_100g'),
      sugar: this.extractNutrient(nutriments, 'sugars_100g'),
      sodium: this.extractNutrient(nutriments, 'salt_100g') * 1000,

      // Calculated Serving Data
      serving_size: servingRaw,
      serving_weight_grams: actualServingWeight,
      serving_qty: servingInfo.quantity,
      serving_unit: servingInfo.unit,

      // Calculated Per Serving
      calories_per_serving: caloriesPer100g * servingRatio,
      protein_per_serving: this.extractNutrient(nutriments, 'proteins_100g') * servingRatio,
      carbs_per_serving: this.extractNutrient(nutriments, 'carbohydrates_100g') * servingRatio,
      fat_per_serving: this.extractNutrient(nutriments, 'fat_100g') * servingRatio,

      image_url: product.image_front_url || product.image_url || '',
      source: 'openfoodfacts',
      barcode: barcode
    };
  }

  // ==========================================
  // LOGIC & PARSING
  // ==========================================

  /**
   * Unified parser for "1 cup", "100g", "300ml"
   * Returns { quantity: number, unit: string, grams: number }
   */
  static parseServingInput(input) {
    if (!input || typeof input !== 'string') return { quantity: 1, unit: 'g', grams: 100 };

    const cleanInput = input.toLowerCase().trim();

    // 1. Check for parentheses pattern first: "1 bottle (500ml)"
    const parenMatch = cleanInput.match(/\(([\d.]+)\s*([a-z]+)\)/);
    if (parenMatch) {
      const qty = parseFloat(parenMatch[1]);
      const unit = parenMatch[2];
      return { quantity: qty, unit: unit, grams: this.convertUnitToGrams(qty, unit) };
    }

    // 2. Standard parsing
    const match = cleanInput.match(/^([\d.]+)\s*([a-z\s]+)/) || cleanInput.match(/^([\d.]+)/);

    if (match) {
      const quantity = parseFloat(match[1]);
      // If no unit found (just a number), assume grams
      const unit = match[2] ? match[2].trim() : 'g';
      return {
        quantity,
        unit,
        grams: this.convertUnitToGrams(quantity, unit)
      };
    }

    return { quantity: 1, unit: 'g', grams: 100 };
  }

  /**
   * COMPATIBILITY WRAPPER: Required for Manual Entry UI
   * Restores the function the UI is trying to call.
   */
  static extractServingInfo(servingSize) {
    return this.parseServingInput(servingSize);
  }

  /**
   * COMPATIBILITY WRAPPER: Required for UI Calculations
   */
  static convertServingSizeToGrams(servingSize) {
    const info = this.parseServingInput(servingSize);
    return info.grams;
  }

  static convertUnitToGrams(value, unit) {
    if (!unit) return value;
    const u = unit.replace(/s$/, ''); // Remove plural 's'
    const map = {
      g: 1, gram: 1, ml: 1, milliliter: 1, // Assuming 1ml = 1g for simplicity
      kg: 1000, kilo: 1000, l: 1000, liter: 1000,
      oz: 28.35, ounce: 28.35,
      lb: 453.6, pound: 453.6,
      cup: 240,
      tbsp: 15, tablespoon: 15,
      tsp: 5, teaspoon: 5,
      fl: 29.57, // fl oz
      can: 355, // Standard soda can
      bottle: 500, // Standard bottle
    };

    // specialized check for "fl oz"
    if (unit.includes('fl') || unit.includes('fluid')) return value * 29.57;

    const factor = map[u] || 1; // Default to 1 if unknown (treat as grams/units)
    return Math.round(value * factor * 100) / 100;
  }

  static extractNutrient(nutriments, key) {
    const val = nutriments[key];
    return (val !== undefined && val !== null && !isNaN(val)) ? parseFloat(val) : 0;
  }

  // ==========================================
  // SMART SERVING LOGIC
  // ==========================================

  static detectServingType(userInput, foodName = '') {
    if (!userInput) return { type: 'FLEXIBLE_SERVING', reason: 'invalid_input' };

    const input = userInput.toLowerCase();
    const name = foodName.toLowerCase();

    // 1. Beverage Detection
    const liquidUnits = ['ml', 'l', 'liter', 'bottle', 'can', 'cup', 'fl oz'];
    const beverageKeywords = ['drink', 'juice', 'soda', 'tea', 'coffee', 'water', 'coke', 'pepsi', 'beverage'];

    const hasLiquidUnit = liquidUnits.some(u => input.includes(u));
    const isBeverageName = beverageKeywords.some(k => name.includes(k));

    if (isBeverageName || (hasLiquidUnit && !input.includes('g'))) {
      return { type: 'BEVERAGE_SERVING', reason: 'liquid_detected' };
    }

    // 2. Fixed Serving (e.g., "1 burger")
    const fixedPattern = /^1\s+(bun|bar|piece|item|serving|sandwich|burger|pizza|slice|plate|bowl)/;
    if (fixedPattern.test(input)) {
      return { type: 'FIXED_SERVING', reason: 'single_unit' };
    }

    // 3. Default Flexible (weights)
    return { type: 'FLEXIBLE_SERVING', reason: 'standard' };
  }

  static formatFoodDataWithSmartServing(foodData, userInput = '') {
    // If food is stored as per-serving in database, preserve that regardless of input
    const isStoredPerServing = foodData.macros_stored_as === 'per_serving';

    const servingDetection = this.detectServingType(userInput, foodData.name);
    const parsedInput = this.parseServingInput(userInput || foodData.serving_size);

    let multiplier = 1;
    // Use database serving_weight_grams if available, otherwise use parsed input, only fallback to 100g if truly missing
    let resultServingWeight = foodData.serving_weight_grams || parsedInput.grams || 100;
    let resultServingQty = 1; // Always 1 for a food item definition
    let resultServingUnit = foodData.serving_unit || parsedInput.unit || 'g';

    // If stored as per-serving, preserve the serving weight and don't scale macros
    if (isStoredPerServing) {
      // Data is already for 1 serving, preserve serving_weight_grams from database
      if (foodData.serving_weight_grams && foodData.serving_weight_grams > 0) {
        resultServingWeight = foodData.serving_weight_grams;
      }
      multiplier = 1; // Don't scale - macros are already for 1 serving
    } else {
      // For per_100g items: Use database serving_weight_grams if available (e.g., 70g)
      // This ensures items saved with specific serving weights (like 70g) are returned with macros scaled to that weight
      if (foodData.serving_weight_grams && foodData.serving_weight_grams > 0) {
        resultServingWeight = foodData.serving_weight_grams;
      }
      // Calculate multiplier to scale macros from 100g base to the serving weight
      // Example: If serving_weight_grams = 70, multiplier = 0.7 (scales 100g macros to 70g)
      multiplier = resultServingWeight / 100;
    }

    // For per_100g items, preserve the original per-100g values before scaling
    // This allows consuming code to use the correct per-100g values for calculations
    const originalCaloriesPer100g = isStoredPerServing ? null : (foodData.calories || 0);
    const originalProteinPer100g = isStoredPerServing ? null : (foodData.protein || 0);
    const originalCarbsPer100g = isStoredPerServing ? null : (foodData.carbs || 0);
    const originalFatPer100g = isStoredPerServing ? null : (foodData.fat || 0);

    return {
      ...foodData, // Copy all original data (this preserves macros_stored_as, serving_weight_grams, etc.)

      // Preserve original per-100g values for per_100g items (before scaling)
      // This allows consuming code to correctly calculate macros for different portions
      caloriesPer100g: originalCaloriesPer100g,
      proteinPer100g: originalProteinPer100g,
      carbsPer100g: originalCarbsPer100g,
      fatPer100g: originalFatPer100g,

      // Also preserve in alternative naming convention
      calories_per_100g: originalCaloriesPer100g,
      protein_per_100g: originalProteinPer100g,
      carbs_per_100g: originalCarbsPer100g,
      fat_per_100g: originalFatPer100g,

      // Overwrite calculated macros (scaled to serving weight) only if multiplier is not 1
      calories: multiplier !== 1 ? Math.round((foodData.calories || 0) * multiplier) : (foodData.calories || 0),
      protein: multiplier !== 1 ? Math.round((foodData.protein || 0) * multiplier * 10) / 10 : (foodData.protein || 0),
      carbs: multiplier !== 1 ? Math.round((foodData.carbs || 0) * multiplier * 10) / 10 : (foodData.carbs || 0),
      fat: multiplier !== 1 ? Math.round((foodData.fat || 0) * multiplier * 10) / 10 : (foodData.fat || 0),

      // Serving Metadata - preserve database values if available
      serving_size: userInput || foodData.serving_size,
      serving_weight_grams: resultServingWeight,
      serving_unit: resultServingUnit,
      serving_qty: resultServingQty,

      // If stored as per-serving, preserve that status
      serving_type: isStoredPerServing ? 'per_serving' : (servingDetection.type === 'FIXED_SERVING' ? 'per_serving' : (foodData.serving_type || 'per_100g')),
      serving_detection: isStoredPerServing ? 'FIXED_SERVING' : servingDetection.type,
      // Preserve original macros_stored_as from database, don't overwrite
      macros_stored_as: foodData.macros_stored_as || 'per_100g'
    };
  }

  // Utility wrapper
  static processServingSizeWithSmartDetection(foodData, userServingInput) {
    return this.formatFoodDataWithSmartServing(foodData, userServingInput);
  }
}