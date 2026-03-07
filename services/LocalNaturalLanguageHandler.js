import { FoodDatabaseService } from './FoodDatabaseService';

export class LocalNaturalLanguageHandler {
  
  // Parse natural language food queries
  static parseFoodQuery(query) {
    if (!query) return null;
    
    const cleanQuery = query.toLowerCase().trim();
    
    // Common patterns for food queries
    const patterns = [
      // "1 cup rice", "2 tablespoons olive oil"
      /^(\d+(?:\.\d+)?)\s+(cup|cups|tablespoon|tablespoons|teaspoon|teaspoons|tbsp|tsp|oz|ounce|ounces|g|gram|grams|kg|kilo|kilos|lb|pound|pounds|slice|slices|piece|pieces|medium|large|small)\s+(.+)$/i,
      
      // "rice 100g", "banana 118g"
      /^(.+?)\s+(\d+(?:\.\d+)?)\s*(g|gram|grams|kg|kilos?|oz|ounce|ounces|lb|pound|pounds)$/i,
      
      // "100g rice", "118g banana"
      /^(\d+(?:\.\d+)?)\s*(g|gram|grams|kg|kilos?|oz|ounce|ounces|lb|pound|pounds)\s+(.+)$/i,
      
      // Just food name
      /^(.+)$/i
    ];
    
    for (const pattern of patterns) {
      const match = cleanQuery.match(pattern);
      if (match) {
        if (match.length === 4) {
          // Pattern 1: "1 cup rice" or "rice 100g" or "100g rice"
          const quantity = parseFloat(match[1]);
          const unit = match[2];
          const foodName = match[3].trim();
          
          // Convert to grams
          const grams = this.convertToGrams(quantity, unit);
          
          return {
            foodName: this.cleanFoodName(foodName),
            grams: grams,
            originalQuery: query,
            parsed: true
          };
        } else if (match.length === 2) {
          // Pattern 4: Just food name
          return {
            foodName: this.cleanFoodName(match[1]),
            grams: null,
            originalQuery: query,
            parsed: true
          };
        }
      }
    }
    
    // Fallback: treat as just food name
    return {
      foodName: this.cleanFoodName(cleanQuery),
      grams: null,
      originalQuery: query,
      parsed: false
    };
  }
  
  // Convert various units to grams
  static convertToGrams(quantity, unit) {
    const unitMap = {
      // Volume
      'cup': 240,
      'cups': 240,
      'tablespoon': 15,
      'tablespoons': 15,
      'tbsp': 15,
      'teaspoon': 5,
      'teaspoons': 5,
      'tsp': 5,
      
      // Weight
      'g': 1,
      'gram': 1,
      'grams': 1,
      'kg': 1000,
      'kilo': 1000,
      'kilos': 1000,
      'oz': 28.35,
      'ounce': 28.35,
      'ounces': 28.35,
      'lb': 453.59,
      'pound': 453.59,
      'pounds': 453.59,
      
      // Common food items (approximate)
      'slice': 30, // bread slice
      'slices': 30,
      'piece': 50, // generic piece
      'pieces': 50,
      'medium': 150, // medium fruit
      'large': 200, // large fruit
      'small': 100 // small fruit
    };
    
    const conversionFactor = unitMap[unit.toLowerCase()] || 1;
    return quantity * conversionFactor;
  }
  
  // Clean food name for better matching
  static cleanFoodName(foodName) {
    return foodName
      .toLowerCase()
      .replace(/\s+/g, ' ') // normalize spaces
      .trim();
  }
  
  // Search local database with natural language parsing
  static async searchLocalDatabase(query) {
    console.log(`🔍 Local natural language search for: "${query}"`);
    
    // Parse the query
    const parsed = this.parseFoodQuery(query);
    console.log('Parsed query:', parsed);
    
    if (!parsed) {
      console.log('❌ Could not parse query');
      return null;
    }
    
    // Search for the food name in local database
    const searchResults = await FoodDatabaseService.searchFoods(parsed.foodName, 5);
    console.log(`Found ${searchResults.length} potential matches in local database`);
    searchResults.forEach((food, index) => {
      console.log(`  ${index + 1}. ${food.name}: ${food.carbs}g carbs, ${food.calories} cal`);
    });
    
    if (searchResults.length === 0) {
      console.log('❌ No matches found in local database');
      return null;
    }
    
    // Find the best match
    const bestMatch = this.findBestMatch(parsed.foodName, searchResults);
    console.log(`✅ Best match: ${bestMatch.name} (score: ${bestMatch.relevanceScore})`);
    
    // Only return results for high-quality matches
    // For compound foods, require much higher quality to avoid wrong nutrition data
    const isCompoundFood = parsed.foodName.split(' ').length > 1;
    const qualityThreshold = isCompoundFood ? 800 : 300;
    
    if (bestMatch.relevanceScore < qualityThreshold) {
      console.log(`❌ Match quality too low (${bestMatch.relevanceScore}) for ${isCompoundFood ? 'compound' : 'simple'} food`);
      return null;
    }
    
    // If we have grams, scale the nutrition data
    if (parsed.grams && bestMatch.serving_weight_grams) {
      const scaleFactor = parsed.grams / bestMatch.serving_weight_grams;
      const scaledResult = {
        ...bestMatch,
        scaled_grams: parsed.grams,
        original_serving_grams: bestMatch.serving_weight_grams,
        scale_factor: scaleFactor,
        calories: bestMatch.calories * scaleFactor,
        protein: bestMatch.protein * scaleFactor,
        carbs: bestMatch.carbs * scaleFactor,
        fat: bestMatch.fat * scaleFactor,
        fiber: bestMatch.fiber * scaleFactor,
        sugar: bestMatch.sugar * scaleFactor,
        sodium: bestMatch.sodium * scaleFactor,
        cholesterol: bestMatch.cholesterol * scaleFactor,
        saturated_fat: bestMatch.saturated_fat * scaleFactor
      };
      
      console.log(`📊 Scaled nutrition data for ${parsed.grams}g:`, {
        name: bestMatch.name,
        calories: scaledResult.calories,
        protein: scaledResult.protein,
        carbs: scaledResult.carbs,
        fat: scaledResult.fat,
        original_carbs: bestMatch.carbs,
        scale_factor: scaleFactor
      });
      
      return scaledResult;
    }
    
    // Return original match if no grams specified
    return bestMatch;
  }
  
