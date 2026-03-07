import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { FoodDatabaseService } from '../services/FoodDatabaseService';
import { supabase } from '../supabaseClient';
import Slider from '@react-native-community/slider';

// Convert serving size to grams for macro calculations
const convertServingSizeToGrams = (servingSize) => {
  if (!servingSize || typeof servingSize !== 'string') return 100;

  const input = servingSize.toLowerCase().trim();

  // First try to match with unit (e.g., "60g", "100ml", "1 cup")
  const matchWithUnit = input.match(/^([\d.]+)\s*([a-zA-Z]+)/);
  if (matchWithUnit) {
    const value = parseFloat(matchWithUnit[1]);
    const unit = matchWithUnit[2];

    // Conversion factors
    const conversions = {
      // Weight units
      'g': 1,
      'gram': 1,
      'grams': 1,
      'kg': 1000,
      'kilo': 1000,
      'kilos': 1000,
      'lb': 453.592,
      'lbs': 453.592,
      'pound': 453.592,
      'pounds': 453.592,
      'oz': 28.3495,
      'ounce': 28.3495,
      'ounces': 28.3495,

      // Volume units (approximate)
      'cup': 240,
      'cups': 240,
      'tbsp': 15,
      'tablespoon': 15,
      'tablespoons': 15,
      'tsp': 5,
      'teaspoon': 5,
      'teaspoons': 5,
      'ml': 1,
      'milliliter': 1,
      'milliliters': 1,
      'l': 1000,
      'liter': 1000,
      'liters': 1000,
      'fl oz': 29.5735,
      'fluid ounce': 29.5735,
      'fluid ounces': 29.5735,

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
    if (__DEV__) console.log(`🔍 Assuming ${justNumber} is grams (no unit specified)`);
    return Math.round(justNumber);
  }

  // Fallback to 100g if we can't parse it
  if (__DEV__) console.log(`🔍 Could not parse serving size "${servingSize}", defaulting to 100g`);
  return 100;
};

export default function FoodSearchScreen({ navigation }) {
  const { isDarkMode, colors } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedFoods, setSelectedFoods] = useState([]);
  const [showAddFoodModal, setShowAddFoodModal] = useState(false);
  const [showServingSizeModal, setShowServingSizeModal] = useState(false);
  const [selectedFoodForServing, setSelectedFoodForServing] = useState(null);
  const [servingSizeSliderValue, setServingSizeSliderValue] = useState(1);
  const [user, setUser] = useState(null);

  // Add food modal state
  const [newFood, setNewFood] = useState({
    name: '',
    serving_size: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: ''
  });

  useEffect(() => {
    let isActive = true;
    (async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data || !data.user) {
        setUser(null);
        if (__DEV__) console.warn('FoodSearchScreen: No authenticated user', error);
      } else if (isActive) {
        setUser(data.user);
        if (__DEV__) console.log('FoodSearchScreen: Authenticated user:', data.user.id);
      }
    })();
    return () => { isActive = false; };
  }, []);

  // Search food database
  const searchFoods = async (query) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    if (__DEV__) console.log('🔍 FoodSearchScreen: Starting search for:', query);
    setIsSearching(true);
    try {
      const results = await FoodDatabaseService.searchFoods(query, 20);
      console.log('🔍 FoodSearchScreen: Search results:', results.length, 'items found');
      if (results.length > 0) {
        console.log('🔍 FoodSearchScreen: First result:', results[0]);
      }
      setSearchResults(results);
    } catch (error) {
      if (__DEV__) console.error('❌ FoodSearchScreen: Search error:', error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  // Debounced search
  const searchTimeoutRef = useRef(null);
  useEffect(() => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    searchTimeoutRef.current = setTimeout(() => {
      searchFoods(searchQuery);
    }, 300);

    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchQuery]);

  // Add food to selected list and navigate to analysis screen
  const addFoodToList = (food) => {
    // Navigate to RefinedMealAnalysisScreen with the selected food
    navigation.navigate('RefinedMealAnalysis', {
      textInput: '',
      photos: [],
      userId: user?.id,
      scannedFoodData: {
        ...food,
        quantity: 1,
        // Pass the food name for the meal name
        name: food.name,
        // Pass nutrition values as they are (could be per-100g or per-serving)
        calories: food.calories,
        protein: food.protein,
        carbs: food.carbs,
        fat: food.fat,
        // Pass serving weight if available
        serving_weight_grams: food.serving_weight_grams || 100,
        // Mark this as search data so we can handle it properly
        isSearchData: true
      },
      currentMealData: null
    });
  };

  // Remove food from selected list
  const removeFoodFromList = (foodId) => {
    setSelectedFoods(selectedFoods.filter(food => food.id !== foodId));
  };

  // Update food quantity
  const updateFoodQuantity = (foodId, quantity) => {
    if (quantity <= 0) {
      removeFoodFromList(foodId);
      return;
    }

    setSelectedFoods(selectedFoods.map(food =>
      food.id === foodId ? { ...food, quantity } : food
    ));
  };

  // Open serving size adjustment modal
  const openServingSizeModal = (food) => {
    setSelectedFoodForServing(food);
    setServingSizeSliderValue(food.serving_weight_grams || 100);
    setShowServingSizeModal(true);
  };

  // Update serving size for selected food
  const updateServingSize = () => {
    if (!selectedFoodForServing) {
      Alert.alert('Error', 'No food selected for serving size adjustment.');
      return;
    }

    // Update the food with new serving size and adjusted macros
    setSelectedFoods(selectedFoods.map(food =>
      food.id === selectedFoodForServing.id ? {
        ...food,
        serving_weight_grams: Math.round(servingSizeSliderValue),
        serving_unit: 'g',
        serving_qty: 1,
        calories: Math.round((selectedFoodForServing.calories / (selectedFoodForServing.serving_weight_grams || 100)) * servingSizeSliderValue * 100) / 100,
        protein: Math.round((selectedFoodForServing.protein / (selectedFoodForServing.serving_weight_grams || 100)) * servingSizeSliderValue * 100) / 100,
        carbs: Math.round((selectedFoodForServing.carbs / (selectedFoodForServing.serving_weight_grams || 100)) * servingSizeSliderValue * 100) / 100,
        fat: Math.round((selectedFoodForServing.fat / (selectedFoodForServing.serving_weight_grams || 100)) * servingSizeSliderValue * 100) / 100,
        quantity: 1 // Reset quantity to 1 since we're adjusting the base serving
      } : food
    ));

    setShowServingSizeModal(false);
    setSelectedFoodForServing(null);
    setServingSizeSliderValue(1);
  };

  // Calculate total macros
  const calculateTotals = () => {
    return selectedFoods.reduce((totals, food) => {
      const quantity = food.quantity || 1;
      const multiplier = quantity / (food.serving_qty || 1);

      return {
        calories: totals.calories + (food.calories * multiplier),
        protein: totals.protein + (food.protein * multiplier),
        carbs: totals.carbs + (food.carbs * multiplier),
        fat: totals.fat + (food.fat * multiplier)
      };
    }, { calories: 0, protein: 0, carbs: 0, fat: 0 });
  };

  // Add custom food to database
  const addCustomFood = async () => {
    // Validate inputs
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
      const val = parseFloat(newFood[field]);
      if (isNaN(val) || val < 0) {
        Alert.alert('Error', `${field.charAt(0).toUpperCase() + field.slice(1)} must be a non-negative number.`);
        return;
      }
    }

    try {
      // Convert serving size to grams
      const servingWeightGrams = convertServingSizeToGrams(newFood.serving_size);

      // Determine storage method based on serving size input
      // If user types "1 bar", "1 cookie", "1 slice", treat as per-serving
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
        // Don't scale macros - assume user entered data for "1 serving"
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
          serving_weight_grams: servingWeightGrams || 100, // Fallback weight if unknown
          // Extract text part only: "1 Burger" -> "Burger", "1" -> "serving"
          serving_unit: newFood.serving_size.replace(/^[\d.]+\s*/, '').trim() || 'serving',
          serving_qty: 1,
          brand_name: null,
          barcode: null,
          full_nutrients: null,
          photo_url: null,
          search_aliases: null,
          category: 'manual_entry',
          source: 'manual_search',
          macros_stored_as: 'per_serving',
          serving_type: 'per_serving',
          serving_detection: 'FIXED_SERVING'
        };

        if (__DEV__) console.log('✅ Storing manual food as FIXED UNIT:', foodData);

      } else {
        // STORE AS PER 100G (Standard behavior for weights)
        // Convert user-entered macros (for serving size) to per-100g equivalents
        const servingRatio = servingWeightGrams / 100;
        const caloriesPer100g = Number(newFood.calories) / servingRatio;
        const proteinPer100g = Number(newFood.protein) / servingRatio;
        const carbsPer100g = Number(newFood.carbs) / servingRatio;
        const fatPer100g = Number(newFood.fat) / servingRatio;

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
          barcode: null,
          full_nutrients: null,
          photo_url: null,
          search_aliases: null,
          category: 'manual_entry',
          source: 'manual_search',
          macros_stored_as: 'per_100g'
        };

        if (__DEV__) console.log('✅ Storing manual food as PER 100g:', foodData);
      }

      const addedFood = await FoodDatabaseService.addFood(foodData);
      if (__DEV__) console.log(`✅ Saved "${newFood.name}" to database from search`);

      // Add to selected foods (use original serving-size macros for display)
      const foodForMeal = {
        ...addedFood,
        calories: Number(newFood.calories), // Use original serving-size values
        protein: Number(newFood.protein),
        carbs: Number(newFood.carbs),
        fat: Number(newFood.fat),
        portionGrams: servingWeightGrams || 100 // Initialize with actual weight entered
      };

      // Reset form and close modal
      setNewFood({ name: '', serving_size: '', calories: '', protein: '', carbs: '', fat: '' });
      setShowAddFoodModal(false);

      // Navigate to analysis with the scaled food
      addFoodToList(foodForMeal);

      Alert.alert('Success', 'Food added successfully!');
    } catch (error) {
      console.error('Error adding food:', error);
      Alert.alert('Error', 'Failed to add food. Please try again.');
    }
  };

  // Save meal
  const saveMeal = async () => {
    if (selectedFoods.length === 0) {
      Alert.alert('Error', 'Please add at least one food item');
      return;
    }

    if (!user) {
      Alert.alert('Error', 'Please log in to save meals');
      return;
    }

    try {
      const totals = calculateTotals();
      const mealName = selectedFoods.length === 1
        ? selectedFoods[0].name
        : `Custom Meal (${selectedFoods.length} items)`;

      // Build ingredient snapshots from selected foods
      const ingredientSnapshots = selectedFoods.map(food => ({
        name: food.name || 'Unknown',
        calories: food.calories || 0,
        protein: food.protein || 0,
        carbs: food.carbs || 0,
        fat: food.fat || 0,
        portion_amount: food.portionGrams || food.portion_grams || 100,
        portion_unit: food.serving_unit || 'g',
        original_food_id: food.id || food.food_id || null,
        barcode: food.barcode || null
      }));

      // Convert date to timestamp for created_at
      const createdAt = new Date().toISOString();

      const { error } = await supabase.from('meal_history').insert({
        user_id: user.id,
        meal_name: mealName,
        created_at: createdAt, // Use created_at instead of meal_date
        total_calories: Math.round(totals.calories),
        total_protein: Math.round(totals.protein * 100) / 100,
        total_carbs: Math.round(totals.carbs * 100) / 100,
        total_fat: Math.round(totals.fat * 100) / 100,
        ingredients: ingredientSnapshots, // JSONB array
        is_favorite: false,
        status: 'complete'
      });

      if (error) {
        Alert.alert('Error', 'Failed to save meal');
        return;
      }

      Alert.alert('Success', 'Meal saved successfully!');
      navigation.goBack();
    } catch (error) {
      console.error('Error saving meal:', error);
      Alert.alert('Error', 'Failed to save meal');
    }
  };

  const renderSearchResult = ({ item }) => (
    <TouchableOpacity
      style={[styles.searchResultItem, { backgroundColor: colors.card, borderColor: colors.border }]}
      onPress={() => addFoodToList(item)}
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
      <View style={styles.searchResultAction}>
        <Text style={[styles.actionText, { color: colors.textSecondary }]}>Add to Meal</Text>
        <Ionicons name="arrow-forward" size={20} color="#D4AF37" />
      </View>
    </TouchableOpacity>
  );

  const renderSelectedFood = ({ item }) => (
    <TouchableOpacity
      style={[
        styles.selectedFoodItem,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          ...(isDarkMode ? {} : {
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.05,
            shadowRadius: 8,
            elevation: 2,
          }),
        }
      ]}
      onPress={() => openServingSizeModal(item)}
    >
      <View style={styles.selectedFoodContent}>
        <Text style={[styles.foodName, { color: colors.text }]} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={[styles.foodMacros, { color: colors.textSecondary }]}>
          {item.calories} cal | P: {item.protein}g C: {item.carbs}g F: {item.fat}g
        </Text>
        <Text style={[styles.servingInfo, { color: colors.textSecondary }]}>
          {item.serving_weight_grams}g serving × {item.quantity || 1}
        </Text>
      </View>
      <View style={styles.quantityControls}>
        <TouchableOpacity
          onPress={(e) => {
            e.stopPropagation();
            updateFoodQuantity(item.id, (item.quantity || 1) - 1);
          }}
          style={styles.quantityButton}
        >
          <Ionicons name="remove" size={20} color="#ef4444" />
        </TouchableOpacity>
        <Text style={[styles.quantityText, { color: colors.text }]}>
          {item.quantity || 1}
        </Text>
        <TouchableOpacity
          onPress={(e) => {
            e.stopPropagation();
            updateFoodQuantity(item.id, (item.quantity || 1) + 1);
          }}
          style={styles.quantityButton}
        >
          <Ionicons name="add" size={20} color="#D4AF37" />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );

  const totals = calculateTotals();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[
        styles.header,
        {
          backgroundColor: colors.background,
          borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
        }
      ]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerBtn}>
          <Ionicons name="chevron-back" size={24} color="#D4AF37" />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Search Foods</Text>
        <TouchableOpacity
          onPress={() => setShowAddFoodModal(true)}
          style={styles.addFoodButtonWrapper}
        >
          <LinearGradient
            colors={['#D4AF37', '#BF953F']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.addFoodButtonGradient}
          >
            <View style={styles.addFoodButtonInner}>
              <Ionicons name="add-circle" size={20} color="#1A1A1A" />
            </View>
          </LinearGradient>
        </TouchableOpacity>
      </View>

      {/* Search Input */}
      <View style={styles.searchSection}>
        <View style={styles.searchInputContainer}>
          <TextInput
            style={[
              styles.searchInput,
              {
                backgroundColor: isDarkMode ? '#1a1a1a' : colors.input,
                color: colors.text,
                borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
              }
            ]}
            placeholder="Search for foods..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor={colors.inputPlaceholder}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              style={styles.clearSearchButton}
              onPress={() => setSearchQuery('')}
            >
              <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
        {isSearching && (
          <View style={styles.searchingIndicator}>
            <Text style={[styles.searchingText, { color: colors.textSecondary }]}>
              Searching...
            </Text>
          </View>
        )}
      </View>

      {/* Search Results */}
      {searchQuery.length > 0 && (
        <View style={styles.resultsSection}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {searchResults.length > 0 ? `Search Results (${searchResults.length})` : 'Search Results'}
          </Text>
          {isSearching ? (
            <View style={styles.searchingContainer}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.searchingText, { color: colors.textSecondary }]}>
                Searching for foods...
              </Text>
            </View>
          ) : searchResults.length > 0 ? (
            <>
              <Text style={[styles.instructionText, { color: colors.textSecondary }]}>
                Tap any food item to add it to your meal analysis
              </Text>
              <FlatList
                data={searchResults}
                renderItem={renderSearchResult}
                keyExtractor={(item) => item.id}
                style={styles.resultsList}
                showsVerticalScrollIndicator={false}
              />
            </>
          ) : (
            <View style={styles.emptyResultsContainer}>
              <Text style={[styles.emptyResultsText, { color: colors.textSecondary }]}>
                No foods found for "{searchQuery}"
              </Text>
              <Text style={[styles.emptyResultsSubtext, { color: colors.textSecondary }]}>
                Try a different search term or add a custom food using the + button
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Selected Foods */}
      {selectedFoods.length > 0 && (
        <View style={styles.selectedSection}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Selected Foods ({selectedFoods.length})
          </Text>
          <FlatList
            data={selectedFoods}
            renderItem={renderSelectedFood}
            keyExtractor={(item) => item.id}
            style={styles.selectedList}
            showsVerticalScrollIndicator={false}
          />

          {/* Totals */}
          <View style={[styles.totalsSection, { backgroundColor: colors.card }]}>
            <Text style={[styles.totalsTitle, { color: colors.text }]}>Total</Text>
            <Text style={[styles.totalsMacros, { color: colors.textSecondary }]}>
              {Math.round(totals.calories)} cal | P: {Math.round(totals.protein * 100) / 100}g C: {Math.round(totals.carbs * 100) / 100}g F: {Math.round(totals.fat * 100) / 100}g
            </Text>
          </View>
        </View>
      )}

      {/* Save Button */}
      {selectedFoods.length > 0 && (
        <TouchableOpacity
          style={styles.saveButton}
          onPress={saveMeal}
        >
          <Text style={styles.saveButtonText}>Save Meal</Text>
        </TouchableOpacity>
      )}

      {/* Add Food Modal */}
      <Modal
        visible={showAddFoodModal}
        onRequestClose={() => {
          setShowAddFoodModal(false);
          Keyboard.dismiss();
        }}
        animationType="slide"
        presentationStyle="pageSheet"
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: colors.background }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 20}
        >
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 20 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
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
                keyboardType="numeric"
                returnKeyType="next"
                value={newFood.calories}
                onChangeText={(text) => setNewFood({ ...newFood, calories: text })}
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
                keyboardType="numeric"
                returnKeyType="next"
                value={newFood.protein}
                onChangeText={(text) => setNewFood({ ...newFood, protein: text })}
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
                keyboardType="numeric"
                returnKeyType="next"
                value={newFood.carbs}
                onChangeText={(text) => setNewFood({ ...newFood, carbs: text })}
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
                keyboardType="numeric"
                returnKeyType="done"
                value={newFood.fat}
                onChangeText={(text) => setNewFood({ ...newFood, fat: text })}
                onSubmitEditing={() => Keyboard.dismiss()}
                placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              />

              <View style={styles.modalButtonContainer}>
                <TouchableOpacity
                  style={styles.modalButton}
                  onPress={addCustomFood}
                >
                  <Text style={styles.modalButtonText}>Add Food</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalCancelButton, { backgroundColor: colors.card }]}
                  onPress={() => {
                    setShowAddFoodModal(false);
                    setNewFood({ name: '', serving_size: '', calories: '', protein: '', carbs: '', fat: '' });
                    Keyboard.dismiss();
                  }}
                >
                  <Text style={[styles.modalCancelButtonText, { color: colors.text }]}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Serving Size Adjustment Modal */}
      <Modal
        visible={showServingSizeModal}
        onRequestClose={() => {
          setShowServingSizeModal(false);
          Keyboard.dismiss();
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
            <Text style={[styles.modalTitle, { color: colors.text }]}>Adjust Serving Size</Text>

            {selectedFoodForServing && (
              <View style={[styles.foodInfoCard, { backgroundColor: colors.card }]}>
                <Text style={[styles.foodName, { color: colors.text }]}>
                  {selectedFoodForServing.name}
                </Text>
                <Text style={[styles.foodMacros, { color: colors.textSecondary }]}>
                  {selectedFoodForServing.calories} cal | P: {selectedFoodForServing.protein}g C: {selectedFoodForServing.carbs}g F: {selectedFoodForServing.fat}g
                </Text>
                <Text style={[styles.servingInfo, { color: colors.textSecondary }]}>
                  Current: {selectedFoodForServing.serving_weight_grams}g serving
                </Text>
              </View>
            )}

            <Slider
              style={styles.slider}
              minimumValue={1}
              maximumValue={1000}
              value={servingSizeSliderValue}
              onValueChange={(value) => setServingSizeSliderValue(value)}
              minimumTrackTintColor="#D4AF37"
              maximumTrackTintColor={isDarkMode ? '#404040' : '#e0e0e0'}
              thumbTintColor="#D4AF37"
            />
            <Text style={[styles.servingSizeValue, { color: colors.text }]}>
              Serving Size: {Math.round(servingSizeSliderValue)}g
            </Text>

            <View style={styles.modalButtonContainer}>
              <TouchableOpacity
                style={styles.modalButton}
                onPress={updateServingSize}
              >
                <Text style={styles.modalButtonText}>Update Serving Size</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalCancelButton, { backgroundColor: colors.card }]}
                onPress={() => {
                  setShowServingSizeModal(false);
                  setSelectedFoodForServing(null);
                  setServingSizeSliderValue(1);
                  Keyboard.dismiss();
                }}
              >
                <Text style={[styles.modalCancelButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingTop: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  headerBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  searchSection: {
    paddingHorizontal: 10,
    marginBottom: 16,
  },
  searchInputContainer: {
    position: 'relative',
  },
  searchInput: {
    height: 50,
    borderRadius: 16,
    paddingHorizontal: 16,
    fontSize: 16,
    borderWidth: 1,
  },
  clearSearchButton: {
    position: 'absolute',
    right: 16,
    top: 15,
    zIndex: 1,
    padding: 4,
  },
  searchingIndicator: {
    alignItems: 'center',
    marginTop: 10,
  },
  searchingText: {
    fontSize: 14,
  },
  resultsSection: {
    flex: 1,
    paddingHorizontal: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
  },
  instructionText: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 12,
    fontStyle: 'italic',
  },
  resultsList: {
    flex: 1,
  },
  searchResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
  },
  searchResultContent: {
    flex: 1,
    marginRight: 12,
  },
  searchResultAction: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 12,
    marginBottom: 4,
    fontWeight: '500',
  },
  foodName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  foodMacros: {
    fontSize: 14,
    marginBottom: 2,
  },
  servingInfo: {
    fontSize: 12,
  },
  emptyResultsContainer: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyResultsText: {
    fontSize: 16,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 8,
  },
  emptyResultsSubtext: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  searchingContainer: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  searchingText: {
    fontSize: 14,
    marginTop: 8,
  },
  selectedSection: {
    flex: 1,
    paddingHorizontal: 20,
  },
  selectedList: {
    flex: 1,
  },
  selectedFoodItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
  },
  selectedFoodContent: {
    flex: 1,
    marginRight: 12,
  },
  quantityControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quantityButton: {
    padding: 8,
  },
  quantityText: {
    fontSize: 16,
    fontWeight: '600',
    marginHorizontal: 12,
    minWidth: 30,
    textAlign: 'center',
  },
  totalsSection: {
    padding: 16,
    borderRadius: 12,
    marginTop: 12,
  },
  totalsTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  totalsMacros: {
    fontSize: 14,
  },
  saveButton: {
    backgroundColor: '#D4AF37',
    margin: 20,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  modal: {
    flex: 1,
    padding: 20,
    paddingTop: 60,
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 24,
    textAlign: 'center',
  },
  input: {
    height: 50,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    marginBottom: 16,
  },
  modalButtonContainer: {
    marginTop: 20,
  },
  modalButton: {
    backgroundColor: '#D4AF37',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  modalButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  modalCancelButton: {
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  modalCancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  foodInfoCard: {
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  slider: {
    height: 40,
    marginTop: 10,
    marginBottom: 20,
  },
  servingSizeValue: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 20,
  },
  addFoodButtonWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
  },
  addFoodButtonGradient: {
    width: '100%',
    height: '100%',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFoodButtonInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 4,
  },
});
