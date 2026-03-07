import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { FoodDatabaseService } from '../services/FoodDatabaseService';

export default function ManualBarcodeEntryScreen({ navigation, route }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { barcode } = route.params || {};

  const [formData, setFormData] = useState({
    foodName: '',
    barcode: barcode || '',
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
    servingSize: '',
    brand: '',
    description: ''
  });

  const [photos, setPhotos] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateFormData = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const takePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Camera permission is required to take photos.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setPhotos(prev => [...prev, result.assets[0]]);
      }
    } catch (error) {
      console.error('Error taking photo:', error);
      Alert.alert('Error', 'Failed to take photo. Please try again.');
    }
  };

  const pickPhoto = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Media library permission is required to select photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setPhotos(prev => [...prev, result.assets[0]]);
      }
    } catch (error) {
      console.error('Error picking photo:', error);
      Alert.alert('Error', 'Failed to pick photo. Please try again.');
    }
  };

  const removePhoto = (index) => {
    setPhotos(prev => prev.filter((_, i) => i !== index));
  };

  const convertServingSizeToGrams = (servingSize) => {
    if (!servingSize || typeof servingSize !== 'string') return 100;

    const input = servingSize.toLowerCase().trim();

    // First try to match with unit (e.g., "60g", "100ml", "1 cup")
    const matchWithUnit = input.match(/^([\d.]+)\s*([a-zA-Z]+)/);
    if (matchWithUnit) {
      const value = parseFloat(matchWithUnit[1]);
      const unit = matchWithUnit[2];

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

  const validateForm = () => {
    if (!formData.foodName.trim()) {
      Alert.alert('Error', 'Food name is required');
      return false;
    }

    // Default empty values to 0
    const calories = parseFloat(formData.calories) || 0;
    const protein = parseFloat(formData.protein) || 0;
    const carbs = parseFloat(formData.carbs) || 0;
    const fat = parseFloat(formData.fat) || 0;

    if (calories < 0 || protein < 0 || carbs < 0 || fat < 0) {
      Alert.alert('Error', 'Nutrition values cannot be negative');
      return false;
    }

    return true;
  };

  const handleSubmit = async () => {
    if (!validateForm()) return;

    setIsSubmitting(true);

    try {
      // Extract serving information using smart detection
      const { BarcodeFoodServiceSimple } = require('../services/BarcodeFoodServiceSimple');
      const servingInfo = BarcodeFoodServiceSimple.extractServingInfo(formData.servingSize);

      console.log('🔍 Extracted serving info:', {
        originalInput: formData.servingSize,
        quantity: servingInfo.quantity,
        unit: servingInfo.unit,
        grams: servingInfo.grams
      });

      // Detect serving type to determine how to save macros
      const servingDetection = BarcodeFoodServiceSimple.detectServingType(formData.servingSize, formData.foodName);
      console.log('🔍 Serving type detection:', servingDetection);

      // Check if serving unit is weight-based (g, grams, etc.)
      const inputLower = formData.servingSize.toLowerCase();
      const isWeightUnit = inputLower.includes('g') || inputLower.includes('oz') || inputLower.includes('ml') || inputLower.includes('l');

      // Check for explicit "fixed" units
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
        inputLower.includes('can') ||
        inputLower.includes('bottle') ||
        inputLower.includes('sandwich') ||
        inputLower.includes('pizza') ||
        inputLower.includes('bowl') ||
        inputLower.includes('serving');

      // Extract numeric value from the input string directly for heuristic
      const numericMatch = formData.servingSize.match(/^[\d.]+/);
      const numericValue = numericMatch ? parseFloat(numericMatch[0]) : 0;

      // Logic:
      // 1. If explicit unit present -> use that type.
      // 2. If NO unit (just a number):
      //    - If >= 3 -> assume grams (per_100g).
      //    - If < 3 -> assume count (per_serving).

      let shouldTreatAsFixedServing = false;
      if (isExplicitFixedUnit) {
        shouldTreatAsFixedServing = true;
      } else if (isWeightUnit) {
        shouldTreatAsFixedServing = false;
      } else {
        // Ambiguous Case (e.g. "100", "1")
        if (numericValue >= 3) {
          shouldTreatAsFixedServing = false;
        } else {
          shouldTreatAsFixedServing = true;
        }
      }

      let caloriesToSave, proteinToSave, carbsToSave, fatToSave;
      let servingWeightToSave;
      let servingUnitToSave;

      if (shouldTreatAsFixedServing) {
        // For FIXED_SERVING (unit-based like "1 bun", "1 burger"): Save exact macros as entered by user
        caloriesToSave = Number(formData.calories) || 0;
        proteinToSave = Number(formData.protein) || 0;
        carbsToSave = Number(formData.carbs) || 0;
        fatToSave = Number(formData.fat) || 0;
        servingWeightToSave = servingInfo.grams || 100; // Actual weight of the serving (estimated)
        servingUnitToSave = servingInfo.unit || 'serving'; // Save the actual unit (bun, burger, cup, serving, etc.)

        console.log('✅ FIXED_SERVING (unit-based): Saving exact macros as entered:', {
          calories: caloriesToSave,
          protein: proteinToSave,
          carbs: carbsToSave,
          fat: fatToSave,
          servingWeight: servingWeightToSave,
          servingUnit: servingUnitToSave
        });
      } else {
        // For weight-based servings (e.g., "70g"): Convert to per-100g values
        // serving_weight_grams should be the actual weight entered (e.g., 70), not 100
        const servingWeight = servingInfo.grams || 100;
        const servingRatio = servingWeight / 100;
        caloriesToSave = Math.round((Number(formData.calories) || 0) / servingRatio);
        proteinToSave = Math.round(((Number(formData.protein) || 0) / servingRatio) * 10) / 10;
        carbsToSave = Math.round(((Number(formData.carbs) || 0) / servingRatio) * 10) / 10;
        fatToSave = Math.round(((Number(formData.fat) || 0) / servingRatio) * 10) / 10;
        servingWeightToSave = servingWeight; // Save the actual serving weight (e.g., 70g)
        servingUnitToSave = 'g'; // Always "g" for weight-based servings

        console.log('✅ PER_100G (weight-based): Converting to per-100g values:', {
          originalServing: formData.servingSize,
          servingWeight,
          servingRatio,
          caloriesPer100g: caloriesToSave,
          proteinPer100g: proteinToSave,
          carbsPer100g: carbsToSave,
          fatPer100g: fatToSave,
          servingWeightToSave
        });
      }

      // Prepare food data for database
      const foodData = {
        name: formData.foodName.trim(),
        calories: caloriesToSave,
        protein: proteinToSave,
        carbs: carbsToSave,
        fat: fatToSave,
        fiber: 0,
        sugar: 0,
        sodium: 0,
        cholesterol: 0,
        saturated_fat: 0,
        serving_weight_grams: servingWeightToSave,
        serving_unit: servingUnitToSave, // Save the unit: "g" for weight-based, or actual unit (bun, burger, cup, serving, etc.)
        serving_qty: 1, // Always 1 for a food item definition (represents "1 serving")
        macros_stored_as: shouldTreatAsFixedServing ? 'per_serving' : 'per_100g', // Track how macros are stored
        brand_name: formData.brand.trim() || null,
        barcode: formData.barcode || null,
        full_nutrients: null,
        photo_url: null,
        search_aliases: null,
        category: null,
        source: 'manual_barcode_entry'
      };

      console.log('🔍 Adding manual barcode entry to database:', foodData);

      // Add to food database
      await FoodDatabaseService.addFood(foodData);

      Alert.alert(
        'Success',
        'Food added to database successfully! You can now scan this barcode in the future.',
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack()
          }
        ]
      );

    } catch (error) {
      console.error('Error adding manual barcode entry:', error);
      Alert.alert('Error', 'Failed to add food to database. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={{
          paddingTop: insets.top + 20,
          paddingHorizontal: 20,
          paddingBottom: 20,
          backgroundColor: colors.background
        }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={{
              position: 'absolute',
              top: insets.top + 20,
              left: 20,
              zIndex: 10,
              backgroundColor: colors.card,
              borderRadius: 20,
              padding: 4
            }}
          >
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </TouchableOpacity>

          <Text style={{
            fontSize: 24,
            fontWeight: '700',
            color: colors.text,
            textAlign: 'center',
            marginTop: 20
          }}>
            Add Food to Database
          </Text>

          {formData.barcode && (
            <Text style={{
              fontSize: 16,
              color: colors.textSecondary,
              textAlign: 'center',
              marginTop: 8
            }}>
              Barcode: {formData.barcode}
            </Text>
          )}

          <Text style={{
            fontSize: 14,
            color: colors.textSecondary,
            textAlign: 'center',
            marginTop: 12,
            paddingHorizontal: 20,
            lineHeight: 20
          }}>
            Please enter the food details from the packaging. This will be added to our database so you can scan this barcode in the future.
          </Text>
        </View>

        {/* Form */}
        <View style={{ paddingHorizontal: 20 }}>
          {/* Food Name */}
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 8, fontSize: 16, fontWeight: '600' }}>
              Food Name (from packaging) *
            </Text>
            <TextInput
              style={{
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                backgroundColor: colors.card,
                color: colors.text,
                fontSize: 16
              }}
              value={formData.foodName}
              onChangeText={(text) => updateFormData('foodName', text)}
              placeholder="Enter food name"
              placeholderTextColor={colors.textSecondary}
            />
          </View>

          {/* Barcode */}
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 8, fontSize: 16, fontWeight: '600' }}>
              Barcode
            </Text>
            <TextInput
              style={{
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                backgroundColor: colors.card,
                color: colors.text,
                fontSize: 16
              }}
              value={formData.barcode}
              onChangeText={(text) => updateFormData('barcode', text)}
              placeholder="Enter barcode (optional)"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
            />
          </View>

          {/* Brand */}
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 8, fontSize: 16, fontWeight: '600' }}>
              Brand (from packaging)
            </Text>
            <TextInput
              style={{
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                backgroundColor: colors.card,
                color: colors.text,
                fontSize: 16
              }}
              value={formData.brand}
              onChangeText={(text) => updateFormData('brand', text)}
              placeholder="Enter brand name (optional)"
              placeholderTextColor={colors.textSecondary}
            />
          </View>

          {/* Serving Size */}
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 8, fontSize: 16, fontWeight: '600' }}>
              Serving Size (from packaging)
            </Text>
            <TextInput
              style={{
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                backgroundColor: colors.card,
                color: colors.text,
                fontSize: 16
              }}
              value={formData.servingSize}
              onChangeText={(text) => updateFormData('servingSize', text)}
              placeholder="e.g., 100g, 1 cup, 2 pieces"
              placeholderTextColor={colors.textSecondary}
            />
          </View>

          {/* Nutrition Values */}
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 12, fontSize: 16, fontWeight: '600' }}>
              Nutrition Values (for the serving size above)
            </Text>
            <Text style={{ color: colors.textSecondary, marginBottom: 12, fontSize: 14, fontStyle: 'italic' }}>
              Enter the macros shown on the packaging for the serving size you specified above. Leave empty to default to 0. We'll automatically convert to per-100g for our database.
            </Text>

            <View style={{ flexDirection: 'row', gap: 12, marginBottom: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textSecondary, marginBottom: 4, fontSize: 14 }}>Calories</Text>
                <TextInput
                  style={{
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 8,
                    padding: 12,
                    backgroundColor: colors.card,
                    color: colors.text,
                    fontSize: 14
                  }}
                  value={formData.calories}
                  onChangeText={(text) => updateFormData('calories', text)}
                  placeholder="0"
                  keyboardType="numeric"
                  placeholderTextColor={colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textSecondary, marginBottom: 4, fontSize: 14 }}>Protein (g)</Text>
                <TextInput
                  style={{
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 8,
                    padding: 12,
                    backgroundColor: colors.card,
                    color: colors.text,
                    fontSize: 14
                  }}
                  value={formData.protein}
                  onChangeText={(text) => updateFormData('protein', text)}
                  placeholder="0"
                  keyboardType="numeric"
                  placeholderTextColor={colors.textSecondary}
                />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textSecondary, marginBottom: 4, fontSize: 14 }}>Carbs (g)</Text>
                <TextInput
                  style={{
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 8,
                    padding: 12,
                    backgroundColor: colors.card,
                    color: colors.text,
                    fontSize: 14
                  }}
                  value={formData.carbs}
                  onChangeText={(text) => updateFormData('carbs', text)}
                  placeholder="0"
                  keyboardType="numeric"
                  placeholderTextColor={colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textSecondary, marginBottom: 4, fontSize: 14 }}>Fat (g)</Text>
                <TextInput
                  style={{
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 8,
                    padding: 12,
                    backgroundColor: colors.card,
                    color: colors.text,
                    fontSize: 14
                  }}
                  value={formData.fat}
                  onChangeText={(text) => updateFormData('fat', text)}
                  placeholder="0"
                  keyboardType="numeric"
                  placeholderTextColor={colors.textSecondary}
                />
              </View>
            </View>
          </View>

          {/* Description */}
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 8, fontSize: 16, fontWeight: '600' }}>
              Additional Notes
            </Text>
            <TextInput
              style={{
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                padding: 16,
                backgroundColor: colors.card,
                color: colors.text,
                fontSize: 16,
                height: 80,
                textAlignVertical: 'top'
              }}
              value={formData.description}
              onChangeText={(text) => updateFormData('description', text)}
              placeholder="Any additional details from packaging..."
              placeholderTextColor={colors.textSecondary}
              multiline
            />
          </View>

          {/* Photo Options */}
          <View style={{ marginBottom: 30 }}>
            <Text style={{ color: colors.textSecondary, marginBottom: 12, fontSize: 16, fontWeight: '600' }}>
              Add Photos of Packaging (Optional)
            </Text>
            <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
              <TouchableOpacity
                style={{
                  flex: 1,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 16,
                  alignItems: 'center',
                  backgroundColor: colors.card
                }}
                onPress={takePhoto}
              >
                <Ionicons name="camera" size={24} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 14, marginTop: 4, fontWeight: '600' }}>Take Photo</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  flex: 1,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 16,
                  alignItems: 'center',
                  backgroundColor: colors.card
                }}
                onPress={pickPhoto}
              >
                <Ionicons name="images" size={24} color={colors.primary} />
                <Text style={{ color: colors.primary, fontSize: 14, marginTop: 4, fontWeight: '600' }}>Choose Photo</Text>
              </TouchableOpacity>
            </View>

            {/* Display Photos */}
            {photos.length > 0 && (
              <View>
                <Text style={{ color: colors.textSecondary, marginBottom: 8, fontSize: 14 }}>
                  Photos: {photos.length}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {photos.map((photo, index) => (
                    <View key={index} style={{
                      width: 80,
                      height: 80,
                      borderRadius: 8,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      justifyContent: 'center',
                      alignItems: 'center',
                      position: 'relative'
                    }}>
                      <Ionicons name="image" size={32} color={colors.textSecondary} />
                      <TouchableOpacity
                        style={{
                          position: 'absolute',
                          top: -8,
                          right: -8,
                          backgroundColor: colors.error || '#ef4444',
                          borderRadius: 12,
                          width: 24,
                          height: 24,
                          justifyContent: 'center',
                          alignItems: 'center'
                        }}
                        onPress={() => removePhoto(index)}
                      >
                        <Ionicons name="close" size={16} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* Submit Button */}
      <View style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        paddingHorizontal: 20,
        paddingBottom: insets.bottom + 20,
        backgroundColor: colors.background,
        borderTopWidth: 1,
        borderTopColor: colors.border
      }}>
        <TouchableOpacity
          onPress={handleSubmit}
          disabled={isSubmitting}
          style={{
            backgroundColor: isSubmitting ? colors.textSecondary : colors.primary,
            borderRadius: 12,
            padding: 16,
            alignItems: 'center',
            flexDirection: 'row',
            justifyContent: 'center'
          }}
        >
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#fff" style={{ marginRight: 8 }} />
          ) : (
            <Ionicons name="save" size={20} color="#fff" style={{ marginRight: 8 }} />
          )}
          <Text style={{ color: '#fff', fontWeight: '600', fontSize: 16 }}>
            {isSubmitting ? 'Adding to Database...' : 'Save to Food Database'}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
