import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Modal,
  FlatList,
  TouchableWithoutFeedback,
  Keyboard
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import Slider from '@react-native-community/slider';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { FoodDatabaseService } from '../services/FoodDatabaseService';
import { BarcodeFoodServiceSimple } from '../services/BarcodeFoodServiceSimple';
import {
  saveConfirmedMeal
} from '../services/RefinedAIAnalysisService';
import { AIMealAnalysisService } from '../services/AIMealAnalysisService';
import { uploadImageToSupabase } from '../services/ImageUploadService';
import { UsageService } from '../services/UsageService';
import MeasurementHelper from '../components/meal_analysis/MeasurementHelper';

import AIProcessingOverlay from '../components/AIProcessingOverlay';
import { normalizeIngredientsFromSnapshot, convertServingSizeToGrams } from '../utils/mealAnalysisHelpers';

const RefinedMealAnalysisScreen = ({ navigation, route }) => {
  const { isDarkMode, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    refreshData,
    refreshBadges,
    refreshUsage,
    stats,
    user,
    isPremium,
    showPaywall
  } = useUser();
  const {
    textInput,
    photos,
    userId: routeUserId,
    scannedFoodData,
    currentMealData,
    preAddedIngredient,
    preAddedIngredients,
    isAddingIngredient,
    onIngredientAdded,
    mealName: routeMealName,
    // Edit mode params
    editingMealId,
    originalDate // Original created_at timestamp to preserve when updating
  } = route.params || {};

  // Get user ID from route params or fallback to authentication context
  const [userId, setUserId] = useState(routeUserId);

  // Fallback to get user ID from authentication context if not provided
  useEffect(() => {
    if (!userId) {
      const getCurrentUser = async () => {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            if (__DEV__) console.log('🔍 Got user ID from auth context:', user.id);
            setUserId(user.id);
          }
        } catch (error) {
          if (__DEV__) console.error('Error getting user from auth context:', error);
        }
      };
      getCurrentUser();
    }
  }, [userId]);

  const [currentStep, setCurrentStep] = useState('analyzing'); // analyzing, editing, saving
  const [mealName, setMealName] = useState('');
  const [ingredients, setIngredients] = useState([]);
  const [totalMacros, setTotalMacros] = useState({ protein: 0, fat: 0, carbs: 0, calories: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [editingPortionIndex, setEditingPortionIndex] = useState(null);
  const [manualPortionInput, setManualPortionInput] = useState('');
  const [showAddIngredientModal, setShowAddIngredientModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showAddCustomFoodModal, setShowAddCustomFoodModal] = useState(false);
  const [newFood, setNewFood] = useState({
    name: '',
    serving_size: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: ''
  });

  // Info Modal State
  const [showInfoModal, setShowInfoModal] = useState(false);
  // Measurement Helper State
  const [showMeasurementHelper, setShowMeasurementHelper] = useState(false);

  // Flag Ingredient Handler
  const handleFlagIngredient = async (ingredient) => {
    // Check if ingredient has a linked food_id
    if (!ingredient.food_id) {
      Alert.alert("Cannot Flag", "This item is not in the public database yet.");
      return;
    }

    const newStatus = !ingredient.flagged;

    try {
      const { error } = await supabase
        .from('food_database')
        .update({ flagged: newStatus })
        .eq('id', ingredient.food_id);

      if (error) throw error;

      // Update local state to show filled/unfilled flag
      setIngredients(prev => prev.map(item =>
        item.id === ingredient.id ? { ...item, flagged: newStatus } : item
      ));

      if (newStatus) {
        Alert.alert("Reported", "Thank you! This item has been flagged for review.");
      } else {
        // Optional: Alert for unflagging, or just silent update. 
        // User just said "back to false", implying UI update is key.
        // A confirmation is usually nice.
        Alert.alert("Unflagged", "You have removed the flag from this item.");
      }
    } catch (e) {
      Alert.alert("Error", "Could not update flag status.");
    }
  };

  // Date selection state
  // Helper to get last 7 days for the picker
  const getLast7Days = useCallback(() => {
    const dates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      dates.push({
        id: d.toLocaleDateString('en-CA'), // YYYY-MM-DD
        label: i === 0 ? 'Today' : i === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayName: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: d.getDate(),
        month: d.toLocaleDateString('en-US', { month: 'short' }),
        fullDate: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      });
    }
    return dates;
  }, []);

  const [dateOptions] = useState(getLast7Days());
  const [selectedDate, setSelectedDate] = useState(editingMealId ? 'original' : dateOptions[0].id); // YYYY-MM-DD or 'original'

  const usageLimits = stats?.usageLimits;

  // Refresh on focus
  useFocusEffect(
    useCallback(() => {
      refreshUsage();
    }, [refreshUsage])
  );

  useEffect(() => {
    refreshUsage();
  }, [refreshUsage]);

  // Photo capture state for adding ingredients
  const [showPhotoInputModal, setShowPhotoInputModal] = useState(false);
  const [photoInputText, setPhotoInputText] = useState('');
  const [pendingPhoto, setPendingPhoto] = useState(null);
  const [isAddingIngredients, setIsAddingIngredients] = useState(false);
  const [isSaving, setIsSaving] = useState(false);


  // Ref to track if edit mode fetch is cancelled
  const editModeFetchRef = useRef(false);

  // Helper function to get nutrition from ingredient (handles both nested and direct properties)
  const getNutrition = useCallback((ingredient) => {
    return ingredient.nutrition || ingredient;
  }, []);

  // Helper function to normalize ingredient for saving
  const normalizeIngredientForSave = useCallback((ing) => {
    const nutrition = getNutrition(ing);
    return {
      ...ing,
      name: ing.name || ing.food_name || ing.ingredient_name || 'Unknown',
      calories: nutrition.calories || 0,
      protein: nutrition.protein || 0,
      carbs: nutrition.carbs || 0,
      fat: nutrition.fat || 0,
      portionGrams: ing.portionGrams || ing.portion_grams || 100,
      serving_unit: ing.serving_unit || ing.portion_unit || 'g',
      food_id: ing.food_id || ing.original_food_id || null,
      barcode: ing.barcode || null
    };
  }, [getNutrition]);

  // Helper function to calculate meal date
  const calculateMealDate = useCallback(() => {
    if (selectedDate === 'original' && originalDate) {
      // Edit mode: Extract date from original timestamp
      return new Date(originalDate).toISOString().split('T')[0];
    }
    // Return the selected YYYY-MM-DD string
    return selectedDate;
  }, [originalDate, selectedDate]);

  // Separate useEffect for edit mode to ensure it runs when editingMealId is available
  useEffect(() => {
    if (!editingMealId) return; // Only run if we're in edit mode

    if (__DEV__) console.log('✏️ Edit mode: Loading meal for editing, meal_id:', editingMealId);
    editModeFetchRef.current = false; // Reset cancellation flag
    setLoading(true);
    setCurrentStep('analyzing'); // Set to analyzing while loading

    // Ensure userId is available before fetching
    (async () => {
      try {
        // Get userId from state, route params, or auth
        let finalUserId = userId || routeUserId;
        if (!finalUserId) {
          const { data: { user }, error: authError } = await supabase.auth.getUser();
          if (authError || !user) {
            if (__DEV__) console.error('User not authenticated:', authError);
            if (!editModeFetchRef.current) {
              setError('User not authenticated.');
              setCurrentStep('error');
              setLoading(false);
            }
            return;
          }
          finalUserId = user.id;
          // Only set userId if we don't have it yet, to avoid triggering re-renders
          if (!userId) {
            setUserId(user.id);
          }
        }

        if (editModeFetchRef.current) return;

        if (__DEV__) console.log('🔍 Fetching meal for editing, userId:', finalUserId, 'mealId:', editingMealId);

        const { data: mealData, error: fetchError } = await supabase
          .from('meal_history')
          .select('id, meal_name, ingredients, total_calories, total_protein, total_carbs, total_fat, created_at')
          .eq('id', editingMealId)
          .eq('user_id', finalUserId)
          .single();

        if (editModeFetchRef.current) return;

        if (fetchError || !mealData) {
          if (__DEV__) console.error('Error loading meal for editing:', fetchError);
          if (!editModeFetchRef.current) {
            setError('Failed to load meal for editing: ' + (fetchError?.message || 'Meal not found'));
            setCurrentStep('error');
            setLoading(false);
          }
          return;
        }

        // Safety check: ensure mealData exists and has required properties
        if (!mealData || typeof mealData !== 'object') {
          if (__DEV__) console.error('Invalid meal data received:', mealData);
          if (!editModeFetchRef.current) {
            setError('Invalid meal data received');
            setCurrentStep('error');
            setLoading(false);
          }
          return;
        }

        if (__DEV__) {
          console.log('✅ Loaded meal for editing:', mealData?.meal_name || 'Unnamed Meal');
          console.log('📦 Ingredients count:', mealData.ingredients?.length || 0);
        }

        if (editModeFetchRef.current) {
          if (__DEV__) console.log('⚠️ Edit mode fetch was cancelled, skipping state updates');
          return;
        }

        // Normalize and load ingredients from JSONB snapshot
        const normalizedIngredients = normalizeIngredientsFromSnapshot(mealData.ingredients || []);
        if (__DEV__) {
          console.log('📦 Normalized ingredients for editing:', normalizedIngredients.length);
          if (normalizedIngredients[0]) {
            console.log('📦 First ingredient sample:', {
              name: normalizedIngredients[0].name,
              portionGrams: normalizedIngredients[0].portionGrams,
              caloriesPer100g: normalizedIngredients[0].caloriesPer100g
            });
          }
        }

        if (editModeFetchRef.current) {
          if (__DEV__) console.log('⚠️ Edit mode fetch was cancelled after normalization, skipping state updates');
          return;
        }

        // Batch all state updates together to ensure React re-renders correctly
        if (!editModeFetchRef.current) {
          if (__DEV__) console.log('🔄 Setting state for edit mode...');

          // Ensure ingredients have proper structure for rendering
          const ingredientsWithNutrition = normalizedIngredients.map(ing => {
            // Ensure nutrition object exists (should already be there from normalizeIngredientsFromSnapshot)
            if (!ing.nutrition) {
              ing.nutrition = {
                calories: ing.calories || 0,
                protein: ing.protein || 0,
                carbs: ing.carbs || 0,
                fat: ing.fat || 0
              };
            }
            // Ensure confidence exists for rendering
            if (typeof ing.confidence === 'undefined') {
              ing.confidence = 1.0;
            }
            return ing;
          });

          if (__DEV__) {
            console.log('📦 Ingredients with nutrition structure:', ingredientsWithNutrition.length);
            if (ingredientsWithNutrition[0]) {
              console.log('📦 Sample ingredient structure:', {
                name: ingredientsWithNutrition[0].name,
                hasNutrition: !!ingredientsWithNutrition[0].nutrition,
                hasConfidence: typeof ingredientsWithNutrition[0].confidence !== 'undefined',
                portionGrams: ingredientsWithNutrition[0].portionGrams
              });
            }
          }

          // Use a single batch update to ensure React processes all state changes together
          if (!editModeFetchRef.current && mealData) {
            setLoading(false);
            setMealName(mealData?.meal_name || '');
            setIngredients(ingredientsWithNutrition);
            setCurrentStep('editing');

            if (__DEV__) {
              console.log('✅ Edit mode initialization complete - state updated');
              console.log('📊 Current step: editing, Loading: false, Ingredients:', ingredientsWithNutrition.length);
            }
          }
        } else {
          if (__DEV__) console.log('⚠️ Edit mode fetch was cancelled, skipping state updates');
        }
      } catch (error) {
        if (__DEV__) console.error('Error in edit mode initialization:', error);
        if (!editModeFetchRef.current) {
          setError('Failed to load meal for editing: ' + error.message);
          setCurrentStep('error');
          setLoading(false);
        }
      }
    })();

    // Cleanup function to prevent state updates if effect re-runs
    return () => {
      editModeFetchRef.current = true;
    };
  }, [editingMealId, routeUserId, userId]); // Include userId to read it, but handle updates carefully

  useEffect(() => {
    // PRIORITY: If we're in edit mode, skip all other initialization
    // This must be checked FIRST to prevent conflicts
    if (editingMealId) {
      if (__DEV__) console.log('⏭️ Main useEffect: Skipping initialization - edit mode active');
      return; // Edit mode is handled by separate useEffect
    }

    // Handle current meal data (when adding to existing meal)
    if (currentMealData) {
      setMealName(currentMealData.mealName);
      setIngredients(currentMealData.ingredients);
      setTotalMacros(currentMealData.totalMacros);
      setCurrentStep('editing');
      return;
    }

    // Handle scanned food data (from barcode scanner or search)
    if (scannedFoodData) {
      // Set meal name to the food name (handle both barcode and search data)
      const foodName = scannedFoodData.food || scannedFoodData.name;
      setMealName(foodName);

      // Check if this is search data or barcode data
      if (scannedFoodData.isSearchData) {
        // This is search data - we need to determine if values are per-100g or per-serving
        const servingSizeGrams = scannedFoodData.serving_weight_grams || 100;

        // Assume the values are per-100g if serving_weight_grams is 100, otherwise they're per-serving
        let caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g;
        let calories, protein, carbs, fat;

        if (servingSizeGrams === 100) {
          // Values are already per-100g
          caloriesPer100g = scannedFoodData.calories;
          proteinPer100g = scannedFoodData.protein;
          carbsPer100g = scannedFoodData.carbs;
          fatPer100g = scannedFoodData.fat;

          calories = scannedFoodData.calories;
          protein = scannedFoodData.protein;
          carbs = scannedFoodData.carbs;
          fat = scannedFoodData.fat;
        } else {
          // Values are per-serving, calculate per-100g values
          const servingRatio = servingSizeGrams / 100;
          caloriesPer100g = scannedFoodData.calories / servingRatio;
          proteinPer100g = scannedFoodData.protein / servingRatio;
          carbsPer100g = scannedFoodData.carbs / servingRatio;
          fatPer100g = scannedFoodData.fat / servingRatio;

          calories = scannedFoodData.calories;
          protein = scannedFoodData.protein;
          carbs = scannedFoodData.carbs;
          fat = scannedFoodData.fat;
        }

        if (__DEV__) console.log('🔍 Search food nutrition:', {
          foodName,
          servingSizeGrams,
          calories,
          protein,
          carbs,
          fat,
          caloriesPer100g,
          proteinPer100g
        });

        const servingType = scannedFoodData.serving_type || 'per_100g';
        const macrosStoredAs = scannedFoodData.macros_stored_as || 'per_100g';

        // Determine if this is a per-serving item
        const isPerServingModel = (servingType === 'per_serving') || (macrosStoredAs === 'per_serving');

        // CRITICAL LOGIC: 
        // If serving_weight_grams > 1, assume it's a weight-measurable serving (like 100g of tongue, 30g slice).
        // If serving_weight_grams is 1 (or missing), assume it's a pure count/unit (like 1 cup, 1 burger).
        const isTrueUnitServing = isPerServingModel && (!scannedFoodData.serving_weight_grams || scannedFoodData.serving_weight_grams <= 1);
        const isPerServing = isTrueUnitServing;

        // Force per_100g storage if we normalized it (weight based per serving)
        const finalMacrosStoredAs = !isTrueUnitServing && isPerServingModel ? 'per_100g' : macrosStoredAs;

        // Set portion grams based on type:
        // - For per-serving items: portionGrams = count (quantity)
        // - For weight-based items: portionGrams = weight in grams
        const quantity = scannedFoodData.quantity || 1;
        const initialPortion = isPerServing ? quantity : servingSizeGrams;

        setIngredients([{
          id: `search-${Date.now()}-${Math.random()}`, // Ensure unique ID
          name: foodName,
          portionGrams: initialPortion,
          confidence: 1.0,
          // Store per-100g values for proper scaling
          caloriesPer100g: caloriesPer100g,
          proteinPer100g: proteinPer100g,
          carbsPer100g: carbsPer100g,
          fatPer100g: fatPer100g,
          // Store serving metadata
          serving_type: servingType,
          macros_stored_as: finalMacrosStoredAs,
          serving_weight_grams: scannedFoodData.serving_weight_grams,
          serving_unit: scannedFoodData.serving_unit,
          serving_qty: scannedFoodData.serving_qty,
          brand_name: scannedFoodData.brand_name,
          nutrition: {
            calories: calories,
            protein: protein,
            carbs: carbs,
            fat: fat
          }
        }]);
        setCurrentStep('editing');
        return;
      } else {
        // This is barcode data - calculate proper serving size and per-100g values
        const foodData = scannedFoodData.foodData;
        const isPerServingModel = (foodData.serving_type === 'per_serving') || (foodData.macros_stored_as === 'per_serving');
        const isTrueUnitServing = isPerServingModel && (!foodData.serving_weight_grams || foodData.serving_weight_grams <= 1);
        const isPerServing = isTrueUnitServing;

        // Determine initial portion size
        let initialPortionGrams;
        if (isPerServing) {
          // For per-serving items, always start with 1 serving count
          // portionGrams represents serving count (1, 2, 3...), not weight
          initialPortionGrams = 1;
        } else {
          // For per-100g items, use serving_weight_grams, only fallback to 100g if truly missing
          initialPortionGrams = foodData.serving_weight_grams || 100;
        }

        // Calculate per-100g values and initial macros
        let caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g;
        let initialCalories, initialProtein, initialCarbs, initialFat;

        // Get base values from foodData
        const baseCalories = parseFloat(foodData.calories) || 0;
        const baseProtein = parseFloat(foodData.protein) || 0;
        const baseCarbs = parseFloat(foodData.carbs) || 0;
        const baseFat = parseFloat(foodData.fat) || 0;

        if (isPerServing && foodData.serving_weight_grams) {
          // Macros are stored per-serving, calculate per-100g
          const servingWeight = foodData.serving_weight_grams;
          const ratio = 100 / servingWeight;
          caloriesPer100g = baseCalories * ratio;
          proteinPer100g = baseProtein * ratio;
          carbsPer100g = baseCarbs * ratio;
          fatPer100g = baseFat * ratio;

          // Initial macros for 1 serving
          initialCalories = baseCalories;
          initialProtein = baseProtein;
          initialCarbs = baseCarbs;
          initialFat = baseFat;
        } else if (foodData.macros_stored_as === 'per_100g' || !isPerServing) {
          // Macros are stored as per-100g in database
          // Use the preserved per-100g values if available, otherwise use the base values
          // Note: foodData.calories may have been scaled to serving weight, so we need the per-100g values
          caloriesPer100g = foodData.caloriesPer100g || baseCalories;
          proteinPer100g = foodData.proteinPer100g || baseProtein;
          carbsPer100g = foodData.carbsPer100g || baseCarbs;
          fatPer100g = foodData.fatPer100g || baseFat;

          // Calculate initial macros based on serving size
          const ratio = initialPortionGrams / 100;
          initialCalories = caloriesPer100g * ratio;
          initialProtein = proteinPer100g * ratio;
          initialCarbs = carbsPer100g * ratio;
          initialFat = fatPer100g * ratio;
        } else {
          // Fallback: assume per-100g
          caloriesPer100g = baseCalories;
          proteinPer100g = baseProtein;
          carbsPer100g = baseCarbs;
          fatPer100g = baseFat;

          const ratio = initialPortionGrams / 100;
          initialCalories = caloriesPer100g * ratio;
          initialProtein = proteinPer100g * ratio;
          initialCarbs = carbsPer100g * ratio;
          initialFat = fatPer100g * ratio;
        }

        if (__DEV__) console.log('🔍 Creating barcode ingredient:', {
          name: scannedFoodData.food,
          isPerServing,
          initialPortionGrams,
          caloriesPer100g,
          proteinPer100g,
          initialCalories,
          initialProtein,
          serving_type: foodData.serving_type,
          macros_stored_as: foodData.macros_stored_as,
          serving_weight_grams: foodData.serving_weight_grams,
          serving_qty: foodData.serving_qty
        });

        // For per-serving items, store base macros for 1 serving separately
        let baseMacrosForOneServing = null;
        if (isPerServing) {
          baseMacrosForOneServing = {
            calories: initialCalories,
            protein: initialProtein,
            carbs: initialCarbs,
            fat: initialFat
          };
        }

        setIngredients([{
          id: `barcode-${Date.now()}-${Math.random()}`, // Ensure unique ID
          name: scannedFoodData.food,
          portionGrams: initialPortionGrams,
          confidence: 1.0,
          // Store per-100g values for proper scaling (for per-100g items)
          caloriesPer100g: isPerServing ? null : caloriesPer100g,
          proteinPer100g: isPerServing ? null : proteinPer100g,
          carbsPer100g: isPerServing ? null : carbsPer100g,
          fatPer100g: isPerServing ? null : fatPer100g,
          // Store base macros for 1 serving (for per-serving items)
          baseMacrosForOneServing: baseMacrosForOneServing,
          // Store initial macros
          calories: initialCalories,
          protein: initialProtein,
          carbs: initialCarbs,
          fat: initialFat,
          nutrition: {
            calories: initialCalories,
            protein: initialProtein,
            carbs: initialCarbs,
            fat: initialFat
          },
          // Store smart serving detection info
          serving_type: foodData.serving_type,
          serving_detection: foodData.serving_detection,
          macros_stored_as: foodData.macros_stored_as,
          serving_detection_reason: foodData.serving_detection_reason,
          serving_unit: foodData.serving_unit,
          serving_qty: foodData.serving_qty,
          serving_weight_grams: foodData.serving_weight_grams,
          originalServingSize: foodData.serving_size
        }]);
        setCurrentStep('editing');
        return;
      }
    }

    // Handle pre-added ingredients (from favorites/recent meals) - add directly without analysis
    // Support both preAddedIngredients (array) and preAddedIngredient (single, for backward compatibility)
    const ingredientsToAdd = preAddedIngredients && Array.isArray(preAddedIngredients) && preAddedIngredients.length > 0
      ? preAddedIngredients
      : preAddedIngredient
        ? [preAddedIngredient]
        : null;

    if (ingredientsToAdd && ingredientsToAdd.length > 0) {
      if (__DEV__) console.log('📦 Adding pre-added ingredients:', ingredientsToAdd.length);

      // Set meal name from route param or use first ingredient name
      if (routeMealName) {
        setMealName(routeMealName);
      } else if (ingredientsToAdd[0]?.name) {
        setMealName(ingredientsToAdd[0].name);
      }

      // Transform ingredients to the format expected by the component
      // Don't use addIngredientToList - set directly to preserve correct per-100g values
      const transformedIngredients = ingredientsToAdd.map((ing, index) => {
        // --- START STANDARDIZED SERVING LOGIC (Matches addIngredientToList) ---
        const servingType = ing.serving_type || 'per_100g';
        const macrosStoredAs = ing.macros_stored_as || 'per_100g';
        // Use serving_weight_grams if available, otherwise fall back to portion_grams/portionGrams, default to 100
        const servingWeightGrams = ing.serving_weight_grams || ing.portionGrams || ing.portion_grams || 100;

        // Check if it's stored as per_serving
        const isPerServingModel = (servingType === 'per_serving') || (macrosStoredAs === 'per_serving');

        // CRITICAL LOGIC: 
        // If serving_weight_grams > 1, assume it's a weight-measurable serving (like 100g of tongue, 30g slice).
        // If serving_weight_grams is 1 (or missing), assume it's a pure count/unit (like 1 cup, 1 burger).
        const isTrueUnitServing = isPerServingModel && (!ing.serving_weight_grams || ing.serving_weight_grams <= 1);

        // If it's a "unit serving", we treat it as fixed fixed (isPerServing = true).
        // If it's "weight based" (standard or normalized per-serving), we treat it as per-100g style (isPerServing = false).
        const isPerServing = isTrueUnitServing;

        // Calculate initial portion:
        let initialPortion;
        if (isPerServing) {
          // For unit servings (burger), use quantity if available, else 1
          initialPortion = ing.quantity || ing.serving_qty || 1;
        } else {
          // For weight based (100g tongue), use the weight
          initialPortion = servingWeightGrams;
        }

        // For normalized items, force per_100g storage if we are treating as weight-based
        const finalMacrosStoredAs = (!isTrueUnitServing && isPerServingModel) ? 'per_100g' : macrosStoredAs;
        // --- END STANDARDIZED SERVING LOGIC ---

        // Ensure we have per-100g values
        // 1. Try existing
        let caloriesPer100g = ing.caloriesPer100g || 0;
        let proteinPer100g = ing.proteinPer100g || 0;
        let carbsPer100g = ing.carbsPer100g || 0;
        let fatPer100g = ing.fatPer100g || 0;

        // 2. If missing, and it's a weight-based per-serving item (and we have weight), calculate them
        if (!caloriesPer100g && isPerServingModel && !isTrueUnitServing && servingWeightGrams > 0) {
          const ratio = 100 / servingWeightGrams;
          caloriesPer100g = (ing.calories || 0) * ratio;
          proteinPer100g = (ing.protein || 0) * ratio;
          carbsPer100g = (ing.carbs || 0) * ratio;
          fatPer100g = (ing.fat || 0) * ratio;
        }

        return {
          id: `favorite-${Date.now()}-${index}-${Math.random()}`,
          name: ing.name || 'Unknown',
          portionGrams: initialPortion,
          confidence: 1.0,
          // Store per-100g values for proper scaling
          caloriesPer100g: caloriesPer100g,
          proteinPer100g: proteinPer100g,
          carbsPer100g: carbsPer100g,
          fatPer100g: fatPer100g,
          // Store current nutrition values
          nutrition: {
            calories: ing.calories || 0,
            protein: ing.protein || 0,
            carbs: ing.carbs || 0,
            fat: ing.fat || 0
          },
          // Preserve other fields
          serving_weight_grams: ing.serving_weight_grams,
          serving_unit: ing.serving_unit || 'g',
          serving_qty: ing.serving_qty,
          serving_type: ing.serving_type || 'per_100g',
          macros_stored_as: finalMacrosStoredAs, // Use our calculated final type
          food_id: ing.food_id || ing.original_food_id || null,
          barcode: ing.barcode || null,
          brand_name: ing.brand_name || ing.brand || null
        };
      });

      if (__DEV__) console.log('✅ Transformed ingredients for favorites:', transformedIngredients.length);
      // Set ingredients directly (don't use addIngredientToList to preserve correct values)
      setIngredients(transformedIngredients);
      setCurrentStep('editing');
      return;
    }

    // Only start analysis if we have text input or photos
    // Don't set error if we're in edit mode (editingMealId check already handled above)
    if (textInput || (photos && photos.length > 0)) {
      startAnalysis();
    } else if (!editingMealId) {
      // Only show error if NOT in edit mode (edit mode doesn't need text/photos)
      setError('No text description or photos provided. Please go back and add some input.');
      setCurrentStep('error');
    }
    // If editingMealId exists, do nothing - edit mode useEffect handles it

  }, [editingMealId]); // Include editingMealId so this effect re-runs if edit mode is detected

  useEffect(() => {
    calculateTotalMacros();
  }, [ingredients, calculateTotalMacros]);

  const startAnalysis = async () => {
    try {
      setLoading(true);
      setError(null);

      // Ensure we have a user ID before proceeding
      let finalUserId = userId;
      if (!finalUserId) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          throw new Error('User not authenticated - please log in again');
        }
        finalUserId = user.id;
        setUserId(finalUserId);
        if (__DEV__) console.log('🔍 Set user ID from auth context:', finalUserId);
      }

      // Check AI limits
      const canCallAI = await UsageService.canMakeAICall(finalUserId);
      if (!canCallAI) {
        throw new Error('AI Daily Limit Reached (35/35). Please try again tomorrow.');
      }

      // Step 1: Upload images in parallel for better performance
      let imageUrls = [];
      if (photos && photos.length > 0) {
        if (__DEV__) console.log('Step 1: Uploading images...');
        const uploadPromises = photos.map(photo => {
          const imageUri = photo.uri || photo;
          return uploadImageToSupabase(imageUri, finalUserId, 'meal-analysis');
        });
        imageUrls = await Promise.all(uploadPromises);
      }

      // Step 2: Analyze with AI directly
      if (__DEV__) console.log('Step 2: Analyzing with AI...');
      const nutritionEstimation = await AIMealAnalysisService.analyzeMealWithGPT4o(
        textInput || '',
        imageUrls
      );

      if (!nutritionEstimation.success || !nutritionEstimation.ingredients || nutritionEstimation.ingredients.length === 0) {
        throw new Error('Analysis failed - no ingredients returned');
      }

      // Enrich ingredients with nutrition data
      const enrichedIngredients = await AIMealAnalysisService.enrichIngredientsWithNutrition(
        nutritionEstimation.ingredients,
        textInput
      );

      // Set meal name from analysis
      if (nutritionEstimation.mealName) {
        setMealName(nutritionEstimation.mealName);
      }

      // Process all ingredients at once (no duplicate processing)
      // Ensure all ingredients have unique IDs and set proper defaults for per-serving items
      const processedIngredients = enrichedIngredients.map((ingredient, index) => {
        const processedIngredient = {
          ...ingredient,
          id: ingredient.id || `ai-${Date.now()}-${index}-${Math.random()}`
        };

        // For per-serving items, ensure they default to 1 serving if not already set
        if ((ingredient.serving_type === 'per_serving' && ingredient.serving_detection === 'FIXED_SERVING') ||
          ingredient.macros_stored_as === 'per_serving') {
          if (!processedIngredient.portionGrams || processedIngredient.portionGrams === 0) {
            processedIngredient.portionGrams = 1; // Default to 1 serving
          }
        }

        // Check for common per-serving food names, but ONLY override if:
        // 1. The ingredient doesn't have a valid weight estimate (portionGrams is 0, null, or undefined)
        // 2. OR the portionGrams is exactly 100 (default fallback, not a real estimate)
        // This prevents overriding accurate AI estimates like "Banana Slices: 70g"
        // NOTE: We use whole-word matching to avoid false positives (e.g., "Banana Slices" shouldn't match "slice")
        const perServingFoods = ['pizza', 'burger', 'sandwich', 'wrap', 'burrito', 'taco', 'hot dog', 'bagel', 'muffin', 'donut', 'cookie', 'brownie'];
        const ingredientNameLower = processedIngredient.name.toLowerCase();
        const isPerServingFood = perServingFoods.some(food => {
          // Use word boundary matching to avoid false positives
          // e.g., "Banana Slices" should NOT match "slice" as a standalone word
          const regex = new RegExp(`\\b${food}\\b`, 'i');
          return regex.test(ingredientNameLower);
        });

        // Only override if we don't have a valid weight estimate
        // Check if portionGrams is missing, 0, or exactly 100 (default fallback, not a real estimate)
        // IMPORTANT: If AI provided a specific weight (e.g., 70g for banana slices), trust it!
        const hasValidWeightEstimate = processedIngredient.portionGrams &&
          processedIngredient.portionGrams > 0 &&
          processedIngredient.portionGrams !== 100;

        if (isPerServingFood && !hasValidWeightEstimate) {
          processedIngredient.portionGrams = 1; // Set to 1 serving for per-serving foods without valid estimates
          if (__DEV__) console.log(`🍕 Detected per-serving food: ${processedIngredient.name}, setting to 1 serving (no valid weight estimate)`);
        } else if (isPerServingFood && hasValidWeightEstimate) {
          // AI provided a specific weight - trust it over the per-serving detection
          if (__DEV__) console.log(`✅ Per-serving food "${processedIngredient.name}" has valid weight estimate (${processedIngredient.portionGrams}g) - keeping AI estimate`);
        }

        return processedIngredient;
      });

      // Record AI call
      await UsageService.recordAICall(finalUserId);
      await refreshUsage();

      // Single state update with all processed ingredients
      setIngredients(processedIngredients);
      setCurrentStep('editing');

    } catch (error) {
      if (__DEV__) console.error('Analysis failed:', error);
      setError(error.message);
      setCurrentStep('error');
    } finally {
      setLoading(false);
    }
  };

  const calculateTotalMacros = useCallback(() => {
    const totals = ingredients.reduce((acc, ingredient) => {
      const nutrition = getNutrition(ingredient);

      return {
        protein: acc.protein + (nutrition.protein || 0),
        fat: acc.fat + (nutrition.fat || 0),
        carbs: acc.carbs + (nutrition.carbs || 0),
        calories: acc.calories + (nutrition.calories || 0)
      };
    }, { protein: 0, fat: 0, carbs: 0, calories: 0 });

    // Round once and store rounded values
    setTotalMacros({
      protein: Math.round(totals.protein * 10) / 10,
      fat: Math.round(totals.fat * 10) / 10,
      carbs: Math.round(totals.carbs * 10) / 10,
      calories: Math.round(totals.calories)
    });
  }, [ingredients, getNutrition]);

  const updateIngredientPortion = (index, newPortion) => {
    const updatedIngredients = [...ingredients];
    const originalIngredient = updatedIngredients[index];
    const newPortionGrams = parseFloat(newPortion) || 0;

    let calculatedMacros;
    let calculatedBaseMacros = null;


    // Check if this is a per-serving item (like Big Mac, Whopper, etc.)
    const unit = originalIngredient.serving_unit || '';
    const isWeightUnit = /^(g|gram|grams|oz|ml|l)$/i.test(unit);
    const isPerServing = ((originalIngredient.serving_type === 'per_serving' && (originalIngredient.serving_detection === 'FIXED_SERVING' || originalIngredient.serving_detection === 'SINGLE_UNIT')) ||
      originalIngredient.macros_stored_as === 'per_serving') ||
      (originalIngredient.serving_weight_grams <= 1 && !isWeightUnit);

    if (isPerServing) {
      // For fixed serving items, multiply base macros by serving count
      const servingCount = Math.max(0, newPortionGrams); // newPortionGrams represents serving count for per-serving items

      // Get base macros for 1 serving
      // First try to use stored baseMacrosForOneServing, otherwise calculate from current values
      let oneServingCalories, oneServingProtein, oneServingCarbs, oneServingFat;

      if (originalIngredient.baseMacrosForOneServing) {
        // Use stored base macros for 1 serving
        oneServingCalories = originalIngredient.baseMacrosForOneServing.calories || 0;
        oneServingProtein = originalIngredient.baseMacrosForOneServing.protein || 0;
        oneServingCarbs = originalIngredient.baseMacrosForOneServing.carbs || 0;
        oneServingFat = originalIngredient.baseMacrosForOneServing.fat || 0;
      } else {
        // Calculate from current values
        const nutrition = getNutrition(originalIngredient);
        const baseCalories = nutrition.calories || 0;
        const baseProtein = nutrition.protein || 0;
        const baseCarbs = nutrition.carbs || 0;
        const baseFat = nutrition.fat || 0;

        // If current portion is not 1, calculate what 1 serving would be
        if (originalIngredient.portionGrams !== 1 && originalIngredient.portionGrams > 0) {
          const currentRatio = 1 / originalIngredient.portionGrams;
          oneServingCalories = baseCalories * currentRatio;
          oneServingProtein = baseProtein * currentRatio;
          oneServingCarbs = baseCarbs * currentRatio;
          oneServingFat = baseFat * currentRatio;
        } else if (originalIngredient.portionGrams === 0) {
          // If current portion is 0 and we don't have base macros, we can't recover. 
          // But items should launch with >0 portion. 
          // Fallback to 0 if we are really stuck.
          oneServingCalories = 0;
          oneServingProtein = 0;
          oneServingCarbs = 0;
          oneServingFat = 0;
        } else {
          oneServingCalories = baseCalories;
          oneServingProtein = baseProtein;
          oneServingCarbs = baseCarbs;
          oneServingFat = baseFat;
        }

        // Create the base macros object to persist
        // only if we found valid values (to avoid saving 0s if we started at 0)
        if (oneServingCalories > 0 || oneServingProtein > 0) {
          calculatedBaseMacros = {
            calories: oneServingCalories,
            protein: oneServingProtein,
            carbs: oneServingCarbs,
            fat: oneServingFat
          };
        }
      }

      calculatedMacros = {
        calories: Number((oneServingCalories * servingCount).toFixed(2)),
        protein: Number((oneServingProtein * servingCount).toFixed(2)),
        carbs: Number((oneServingCarbs * servingCount).toFixed(2)),
        fat: Number((oneServingFat * servingCount).toFixed(2))
      };
      if (__DEV__) {
        console.log(`✅ Fixed serving item - multiplying base macros by ${servingCount} servings for ${originalIngredient.name}`, {
          oneServingCalories,
          servingCount,
          calculatedCalories: calculatedMacros.calories
        });
      }
    } else {
      // For flexible serving items, scale from per-100g base ONLY
      // NEVER use already-scaled values - only use the raw per-100g values
      // Try to get per-100g values, with fallback calculation if needed
      // Initialize to 0 to prevent NaN when values are missing
      let originalCaloriesPer100g = originalIngredient.caloriesPer100g || 0;
      let originalProteinPer100g = originalIngredient.proteinPer100g || 0;
      let originalCarbsPer100g = originalIngredient.carbsPer100g || 0;
      let originalFatPer100g = originalIngredient.fatPer100g || 0;

      if (__DEV__) {
        console.log('🔍 Per-100g values check:', {
          name: originalIngredient.name,
          caloriesPer100g: originalCaloriesPer100g,
          proteinPer100g: originalProteinPer100g,
          carbsPer100g: originalCarbsPer100g,
          fatPer100g: originalFatPer100g,
          hasCaloriesPer100g: !!originalCaloriesPer100g,
          hasProteinPer100g: !!originalProteinPer100g,
          currentCalories: getNutrition(originalIngredient).calories,
          currentProtein: getNutrition(originalIngredient).protein,
          currentPortion: originalIngredient.portionGrams
        });
      }

      // If per-100g values are missing, calculate them from current values and portion
      // Only calculate if we have valid current values and portion > 0
      if (originalIngredient.portionGrams > 0) {
        const nutrition = getNutrition(originalIngredient);
        if (!originalCaloriesPer100g && nutrition.calories > 0) {
          originalCaloriesPer100g = (nutrition.calories / originalIngredient.portionGrams) * 100;
          if (__DEV__) console.log('🔧 Calculated calories per 100g:', originalCaloriesPer100g);
        }
        if (!originalProteinPer100g && nutrition.protein > 0) {
          originalProteinPer100g = (nutrition.protein / originalIngredient.portionGrams) * 100;
          if (__DEV__) console.log('🔧 Calculated protein per 100g:', originalProteinPer100g);
        }
        if (!originalCarbsPer100g && nutrition.carbs > 0) {
          originalCarbsPer100g = (nutrition.carbs / originalIngredient.portionGrams) * 100;
          if (__DEV__) console.log('🔧 Calculated carbs per 100g:', originalCarbsPer100g);
        }
        if (!originalFatPer100g && nutrition.fat > 0) {
          originalFatPer100g = (nutrition.fat / originalIngredient.portionGrams) * 100;
          if (__DEV__) console.log('🔧 Calculated fat per 100g:', originalFatPer100g);
        }
      }

      // Ensure all values are numbers (not undefined or NaN) before calculation
      // Default to 0 if still undefined or NaN after fallback calculations
      originalCaloriesPer100g = Number(originalCaloriesPer100g) || 0;
      originalProteinPer100g = Number(originalProteinPer100g) || 0;
      originalCarbsPer100g = Number(originalCarbsPer100g) || 0;
      originalFatPer100g = Number(originalFatPer100g) || 0;

      // Only allow 0 if portion is 0, otherwise use calculated values or keep existing
      const nutritionRatio = newPortionGrams > 0 ? (newPortionGrams / 100) : 0;
      calculatedMacros = {
        calories: newPortionGrams > 0 ? Number((originalCaloriesPer100g * nutritionRatio).toFixed(2)) : 0,
        protein: newPortionGrams > 0 ? Number((originalProteinPer100g * nutritionRatio).toFixed(2)) : 0,
        carbs: newPortionGrams > 0 ? Number((originalCarbsPer100g * nutritionRatio).toFixed(2)) : 0,
        fat: newPortionGrams > 0 ? Number((originalFatPer100g * nutritionRatio).toFixed(2)) : 0
      };
      if (__DEV__) {
        console.log(`✅ Flexible serving item - scaled from 100g base for ${originalIngredient.name}`, {
          originalCaloriesPer100g,
          originalProteinPer100g,
          nutritionRatio,
          newPortionGrams,
          calculatedCalories: calculatedMacros.calories
        });
      }
    }

    updatedIngredients[index] = {
      ...originalIngredient,
      portionGrams: newPortionGrams,
      // Preserve original per-100g values to avoid calculation corruption (for per-100g items)
      caloriesPer100g: originalIngredient.caloriesPer100g,
      proteinPer100g: originalIngredient.proteinPer100g,
      carbsPer100g: originalIngredient.carbsPer100g,
      fatPer100g: originalIngredient.fatPer100g,
      // Preserve base macros for 1 serving (for per-serving items), OR save the newly calculated one
      baseMacrosForOneServing: originalIngredient.baseMacrosForOneServing || calculatedBaseMacros,
      // Update direct macro properties as well for compatibility
      calories: calculatedMacros.calories,
      protein: calculatedMacros.protein,
      carbs: calculatedMacros.carbs,
      fat: calculatedMacros.fat,
      // Use calculated macros based on serving type
      nutrition: calculatedMacros
    };

    if (__DEV__) console.log('🔍 Updated ingredient portion:', {
      name: originalIngredient.name,
      originalPortion: originalIngredient.portionGrams,
      newPortion: newPortionGrams,
      servingType: originalIngredient.serving_type,
      servingDetection: originalIngredient.serving_detection,
      calculatedMacros: calculatedMacros
    });

    setIngredients(updatedIngredients);
  };

  const startManualPortionEdit = (index) => {
    setEditingPortionIndex(index);
    setManualPortionInput(ingredients[index].portionGrams.toString());
  };

  const saveManualPortion = (index) => {
    const newPortion = parseFloat(manualPortionInput);
    if (newPortion >= 0 && newPortion <= 9999) { // Allow 0g portions
      updateIngredientPortion(index, newPortion);
    }
    setEditingPortionIndex(null);
    setManualPortionInput('');
  };

  const cancelManualPortion = () => {
    setEditingPortionIndex(null);
    setManualPortionInput('');
  };

  // Search foods for add ingredient modal
  const searchFoods = async (query) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    try {
      const results = await FoodDatabaseService.searchFoods(query, 10);
      if (__DEV__) {
        console.log('🔍 Search results:', results);
        console.log('🔍 Search results structure:', results.map(item => ({ id: item.id, name: item.name })));
      }
      // Ensure all search results have required fields
      const validatedResults = results.map((item, index) => ({
        ...item,
        id: item.id || `search-${index}-${Date.now()}`,
        name: item.name || 'Unknown Food',
        calories: item.calories || 0,
        protein: item.protein || 0,
        carbs: item.carbs || 0,
        fat: item.fat || 0
      }));
      setSearchResults(validatedResults);
    } catch (error) {
      if (__DEV__) console.error('Search error:', error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  // Add ingredient to the current list
  const addIngredientToList = (food) => {
    if (__DEV__) console.log('🔍 Adding ingredient to list:', {
      name: food.name,
      serving_weight_grams: food.serving_weight_grams,
      portionGrams: food.portionGrams,
      calories: food.calories,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
      caloriesPer100g: food.caloriesPer100g || 0,
      proteinPer100g: food.proteinPer100g || 0,
      carbsPer100g: food.carbsPer100g || 0,
      fatPer100g: food.fatPer100g || 0
    });

    const servingType = food.serving_type;
    const macrosStoredAs = food.macros_stored_as || 'per_100g';
    const servingWeightGrams = food.serving_weight_grams || food.portionGrams || 100;

    // Check if it's stored as per_serving
    const isPerServingModel = (servingType === 'per_serving') || (macrosStoredAs === 'per_serving');

    // CRITICAL LOGIC: 
    // If serving_weight_grams > 1 AND it's a weight unit, assume it's a weight-measurable serving.
    // If it is 'per_serving' storage OR has a non-weight unit (like "serving", "burger"), treat as unit serving.
    const isWeightUnit = /^(g|gram|grams|oz|ml|l)$/i.test(food.serving_unit || '');
    const isTrueUnitServing = ((servingType === 'per_serving' && (food.serving_detection === 'FIXED_SERVING' || food.serving_detection === 'SINGLE_UNIT')) ||
      macrosStoredAs === 'per_serving') ||
      (servingWeightGrams <= 1 && !isWeightUnit);

    // If it's a "unit serving", we treat it as fixed (isPerServing = true).
    const isPerServing = isTrueUnitServing;

    // Calculate initial portion:
    let initialPortion;
    if (isPerServing) {
      initialPortion = food.serving_qty || 1;
    } else {
      initialPortion = servingWeightGrams;
    }

    // Handle per-100g macro normalization
    // 1. Try to get existing per-100g values
    let caloriesPer100g = food.caloriesPer100g || 0;
    let proteinPer100g = food.proteinPer100g || 0;
    let carbsPer100g = food.carbsPer100g || 0;
    let fatPer100g = food.fatPer100g || 0;

    // 2. If missing, and it's a weight-based per-serving item, calculate them
    if (isPerServingModel && !isTrueUnitServing && servingWeightGrams > 0) {
      const ratio = 100 / servingWeightGrams;
      if (!caloriesPer100g) caloriesPer100g = (food.calories || 0) * ratio;
      if (!proteinPer100g) proteinPer100g = (food.protein || 0) * ratio;
      if (!carbsPer100g) carbsPer100g = (food.carbs || 0) * ratio;
      if (!fatPer100g) fatPer100g = (food.fat || 0) * ratio;
    }

    // 3. For normalized items, we override the stored type to ensure UI treats it as weight-based
    const finalMacrosStoredAs = (!isTrueUnitServing && isPerServingModel) ? 'per_100g' : macrosStoredAs;

    const newIngredient = {
      id: `manual-${Date.now()}-${Math.random()}`, // Ensure unique ID
      name: food.name,
      portionGrams: initialPortion,
      confidence: food.confidence || 1.0,
      // Store standardized per-100g values
      caloriesPer100g: caloriesPer100g,
      proteinPer100g: proteinPer100g,
      carbsPer100g: carbsPer100g,
      fatPer100g: fatPer100g,
      nutrition: {
        calories: food.calories || 0,
        protein: food.protein || 0,
        carbs: food.carbs || 0,
        fat: food.fat || 0
      },
      // Preserve standardized serving metadata
      serving_type: food.serving_type,
      macros_stored_as: finalMacrosStoredAs,
      serving_weight_grams: food.serving_weight_grams,
      serving_unit: food.serving_unit,
      serving_qty: food.serving_qty,
      brand_name: food.brand_name,
      barcode: food.barcode,
      flagged: food.flagged || false
    };

    if (__DEV__) console.log('✅ Created ingredient:', newIngredient);
    setIngredients(prevIngredients => [...prevIngredients, newIngredient]);
    setShowAddIngredientModal(false);
    setSearchQuery('');
    setSearchResults([]);
  };

  // Photo capture functions for adding ingredients
  const takePhotoForIngredient = async () => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    try {
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]) {
        if (__DEV__) console.log('Photo taken for ingredient:', result.assets[0]);
        setPendingPhoto(result.assets[0]);
        setPhotoInputText('');
        setShowPhotoInputModal(true);
      }
    } catch (error) {
      if (__DEV__) console.error('Camera error:', error);
      Alert.alert('Error', 'Failed to open camera. Please try again.');
    }
  };

  const pickFromGalleryForIngredient = async () => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        allowsEditing: false,
        aspect: [4, 3],
        quality: 0.8,
        allowsMultipleSelection: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        if (__DEV__) console.log('Photo selected from gallery for ingredient:', result.assets[0]);
        setPendingPhoto(result.assets[0]);
        setPhotoInputText('');
        setShowPhotoInputModal(true);
      }
    } catch (error) {
      if (__DEV__) console.error('Gallery error:', error);
      Alert.alert('Error', 'Failed to open photo library. Please try again.');
    }
  };

  // Dedicated function for analyzing photos to add ingredients (bypasses full meal analysis)
  const analyzePhotoForIngredients = async (photo, description) => {
    if (!isPremium) {
      showPaywall();
      return { success: false, error: 'Premium required' };
    }
    try {
      if (__DEV__) console.log('🔄 Starting photo analysis for ingredients...', { photo, description });

      // Check usage limits first
      const canCallAI = await UsageService.canMakeAICall(userId);
      if (!canCallAI) {
        Alert.alert('Daily Limit Reached', 'AI Daily Limit Reached (35/35). Please try again tomorrow.');
        return { success: false };
      }

      // Step 1: Upload photo to Supabase Storage to get public URL
      if (__DEV__) console.log('📤 Step 1: Uploading photo to Supabase Storage...');

      const photoUri = photo.uri;
      if (!photoUri) {
        throw new Error('No photo URI provided');
      }

      // Generate a temporary meal ID for the upload
      const tempMealId = 'temp-ingredient-' + Date.now();

      // Upload image to get public URL
      const publicImageUrl = await uploadImageToSupabase(photoUri, userId, tempMealId);
      if (__DEV__) console.log('✅ Image uploaded, public URL:', publicImageUrl);

      // Step 2: Use the existing GPT-4o analysis method which handles both vision and nutrition
      if (__DEV__) console.log('📸 Step 2: Analyzing image with GPT-4o...');
      const nutritionEstimation = await AIMealAnalysisService.analyzeMealWithGPT4o(description || '', [publicImageUrl]);
      if (__DEV__) console.log('✅ Nutrition estimation complete:', nutritionEstimation);

      if (!nutritionEstimation.success || !nutritionEstimation.ingredients || nutritionEstimation.ingredients.length === 0) {
        if (__DEV__) console.error('❌ Nutrition estimation failed:', nutritionEstimation);
        throw new Error('GPT nutrition estimation failed - no ingredients returned');
      }

      // Step 4: Enrich ingredients with nutrition data
      if (__DEV__) console.log('🔍 Step 4: Enriching ingredients with nutrition...');
      const enrichedIngredients = await AIMealAnalysisService.enrichIngredientsWithNutrition(nutritionEstimation.ingredients);
      if (__DEV__) console.log('✅ Ingredients enriched:', enrichedIngredients.length, 'items');

      // Record successful AI call
      await UsageService.recordAICall(userId);
      refreshUsage();

      return {
        success: true,
        ingredients: enrichedIngredients
      };

    } catch (error) {
      console.error('❌ Photo analysis for ingredients failed:', error);
      throw error;
    }
  };

  // Add custom food
  const addCustomFood = async () => {
    if (!newFood.name.trim()) {
      Alert.alert('Error', 'Please enter a food name');
      return;
    }

    if (!newFood.serving_size.trim()) {
      Alert.alert('Error', 'Please enter a serving size');
      return;
    }

    const fields = ['calories', 'protein', 'carbs', 'fat'];
    for (let field of fields) {
      if (!newFood[field].trim()) {
        Alert.alert('Error', `Please enter ${field}`);
        return;
      }
    }

    try {
      // Test database connection first
      const connectionTest = await FoodDatabaseService.testConnection();
      if (!connectionTest.success) {
        Alert.alert('Connection Error', `Database connection failed: ${connectionTest.error}`);
        return;
      }

      // Convert serving size to grams
      const servingWeightGrams = convertServingSizeToGrams(newFood.serving_size);

      // Determine storage method based on serving size input
      // Determine storage method based on serving size input
      const inputLower = newFood.serving_size.toLowerCase();

      // Check for explicit weight units
      const isWeightBased = inputLower.includes('g') || inputLower.includes('oz') || inputLower.includes('ml') || inputLower.includes('l');

      // Check for explicit "fixed" units (burger, slice, etc.)
      const isExplicitFixedUnit =
        inputLower.includes('slice') ||
        inputLower.includes('piece') ||
        inputLower.includes('bar') ||
        inputLower.includes('cookie') ||
        inputLower.includes('burger') ||
        inputLower.includes('cup') ||
        inputLower.includes('muffin') ||
        inputLower.includes('tbsp') ||
        inputLower.includes('tsp') ||
        inputLower.includes('serving');

      // Extract numeric value to help with heuristic
      const numericMatch = newFood.serving_size.match(/^[\d.]+/);
      const numericValue = numericMatch ? parseFloat(numericMatch[0]) : 0;

      // Logic:
      // 1. If explicit unit present -> use that type.
      // 2. If NO unit (just a number):
      //    - If > 5 -> assume grams (per_100g).
      //    - If <= 5 -> assume count (per_serving).

      let isFixedUnit = false;
      if (isExplicitFixedUnit) {
        isFixedUnit = true;
      } else if (isWeightBased) {
        isFixedUnit = false;
      } else {
        // Ambiguous Case (e.g. "100", "1")
        // If number >= 3, assume it's grams (weight)
        if (numericValue >= 3) {
          isFixedUnit = false;
        } else {
          // If number < 3 (e.g. 1, 2), assume it's a count (fixed unit)
          isFixedUnit = true;
        }
      }

      let foodData;

      if (isFixedUnit) {
        // STORE AS PER SERVING
        foodData = {
          name: newFood.name.trim(),
          calories: Number(newFood.calories),
          protein: Number(newFood.protein),
          carbs: Number(newFood.carbs),
          fat: Number(newFood.fat),
          fiber: 0,
          sugar: 0,
          sodium: 0,
          cholesterol: 0,
          saturated_fat: 0,
          serving_weight_grams: servingWeightGrams || 100,
          // Extract text part only: "1 Burger" -> "Burger", "1" -> "serving"
          serving_unit: newFood.serving_size.replace(/^[\d.]+\s*/, '').trim() || 'serving',
          serving_qty: 1,
          brand_name: null,
          photo_url: null,
          macros_stored_as: 'per_serving',
          serving_type: 'per_serving',
          serving_detection: 'FIXED_SERVING'
        };
        if (__DEV__) console.log('✅ Storing manual food (Refined) as FIXED UNIT:', foodData);

      } else {
        // STORE AS PER 100G
        const servingRatio = servingWeightGrams / 100;
        const caloriesPer100g = parseFloat(newFood.calories) / servingRatio;
        const proteinPer100g = parseFloat(newFood.protein) / servingRatio;
        const carbsPer100g = parseFloat(newFood.carbs) / servingRatio;
        const fatPer100g = parseFloat(newFood.fat) / servingRatio;

        foodData = {
          name: newFood.name.trim(),
          calories: Math.round(caloriesPer100g),
          protein: Math.round(proteinPer100g * 10) / 10,
          carbs: Math.round(carbsPer100g * 10) / 10,
          fat: Math.round(fatPer100g * 10) / 10,
          fiber: 0,
          sugar: 0,
          sodium: 0,
          cholesterol: 0,
          saturated_fat: 0,
          serving_weight_grams: servingWeightGrams,
          serving_unit: 'g',
          serving_qty: 1,
          brand_name: null,
          photo_url: null,
          source: 'manual_search',
          macros_stored_as: 'per_100g'
        };
        if (__DEV__) console.log('✅ Storing manual food (Refined) as PER 100g:', foodData);
      }

      const addedFood = await FoodDatabaseService.addFood(foodData);
      console.log(`✅ Saved "${newFood.name}" to database from refined meal analysis`);

      // Add to ingredients list (use original serving-size macros for display)
      // Ensure food_id is set for snapshot model (will be used when saving meal)
      const ingredientForMeal = {
        ...addedFood,
        name: addedFood.name || newFood.name.trim(),
        calories: parseFloat(newFood.calories), // Use original serving-size values
        protein: parseFloat(newFood.protein),
        carbs: parseFloat(newFood.carbs),
        fat: parseFloat(newFood.fat),
        portionGrams: servingWeightGrams,
        serving_unit: foodData.serving_unit,
        food_id: addedFood.id || addedFood.food_id || null, // Set food_id for snapshot
        barcode: addedFood.barcode || null
      };
      addIngredientToList(ingredientForMeal);

      // Reset form and close modal
      setNewFood({ name: '', serving_size: '', calories: '', protein: '', carbs: '', fat: '' });
      setShowAddCustomFoodModal(false);

      Alert.alert('Success', 'Food added successfully!');
    } catch (error) {
      console.error('Error adding food:', error);
      Alert.alert('Error', 'Failed to add food. Please try again.');
    }
  };

  // convertServingSizeToGrams is now imported from utils/mealAnalysisHelpers

  const saveMeal = async () => {
    if (isSaving) return;
    try {
      setIsSaving(true);
      // Calculate meal date using helper function
      const mealDate = calculateMealDate();
      const now = new Date().toTimeString().split(' ')[0]; // HH:MM:SS format

      if (__DEV__) {
        console.log(editingMealId ? '✏️ Updating meal in meal_history...' : '💾 Saving meal to meal_history (snapshot model)...');
        console.log('Meal name:', mealName, 'Date:', mealDate, 'Ingredients:', ingredients.length);
        if (editingMealId) {
          console.log('Edit mode: meal_id:', editingMealId, 'originalDate:', originalDate);
        }
      }

      // Ensure ingredients are properly formatted before saving
      const formattedIngredients = ingredients.map(normalizeIngredientForSave);

      // If editingMealId exists, we're in edit mode - update existing meal
      const saveResult = await saveConfirmedMeal(
        userId,
        mealName,
        formattedIngredients,
        mealDate,
        now,
        null, // mealLogId no longer used in snapshot model
        editingMealId || null, // Pass editingMealId if in edit mode
        originalDate || null // Pass originalDate to preserve created_at when updating
      );

      if (!saveResult.success) {
        throw new Error(saveResult.error);
      }

      if (__DEV__) console.log('✅ Save successful, refreshing data and navigating to Nutrition...');

      // Explicitly refresh user data (stats, calories, etc)
      await refreshData();

      // Trigger achievement check for nutrition
      refreshBadges('nutrition').catch(e => console.error('🏅 [Badges] Trigger failed:', e));


      // Navigate back to the main screen (this will automatically go to the correct tab)
      navigation.popToTop();

    } catch (error) {
      console.error('❌ Save failed:', error);
      Alert.alert('Error', 'Failed to save meal: ' + error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const renderAnalyzingStep = () => (
    <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
      <AIProcessingOverlay
        isVisible={currentStep === 'analyzing'}
        onCancel={() => {
          // Cancel analysis - go back
          setCurrentStep('error');
          Alert.alert('Analysis Cancelled', 'The AI analysis was cancelled.');
        }}
      />
    </View>
  );

  const renderEditingStep = () => {
    if (__DEV__) {
      console.log('🎨 renderEditingStep called - ingredients:', ingredients.length, 'mealName:', mealName);
    }

    // Early return if ingredients are not ready (shouldn't happen, but safety check)
    if (ingredients.length === 0 && editingMealId) {
      if (__DEV__) console.log('⚠️ Edit mode but no ingredients - showing loading');
      return (
        <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
          <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.loadingText, { color: colors.text }]}>Loading meal...</Text>
          </View>
        </SafeAreaView>
      );
    }

    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={[styles.header, { paddingTop: Math.max(insets.top, 20), flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
            <Text style={[styles.title, { color: colors.text }]}>Review & Adjust</Text>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <TouchableOpacity onPress={() => setShowMeasurementHelper(true)} style={{ padding: 8 }}>
                <MaterialCommunityIcons name="ruler" size={24} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowInfoModal(true)} style={{ padding: 8 }}>
                <Ionicons name="information-circle-outline" size={24} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Meal Name */}
          <View style={[styles.section, { backgroundColor: colors.surface }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Meal Name</Text>
            <TextInput
              style={[styles.mealNameInput, {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.background
              }]}
              value={mealName}
              onChangeText={setMealName}
              placeholder="Enter meal name"
              placeholderTextColor={colors.textSecondary}
            />
          </View>

          {/* Date Selection */}
          <View style={[styles.section, { backgroundColor: colors.surface, paddingBottom: 16 }]}>
            <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 12 }]}>Meal Date</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dateScrollContainer}
            >
              {editingMealId && originalDate && (
                <TouchableOpacity
                  style={[
                    styles.dateCard,
                    { backgroundColor: colors.background, borderColor: colors.border },
                    selectedDate === 'original' && { backgroundColor: colors.primary, borderColor: colors.primary }
                  ]}
                  onPress={() => setSelectedDate('original')}
                >
                  <Text style={[styles.dateCardMonth, { color: selectedDate === 'original' ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]}>
                    Original
                  </Text>
                  <Text style={[styles.dateCardDay, { color: selectedDate === 'original' ? '#ffffff' : colors.text }]}>
                    {new Date(originalDate).getDate()}
                  </Text>
                  <Text style={[styles.dateCardWeekday, { color: selectedDate === 'original' ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]}>
                    {new Date(originalDate).toLocaleDateString('en-US', { weekday: 'short' })}
                  </Text>
                </TouchableOpacity>
              )}

              {dateOptions.map((date) => (
                <TouchableOpacity
                  key={date.id}
                  style={[
                    styles.dateCard,
                    { backgroundColor: colors.background, borderColor: colors.border },
                    selectedDate === date.id && { backgroundColor: colors.primary, borderColor: colors.primary }
                  ]}
                  onPress={() => setSelectedDate(date.id)}
                >
                  <Text style={[styles.dateCardMonth, { color: selectedDate === date.id ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]}>
                    {date.month}
                  </Text>
                  <Text style={[styles.dateCardDay, { color: selectedDate === date.id ? '#ffffff' : colors.text }]}>
                    {date.dayNum}
                  </Text>
                  <Text style={[styles.dateCardWeekday, { color: selectedDate === date.id ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]}>
                    {date.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {selectedDate === 'original' && originalDate && (
              <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 12, textAlign: 'center' }}>
                Preserving original date: {new Date(originalDate).toLocaleDateString('en-US', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric'
                })}
              </Text>
            )}
          </View>

          {/* Ingredients */}
          <View style={[styles.section, { backgroundColor: colors.surface }]}>
            <View style={styles.ingredientsHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text, fontSize: 16, fontWeight: '600' }]}>Ingredients</Text>
              <TouchableOpacity
                onPress={() => {
                  refreshUsage();
                  setShowAddIngredientModal(true);
                }}
                style={[styles.addIngredientButton, {
                  backgroundColor: colors.primary,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 20,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.2,
                  shadowRadius: 4,
                  elevation: 3
                }]}
              >
                <Ionicons name="add-circle" size={20} color="#ffffff" />
                <Text style={[styles.addIngredientText, { color: '#ffffff', fontWeight: '600' }]}>Add Ingredient</Text>
              </TouchableOpacity>
            </View>
            {ingredients.length > 0 ? ingredients.map((ingredient, index) => {
              // Safety check - ensure ingredient has required properties
              if (!ingredient || !ingredient.name) {
                console.warn('⚠️ Invalid ingredient at index', index, ingredient);
                return null;
              }

              // Ensure portionGrams is a valid number
              const portionGrams = ingredient.portionGrams || 0;

              // Determine if this is a per-serving item
              // Robust check: respects explicit flags OR non-weight units
              const unit = ingredient.serving_unit || '';
              const isWeightUnit = /^(g|gram|grams|oz|ml|l)$/i.test(unit);

              const isPerServing = ((ingredient.serving_type === 'per_serving' && (ingredient.serving_detection === 'FIXED_SERVING' || ingredient.serving_detection === 'SINGLE_UNIT')) ||
                (ingredient.macros_stored_as === 'per_serving')) ||
                (ingredient.serving_weight_grams <= 1 && !isWeightUnit);

              return (
                <View key={ingredient.id || `ingredient-${index}`} style={[styles.ingredientCard, { borderColor: colors.border }, portionGrams === 0 && styles.removedCard]}>
                  <View style={styles.ingredientHeader}>
                    <Text style={[styles.ingredientName, { color: colors.text }, portionGrams === 0 && styles.removedText]}>
                      {ingredient.name}
                    </Text>
                    <Text style={[styles.confidence, { color: colors.textSecondary }]}>
                      {Math.round((ingredient.confidence || 1.0) * 100)}% confidence
                    </Text>
                  </View>

                  {portionGrams === 0 && (
                    <Text style={[styles.removedMessage, { color: colors.error }]}>
                      🚫 Removed from meal
                    </Text>
                  )}

                  {/* Removed Fixed serving tag as it is redundant for manual entries */}

                  <View style={styles.ingredientDetails}>
                    <View style={styles.portionRow}>
                      <Text style={[styles.portionText, { color: colors.textSecondary }, portionGrams === 0 && styles.removedText]}>
                        {portionGrams === 0 ? 'Removed' : (
                          (() => {
                            // Display Logic:
                            // If it's a weight unit, show 'g'.
                            // If it's ANYTHING else (burger, serving, slice, cup), show that unit.
                            if (!isWeightUnit) {
                              // Custom unit display
                              const displayUnit = unit || 'serving';
                              return `Portion: ${portionGrams} ${displayUnit}${portionGrams !== 1 && displayUnit === 'serving' ? 's' : ''}`;
                            } else {
                              // Weight display
                              return `Portion: ${portionGrams}g`;
                            }
                          })()
                        )}
                      </Text>
                      <TouchableOpacity
                        style={styles.editButton}
                        onPress={() => startManualPortionEdit(index)}
                      >
                        <Ionicons name="pencil" size={16} color={colors.primary} />
                      </TouchableOpacity>
                    </View>
                    {portionGrams > 0 && (() => {
                      const nutrition = getNutrition(ingredient);
                      const calories = Math.round(nutrition.calories || 0);
                      const protein = Math.round((nutrition.protein || 0) * 10) / 10;
                      const carbs = Math.round((nutrition.carbs || 0) * 10) / 10;
                      const fat = Math.round((nutrition.fat || 0) * 10) / 10;
                      return (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                            {/* Calories */}
                            <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>{calories} <Text style={{ fontSize: 10, fontWeight: '400', color: colors.textSecondary }}>kcal</Text></Text>
                            </View>
                            {/* Protein */}
                            <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: isDarkMode ? '#60a5fa' : '#2563eb' }}>{protein}p</Text>
                            </View>
                            {/* Carbs */}
                            <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: isDarkMode ? '#34d399' : '#059669' }}>{carbs}c</Text>
                            </View>
                            {/* Fat */}
                            <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
                              <Text style={{ fontSize: 12, fontWeight: '600', color: isDarkMode ? '#fbbf24' : '#d97706' }}>{fat}f</Text>
                            </View>
                          </View>
                          <TouchableOpacity
                            style={{ padding: 8 }}
                            onPress={() => handleFlagIngredient(ingredient)}
                          >
                            <Ionicons
                              name={ingredient.flagged ? "flag" : "flag-outline"}
                              size={20}
                              color={colors.error}
                            />
                          </TouchableOpacity>
                        </View>
                      );
                    })()}
                  </View>

                  {/* Slider for portion adjustment */}
                  <View style={styles.sliderContainer}>
                    {/* Check if this is a per-serving item */}
                    {isPerServing ? (
                      // Per-serving slider (0-8 servings, 0 = removed)
                      <>
                        <Slider
                          style={styles.slider}
                          minimumValue={0} // 0 = removed
                          maximumValue={8} // 0-8 servings
                          value={Math.min(8, Math.max(0, portionGrams))}
                          onValueChange={(value) => updateIngredientPortion(index, Math.round(value))}
                          minimumTrackTintColor={colors.primary}
                          maximumTrackTintColor={colors.border}
                          thumbStyle={{ backgroundColor: colors.primary }}
                        />
                        <View style={styles.portionControls}>
                          <TouchableOpacity
                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                            onPress={() => updateIngredientPortion(index, Math.max(0, portionGrams - 1))}
                          >
                            <Ionicons name="remove" size={20} color={colors.text} />
                          </TouchableOpacity>

                          <Text style={[styles.sliderValue, { color: colors.textSecondary }]}>
                            {portionGrams === 0 ? 'Removed' : `${Math.round(portionGrams)} serving${Math.round(portionGrams) !== 1 ? 's' : ''}`}
                          </Text>

                          <TouchableOpacity
                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                            onPress={() => updateIngredientPortion(index, Math.min(8, portionGrams + 1))}
                          >
                            <Ionicons name="add" size={20} color={colors.text} />
                          </TouchableOpacity>
                        </View>
                      </>
                    ) : (
                      // Per-100g slider (0-500g)
                      <>
                        <Slider
                          style={styles.slider}
                          minimumValue={0} // Allow 0g portions
                          maximumValue={500}
                          value={Math.min(500, Math.max(0, portionGrams))}
                          onValueChange={(value) => updateIngredientPortion(index, Math.round(value))}
                          minimumTrackTintColor={colors.primary}
                          maximumTrackTintColor={colors.border}
                          thumbStyle={{ backgroundColor: colors.primary }}
                        />
                        <View style={styles.portionControls}>
                          <TouchableOpacity
                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                            onPress={() => updateIngredientPortion(index, Math.max(0, portionGrams - 1))}
                          >
                            <Ionicons name="remove" size={20} color={colors.text} />
                          </TouchableOpacity>

                          <Text style={[styles.sliderValue, { color: colors.textSecondary }]}>
                            {Math.round(portionGrams)}g
                          </Text>

                          <TouchableOpacity
                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                            onPress={() => updateIngredientPortion(index, Math.min(500, portionGrams + 1))}
                          >
                            <Ionicons name="add" size={20} color={colors.text} />
                          </TouchableOpacity>
                        </View>
                      </>
                    )}
                  </View>
                </View>
              );
            }) : (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No ingredients loaded
              </Text>
            )}

            {/* Additional Add Ingredient Button Below List */}
            <View style={styles.bottomAddIngredientContainer}>
              <TouchableOpacity
                onPress={() => setShowAddIngredientModal(true)}
                style={[styles.addIngredientButton, {
                  backgroundColor: colors.primary,
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderRadius: 20,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.2,
                  shadowRadius: 4,
                  elevation: 3,
                  alignSelf: 'center'
                }]}
              >
                <Ionicons name="add-circle" size={22} color="#ffffff" />
                <Text style={[styles.addIngredientText, { color: '#ffffff', fontWeight: '600', fontSize: 16 }]}>Add Another Ingredient</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Manual Portion Input Modal */}
          {editingPortionIndex !== null && (
            <View style={styles.modalOverlay}>
              <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Enter Portion (grams)
                </Text>
                <TextInput
                  style={[styles.modalInput, {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.background
                  }]}
                  value={manualPortionInput}
                  onChangeText={setManualPortionInput}
                  keyboardType="numeric"
                  placeholder="Enter grams (0-9999)"
                  placeholderTextColor={colors.textSecondary}
                  autoFocus
                />
                <View style={styles.modalButtons}>
                  <TouchableOpacity
                    style={[styles.modalButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    onPress={cancelManualPortion}
                  >
                    <Text style={[styles.modalButtonText, { color: colors.text }]}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalButton, { backgroundColor: colors.primary }]}
                    onPress={() => saveManualPortion(editingPortionIndex)}
                  >
                    <Text style={styles.saveButtonText}>Save</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* Total Nutrition */}
          <View style={[styles.section, { backgroundColor: colors.surface }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Total Nutrition</Text>
            <View style={[styles.totalCard, { borderColor: colors.border }]}>
              <View style={styles.nutritionRow}>
                <Text style={[styles.nutritionLabel, { color: colors.textSecondary }]}>Calories:</Text>
                <Text style={[styles.nutritionValue, { color: colors.primary }]}>
                  {totalMacros.calories}
                </Text>
              </View>
              <View style={styles.nutritionRow}>
                <Text style={[styles.nutritionLabel, { color: colors.textSecondary }]}>Protein:</Text>
                <Text style={[styles.nutritionValue, { color: colors.primary }]}>
                  {totalMacros.protein}g
                </Text>
              </View>
              <View style={styles.nutritionRow}>
                <Text style={[styles.nutritionLabel, { color: colors.textSecondary }]}>Carbs:</Text>
                <Text style={[styles.nutritionValue, { color: colors.primary }]}>
                  {totalMacros.carbs}g
                </Text>
              </View>
              <View style={styles.nutritionRow}>
                <Text style={[styles.nutritionLabel, { color: colors.textSecondary }]}>Fat:</Text>
                <Text style={[styles.nutritionValue, { color: colors.primary }]}>
                  {totalMacros.fat}g
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Save and Cancel Buttons */}
        <View style={[styles.buttonContainer, { backgroundColor: colors.background }]}>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.cancelButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => navigation.goBack()}
            >
              <Text style={[styles.cancelButtonText, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveButton, { backgroundColor: isSaving ? colors.border : colors.primary }]}
              onPress={saveMeal}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Text style={styles.saveButtonText}>Save Meal</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Info Modal */}
        <Modal
          visible={showInfoModal}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShowInfoModal(false)}
        >
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' }}>
            <View style={{ width: '85%', backgroundColor: colors.surface, borderRadius: 12, padding: 20 }}>
              <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text, marginBottom: 12 }}>How to use this page</Text>
              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8 }}>
                • Review the ingredients and adjust portions using the +/- buttons or by tapping the pencil icon.
              </Text>
              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8 }}>
                • Add more ingredients using the "Add Ingredient" button.
              </Text>
              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8 }}>
                • Nutrition Legend:
                {'\n'}  <Text style={{ color: isDarkMode ? '#60a5fa' : '#2563eb', fontWeight: 'bold' }}>P</Text> = Protein
                {'\n'}  <Text style={{ color: isDarkMode ? '#34d399' : '#059669', fontWeight: 'bold' }}>C</Text> = Carbs
                {'\n'}  <Text style={{ color: isDarkMode ? '#fbbf24' : '#d97706', fontWeight: 'bold' }}>F</Text> = Fat
              </Text>
              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8 }}>
                • <Text style={{ fontWeight: 'bold' }}>AI Confidence Score:</Text>
                {'\n'}  A percentage (e.g., 95%) showing how certain the AI is about the food and portion. Lower scores may likely need a quick manual check.
              </Text>
              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 20 }}>
                • If you see an inaccurate food item, tap the red flag icon <Ionicons name="flag-outline" size={14} color={colors.error} /> to report it. This helps keep our database clean!
              </Text>
              <TouchableOpacity
                style={{ alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 20, backgroundColor: colors.primary, borderRadius: 20 }}
                onPress={() => setShowInfoModal(false)}
              >
                <Text style={{ fontWeight: 'bold', color: '#fff' }}>Got it</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Measurement Helper Modal */}
        <MeasurementHelper
          visible={showMeasurementHelper}
          onClose={() => setShowMeasurementHelper(false)}
        />

        {/* Add Ingredient Modal */}
        <Modal
          visible={showAddIngredientModal}
          onRequestClose={() => {
            setShowAddIngredientModal(false);
            setSearchQuery('');
            setSearchResults([]);
          }}
          animationType="slide"
          presentationStyle="pageSheet"
        >
          <View style={[styles.modalContainer, { backgroundColor: colors.background }]}>
            {/* Header */}
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setShowAddIngredientModal(false)} style={styles.headerBtn}>
                <Ionicons name="arrow-back" size={28} color={colors.primary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Add Ingredient</Text>
              <TouchableOpacity
                onPress={() => {
                  setShowAddIngredientModal(false);
                  setShowAddCustomFoodModal(true);
                }}
                style={styles.headerBtn}
              >
                <LinearGradient
                  colors={['#D4AF37', '#BF953F']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    alignItems: 'center',
                    justifyContent: 'center',
                    shadowColor: '#D4AF37',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.3,
                    shadowRadius: 4,
                    elevation: 4
                  }}
                >
                  <Ionicons name="add" size={24} color="#1A1A1A" />
                </LinearGradient>
              </TouchableOpacity>
            </View>

            {/* AI Counter */}
            {usageLimits && (
              <View style={styles.modalAiCounter}>
                <Ionicons name="sparkles" size={14} color="#D4AF37" />
                <Text style={styles.modalAiCounterText}>
                  Daily AI: {UsageService.AI_LIMIT - usageLimits.ai_calls_today}/{UsageService.AI_LIMIT} Remaining
                </Text>
              </View>
            )}

            {/* Quick Add Options */}
            <View style={styles.addOptionsSection}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Quick Add</Text>
              <View style={styles.quickAddGrid}>
                {/* Favorites Button */}
                <TouchableOpacity
                  style={[styles.quickAddButton, { backgroundColor: colors.primary }]}
                  onPress={() => {
                    setShowAddIngredientModal(false);
                    navigation.navigate('FavoritesAndRecent', {
                      userId: userId,
                      currentMealData: {
                        mealName,
                        ingredients,
                        totalMacros
                      },
                      isAddingIngredient: true,
                      onIngredientAdded: (newIngredient) => {
                        addIngredientToList(newIngredient);
                      }
                    });
                  }}
                >
                  <Ionicons name="heart" size={24} color="#ffffff" />
                  <Text style={styles.quickAddButtonText}>Favorites</Text>
                </TouchableOpacity>

                {/* AI Analyze Button */}
                <TouchableOpacity
                  style={[styles.quickAddButton, { backgroundColor: colors.primary }, !isPremium && styles.premiumOptionGlow]}
                  onPress={() => {
                    if (!isPremium) {
                      showPaywall();
                      return;
                    }
                    setShowAddIngredientModal(false);
                    navigation.navigate('AnalyzePhoto', {
                      userId: userId,
                      currentMealData: {
                        mealName,
                        ingredients,
                        totalMacros
                      },
                      isAddingIngredient: true,
                      onIngredientAdded: (newIngredient) => {
                        addIngredientToList(newIngredient);
                      }
                    });
                  }}
                >
                  <Ionicons name="sparkles" size={24} color="#ffffff" />
                  <Text style={styles.quickAddButtonText}>AI Analyze</Text>
                  {!isPremium && <Ionicons name="lock-closed" size={16} color="#ffffff" style={{ marginLeft: 6 }} />}
                </TouchableOpacity>

                {/* Barcode Button */}
                <TouchableOpacity
                  style={[styles.quickAddButton, { backgroundColor: colors.primary }]}
                  onPress={() => {
                    setShowAddIngredientModal(false);
                    navigation.navigate('BarcodeScanner', {
                      userId: userId,
                      currentMealData: {
                        mealName,
                        ingredients,
                        totalMacros
                      },
                      isAddingIngredient: true,
                      onIngredientAdded: (newIngredient) => {
                        addIngredientToList(newIngredient);
                      }
                    });
                  }}
                >
                  <Ionicons name="barcode" size={24} color="#ffffff" />
                  <Text style={styles.quickAddButtonText}>Scan Barcode</Text>
                </TouchableOpacity>

                {/* Photo Button */}
                <TouchableOpacity
                  style={[styles.quickAddButton, { backgroundColor: colors.primary }, !isPremium && styles.premiumOptionGlow]}
                  onPress={() => {
                    if (!isPremium) {
                      showPaywall();
                      return;
                    }
                    setShowAddIngredientModal(false);
                    Alert.alert(
                      'Add Photo',
                      'Choose how to add a photo',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Take Photo', onPress: takePhotoForIngredient },
                        { text: 'Choose from Gallery', onPress: pickFromGalleryForIngredient }
                      ]
                    );
                  }}
                >
                  <Ionicons name="camera" size={24} color="#ffffff" />
                  <Text style={styles.quickAddButtonText}>Take Photo with AI</Text>
                  {!isPremium && <Ionicons name="lock-closed" size={16} color="#ffffff" style={{ marginLeft: 6 }} />}
                </TouchableOpacity>
              </View>
            </View>

            {/* Search Input */}
            <View style={styles.searchSection}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Search Foods</Text>
              <View style={[styles.searchInputContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
                <TextInput
                  style={[styles.searchInput, { color: colors.text }]}
                  placeholder="Search for foods..."
                  value={searchQuery}
                  onChangeText={(text) => {
                    setSearchQuery(text);
                    searchFoods(text);
                  }}
                  placeholderTextColor={colors.textSecondary}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearSearchButton}
                    onPress={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                  >
                    <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {isSearching && (
              <View style={styles.searchingIndicator}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.searchingText, { color: colors.textSecondary }]}>Searching...</Text>
              </View>
            )}

            {/* Search Results */}
            <FlatList
              data={searchResults}
              keyExtractor={(item, index) => item.id || `search-${index}-${Date.now()}`}
              style={styles.searchResultsList}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.searchResultItem, { backgroundColor: colors.card }]}
                  onPress={() => addIngredientToList(item)}
                >
                  <View style={styles.searchResultContent}>
                    <Text style={[styles.foodName, { color: colors.text }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={[styles.foodMacros, { color: colors.textSecondary }]}>
                      {item.calories} cal | P: {item.protein}g C: {item.carbs}g F: {item.fat}g
                    </Text>
                    {item.serving_weight_grams > 0 && (
                      <Text style={[styles.servingInfo, { color: colors.textSecondary }]}>
                        {item.serving_weight_grams}g serving
                      </Text>
                    )}
                  </View>
                  <Ionicons name="add-circle-outline" size={24} color={colors.primary} />
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                searchQuery.length > 0 && !isSearching ? (
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                    No foods found. Try adding a custom food!
                  </Text>
                ) : null
              }
            />
          </View>
        </Modal>

        {/* Photo Input Modal for Adding Ingredients */}
        <Modal
          visible={showPhotoInputModal}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowPhotoInputModal(false)}
        >
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={0}
          >
            <View style={[styles.modalOverlay, { backgroundColor: 'rgba(0, 0, 0, 0.5)' }]}>
              <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                  <View style={[styles.photoInputModal, {
                    backgroundColor: colors.background,
                    borderRadius: 16,
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.1,
                    shadowRadius: 8,
                    elevation: 4,
                    width: '85%',
                    maxWidth: 350,
                    flexShrink: 0
                  }]}>
                    <View style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingVertical: 16,
                      paddingHorizontal: 20,
                      width: '100%',
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border
                    }}>
                      <Text style={{
                        color: colors.text,
                        fontSize: 18,
                        fontWeight: '600',
                        flex: 1,
                        marginRight: 12
                      }}>Add Photo Description</Text>
                      <TouchableOpacity
                        onPress={() => setShowPhotoInputModal(false)}
                        style={{
                          backgroundColor: colors.surface,
                          borderRadius: 20,
                          padding: 8
                        }}
                      >
                        <Ionicons name="close" size={20} color={colors.textSecondary} />
                      </TouchableOpacity>
                    </View>

                    <View style={{
                      paddingTop: 20,
                      paddingBottom: 20,
                      paddingHorizontal: 20,
                      width: '100%',
                      flexShrink: 0
                    }}>
                      <View style={{
                        backgroundColor: colors.background,
                        borderRadius: 16,
                        borderWidth: 0.5,
                        borderColor: colors.border,
                        height: 120,
                        width: '100%',
                        overflow: 'hidden',
                        flexShrink: 0,
                        flexGrow: 0
                      }}>
                        <ScrollView
                          style={{ flex: 1 }}
                          contentContainerStyle={{ flexGrow: 1 }}
                          nestedScrollEnabled={true}
                        >
                          <TextInput
                            style={{
                              color: colors.text,
                              fontSize: 16,
                              paddingHorizontal: 20,
                              paddingVertical: 16,
                              minHeight: 120,
                              width: '100%',
                              textAlignVertical: 'top',
                              backgroundColor: 'transparent'
                            }}
                            placeholder="Any additional information for the AI..."
                            placeholderTextColor={colors.textSecondary}
                            value={photoInputText}
                            onChangeText={setPhotoInputText}
                            multiline
                            scrollEnabled={false}
                            returnKeyType="done"
                            blurOnSubmit={true}
                            onSubmitEditing={Keyboard.dismiss}
                            onContentSizeChange={(e) => {
                              // Prevent auto-resize by keeping container fixed
                            }}
                          />
                        </ScrollView>
                      </View>

                      <View style={{
                        flexDirection: 'row',
                        gap: 12,
                        marginTop: 20,
                        width: '100%',
                        flexShrink: 0
                      }}>
                        <TouchableOpacity
                          style={{
                            flex: 1,
                            backgroundColor: 'transparent',
                            borderWidth: 1,
                            borderColor: colors.border,
                            borderRadius: 12,
                            paddingVertical: 14,
                            paddingHorizontal: 20,
                            alignItems: 'center',
                            minHeight: 48,
                            flexShrink: 0
                          }}
                          onPress={() => {
                            setShowPhotoInputModal(false);
                            setPendingPhoto(null);
                            setPhotoInputText('');
                          }}
                        >
                          <Text style={{
                            color: colors.textSecondary,
                            fontWeight: '500',
                            fontSize: 16
                          }}>Cancel</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={{
                            flex: 1,
                            backgroundColor: colors.primary,
                            minHeight: 48,
                            flexShrink: 0,
                            borderWidth: 0,
                            borderRadius: 12,
                            paddingVertical: 14,
                            paddingHorizontal: 20,
                            alignItems: 'center'
                          }}
                          onPress={async () => {
                            try {
                              // Close the photo input modal first
                              setShowPhotoInputModal(false);
                              setPendingPhoto(null);
                              setPhotoInputText('');

                              // Show loading state for photo analysis
                              setIsAddingIngredients(true);
                              setCurrentStep('analyzing');
                              setLoading(true);
                              setError(null);

                              // Record AI call
                              await UsageService.recordAICall(userId);
                              await refreshUsage();

                              if (__DEV__) console.log('🔄 Starting photo analysis for additional ingredients...');

                              // Use the dedicated photo analysis function
                              const aiResult = await analyzePhotoForIngredients(pendingPhoto, photoInputText);

                              if (aiResult.success && aiResult.ingredients) {
                                if (__DEV__) console.log('✅ New ingredients to add from photo:', aiResult.ingredients);

                                // Add new ingredients to existing list
                                const newIngredients = aiResult.ingredients.map((ingredient, index) => {
                                  const ing = {
                                    ...ingredient,
                                    id: ingredient.id || `photo-${Date.now()}-${index}-${Math.random()}`,
                                  };
                                  // Ensure proper nutrition data structure
                                  if (!ing.nutrition) {
                                    ing.nutrition = {
                                      calories: ingredient.calories || 0,
                                      protein: ingredient.protein || 0,
                                      carbs: ingredient.carbs || 0,
                                      fat: ingredient.fat || 0
                                    };
                                  }
                                  if (typeof ing.confidence === 'undefined') {
                                    ing.confidence = 1.0;
                                  }
                                  return ing;
                                });

                                setIngredients(prev => [...prev, ...newIngredients]);
                                calculateTotalMacros();

                                // Return to editing step
                                setCurrentStep('editing');
                                setLoading(false);
                                setIsAddingIngredients(false);

                                Alert.alert('Success', 'New ingredients added to your meal!');
                              } else {
                                throw new Error('Failed to analyze photo - no ingredients returned');
                              }
                            } catch (error) {
                              console.error('❌ Failed to analyze photo:', error);
                              setError('Failed to analyze photo: ' + error.message);
                              setCurrentStep('error');
                              setLoading(false);
                              setIsAddingIngredients(false);
                            }
                          }}
                        >
                          <Text style={{
                            color: '#ffffff',
                            fontWeight: '600',
                            fontSize: 16
                          }}>Analyze</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Add Custom Food Modal */}
        <Modal
          visible={showAddCustomFoodModal}
          onRequestClose={() => {
            setShowAddCustomFoodModal(false);
            setNewFood({ name: '', serving_size: '', calories: '', protein: '', carbs: '', fat: '' });
          }}
          animationType="slide"
          presentationStyle="pageSheet"
        >
          <KeyboardAvoidingView
            style={{ flex: 1, backgroundColor: colors.background }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
          >
            <View style={[styles.modal, { backgroundColor: colors.background }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Add Custom Food</Text>

              <TextInput
                style={[styles.input, {
                  backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                  color: colors.text,
                  borderColor: isDarkMode ? '#404040' : colors.border,
                  borderWidth: 1,
                }]}
                placeholder="Food Name"
                value={newFood.name}
                onChangeText={(text) => setNewFood({ ...newFood, name: text })}
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <TextInput
                style={[styles.input, {
                  backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                  color: colors.text,
                  borderColor: isDarkMode ? '#404040' : colors.border,
                  borderWidth: 1,
                }]}
                placeholder="Serving Size (e.g., 200g, 1 cup, 100ml)"
                value={newFood.serving_size}
                onChangeText={(text) => setNewFood({ ...newFood, serving_size: text })}
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <TextInput
                style={[styles.input, {
                  backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                  color: colors.text,
                  borderColor: isDarkMode ? '#404040' : colors.border,
                  borderWidth: 1,
                }]}
                placeholder="Calories"
                value={newFood.calories}
                onChangeText={(text) => setNewFood({ ...newFood, calories: text })}
                keyboardType="numeric"
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <TextInput
                style={[styles.input, {
                  backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                  color: colors.text,
                  borderColor: isDarkMode ? '#404040' : colors.border,
                  borderWidth: 1,
                }]}
                placeholder="Protein (g)"
                value={newFood.protein}
                onChangeText={(text) => setNewFood({ ...newFood, protein: text })}
                keyboardType="numeric"
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <TextInput
                style={[styles.input, {
                  backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                  color: colors.text,
                  borderColor: isDarkMode ? '#404040' : colors.border,
                  borderWidth: 1,
                }]}
                placeholder="Carbs (g)"
                value={newFood.carbs}
                onChangeText={(text) => setNewFood({ ...newFood, carbs: text })}
                keyboardType="numeric"
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <TextInput
                style={[styles.input, {
                  backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                  color: colors.text,
                  borderColor: isDarkMode ? '#404040' : colors.border,
                  borderWidth: 1,
                }]}
                placeholder="Fat (g)"
                value={newFood.fat}
                onChangeText={(text) => setNewFood({ ...newFood, fat: text })}
                keyboardType="numeric"
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <View style={styles.modalButtonContainer}>
                <TouchableOpacity
                  style={[styles.modalButton, { backgroundColor: '#D4AF37', marginRight: 8 }]}
                  onPress={addCustomFood}
                >
                  <Text style={[styles.modalButtonText, { color: '#fff' }]}>Add Food</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalCancelButton, { backgroundColor: colors.card }]}
                  onPress={() => {
                    setShowAddCustomFoodModal(false);
                    setNewFood({ name: '', serving_size: '', calories: '', protein: '', carbs: '', fat: '' });
                  }}
                >
                  <Text style={[styles.modalCancelButtonText, { color: colors.text }]}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </SafeAreaView >
    );
  };

  const renderErrorStep = () => (
    <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
      <Ionicons name="alert-circle" size={64} color={colors.error} />
      <Text style={[styles.errorText, { color: colors.text }]}>
        Analysis Failed
      </Text>
      <Text style={[styles.errorSubtext, { color: colors.textSecondary }]}>
        {error}
      </Text>

      <View style={styles.errorButtonContainer}>
        <TouchableOpacity
          style={[styles.exitButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => navigation.goBack()}
        >
          <Text style={[styles.exitButtonText, { color: colors.text }]}>Exit</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={startAnalysis}
        >
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  // Render based on current step
  if (__DEV__) {
    console.log('🎨 Rendering component - currentStep:', currentStep, 'loading:', loading, 'ingredients count:', ingredients.length);
  }

  switch (currentStep) {
    case 'analyzing':
      return renderAnalyzingStep();
    case 'editing':
      return renderEditingStep();
    case 'error':
      return renderErrorStep();
    default:
      return renderAnalyzingStep();
  }
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  header: {
    padding: 20,
    paddingBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    marginBottom: 20,
  },
  searchButton: {
    padding: 8,
  },
  section: {
    margin: 20,
    marginTop: 0,
    padding: 20,
    borderRadius: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
  },
  mealNameInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  dateScrollContainer: {
    paddingRight: 20,
    gap: 10,
  },
  dateCard: {
    width: 80,
    height: 90,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  dateCardMonth: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  dateCardDay: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  dateCardWeekday: {
    fontSize: 12,
    fontWeight: '500',
  },
  dateDisplayText: {
    fontSize: 16,
    fontWeight: '500',
    marginTop: 8,
  },
  dateHintText: {
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 4,
    opacity: 0.7,
  },
  ingredientCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
  },
  removedCard: {
    opacity: 0.6,
    borderColor: '#ef4444',
    backgroundColor: '#fde6e6',
  },
  removedText: {
    textDecorationLine: 'line-through',
    opacity: 0.7,
  },
  removedMessage: {
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
    fontWeight: '600',
  },
  ingredientHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  ingredientName: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },
  confidence: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  ingredientDetails: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  portionInput: {
    flex: 1,
  },
  portionLabel: {
    fontSize: 12,
    marginBottom: 4,
  },
  portionText: {
    fontSize: 14,
    marginBottom: 4,
  },
  nutritionText: {
    fontSize: 14,
    marginBottom: 8,
  },
  sliderContainer: {
    marginTop: 8,
  },
  slider: {
    width: '100%',
    height: 40,
  },
  sliderValue: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  portionControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    gap: 12,
  },
  arrowButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  portionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
  },
  editButton: {
    padding: 4,
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  modalContent: {
    width: '80%',
    padding: 24,
    borderRadius: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalInput: {
    width: '100%',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  modalButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  totalCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
  },
  nutritionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  nutritionLabel: {
    fontSize: 16,
    fontWeight: '500',
  },
  nutritionValue: {
    fontSize: 16,
    fontWeight: '600',
  },
  buttonContainer: {
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  saveButton: {
    flex: 1,
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingText: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
    textAlign: 'center',
  },
  loadingSubtext: {
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 20,
    fontWeight: 'bold',
    marginTop: 16,
    textAlign: 'center',
  },
  errorSubtext: {
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
    marginBottom: 24,
  },
  errorButtonContainer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  retryButton: {
    padding: 12,
    borderRadius: 8,
    paddingHorizontal: 24,
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  exitButton: {
    padding: 12,
    borderRadius: 8,
    paddingHorizontal: 24,
    borderWidth: 1,
  },
  exitButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  ingredientsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  addIngredientButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
  },
  addIngredientText: {
    fontSize: 15,
    fontWeight: '600',
  },
  bottomAddIngredientContainer: {
    marginTop: 20,
    marginBottom: 10,
    alignItems: 'center',
  },
  modalContainer: {
    flex: 1,
  },
  addOptionsSection: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  quickAddGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 8,
  },
  quickAddButton: {
    flex: 1,
    minWidth: '45%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    gap: 8,
  },
  quickAddButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#ffffff',
  },
  barcodeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginTop: 8,
    gap: 8,
  },
  barcodeButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#ffffff',
  },
  photoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginTop: 8,
    gap: 8,
  },
  photoButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#ffffff',
  },
  photoInputModal: {
    backgroundColor: '#fff',
    borderRadius: 24,
    margin: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
    overflow: 'hidden',
  },
  modalSubtitle: {
    fontSize: 15,
    marginBottom: 20,
    textAlign: 'center',
    lineHeight: 22,
    color: '#64748b',
  },
  modalTextInput: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 16,
    fontSize: 16,
    color: '#2d3436',
    backgroundColor: '#f8fafc',
    minHeight: 80,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 28,
  },
  confirmButton: {
    backgroundColor: '#D4AF37',
    borderWidth: 0,
  },
  confirmButtonText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 16,
  },
  closeModalButton: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 0, // Reset padding top for header alignment
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    height: 70, // Increased height for better spacing
    width: '100%',
    marginTop: 10, // Add margin top to push down from safe area/handle
  },
  headerBtn: {
    padding: 8,
  },
  searchSection: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  searchInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 8,
    borderWidth: 1,
  },
  searchIcon: {
    marginRight: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 0,
  },
  clearSearchButton: {
    padding: 8,
  },
  searchingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  searchingText: {
    marginLeft: 8,
  },
  searchResultsList: {
    flex: 1,
    paddingHorizontal: 16,
  },
  searchResultItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 8,
  },
  searchResultContent: {
    flex: 1,
    marginRight: 12,
  },
  foodName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  foodMacros: {
    fontSize: 12,
  },
  servingInfo: {
    fontSize: 10,
    marginTop: 4,
  },
  emptyText: {
    textAlign: 'center',
    marginTop: 20,
  },
  modal: {
    flex: 1,
    padding: 20,
  },
  input: {
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 16,
  },
  modalButtonContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 20,
  },
  modalCancelButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  modalCancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  servingTypeText: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  servingReasonText: {
    fontSize: 10,
    fontStyle: 'italic',
  },
  modalAiCounter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(212, 175, 55, 0.1)',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginHorizontal: 20,
    marginTop: 16,
    marginBottom: 8,
    gap: 6,
  },
  modalAiCounterText: {
    color: '#D4AF37',
    fontSize: 13,
    fontWeight: '600',
  }
});

export default RefinedMealAnalysisScreen; 