  // Find the best match from search results
  static findBestMatch(targetName, searchResults) {
    const target = targetName.toLowerCase();
    
    // Sort by relevance score
    const scoredResults = searchResults.map(food => {
      const foodName = food.name.toLowerCase();
      let score = 0;
      
      // Exact match gets highest score
      if (foodName === target) {
        score += 1000;
      }
      // Target is contained within food name (e.g., "steak" in "lean grilled steak")
      else if (foodName.includes(target)) {
        score += 300;
        // Bonus for longer, more specific names
        score += foodName.length * 5;
        
        // Extra bonus for containing multiple words from the target
        const targetWords = target.split(' ').filter(word => word.length > 2);
        const foodWords = foodName.split(' ').filter(word => word.length > 2);
        const matchingWords = targetWords.filter(word => 
          foodWords.some(foodWord => foodWord.includes(word) || word.includes(foodWord))
        );
        score += matchingWords.length * 100;
      }
      // Check if food name contains target words (e.g., "Trimmed Sirloin Steak" contains "sirloin" and "steak")
      else if (target.split(' ').filter(word => word.length > 2).some(word => foodName.includes(word))) {
        const targetWords = target.split(' ').filter(word => word.length > 2);
        const foodNameLower = foodName.toLowerCase();
        const matchingWords = targetWords.filter(word => foodNameLower.includes(word));
        
        if (matchingWords.length > 0) {
          score += 200 + (matchingWords.length * 50);
          // Bonus for longer, more specific names
          score += foodName.length * 3;
          
          // Extra bonus for foods that contain ALL target words (e.g., "garlic rice" should match "garlic rice")
          const targetWordSet = new Set(targetWords);
          const foodWordSet = new Set(foodNameLower.split(' ').filter(word => word.length > 2));
          const allTargetWordsFound = targetWords.every(word => foodNameLower.includes(word));
          
          if (allTargetWordsFound) {
            score += 800; // Big bonus for containing all target words
            console.log(`Food "${foodName}" contains ALL target words: [${targetWords.join(', ')}] - BONUS!`);
          } else {
            // Lower score for partial matches
            score += 50;
            console.log(`Food "${foodName}" matches ${matchingWords.length} words: [${matchingWords.join(', ')}] - LOW SCORE`);
          }
        }
      }
      // Food name is contained within target (e.g., "lean grilled steak" contains "steak")
      else if (target.includes(foodName)) {
        score += 200;
      }
      // Starts with target
      else if (foodName.startsWith(target)) {
        score += 150;
      }
      // Contains target
      else if (foodName.includes(target)) {
        score += 100;
      }
      
      // Boost by usage count (more popular foods)
      score += food.usage_count || 0;
      
      return { ...food, relevanceScore: score };
    });
    
    // Sort by score (highest first)
    scoredResults.sort((a, b) => b.relevanceScore - a.relevanceScore);
    
    console.log('Search results ranked by relevance:');
    scoredResults.forEach((food, index) => {
      console.log(`  ${index + 1}. ${food.name} (score: ${food.relevanceScore})`);
    });
    
    return scoredResults[0];
  }
  
  // Process a natural language query and return nutrition data
  static async processQuery(query) {
    try {
      // Try local database first
      const localResult = await this.searchLocalDatabase(query);
      
      if (localResult) {
        return {
          success: true,
          source: 'local_database',
          data: localResult,
          apiCallsSaved: 1
        };
      }
      
      // If not found locally, return null to indicate not found
      return {
        success: false,
        source: 'not_found_local',
        message: 'Food not found in local database'
      };
      
    } catch (error) {
      console.error('Local natural language processing error:', error);
      return {
        success: false,
        source: 'error',
        error: error.message
      };
    }
  }
} 