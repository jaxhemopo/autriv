/**
 * MacroCalculatorService
 * 
 * Shared service for calculating BMR, TDEE, and macro splits using Mifflin-St Jeor equations.
 * All internal calculations use metric units (kg/cm) regardless of user's unit preference.
 */

export class MacroCalculatorService {
  // Activity multipliers for TDEE calculation
  static ACTIVITY_MULTIPLIERS = {
    none: 1.2,      // Sedentary (None): 0-1 hrs/week
    alittle: 1.375, // Lightly Active (A little): 1-3 hrs/week
    moderate: 1.55, // Moderately Active (Moderate): 4-6 hrs/week
    alot: 1.725,    // Very Active (A lot): 7-9 hrs/week
    aton: 1.9       // Extra Active (A TON): 10+ hrs/week
  };

  // Default macro split percentages
  static DEFAULT_MACRO_SPLIT = {
    protein: 0.30,  // 30%
    carbs: 0.40,    // 40%
    fat: 0.30       // 30%
  };

  // Calorie per gram values
  static CALORIES_PER_GRAM = {
    protein: 4,
    carbs: 4,
    fat: 9
  };

  /**
   * Convert pounds to kilograms
   * @param {number} lbs - Weight in pounds
   * @returns {number} Weight in kilograms
   */
  static lbsToKg(lbs) {
    return lbs / 2.2046;
  }

  /**
   * Convert kilograms to pounds
   * @param {number} kg - Weight in kilograms
   * @returns {number} Weight in pounds
   */
  static kgToLbs(kg) {
    return kg * 2.2046;
  }

  /**
   * Convert feet and inches to centimeters
   * @param {number} ft - Feet
   * @param {number} inches - Inches
   * @returns {number} Height in centimeters
   */
  static ftInToCm(ft, inches) {
    return (ft * 30.48) + (inches * 2.54);
  }

  /**
   * Convert centimeters to feet and inches
   * @param {number} cm - Height in centimeters
   * @returns {{ft: number, inches: number}} Object with feet and inches
   */
  static cmToFtIn(cm) {
    const totalInches = cm / 2.54;
    const ft = Math.floor(totalInches / 12);
    const inches = Math.round(totalInches % 12);
    return { ft, inches };
  }

  /**
   * Calculate BMR (Basal Metabolic Rate) using Mifflin-St Jeor equation
   * All inputs must be in metric units (kg, cm)
   * 
   * @param {number} weightKg - Weight in kilograms
   * @param {number} heightCm - Height in centimeters
   * @param {number} age - Age in years
   * @param {string} gender - 'male' or 'female'
   * @returns {number} BMR in calories per day
   */
  static calculateBMR(weightKg, heightCm, age, gender) {
    // Base calculation (same for both genders)
    const baseBMR = (10 * weightKg) + (6.25 * heightCm) - (5 * age);

    // Gender-specific adjustment
    if (gender === 'male' || gender === 'Male') {
      return baseBMR + 5;
    } else if (gender === 'female' || gender === 'Female') {
      return baseBMR - 161;
    } else {
      // Default to male calculation if gender is unclear
      return baseBMR + 5;
    }
  }

  /**
   * Calculate TDEE (Total Daily Energy Expenditure)
   * 
   * @param {number} bmr - Basal Metabolic Rate in calories
   * @param {string} activityLevel - Activity level key ('none', 'alittle', 'moderate', 'alot', 'aton')
   * @returns {number} TDEE in calories per day
   */
  static calculateTDEE(bmr, activityLevel) {
    const multiplier = this.ACTIVITY_MULTIPLIERS[activityLevel] || 1.2;
    return bmr * multiplier;
  }

  /**
   * Calculate target calories based on goal
   * 
   * @param {number} tdee - Total Daily Energy Expenditure
   * @param {string} goal - 'lose', 'maintain', or 'build'
   * @returns {number} Target calories per day
   */
  static calculateTargetCalories(tdee, goal) {
    switch (goal) {
      case 'lose':
      case 'Lose Weight':
        return tdee - 500; // -500 flat deficit
      case 'build':
      case 'Gain Muscle':
        return tdee + 250; // +250 flat surplus
      case 'maintain':
      case 'Maintain':
      default:
        return tdee; // No change
    }
  }

  /**
   * Get initial calorie modifier based on goal
   * 
   * @param {string} goal - 'lose', 'maintain', or 'build'
   * @returns {number} Calorie modifier (-0.20, 0, or +0.10)
   */
  static getInitialCalorieModifier(goal) {
    switch (goal) {
      case 'lose':
      case 'Lose Weight':
        return -0.20;
      case 'build':
      case 'Gain Muscle':
        return 0.10;
      case 'maintain':
      case 'Maintain':
      default:
        return 0;
    }
  }

  /**
   * Calculate macros in grams from total calories and split percentages
   * 
   * @param {number} totalCalories - Total daily calories
   * @param {Object} macroSplit - Object with protein, carbs, fat percentages (0-1)
   * @returns {{protein: number, carbs: number, fat: number}} Macros in grams
   */
  static calculateMacros(totalCalories, macroSplit = this.DEFAULT_MACRO_SPLIT) {
    const proteinCalories = totalCalories * macroSplit.protein;
    const carbsCalories = totalCalories * macroSplit.carbs;
    const fatCalories = totalCalories * macroSplit.fat;

    return {
      protein: Math.round(proteinCalories / this.CALORIES_PER_GRAM.protein),
      carbs: Math.round(carbsCalories / this.CALORIES_PER_GRAM.carbs),
      fat: Math.round(fatCalories / this.CALORIES_PER_GRAM.fat)
    };
  }

