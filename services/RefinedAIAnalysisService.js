import { supabase } from '../supabaseClient';

// Save confirmed meal to meal_history table using snapshot model
/**
 * Builds IngredientSnapshot array from ingredients
 * @param {Array} ingredients - Array of ingredient objects
 * @returns {Array} Array of IngredientSnapshot objects
 */
const buildIngredientSnapshots = (ingredients) => {
  return ingredients.map(ingredient => {
    // Handle both data structures: direct properties and nested nutrition object
    const nutrition = ingredient.nutrition || ingredient;

    // Extract portion information
    const portionGrams = ingredient.portionGrams || ingredient.portion_grams || 100;
    const servingUnit = ingredient.serving_unit || ingredient.portion_unit || 'g';

    // Build snapshot
    const snapshot = {
      name: ingredient.name || ingredient.food_name || ingredient.ingredient_name || 'Unknown',
      calories: nutrition.calories || 0,
      protein: nutrition.protein || 0,
      carbs: nutrition.carbs || 0,
      fat: nutrition.fat || 0,
      portion_amount: portionGrams,
      portion_unit: servingUnit,
      original_food_id: ingredient.food_id || ingredient.original_food_id || null,
      barcode: ingredient.barcode || null
    };

    // Add brand if available
    if (ingredient.brand_name || ingredient.brand) {
      snapshot.brand = ingredient.brand_name || ingredient.brand;
    }

    return snapshot;
  });
};

/**
 * Saves a confirmed meal to meal_history table using snapshot model
 * @param {string} userId - User ID
 * @param {string} mealName - Name of the meal
 * @param {Array} ingredients - Array of ingredient objects
 * @param {string} mealDate - Date of the meal (YYYY-MM-DD format)
 * @param {string} mealTime - Time of the meal (HH:MM:SS format, optional)
 * @param {string|null} mealLogId - Deprecated: meal log ID (no longer used, kept for backward compatibility)
 * @param {number|null} editingMealId - Optional: If provided, update existing meal instead of creating new one
 * @param {string|null} originalDate - Optional: Original created_at timestamp to preserve when updating
 * @returns {Promise<{success: boolean, confirmedMeal?: Object, error?: string}>}
 */
