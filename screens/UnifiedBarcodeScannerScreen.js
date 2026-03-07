import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  SafeAreaView,
  Dimensions,
  StatusBar,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { BarcodeFoodServiceSimple as BarcodeFoodService } from '../services/BarcodeFoodServiceSimple';
import BarcodeScanner from '../components/BarcodeScanner';

const { width, height } = Dimensions.get('window');

export default function UnifiedBarcodeScannerScreen({ navigation, route }) {
  const { colors } = useTheme();
  const { currentMealData, isAddingIngredient, onIngredientAdded, userId } = route.params || {};
  const insets = useSafeAreaInsets();
  
  const [scanning, setScanning] = useState(false);
  // Track processed barcodes to prevent duplicates - use ref for better performance
  const processedBarcodesRef = useRef(new Set());
  
  const handleBarCodeScanned = async (barcodeData) => {
    console.log('📱 Received barcode in UnifiedBarcodeScannerScreen:', barcodeData);
    
    if (scanning) {
      console.log('🔄 Already scanning, ignoring barcode:', barcodeData);
      return; // Prevent multiple scans
    }
    
    // Check if we've already processed this barcode recently
    if (processedBarcodesRef.current.has(barcodeData)) {
      console.log('🔄 Barcode already processed recently, ignoring:', barcodeData);
      return;
    }
    
    console.log('✅ Starting to process barcode:', barcodeData);
    
    // Add to processed set to prevent duplicates
    processedBarcodesRef.current.add(barcodeData);
    
    // Clear from processed set after 5 seconds
    setTimeout(() => {
      processedBarcodesRef.current.delete(barcodeData);
      console.log('🔄 Removed barcode from processed set:', barcodeData);
    }, 5000);
    
    // Add a small delay to prevent rapid-fire scanning
    await new Promise(resolve => setTimeout(resolve, 100));
    
    try {
      setScanning(true);
      // Search for food by barcode
      const foodData = await BarcodeFoodService.searchByBarcode(barcodeData);
      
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
          `No food found for barcode: ${barcodeData}`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Manual Entry',
              onPress: () => {
                navigation.navigate('ManualBarcodeEntry', {
                  barcode: barcodeData
                });
              }
            }
          ]
        );
      }
    } catch (error) {
      console.error('Error processing barcode:', error);
      Alert.alert('Error', 'Failed to process barcode. Please try again.');
    } finally {
      setScanning(false);
    }
  };

  const handleManualInput = () => {
    navigation.navigate('BarcodeInput', {
      currentMealData,
      isAddingIngredient,
      onIngredientAdded,
      userId
    });
  };

  const handleClose = () => {
    navigation.goBack();
  };

  return (
    <View style={[styles.container, { backgroundColor: '#000' }]}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      
      {/* Camera Scanner - Full Screen */}
      <BarcodeScanner
        onBarcodeScanned={handleBarCodeScanned}
        style={styles.camera}
        showUI={false}
        stopScanning={scanning}
      />
      
      {/* Overlay UI */}
      <View style={styles.overlay}>
        {/* Top Bar */}
        <View style={[styles.topBar, { paddingTop: insets.top + 16 }]}>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={handleClose}
            activeOpacity={0.7}
          >
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
          
          <Text style={styles.title}>
            Scan Barcode
          </Text>
          
          <TouchableOpacity
            style={styles.manualButton}
            onPress={handleManualInput}
            activeOpacity={0.8}
          >
            <Ionicons name="create-outline" size={18} color="#fff" />
            <Text style={styles.manualButtonText}>Manual</Text>
          </TouchableOpacity>
        </View>
        
        {/* Scanning Frame */}
        <View style={styles.scanFrame}>
          <View style={styles.cornerTL} />
          <View style={styles.cornerTR} />
          <View style={styles.cornerBL} />
          <View style={styles.cornerBR} />
          
          {/* Center dot */}
          <View style={styles.centerDot} />
        </View>
        
        {/* Bottom Instructions */}
        <View style={[styles.bottomSection, { paddingBottom: insets.bottom + 20 }]}>
          <Text style={styles.instructionText}>
            Position barcode within the frame
          </Text>
          {scanning && (
            <View style={styles.scanningIndicator}>
              <ActivityIndicator size="small" color="#D4AF37" />
              <Text style={styles.scanningText}>
                Processing...
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  camera: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    backdropFilter: 'blur(10px)',
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
    textAlign: 'center',
  },
  manualButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(212, 175, 55, 0.9)',
    backdropFilter: 'blur(10px)',
  },
  manualButtonText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '500',
    marginLeft: 6,
  },
  scanFrame: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 280,
    height: 280,
    marginLeft: -140,
    marginTop: -140,
  },
  cornerTL: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 40,
    height: 40,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderColor: '#D4AF37',
  },
  cornerTR: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 40,
    height: 40,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderColor: '#D4AF37',
  },
  cornerBL: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 40,
    height: 40,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderColor: '#D4AF37',
  },
  cornerBR: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 40,
    height: 40,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderColor: '#D4AF37',
  },
  centerDot: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D4AF37',
    marginLeft: -3,
    marginTop: -3,
  },
  bottomSection: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  instructionText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 16,
    color: '#fff',
    fontWeight: '500',
  },
  scanningIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  scanningText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#fff',
    fontWeight: '500',
  },
});
