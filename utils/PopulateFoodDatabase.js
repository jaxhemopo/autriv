import { FoodDatabaseService } from '../services/FoodDatabaseService';

// Initial food data to populate the database
const INITIAL_FOODS = [
  {
    name: 'Chicken Breast',
    calories: 165,
    protein: 31,
    carbs: 0,
    fat: 3.6,
    fiber: 0,
    sugar: 0,
    sodium: 74,
    cholesterol: 85,
    saturated_fat: 1.1,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['chicken', 'breast', 'chicken breast', 'grilled chicken', 'baked chicken'],
    category: 'protein',
    source: 'manual'
  },
  {
    name: 'Banana',
    calories: 89,
    protein: 1.1,
    carbs: 23,
    fat: 0.3,
    fiber: 2.6,
    sugar: 12,
    sodium: 1,
    cholesterol: 0,
    saturated_fat: 0.1,
    serving_weight_grams: 118,
    serving_unit: 'medium',
    serving_qty: 1,
    search_aliases: ['banana', 'bananas'],
    category: 'fruit',
    source: 'manual'
  },
  {
    name: 'Brown Rice',
    calories: 111,
    protein: 2.6,
    carbs: 23,
    fat: 0.9,
    fiber: 1.8,
    sugar: 0.4,
    sodium: 5,
    cholesterol: 0,
    saturated_fat: 0.2,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['rice', 'brown rice', 'cooked rice'],
    category: 'grain',
    source: 'manual'
  },
  {
    name: 'Salmon',
    calories: 208,
    protein: 25,
    carbs: 0,
    fat: 12,
    fiber: 0,
    sugar: 0,
    sodium: 59,
    cholesterol: 63,
    saturated_fat: 2.3,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['salmon', 'fish', 'salmon fillet', 'grilled salmon'],
    category: 'protein',
    source: 'manual'
  },
  {
    name: 'Broccoli',
    calories: 34,
    protein: 2.8,
    carbs: 7,
    fat: 0.4,
    fiber: 2.6,
    sugar: 1.5,
    sodium: 33,
    cholesterol: 0,
    saturated_fat: 0.1,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['broccoli'],
    category: 'vegetable',
    source: 'manual'
  },
  {
    name: 'Greek Yogurt',
    calories: 59,
    protein: 10,
    carbs: 3.6,
    fat: 0.4,
    fiber: 0,
    sugar: 3.2,
    sodium: 36,
    cholesterol: 5,
    saturated_fat: 0.3,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['yogurt', 'greek yogurt', 'plain yogurt'],
    category: 'dairy',
    source: 'manual'
  },
  {
    name: 'Sweet Potato',
    calories: 86,
    protein: 1.6,
    carbs: 20,
    fat: 0.1,
    fiber: 3,
    sugar: 4.2,
    sodium: 55,
    cholesterol: 0,
    saturated_fat: 0,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['sweet potato', 'sweet potatoes', 'yam'],
    category: 'vegetable',
    source: 'manual'
  },
  {
    name: 'Almonds',
    calories: 579,
    protein: 21,
    carbs: 22,
    fat: 50,
    fiber: 12.5,
    sugar: 4.8,
    sodium: 1,
    cholesterol: 0,
    saturated_fat: 3.7,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['almonds', 'almond', 'nuts'],
    category: 'fat',
    source: 'manual'
  },
  {
    name: 'Eggs',
    calories: 155,
    protein: 13,
    carbs: 1.1,
    fat: 11,
    fiber: 0,
    sugar: 1.1,
    sodium: 124,
    cholesterol: 373,
    saturated_fat: 3.3,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['egg', 'eggs'],
    category: 'protein',
    source: 'manual'
  },
  {
    name: 'Spinach',
    calories: 23,
    protein: 2.9,
    carbs: 3.6,
    fat: 0.4,
    fiber: 2.2,
    sugar: 0.4,
    sodium: 79,
    cholesterol: 0,
    saturated_fat: 0.1,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['spinach'],
    category: 'vegetable',
    source: 'manual'
  },
  {
    name: 'Oatmeal',
    calories: 68,
    protein: 2.4,
    carbs: 12,
    fat: 1.4,
    fiber: 1.7,
    sugar: 0.3,
    sodium: 49,
    cholesterol: 0,
    saturated_fat: 0.2,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['oatmeal', 'oats', 'rolled oats'],
    category: 'grain',
    source: 'manual'
  },
  {
    name: 'Avocado',
    calories: 160,
    protein: 2,
    carbs: 9,
    fat: 15,
    fiber: 7,
    sugar: 0.7,
    sodium: 7,
    cholesterol: 0,
    saturated_fat: 2.1,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['avocado', 'avocados'],
    category: 'fat',
    source: 'manual'
  },
  {
    name: 'Quinoa',
    calories: 120,
    protein: 4.4,
    carbs: 22,
    fat: 1.9,
    fiber: 2.8,
    sugar: 0.9,
    sodium: 7,
    cholesterol: 0,
    saturated_fat: 0.2,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['quinoa'],
    category: 'grain',
    source: 'manual'
  },
  {
    name: 'Blueberries',
    calories: 57,
    protein: 0.7,
    carbs: 14,
    fat: 0.3,
    fiber: 2.4,
    sugar: 10,
    sodium: 1,
    cholesterol: 0,
    saturated_fat: 0,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['blueberries', 'blueberry'],
    category: 'fruit',
    source: 'manual'
  },
  {
    name: 'Tuna',
    calories: 144,
    protein: 30,
    carbs: 0,
    fat: 1,
    fiber: 0,
    sugar: 0,
    sodium: 39,
    cholesterol: 47,
    saturated_fat: 0.3,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['tuna', 'fish'],
    category: 'protein',
    source: 'manual'
  },
  {
    name: 'Lean Sirloin Steak',
    calories: 250,
    protein: 26,
    carbs: 0,
    fat: 15,
    fiber: 0,
    sugar: 0,
    sodium: 60,
    cholesterol: 80,
    saturated_fat: 6,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['lean sirloin steak', 'sirloin steak', 'lean steak', 'steak'],
    category: 'protein',
    source: 'manual'
  },
  {
    name: 'Garlic Rice',
    calories: 130,
    protein: 2.7,
    carbs: 28,
    fat: 0.3,
    fiber: 0.4,
    sugar: 0.1,
    sodium: 5,
    cholesterol: 0,
    saturated_fat: 0.1,
    serving_weight_grams: 100,
    serving_unit: 'grams',
    serving_qty: 1,
    search_aliases: ['garlic rice', 'rice', 'white rice'],
    category: 'grain',
    source: 'manual'
  }
];

