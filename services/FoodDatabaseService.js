import { supabase } from '../supabaseClient';
import { BarcodeFoodServiceSimple } from './BarcodeFoodServiceSimple';

export class FoodDatabaseService {

  // Search for foods in local database with flexible matching
  static async searchFoods(query, limit = 10) {
    try {
      if (__DEV__) console.log('Searching local food database for:', query);

      // Extract food name from query (remove grams, numbers, etc.)
      const foodName = this.extractFoodName(query);
      if (__DEV__) console.log('Extracted food name:', foodName);

      // Step 1: Try exact match first (fastest)
      const { data: exactMatch, error: exactError } = await supabase
        .from('food_database')
        .select('*')
        .eq('name', foodName)
        .eq('is_archived', false) // Exclude archived foods
        .limit(1);

      if (exactError) {
        if (__DEV__) console.error('Exact match search error:', exactError);
      } else if (exactMatch && exactMatch.length > 0) {
        if (__DEV__) console.log('✅ Found exact match immediately:', exactMatch[0].name);
        return [BarcodeFoodServiceSimple.formatFoodDataWithSmartServing(exactMatch[0], '')];
      }

      // Step 2: Try case-insensitive exact match
      const { data: caseInsensitiveMatch, error: caseError } = await supabase
        .from('food_database')
        .select('*')
        .ilike('name', foodName)
        .eq('is_archived', false) // Exclude archived foods
        .limit(1);

      if (caseError) {
        if (__DEV__) console.error('Case-insensitive exact match search error:', caseError);
      } else if (caseInsensitiveMatch && caseInsensitiveMatch.length > 0) {
        if (__DEV__) console.log('✅ Found case-insensitive exact match:', caseInsensitiveMatch[0].name);
        return [BarcodeFoodServiceSimple.formatFoodDataWithSmartServing(caseInsensitiveMatch[0], '')];
      }

      // Step 3: Try partial match (contains search)
      const { data: partialMatch, error: partialError } = await supabase
        .from('food_database')
        .select('*')
        .ilike('name', `%${foodName}%`)
        .eq('is_archived', false) // Exclude archived foods
        .limit(limit);

      if (partialError) {
        if (__DEV__) console.error('Partial match search error:', partialError);
        return [];
      } else if (partialMatch && partialMatch.length > 0) {
        if (__DEV__) console.log(`✅ Found ${partialMatch.length} partial matches for: ${foodName}`);
        return partialMatch.map(food => BarcodeFoodServiceSimple.formatFoodDataWithSmartServing(food, ''));
      }

      // Step 4: Try word boundary search for better results
      const { data: wordBoundaryMatch, error: wordError } = await supabase
        .from('food_database')
        .select('*')
        .or(`name.ilike.% ${foodName} %,name.ilike.% ${foodName},name.ilike.${foodName} %`)
        .eq('is_archived', false) // Exclude archived foods
        .limit(limit);

      if (wordError) {
        if (__DEV__) console.error('Word boundary search error:', wordError);
        return [];
      } else if (wordBoundaryMatch && wordBoundaryMatch.length > 0) {
        if (__DEV__) console.log(`✅ Found ${wordBoundaryMatch.length} word boundary matches for: ${foodName}`);
        return wordBoundaryMatch.map(food => BarcodeFoodServiceSimple.formatFoodDataWithSmartServing(food, ''));
      }

      if (__DEV__) console.log(`❌ No matches found for: ${foodName}`);
      return [];

    } catch (error) {
      if (__DEV__) console.error('Food database search error:', error);
      return [];
    }
  }