export const saveConfirmedMeal = async (userId, mealName, ingredients, mealDate, mealTime, mealLogId = null, editingMealId = null, originalDate = null) => {
  try {
    console.log('💾 Saving confirmed meal to meal_history (snapshot model)...');
    console.log('User ID:', userId);
    console.log('Meal name:', mealName);
    console.log('Meal date:', mealDate);
    console.log('Ingredients count:', ingredients.length);

    // Verify user authentication and refresh session if needed
    let { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      console.log('Auth error or no user, trying to refresh session...');
      // Try to refresh the session
      const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError || !refreshData.user) {
        console.error('Failed to refresh session:', refreshError);
        throw new Error('User not authenticated - please log in again');
      }
      user = refreshData.user;
    }

    console.log('Authenticated user:', user.id);

    // Ensure the userId matches the authenticated user
    if (user.id !== userId) {
      console.error('User ID mismatch:', { provided: userId, authenticated: user.id });
      throw new Error('User ID mismatch - please try again');
    }

    // Build ingredient snapshots
    const ingredientSnapshots = buildIngredientSnapshots(ingredients);
    console.log('📸 Built ingredient snapshots:', ingredientSnapshots.length);

    // Calculate total macros from ingredients
    const totalMacros = ingredients.reduce((totals, ingredient) => {
      const nutrition = ingredient.nutrition || ingredient;

      return {
        protein: totals.protein + (nutrition.protein || 0),
        fat: totals.fat + (nutrition.fat || 0),
        carbs: totals.carbs + (nutrition.carbs || 0),
        calories: totals.calories + (nutrition.calories || 0)
      };
    }, { protein: 0, fat: 0, carbs: 0, calories: 0 });

    // Round to 1 decimal place
    const roundedMacros = {
      protein: Math.round(totalMacros.protein * 10) / 10,
      fat: Math.round(totalMacros.fat * 10) / 10,
      carbs: Math.round(totalMacros.carbs * 10) / 10,
      calories: Math.round(totalMacros.calories * 10) / 10
    };

    console.log('📊 Calculated total macros:', roundedMacros);

    // Prepare meal_history data
    // Note: meal_history uses created_at (timestamp) instead of meal_date
    // If editing, preserve originalDate; otherwise use mealDate or current time
    // Calculate createdAt
    let createdAt;
    if (editingMealId && originalDate) {
      createdAt = originalDate; // Preserve original timestamp when editing
    } else if (mealDate) {
      // If mealDate matches "today" (YYYY-MM-DD), use current timestamp to capture actual time
      const todayStr = new Date().toLocaleDateString('en-CA');
      if (mealDate === todayStr) {
        createdAt = new Date().toISOString();
      } else {
        // For other dates, fallback to date parsing (defaults to UTC midnight / 9:00 AM JST)
        createdAt = new Date(mealDate).toISOString();
      }
    } else {
      createdAt = new Date().toISOString();
    }

    const mealHistoryData = {
      meal_name: mealName,
      total_calories: roundedMacros.calories,
      total_protein: roundedMacros.protein,
      total_carbs: roundedMacros.carbs,
      total_fat: roundedMacros.fat,
      ingredients: ingredientSnapshots, // JSONB array
      // Only set created_at if creating new meal (not updating)
      ...(editingMealId ? {} : { created_at: createdAt })
    };

    // If editing, preserve is_favorite from existing record (don't overwrite)
    if (!editingMealId) {
      mealHistoryData.is_favorite = false;
      mealHistoryData.status = 'complete';
    }

    console.log(editingMealId ? '✏️ Updating meal in meal_history:' : '💾 Inserting into meal_history:', {
      meal_id: editingMealId || 'new',
      meal_name: mealHistoryData.meal_name,
      ingredients_count: mealHistoryData.ingredients.length,
      total_calories: mealHistoryData.total_calories,
      created_at: createdAt
    });

    // Save to meal_history table with retry mechanism
    let confirmedMeal;
    let error;
    let retryCount = 0;
    const maxRetries = 3;

    while (retryCount < maxRetries) {
      try {
        let result;

        if (editingMealId) {
          // UPDATE existing meal
          result = await supabase
            .from('meal_history')
            .update(mealHistoryData)
            .eq('id', editingMealId)
            .eq('user_id', userId)
            .select()
            .single();
        } else {
          // INSERT new meal
          result = await supabase
            .from('meal_history')
            .insert({ ...mealHistoryData, user_id: userId, created_at: createdAt })
            .select()
            .single();
        }

        confirmedMeal = result.data;
        error = result.error;

        if (!error) {
          break; // Success, exit retry loop
        }

        console.log(`${editingMealId ? 'Update' : 'Insert'} attempt ${retryCount + 1} failed:`, error);
        retryCount++;

        if (retryCount < maxRetries) {
          console.log(`Retrying in 1 second...`);
          await new Promise(resolve => setTimeout(resolve, 1000));
        }

      } catch (retryError) {
        console.log(`${editingMealId ? 'Update' : 'Insert'} attempt ${retryCount + 1} threw error:`, retryError);
        retryCount++;

        if (retryCount < maxRetries) {
          console.log(`Retrying in 1 second...`);
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    }

    if (error) {
      console.error('❌ Error saving meal to meal_history after retries:', error);
      console.error('Error details:', JSON.stringify(error, null, 2));
      throw error;
    }

    console.log('✅ Meal saved to meal_history:', confirmedMeal.id);
    return { success: true, confirmedMeal };

  } catch (error) {
    console.error('❌ Error in saveConfirmedMeal:', error);
    return { success: false, error: error.message };
  }
};
