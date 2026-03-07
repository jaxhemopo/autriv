/**
 * Helper functions for meal analysis and ingredient processing
 */

/**
 * Normalizes ingredients from JSONB snapshot format to component state format
 * @param {Array} snapshotIngredients - Array of IngredientSnapshot objects from meal_history.ingredients JSONB
 * @returns {Array} Array of ingredient objects in component state format
 */
export const normalizeIngredientsFromSnapshot = (snapshotIngredients) => {
  if (!snapshotIngredients || !Array.isArray(snapshotIngredients)) {
    return [];
  }

  return snapshotIngredients.map((snapshot, index) => {
    // Calculate per-100g values for scaling
    const portionRatio = snapshot.portion_amount / 100;
    const caloriesPer100g = snapshot.portion_amount > 0
      ? snapshot.calories / portionRatio
      : snapshot.calories;
    const proteinPer100g = snapshot.portion_amount > 0
      ? snapshot.protein / portionRatio
      : snapshot.protein;
    const carbsPer100g = snapshot.portion_amount > 0
      ? snapshot.carbs / portionRatio
      : snapshot.carbs;
    const fatPer100g = snapshot.portion_amount > 0
      ? snapshot.fat / portionRatio
      : snapshot.fat;

    return {
      id: `ingredient-${index}-${Date.now()}`,
      name: snapshot.name || 'Unknown',
      ingredient_name: snapshot.name || 'Unknown',
      food_name: snapshot.name || 'Unknown',
      calories: snapshot.calories || 0,
      protein: snapshot.protein || 0,
      carbs: snapshot.carbs || 0,
      fat: snapshot.fat || 0,
      // Include nutrition object for calculateTotalMacros and rendering
      nutrition: {
        calories: snapshot.calories || 0,
        protein: snapshot.protein || 0,
        carbs: snapshot.carbs || 0,
        fat: snapshot.fat || 0
      },
      // Include calculated values (for compatibility with existing code)
      calculated_calories: snapshot.calories || 0,
      calculated_protein: snapshot.protein || 0,
      calculated_carbs: snapshot.carbs || 0,
      calculated_fat: snapshot.fat || 0,
      portionGrams: snapshot.portion_amount || 100,
      portion_grams: snapshot.portion_amount || 100,
      serving_unit: snapshot.portion_unit || 'g',
      portion_unit: snapshot.portion_unit || 'g',
      // Include per-100g values for proper scaling
      caloriesPer100g: caloriesPer100g,
      proteinPer100g: proteinPer100g,
      carbsPer100g: carbsPer100g,
      fatPer100g: fatPer100g,
      food_id: snapshot.original_food_id || snapshot.food_id || null, // Handle both naming conventions
      original_food_id: snapshot.original_food_id || snapshot.food_id || null,
      barcode: snapshot.barcode || null,
      brand_name: snapshot.brand || snapshot.brand_name || null,
      // Preserve serving logic metadata
      serving_type: snapshot.serving_type || null,
      macros_stored_as: snapshot.macros_stored_as || 'per_100g',
      serving_weight_grams: snapshot.serving_weight_grams || null,
      serving_qty: snapshot.serving_qty || 1,
      serving_detection: snapshot.serving_detection || null,
      serving_detection_reason: snapshot.serving_detection_reason || null,
      // Preserve flag status
      flagged: snapshot.flagged || false,
      // Add confidence for rendering
      confidence: 1.0
    };
  });
};

/**
 * Converts serving size string to grams
 * Handles various formats: "200g", "1 cup", "2 tbsp", etc.
 * @param {string} servingSize - The serving size string to convert
 * @returns {number} The equivalent weight in grams
 */
export const convertServingSizeToGrams = (servingSize) => {
  if (!servingSize || typeof servingSize !== 'string') {
    return 100; // Default to 100g
  }

  const input = servingSize.trim().toLowerCase();

  // Try to match patterns like "200g", "1.5 cups", "2 tbsp", etc.
  const matchWithUnit = input.match(/^([\d.]+)\s*([a-z\s]+)$/);
  if (matchWithUnit) {
    const value = parseFloat(matchWithUnit[1]);
    const unit = matchWithUnit[2].trim();

    const conversions = {
      'g': 1, 'gram': 1, 'grams': 1,
      'kg': 1000, 'kilo': 1000, 'kilos': 1000,
      'lb': 453.592, 'lbs': 453.592, 'pound': 453.592, 'pounds': 453.592,
      'oz': 28.3495, 'ounce': 28.3495, 'ounces': 28.3495,
      'cup': 240, 'cups': 240,
      'tbsp': 15, 'tablespoon': 15, 'tablespoons': 15,
      'tsp': 5, 'teaspoon': 5, 'teaspoons': 5,
      'ml': 1, 'milliliter': 1, 'milliliters': 1,
      'l': 1000, 'liter': 1000, 'liters': 1000,
      'fl oz': 29.5735, 'fluid ounce': 29.5735, 'fluid ounces': 29.5735,
      // Common food items - return 1 to trigger "Unit Serving" logic
      'piece': 1, 'pieces': 1, 'slice': 1, 'slices': 1,
      'serving': 1, 'servings': 1, 'unit': 1, 'units': 1,
      'bar': 1, 'bars': 1, 'cookie': 1, 'cookies': 1,
      'burger': 1, 'burgers': 1, 'egg': 1, 'eggs': 1,
      'muffin': 1, 'muffins': 1,
      'medium': 1, 'large': 1, 'small': 1,
      'banana': 1, 'apple': 1, 'orange': 1,
    };

    const conversionFactor = conversions[unit];
    if (conversionFactor) {
      return Math.round(value * conversionFactor);
    }
  }

  // If no unit found, assume it's grams if it's a reasonable number
  const justNumber = parseFloat(input);
  if (!isNaN(justNumber) && justNumber > 0 && justNumber <= 1000) {
    console.log(`🔍 Assuming ${justNumber} is grams (no unit specified)`);
    return Math.round(justNumber);
  }

  // Fallback to 100g if we can't parse it
  console.log(`🔍 Could not parse serving size "${servingSize}", defaulting to 100g`);
  return 100;
};