export class PopulateFoodDatabase {
  
  // Populate database with initial foods
  static async populateInitialFoods() {
    try {
      console.log('Starting to populate food database with initial foods...');
      
      let addedCount = 0;
      let skippedCount = 0;
      
      for (const foodData of INITIAL_FOODS) {
        try {
          const addedFood = await FoodDatabaseService.addFood(foodData);
          if (addedFood) {
            addedCount++;
            console.log(`Added: ${addedFood.name}`);
          } else {
            skippedCount++;
            console.log(`Skipped (already exists): ${foodData.name}`);
          }
        } catch (error) {
          console.error(`Error adding ${foodData.name}:`, error.message);
          skippedCount++;
        }
      }
      
      console.log(`\nPopulation complete!`);
      console.log(`Added: ${addedCount} foods`);
      console.log(`Skipped: ${skippedCount} foods`);
      
      // Get database stats
      const stats = await FoodDatabaseService.getDatabaseStats();
      if (stats) {
        console.log(`\nDatabase Statistics:`);
        console.log(`Total foods: ${stats.total_foods}`);
        console.log(`Categories:`, stats.categories);
        console.log(`Total usage: ${stats.total_usage}`);
      }
      
      return { addedCount, skippedCount, stats };
      
    } catch (error) {
      console.error('Error populating food database:', error);
      throw error;
    }
  }
  
  // Add specific food manually
  static async addCustomFood(foodData) {
    try {
      const addedFood = await FoodDatabaseService.addFood(foodData);
      console.log(`Added custom food: ${addedFood.name}`);
      return addedFood;
    } catch (error) {
      console.error('Error adding custom food:', error);
      throw error;
    }
  }
  
  // Get list of all initial foods (for reference)
  static getInitialFoodsList() {
    return INITIAL_FOODS.map(food => ({
      name: food.name,
      category: food.category,
      calories: food.calories,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat
    }));
  }
  
  // Export current database to CSV format
  static async exportToCSV() {
    try {
      const stats = await FoodDatabaseService.getDatabaseStats();
      if (!stats) {
        throw new Error('Could not get database stats');
      }
      
      // Get all foods
      const allFoods = await FoodDatabaseService.getPopularFoods(null, 10000); // Get all foods
      
      // Convert to CSV format
      const csvHeader = 'name,calories,protein,carbs,fat,fiber,sugar,sodium,cholesterol,saturated_fat,serving_weight_grams,serving_unit,serving_qty,category,usage_count\n';
      
      const csvRows = allFoods.map(food => 
        `"${food.name}",${food.calories},${food.protein},${food.carbs},${food.fat},${food.fiber},${food.sugar},${food.sodium},${food.cholesterol},${food.saturated_fat},${food.serving_weight_grams},"${food.serving_unit}",${food.serving_qty},"${food.category}",${food.usage_count}`
      ).join('\n');
      
      const csvContent = csvHeader + csvRows;
      
      console.log(`Exported ${allFoods.length} foods to CSV format`);
      return csvContent;
      
    } catch (error) {
      console.error('Error exporting to CSV:', error);
      throw error;
    }
  }
}

// Usage example:
// import { PopulateFoodDatabase } from './utils/PopulateFoodDatabase';
// 
// // Populate with initial foods
// PopulateFoodDatabase.populateInitialFoods();
// 
// // Add custom food
// PopulateFoodDatabase.addCustomFood({
//   name: 'Custom Food',
//   calories: 100,
//   protein: 10,
//   carbs: 15,
//   fat: 2,
//   // ... other fields
// }); 