  /**
   * Calculate total calories from macro grams
   * 
   * @param {number} proteinGrams - Protein in grams
   * @param {number} carbsGrams - Carbs in grams
   * @param {number} fatGrams - Fat in grams
   * @returns {number} Total calories
   */
  static calculateCaloriesFromMacros(proteinGrams, carbsGrams, fatGrams) {
    return (proteinGrams * this.CALORIES_PER_GRAM.protein) +
      (carbsGrams * this.CALORIES_PER_GRAM.carbs) +
      (fatGrams * this.CALORIES_PER_GRAM.fat);
  }

  /**
   * Adjust macro percentage and recalculate total calories
   * When a macro is adjusted, the total calories change to match
   * 
   * @param {string} macroType - 'protein', 'carbs', or 'fat'
   * @param {number} adjustment - Positive or negative adjustment (e.g., 0.05 for +5%)
   * @param {Object} currentMacroSplit - Current macro split percentages
   * @param {number} currentTotalCalories - Current total calories
   * @returns {{macroSplit: Object, totalCalories: number}} Updated macro split and total calories
   */
  static adjustMacroPercentage(macroType, adjustment, currentMacroSplit, currentTotalCalories) {
    const newMacroSplit = { ...currentMacroSplit };

    // Adjust the selected macro
    newMacroSplit[macroType] = Math.max(0.10, Math.min(0.60, newMacroSplit[macroType] + adjustment));

    // Normalize remaining macros to sum to 1.0
    const remainingMacros = ['protein', 'carbs', 'fat'].filter(m => m !== macroType);
    const currentRemainingSum = remainingMacros.reduce((sum, m) => sum + newMacroSplit[m], 0);
    const targetRemainingSum = 1.0 - newMacroSplit[macroType];

    if (currentRemainingSum > 0) {
      const scaleFactor = targetRemainingSum / currentRemainingSum;
      remainingMacros.forEach(m => {
        newMacroSplit[m] = newMacroSplit[m] * scaleFactor;
      });
    } else {
      // If remaining sum is 0, split evenly
      const evenSplit = targetRemainingSum / remainingMacros.length;
      remainingMacros.forEach(m => {
        newMacroSplit[m] = evenSplit;
      });
    }

    // Calculate new total calories based on adjusted macros
    // We need to work backwards: if we know the grams from current calories,
    // adjust them proportionally, then calculate new calories
    const currentMacros = this.calculateMacros(currentTotalCalories, currentMacroSplit);
    const newMacros = this.calculateMacros(currentTotalCalories, newMacroSplit);

    // The new total calories is the sum of the new macro calories
    const newTotalCalories = this.calculateCaloriesFromMacros(
      newMacros.protein,
      newMacros.carbs,
      newMacros.fat
    );

    return {
      macroSplit: newMacroSplit,
      totalCalories: Math.round(newTotalCalories)
    };
  }

  /**
   * Adjust calorie modifier and recalculate macros
   * When calories are adjusted, macros are recalculated based on current split percentages
   * 
   * @param {number} calorieModifierAdjustment - Adjustment to modifier (e.g., 0.05 for +5%)
   * @param {number} currentCalorieModifier - Current calorie modifier
   * @param {number} tdee - TDEE value
   * @param {Object} currentMacroSplit - Current macro split percentages
   * @returns {{calorieModifier: number, totalCalories: number, macros: Object}} Updated values
   */
  static adjustCalories(calorieModifierAdjustment, currentCalorieModifier, tdee, currentMacroSplit) {
    const newCalorieModifier = Math.max(-0.50, Math.min(0.50, currentCalorieModifier + calorieModifierAdjustment));
    const newTotalCalories = Math.round(tdee * (1 + newCalorieModifier));
    const newMacros = this.calculateMacros(newTotalCalories, currentMacroSplit);

    return {
      calorieModifier: newCalorieModifier,
      totalCalories: newTotalCalories,
      macros: newMacros
    };
  }

  /**
   * Complete calculation flow: BMR → TDEE → Target Calories → Macros
   * 
   * @param {Object} params - Calculation parameters
   * @param {number} params.weightKg - Weight in kilograms
   * @param {number} params.heightCm - Height in centimeters
   * @param {number} params.age - Age in years
   * @param {string} params.gender - 'male' or 'female'
   * @param {string} params.activityLevel - Activity level key
   * @param {string} params.goal - 'lose', 'maintain', or 'build'
   * @param {number} params.calorieModifier - Optional calorie modifier override
   * @param {Object} params.macroSplit - Optional macro split override
   * @returns {{bmr: number, tdee: number, targetCalories: number, macros: Object}} Complete calculation results
   */
  static calculateComplete(params) {
    const {
      weightKg,
      heightCm,
      age,
      gender,
      activityLevel,
      goal,
      calorieModifier = null,
      macroSplit = this.DEFAULT_MACRO_SPLIT
    } = params;

    // Calculate BMR
    const bmr = this.calculateBMR(weightKg, heightCm, age, gender);

    // Calculate TDEE
    const tdee = this.calculateTDEE(bmr, activityLevel);

    // Calculate target calories
    const modifier = calorieModifier !== null
      ? calorieModifier
      : this.getInitialCalorieModifier(goal);
    const targetCalories = Math.round(tdee * (1 + modifier));

    // Calculate macros
    const macros = this.calculateMacros(targetCalories, macroSplit);

    return {
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      targetCalories,
      macros,
      calorieModifier: modifier,
      macroSplit
    };
  }
}