  // Extract food name from query (remove grams, numbers, etc.)
  static extractFoodName(query) {
    if (!query) return '';

    // Remove common weight/measurement patterns
    let foodName = query
      .toLowerCase()
      .replace(/\d+\s*(g|gram|grams|kg|kilos?|oz|ounce|ounces|lb|pound|pounds)/gi, '')
      .replace(/\d+\s*$/g, '') // Remove trailing numbers
      .replace(/^\d+\s*/g, '') // Remove leading numbers
      .trim();

    // Remove common measurement words
    const measurementWords = ['serving', 'portion', 'piece', 'slice', 'cup', 'tablespoon', 'teaspoon', 'medium', 'large', 'small'];
    measurementWords.forEach(word => {
      foodName = foodName.replace(new RegExp(`\\b${word}\\b`, 'gi'), '');
    });

    // Remove extra whitespace and clean up
    foodName = foodName.replace(/\s+/g, ' ').trim();

    // If the result is empty or too short, try a simpler approach
    if (foodName.length < 2) {
      // Just remove numbers and common measurements, keep the rest
      foodName = query.toLowerCase()
        .replace(/\d+/g, '')
        .replace(/\b(g|gram|grams|kg|kilos?|oz|ounce|ounces|lb|pound|pounds)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return foodName;
  }

  // Add new food to database with retry logic
  static async addFood(foodData, retryCount = 0) {
    const maxRetries = 3;

    try {
      if (__DEV__) console.log(`Adding food to local database (attempt ${retryCount + 1}):`, foodData.name);

      // Validate food data
      if (!foodData || !foodData.name) {
        throw new Error('Invalid food data: missing name');
      }

      // Check if food already exists
      const existing = await this.searchFoods(foodData.name, 1);
      if (existing.length > 0 && existing[0].name.toLowerCase() === foodData.name.toLowerCase()) {
        if (__DEV__) console.log('Food already exists in database');

        // If the new food data has a barcode and the existing food doesn't, update it
        if (foodData.barcode && (!existing[0].barcode || existing[0].barcode === '' || existing[0].barcode === null)) {
          if (__DEV__) console.log('🔄 Updating existing food with barcode and macros:', foodData.barcode);
          const updatedFood = await this.updateFoodWithBarcodeAndMacros(existing[0].id, foodData);
          if (updatedFood) {
            if (__DEV__) console.log('✅ Successfully updated existing food with barcode and macros');
            return updatedFood;
          }
        }

        return existing[0];
      }

      // Prepare the data for insertion - filter out non-existent columns
      const allowedColumns = [
        'name', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'cholesterol', 'saturated_fat',
        'serving_weight_grams', 'serving_unit', 'serving_qty', 'brand_name', 'full_nutrients', 'photo_url',
        'search_aliases', 'category', 'source', 'macros_stored_as', 'barcode', 'data_version'
      ];

      // Build clean insert data using only allowed columns
      const insertData = {
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      // Only include allowed columns from foodData
      allowedColumns.forEach(key => {
        if (foodData.hasOwnProperty(key) && foodData[key] !== undefined && foodData[key] !== null) {
          insertData[key] = foodData[key];
        }
      });

      // Explicitly remove deleted columns
      const deletedColumns = ['alt_measures', 'brand_type', 'nix_item_id', 'usage_count', 'original_calories', 'original_protein', 'original_carbs', 'original_fat', 'upc'];
      deletedColumns.forEach(col => {
        delete insertData[col];
      });

      if (__DEV__) {
        console.log('Inserting food data:', {
          name: insertData.name,
          calories: insertData.calories,
          protein: insertData.protein,
          carbs: insertData.carbs,
          fat: insertData.fat
        });
      }

      const { data, error } = await supabase
        .from('food_database')
        .insert([insertData])
        .select()
        .single();

      if (error) {
        if (__DEV__) console.error('Supabase error adding food to database:', error);

        // If it's a network error and we haven't exceeded retries, try again
        if (error.message && error.message.includes('Network request failed') && retryCount < maxRetries) {
          if (__DEV__) console.log(`Network error, retrying in ${(retryCount + 1) * 1000}ms...`);
          await new Promise(resolve => setTimeout(resolve, (retryCount + 1) * 1000));
          return this.addFood(foodData, retryCount + 1);
        }

        throw error;
      }

      if (__DEV__) console.log('Successfully added food to database:', data.name);
      return data;

    } catch (error) {
      if (__DEV__) console.error('Food database add exception:', error);

      // If it's a network error and we haven't exceeded retries, try again
      if (error.message && error.message.includes('Network request failed') && retryCount < maxRetries) {
        if (__DEV__) console.log(`Network error, retrying in ${(retryCount + 1) * 1000}ms...`);
        await new Promise(resolve => setTimeout(resolve, (retryCount + 1) * 1000));
        return this.addFood(foodData, retryCount + 1);
      }

      throw error;
    }
  }

  // Convert external food data format (Nutritionix-compatible format) to food database format
  static convertNutritionixToFoodData(nutritionixFood, source = 'external') {
    // Log the raw food data for debugging
    if (__DEV__) console.log('🔍 Raw food data for conversion:', {
      food_name: nutritionixFood.food_name,
      nf_calories: nutritionixFood.nf_calories,
      nf_protein: nutritionixFood.nf_protein,
      nf_total_carbohydrate: nutritionixFood.nf_total_carbohydrate,
      nf_total_fat: nutritionixFood.nf_total_fat,
      serving_weight_grams: nutritionixFood.serving_weight_grams
    });

    const convertedData = {
      name: nutritionixFood.food_name,
      calories: nutritionixFood.nf_calories || 0,
      protein: nutritionixFood.nf_protein || 0,
      carbs: nutritionixFood.nf_total_carbohydrate || 0,
      fat: nutritionixFood.nf_total_fat || 0,
      fiber: nutritionixFood.nf_dietary_fiber || 0,
      sugar: nutritionixFood.nf_sugars || 0,
      sodium: nutritionixFood.nf_sodium || 0,
      cholesterol: nutritionixFood.nf_cholesterol || 0,
      saturated_fat: nutritionixFood.nf_saturated_fat || 0,
      serving_weight_grams: nutritionixFood.serving_weight_grams || 0,
      serving_unit: nutritionixFood.serving_unit || 'grams',
      serving_qty: 1, // Always 1 for a food item definition (represents "1 serving")
      brand_name: nutritionixFood.brand_name || null,
      full_nutrients: nutritionixFood.full_nutrients || null,
      photo_url: nutritionixFood.photo?.thumb || null,
      search_aliases: this.generateSearchAliases(nutritionixFood.food_name),
      category: this.categorizeFood(nutritionixFood.food_name),
      source: source
    };

    // Log the final converted data
    if (__DEV__) console.log('✅ Converted food data:', {
      name: convertedData.name,
      calories: convertedData.calories,
      protein: convertedData.protein,
      carbs: convertedData.carbs,
      fat: convertedData.fat,
      serving_weight_grams: convertedData.serving_weight_grams
    });

    // Validate that we have reasonable macro data
    const hasReasonableMacros = convertedData.calories > 0 &&
      (convertedData.protein > 0 || convertedData.carbs > 0 || convertedData.fat > 0);

    if (!hasReasonableMacros) {
      if (__DEV__) console.log('⚠️ Warning: Food has missing macro data - calories:', convertedData.calories,
        'protein:', convertedData.protein, 'carbs:', convertedData.carbs, 'fat:', convertedData.fat);
    }

    return convertedData;
  }

  // Generate search aliases for better matching
  static generateSearchAliases(foodName) {
    const name = foodName.toLowerCase();
    const aliases = [name];

    // Common variations
    if (name.includes('chicken breast')) {
      aliases.push('chicken', 'breast', 'grilled chicken', 'baked chicken');
    }
    if (name.includes('banana')) {
      aliases.push('bananas', 'banana');
    }
    if (name.includes('apple')) {
      aliases.push('apples', 'apple');
    }
    if (name.includes('rice')) {
      aliases.push('white rice', 'brown rice', 'cooked rice');
    }
    if (name.includes('salmon')) {
      aliases.push('fish', 'salmon fillet', 'grilled salmon');
    }

    // Remove duplicates
    return [...new Set(aliases)];
  }

  // Categorize food based on name
  static categorizeFood(foodName) {
    const name = foodName.toLowerCase();

    if (name.includes('chicken') || name.includes('beef') || name.includes('pork') ||
      name.includes('fish') || name.includes('salmon') || name.includes('tuna') ||
      name.includes('turkey') || name.includes('lamb') || name.includes('egg')) {
      return 'protein';
    }

    if (name.includes('apple') || name.includes('banana') || name.includes('orange') ||
      name.includes('berry') || name.includes('grape') || name.includes('peach') ||
      name.includes('mango') || name.includes('pineapple')) {
      return 'fruit';
    }

    if (name.includes('broccoli') || name.includes('spinach') || name.includes('carrot') ||
      name.includes('lettuce') || name.includes('tomato') || name.includes('onion') ||
      name.includes('pepper') || name.includes('cucumber')) {
      return 'vegetable';
    }

    if (name.includes('rice') || name.includes('pasta') || name.includes('bread') ||
      name.includes('oat') || name.includes('quinoa') || name.includes('potato')) {
      return 'grain';
    }

    if (name.includes('milk') || name.includes('cheese') || name.includes('yogurt') ||
      name.includes('cream') || name.includes('butter')) {
      return 'dairy';
    }

    if (name.includes('oil') || name.includes('butter') || name.includes('avocado') ||
      name.includes('nut') || name.includes('seed')) {
      return 'fat';
    }

    return 'other';
  }



  // Update existing food with barcode and macros (for barcode entries)
  static async updateFoodWithBarcodeAndMacros(foodId, foodData) {
    try {
      if (__DEV__) console.log('🔄 Updating food ID:', foodId, 'with barcode and macros:', {
        barcode: foodData.barcode,
        calories: foodData.calories,
        protein: foodData.protein,
        carbs: foodData.carbs,
        fat: foodData.fat,
        serving_weight_grams: foodData.serving_weight_grams
      });

      const updateData = {
        barcode: foodData.barcode,
        // Update macros to per-100g values (barcode entries are standardized)
        calories: foodData.calories || 0,
        protein: foodData.protein || 0,
        carbs: foodData.carbs || 0,
        fat: foodData.fat || 0,
        fiber: foodData.fiber || 0,
        sugar: foodData.sugar || 0,
        sodium: foodData.sodium || 0,
        cholesterol: foodData.cholesterol || 0,
        saturated_fat: foodData.saturated_fat || 0,
        // Update serving weight to user's input value
        serving_weight_grams: foodData.serving_weight_grams || 100,
        serving_unit: foodData.serving_unit || 'g',
        serving_qty: foodData.serving_qty || 1,
        // Update source to indicate it's now barcode-sourced
        source: foodData.source || 'manual_barcode_entry',
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('food_database')
        .update(updateData)
        .eq('id', foodId)
        .select()
        .single();

      if (error) {
        if (__DEV__) console.error('❌ Error updating food with barcode and macros:', error);
        return null;
      } else {
        if (__DEV__) console.log('✅ Successfully updated food with barcode and macros:', {
          id: data.id,
          name: data.name,
          newBarcode: data.barcode,
          newCalories: data.calories,
          newServingWeight: data.serving_weight_grams,
          newSource: data.source
        });
      }

      return data;
    } catch (error) {
      if (__DEV__) console.error('❌ Exception updating food with barcode and macros:', error);
      return null;
    }
  }

  // Get popular foods by category
  static async getPopularFoods(category = null, limit = 20) {
    try {
      let query = supabase
        .from('food_database')
        .select('*')
        .eq('is_archived', false) // Exclude archived foods
        .limit(limit);

      if (category) {
        query = query.eq('category', category);
      }

      const { data, error } = await query;

      if (error) {
        console.error('Error getting popular foods:', error);
        return [];
      }

      // Format the data consistently with barcode search
      return data ? data.map(food => BarcodeFoodServiceSimple.formatFoodDataWithSmartServing(food, '')) : [];

    } catch (error) {
      console.error('Popular foods exception:', error);
      return [];
    }
  }

  // Get food by ID
  static async getFoodById(foodId) {
    try {
      const { data, error } = await supabase
        .from('food_database')
        .select('*')
        .eq('id', foodId)
        .eq('is_archived', false) // Exclude archived foods
        .single();

      if (error) {
        console.error('Error getting food by ID:', error);
        return null;
      }

      // Format the data consistently with barcode search
      return BarcodeFoodServiceSimple.formatFoodDataWithSmartServing(data, '');

    } catch (error) {
      console.error('Get food by ID exception:', error);
      return null;
    }
  }

  // Get database statistics
  static async getDatabaseStats() {
    try {
      const { data, error } = await supabase
        .from('food_database')
        .select('category')
        .eq('is_archived', false); // Exclude archived foods

      if (error) {
        console.error('Error getting database stats:', error);
        return null;
      }

      const stats = {
        total_foods: data.length,
        categories: {},
        total_usage: 0
      };

      data.forEach(food => {
        stats.categories[food.category] = (stats.categories[food.category] || 0) + 1;
      });

      return stats;

    } catch (error) {
      console.error('Database stats exception:', error);
      return null;
    }
  }

  // Test database connection
  static async testConnection() {
    try {
      console.log('Testing Supabase connection...');

      const { data, error } = await supabase
        .from('food_database')
        .select('count')
        .limit(1);

      if (error) {
        console.error('Database connection test failed:', error);
        return { success: false, error: error.message };
      }

      console.log('Database connection test successful');
      return { success: true };

    } catch (error) {
      console.error('Database connection test exception:', error);
      return { success: false, error: error.message };
    }
  }
} 