/**
 * Type definitions for Meal History Snapshot Model
 * 
 * This file contains JSDoc type definitions for the new meal_history table
 * and IngredientSnapshot structure used in the JSONB ingredients column.
 */

/**
 * @typedef {Object} IngredientSnapshot
 * @property {string} name - Name of the ingredient/food item
 * @property {string} [brand] - Brand name (optional)
 * @property {number} calories - Calories for this portion
 * @property {number} protein - Protein in grams for this portion
 * @property {number} carbs - Carbs in grams for this portion
 * @property {number} fat - Fat in grams for this portion
 * @property {number} portion_amount - Amount of the portion (e.g., 100, 70, 1)
 * @property {string} portion_unit - Unit of measurement ('g', 'ml', 'serving')
 * @property {number|null} [original_food_id] - Optional reference to food_database.id (null for manual entries)
 * @property {string} [barcode] - Optional barcode if the food was scanned
 */

/**
 * @typedef {Object} MealHistory
 * @property {number} id - Primary key
 * @property {string} user_id - Foreign key to user
 * @property {string} meal_name - Name of the meal
 * @property {string} created_at - Timestamp when meal was created (used instead of meal_date)
 * @property {number} total_calories - Total calories for the meal
 * @property {number} total_protein - Total protein in grams
 * @property {number} total_carbs - Total carbs in grams
 * @property {number} total_fat - Total fat in grams
 * @property {IngredientSnapshot[]} ingredients - JSONB array of ingredient snapshots
 * @property {boolean} is_favorite - Whether the meal is favorited
 * @property {string} [status] - Optional status (e.g., 'processing', 'complete')
 */

/**
 * Expected meal_history table schema:
 * - id: SERIAL PRIMARY KEY
 * - user_id: UUID (FK to auth.users)
 * - meal_name: TEXT
 * - created_at: TIMESTAMP DEFAULT now() (used for date/time, no separate meal_date column)
 * - total_calories: NUMERIC
 * - total_protein: NUMERIC
 * - total_carbs: NUMERIC
 * - total_fat: NUMERIC
 * - ingredients: JSONB (array of IngredientSnapshot)
 * - is_favorite: BOOLEAN DEFAULT false
 * - status: TEXT (optional, for processing state)
 * 
 * Note: The frontend extracts date strings from created_at for UI display (meal_date property in mapped objects).
 */

module.exports = {
  // Types are exported for JSDoc reference only
  // No runtime exports needed for JavaScript
};

