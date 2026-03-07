import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { BarcodeFoodServiceSimple as BarcodeFoodService } from '../services/BarcodeFoodServiceSimple';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function BarcodeInputScreen({ navigation, route }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { currentMealData, isAddingIngredient, onIngredientAdded, userId } = route.params || {};
  
  const [barcode, setBarcode] = useState('');
  const [scanning, setScanning] = useState(false);

  const handleSearch = async () => {
    if (!barcode.trim()) {
      Alert.alert('Error', 'Please enter a barcode number');
      return;
    }

    if (barcode.trim().length < 8) {
      Alert.alert('Error', 'Please enter a valid barcode (at least 8 digits)');
      return;
    }

    try {
      setScanning(true);
      console.log('🔍 Manually searching for barcode:', barcode.trim());
      
      // Search for food by barcode
      const foodData = await BarcodeFoodService.searchByBarcode(barcode.trim());
      
      if (foodData) {
        // Check if serving unit is weight-based (g, grams) or unit-based (bun, burger, cup, serving, etc.)
        const isWeightUnit = /^(g|gram|grams)$/i.test(foodData.serving_unit || '');
        const isPerServing = (foodData.serving_type === 'per_serving' && foodData.serving_detection === 'FIXED_SERVING') || 
                             (foodData.macros_stored_as === 'per_serving');
        
        // Determine initial portion size
        let initialPortionGrams;
        if (isPerServing && isWeightUnit) {
          // Per-serving with weight unit (g/grams): use serving_weight_grams (e.g., 30g)
          initialPortionGrams = foodData.serving_weight_grams || 100;
        } else if (isPerServing && !isWeightUnit) {
          // Per-serving with unit-based (bun, burger, cup, serving, etc.): start with 1 serving count
          // portionGrams represents serving count (1, 2, 3...), not weight
          initialPortionGrams = 1;
        } else {
          // For per-100g items, use serving_weight_grams, only fallback to 100g if truly missing
          initialPortionGrams = foodData.serving_weight_grams || 100;
        }
        
        // Calculate per-100g values for proper scaling
        let caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g;
        let initialCalories, initialProtein, initialCarbs, initialFat;
        
        if (isPerServing && isWeightUnit && foodData.serving_weight_grams) {
          // Per-serving with weight unit (g/grams): macros are for the serving weight (e.g., 30g)
          // Calculate per-100g for scaling
          const servingWeight = foodData.serving_weight_grams;
          const ratio = 100 / servingWeight;
          caloriesPer100g = (foodData.calories || 0) * ratio;
          proteinPer100g = (foodData.protein || 0) * ratio;
          carbsPer100g = (foodData.carbs || 0) * ratio;
          fatPer100g = (foodData.fat || 0) * ratio;
          
          // Initial macros for the serving weight (e.g., 30g)
          initialCalories = foodData.calories || 0;
          initialProtein = foodData.protein || 0;
          initialCarbs = foodData.carbs || 0;
          initialFat = foodData.fat || 0;
        } else if (isPerServing && !isWeightUnit) {
          // Per-serving with unit-based (bun, burger, cup, serving, etc.): macros are for 1 unit
          // Calculate per-100g for scaling
          const servingWeight = foodData.serving_weight_grams || 100;
          const ratio = 100 / servingWeight;
          caloriesPer100g = (foodData.calories || 0) * ratio;
          proteinPer100g = (foodData.protein || 0) * ratio;
          carbsPer100g = (foodData.carbs || 0) * ratio;
          fatPer100g = (foodData.fat || 0) * ratio;
          
          // Initial macros for 1 serving (e.g., 1 burger)
          initialCalories = foodData.calories || 0;
          initialProtein = foodData.protein || 0;
          initialCarbs = foodData.carbs || 0;
          initialFat = foodData.fat || 0;
        } else if (foodData.macros_stored_as === 'per_100g' || !isPerServing) {
          // Macros are already per-100g
          caloriesPer100g = foodData.calories || 0;
          proteinPer100g = foodData.protein || 0;
          carbsPer100g = foodData.carbs || 0;
          fatPer100g = foodData.fat || 0;
          
          // Calculate initial macros based on serving size
          const ratio = initialPortionGrams / 100;
          initialCalories = caloriesPer100g * ratio;
          initialProtein = proteinPer100g * ratio;
          initialCarbs = carbsPer100g * ratio;
          initialFat = fatPer100g * ratio;
        } else {
          // Fallback: assume per-100g
          caloriesPer100g = foodData.calories || 0;
          proteinPer100g = foodData.protein || 0;
          carbsPer100g = foodData.carbs || 0;
          fatPer100g = foodData.fat || 0;
          
          const ratio = initialPortionGrams / 100;
          initialCalories = caloriesPer100g * ratio;
          initialProtein = proteinPer100g * ratio;
          initialCarbs = carbsPer100g * ratio;
          initialFat = fatPer100g * ratio;
        }
        
        // If we have current meal data, add to existing meal, otherwise start new meal
        if (currentMealData && isAddingIngredient && onIngredientAdded) {
          // For per-serving items with unit-based servings (bun, burger, cup, serving, etc.), store base macros for 1 serving
          // For per-serving items with weight-based servings (g/grams), portionGrams is the weight, not count
          const baseMacrosForOneServing = (isPerServing && !isWeightUnit) ? {
            calories: initialCalories,
            protein: initialProtein,
            carbs: initialCarbs,
            fat: initialFat
          } : null;
          
          // Add scanned food to existing meal using callback
          const newIngredient = {
            name: foodData.name || foodData.food_name,
            portionGrams: initialPortionGrams,
            confidence: 1.0,
            calories: initialCalories,
            protein: initialProtein,
            carbs: initialCarbs,
            fat: initialFat,
            // Store per-100g values for proper scaling (for per-100g items and weight-based per-serving items)
            caloriesPer100g: (isPerServing && !isWeightUnit) ? null : caloriesPer100g,
            proteinPer100g: (isPerServing && !isWeightUnit) ? null : proteinPer100g,
            carbsPer100g: (isPerServing && !isWeightUnit) ? null : carbsPer100g,
            fatPer100g: (isPerServing && !isWeightUnit) ? null : fatPer100g,
            // Store base macros for 1 serving (for unit-based per-serving items only)
            baseMacrosForOneServing: baseMacrosForOneServing,
            serving_type: foodData.serving_type,
            serving_detection: foodData.serving_detection,
            serving_detection_reason: foodData.serving_detection_reason,
            serving_unit: foodData.serving_unit,
            serving_qty: foodData.serving_qty,
            serving_weight_grams: foodData.serving_weight_grams,
            macros_stored_as: foodData.macros_stored_as
          };
          
          // Use callback to add ingredient to existing meal
          onIngredientAdded(newIngredient);
          navigation.goBack();
        } else if (currentMealData) {
          // For per-serving items with unit-based servings (bun, burger, cup, serving, etc.), store base macros for 1 serving
          const baseMacrosForOneServing = (isPerServing && !isWeightUnit) ? {
            calories: initialCalories,
            protein: initialProtein,
            carbs: initialCarbs,
            fat: initialFat
          } : null;
          
          // Fallback: Add scanned food to existing meal (old method)
          const newIngredient = {
            name: foodData.name || foodData.food_name,
            portionGrams: initialPortionGrams,
            confidence: 1.0,
            calories: initialCalories,
            protein: initialProtein,
            carbs: initialCarbs,
            fat: initialFat,
            // Store per-100g values for proper scaling (for per-100g items and weight-based per-serving items)
            caloriesPer100g: (isPerServing && !isWeightUnit) ? null : caloriesPer100g,
            proteinPer100g: (isPerServing && !isWeightUnit) ? null : proteinPer100g,
            carbsPer100g: (isPerServing && !isWeightUnit) ? null : carbsPer100g,
            fatPer100g: (isPerServing && !isWeightUnit) ? null : fatPer100g,
            // Store base macros for 1 serving (for unit-based per-serving items only)
            baseMacrosForOneServing: baseMacrosForOneServing,
            serving_type: foodData.serving_type,
            serving_detection: foodData.serving_detection,
            serving_unit: foodData.serving_unit,
            serving_qty: foodData.serving_qty,
            serving_weight_grams: foodData.serving_weight_grams,
            macros_stored_as: foodData.macros_stored_as
          };
          
          const updatedIngredients = [...currentMealData.ingredients, newIngredient];
          
          navigation.navigate('RefinedMealAnalysis', {
            currentMealData: {
              ...currentMealData,
              ingredients: updatedIngredients
            },
            userId: userId
          });
        } else {
          // Start new meal with scanned food
          navigation.navigate('RefinedMealAnalysis', {
            scannedFoodData: {
              food: foodData.name || foodData.food_name,
              calories: foodData.calories || 0,
              protein: foodData.protein || 0,
              carbs: foodData.carbs || 0,
              fat: foodData.fat || 0,
              foodData: foodData
            },
            userId: userId
          });
        }
      } else {
        // Food not found, show options
        Alert.alert(
          'Food Not Found',
          `No food found for barcode: ${barcode.trim()}`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Add Manually',
              onPress: () => {
                navigation.navigate('ManualBarcodeEntry', {
                  barcode: barcode.trim()
                });
              }
            }
          ]
        );
      }
    } catch (error) {
      console.error('Error searching barcode:', error);
      Alert.alert('Error', 'Failed to search barcode. Please try again.');
    } finally {
      setScanning(false);
    }
  };

  const handleClose = () => {
    navigation.goBack();
  };

  const handleScanBarcode = () => {
    navigation.navigate('BarcodeScanner', {
      currentMealData,
      isAddingIngredient,
      onIngredientAdded,
      userId
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView 
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={handleClose}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-back" size={24} color="#D4AF37" />
          </TouchableOpacity>
          
          <Text style={styles.title}>
            Enter Barcode
          </Text>
          
          <TouchableOpacity
            style={styles.scanButton}
            onPress={handleScanBarcode}
            activeOpacity={0.8}
          >
            <Ionicons name="scan-outline" size={20} color="#D4AF37" />
            <Text style={styles.scanButtonText}>Scan</Text>
          </TouchableOpacity>
        </View>

        {/* Content */}
        <View style={styles.content}>
          <View style={styles.inputContainer}>
            <Text style={styles.label}>
              Barcode Number
            </Text>
            <TextInput
              style={styles.input}
              value={barcode}
              onChangeText={setBarcode}
              placeholder="Enter barcode number..."
              placeholderTextColor="#666666"
              keyboardType="numeric"
              autoFocus={true}
              maxLength={13}
              returnKeyType="search"
              onSubmitEditing={handleSearch}
            />
            <Text style={styles.hint}>
              Enter the barcode number from the product packaging
            </Text>
          </View>

          {/* Search Button */}
          <TouchableOpacity
            style={[
              styles.searchButton,
              { 
                backgroundColor: barcode.trim().length >= 8 ? '#D4AF37' : '#666666',
                opacity: barcode.trim().length >= 8 ? 1 : 0.5
              }
            ]}
            onPress={handleSearch}
            disabled={barcode.trim().length < 8 || scanning}
            activeOpacity={0.8}
          >
            {scanning ? (
              <ActivityIndicator size="small" color="#1A1A1A" />
            ) : (
              <>
                <Ionicons name="search" size={20} color="#1A1A1A" />
                <Text style={styles.searchButtonText}>Search</Text>
              </>
            )}
          </TouchableOpacity>

          {/* Examples */}
          <LinearGradient
            colors={['#333333', '#222222']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.examplesContainer}
          >
            <Text style={styles.examplesTitle}>
              Common Barcode Formats:
            </Text>
            <Text style={styles.examplesText}>
              • EAN-13: 13 digits (most common)
            </Text>
            <Text style={styles.examplesText}>
              • UPC-A: 12 digits (US products)
            </Text>
            <Text style={styles.examplesText}>
              • EAN-8: 8 digits (smaller products)
            </Text>
          </LinearGradient>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1A1A1A',
  },
  keyboardView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 16,
    backgroundColor: '#1A1A1A',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  closeButton: {
    padding: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    color: '#FFFFFF',
  },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
  },
  scanButtonText: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 6,
    color: '#D4AF37',
  },
  content: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 20,
  },
  inputContainer: {
    marginBottom: 24,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
    color: '#FFFFFF',
  },
  input: {
    height: 56,
    borderRadius: 16,
    paddingHorizontal: 16,
    fontSize: 18,
    fontWeight: '500',
    borderWidth: 1,
    marginBottom: 8,
    backgroundColor: '#2A2A2A',
    borderColor: 'rgba(255, 255, 255, 0.1)',
    color: '#FFFFFF',
  },
  hint: {
    fontSize: 14,
    lineHeight: 20,
    color: '#AAAAAA',
  },
  searchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 56,
    borderRadius: 16,
    marginBottom: 24,
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  searchButtonText: {
    color: '#1A1A1A',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
  },
  examplesContainer: {
    flex: 1,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  examplesTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
    color: '#FFFFFF',
  },
  examplesText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 4,
    color: '#AAAAAA',
  },
});



