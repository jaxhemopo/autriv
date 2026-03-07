import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  ActivityIndicator
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AIProcessingOverlay from '../components/AIProcessingOverlay';
import { AIMealAnalysisService } from '../services/AIMealAnalysisService';
import { uploadImageToSupabase } from '../services/ImageUploadService';
import { supabase } from '../supabaseClient';
import { UsageService } from '../services/UsageService';

export default function DescribeWithAIScreen({ navigation, route }) {
  const { isDarkMode, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { refreshUsage, showPaywall } = useUser();
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);

  // Check if we're adding as ingredient
  const { isAddingIngredient, onIngredientAdded, currentMealData, userId: routeUserId } = route.params || {};

  // Debug log to verify params
  React.useEffect(() => {
    console.log('🔍 DescribeWithAI params:', { isAddingIngredient, hasCallback: !!onIngredientAdded, userId: routeUserId });
  }, [isAddingIngredient, onIngredientAdded, routeUserId]);

  // Get user ID
  const [userId, setUserId] = useState(routeUserId);

  // Fallback to get user ID from authentication context if not provided
  React.useEffect(() => {
    if (!userId) {
      const getCurrentUser = async () => {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            setUserId(user.id);
          }
        } catch (error) {
          console.error('Error getting user from auth context:', error);
        }
      };
      getCurrentUser();
    }
  }, [userId]);

  const takePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Please grant camera permissions to take photos.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        setPhoto(result.assets[0]);
      }
    } catch (error) {
      console.error('Error taking photo:', error);
      Alert.alert('Error', 'Failed to open camera. Please try again.');
    }
  };

  const pickFromGallery = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Please grant photo library permissions.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        setPhoto(result.assets[0]);
      }
    } catch (error) {
      console.error('Error picking from gallery:', error);
      Alert.alert('Error', 'Failed to open gallery. Please try again.');
    }
  };

  const removePhoto = () => {
    setPhoto(null);
  };

  const handleContinue = async () => {
    if (!description.trim() && !photo) {
      Alert.alert('Input Required', 'Please enter a description or add a photo.');
      return;
    }

    // Check AI limits
    const canCallAI = await UsageService.canMakeAICall(userId);
    if (!canCallAI) {
      Alert.alert('Daily Limit Reached', 'AI Daily Limit Reached (35/35). Please try again tomorrow.');
      return;
    }

    // If adding as ingredient, analyze and add directly without navigating
    if (isAddingIngredient && onIngredientAdded) {
      try {
        setAnalyzing(true);
        console.log('🔍 Adding ingredient via AI - analyzing directly...');
        console.log('🔍 Params check:', { isAddingIngredient, hasCallback: !!onIngredientAdded });

        // Get final user ID
        let finalUserId = userId;
        if (!finalUserId) {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            finalUserId = user.id;
          }
        }

        let publicImageUrl = null;
        if (photo) {
          // Upload photo to get public URL
          const tempMealId = 'temp-ingredient-' + Date.now();
          publicImageUrl = await uploadImageToSupabase(photo.uri, finalUserId, tempMealId);
        }

        // Analyze with GPT-4o
        const nutritionEstimation = await AIMealAnalysisService.analyzeMealWithGPT4o(
          description || '',
          publicImageUrl ? [publicImageUrl] : []
        );

        if (!nutritionEstimation.success || !nutritionEstimation.ingredients || nutritionEstimation.ingredients.length === 0) {
          throw new Error('Analysis failed - no ingredients returned');
        }

        // Enrich ingredients with nutrition data
        const enrichedIngredients = await AIMealAnalysisService.enrichIngredientsWithNutrition(
          nutritionEstimation.ingredients,
          description
        );

        console.log('✅ Ingredients analyzed, adding to list:', enrichedIngredients.length);

        // Record AI call
        await UsageService.recordAICall(finalUserId);
        await refreshUsage();

        // Add each ingredient to the list
        if (onIngredientAdded) {
          for (const ingredient of enrichedIngredients) {
            onIngredientAdded(ingredient);
          }
        }

        console.log('✅ Ingredients added, going back...');

        // Go back to the previous screen (should be RefinedMealAnalysis)
        // Use setTimeout to ensure state updates are processed first
        setTimeout(() => {
          navigation.goBack();
        }, 100);
      } catch (error) {
        console.error('❌ Error analyzing ingredient:', error);
        Alert.alert('Analysis Failed', error.message || 'Failed to analyze ingredient. Please try again.');
        setAnalyzing(false);
      }
      return;
    }

    // Safety check: if we have isAddingIngredient but no callback, something went wrong
    // Don't navigate to avoid creating a new instance
    if (isAddingIngredient) {
      console.warn('⚠️ isAddingIngredient is true but no callback - preventing navigation');
      Alert.alert('Error', 'Unable to add ingredient. Please try again.');
      return;
    }

    // Otherwise, navigate to analysis screen normally
    // Check if RefinedMealAnalysis is already in the navigation stack
    // If it is, we should go back to it instead of creating a new instance
    // But since we're in a modal stack, we'll use navigate which should merge if the screen exists
    navigation.navigate('RefinedMealAnalysis', {
      textInput: description,
      photos: photo ? [photo] : [],
      userId: userId || null,
    });
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar
        translucent={true}
        backgroundColor="transparent"
        barStyle={isDarkMode ? "light-content" : "dark-content"}
      />

      {/* Header */}
      <View style={[
        styles.header,
        {
          paddingTop: insets.top + 16,
          backgroundColor: colors.background,
          borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
        }
      ]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <Ionicons name="chevron-back" size={24} color="#D4AF37" />
        </TouchableOpacity>

        <Text style={[styles.headerTitle, { color: colors.text }]}>Describe with AI</Text>

        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Description Input */}
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.text }]}>
            Describe your meal
          </Text>
          <TextInput
            style={[
              styles.textInput,
              {
                backgroundColor: isDarkMode ? '#2A2A2A' : colors.input,
                borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                color: colors.text,
              }
            ]}
            placeholder="e.g., Large steak, 3 eggs, chips, any sauce?"
            placeholderTextColor={colors.inputPlaceholder}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={6}
            textAlignVertical="top"
          />
        </View>

        {/* Photo Section */}
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.text }]}>
            Add Photo (Optional)
          </Text>

          {photo ? (
            <View style={styles.photoContainer}>
              <Image source={{ uri: photo.uri }} style={styles.photo} />
              <TouchableOpacity
                style={styles.removeButton}
                onPress={removePhoto}
              >
                <Ionicons name="close-circle" size={28} color="#ef4444" />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.photoActions}>
              <TouchableOpacity
                onPress={takePhoto}
                activeOpacity={0.8}
                style={[
                  styles.photoButton,
                  {
                    backgroundColor: isDarkMode ? '#333333' : '#FFFFFF',
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                    ...(isDarkMode ? {} : {
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.08,
                      shadowRadius: 12,
                      elevation: 3,
                    }),
                  }
                ]}
              >
                <Ionicons name="camera" size={24} color="#D4AF37" />
                <Text style={[styles.photoButtonText, { color: isDarkMode ? '#FFFFFF' : colors.text }]}>Take Photo</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={pickFromGallery}
                activeOpacity={0.8}
                style={[
                  styles.photoButton,
                  {
                    backgroundColor: isDarkMode ? '#333333' : '#FFFFFF',
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                    ...(isDarkMode ? {} : {
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.08,
                      shadowRadius: 12,
                      elevation: 3,
                    }),
                  }
                ]}
              >
                <Ionicons name="images" size={24} color="#D4AF37" />
                <Text style={[styles.photoButtonText, { color: isDarkMode ? '#FFFFFF' : colors.text }]}>Gallery</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Continue Button */}
        <TouchableOpacity
          style={[styles.continueButton, { opacity: analyzing ? 0.6 : 1 }]}
          onPress={handleContinue}
          disabled={analyzing}
        >
          {analyzing ? (
            <>
              <ActivityIndicator size="small" color="#1A1A1A" />
              <Text style={styles.continueButtonText}>Analyzing...</Text>
            </>
          ) : (
            <>
              <Text style={styles.continueButtonText}>Continue</Text>
              <Ionicons name="arrow-forward" size={20} color="#1A1A1A" />
            </>
          )}
        </TouchableOpacity>
      </ScrollView>

      {/* AI Processing Overlay */}
      <AIProcessingOverlay
        isVisible={analyzing}
        onCancel={() => {
          setAnalyzing(false);
          // Optionally navigate back or show alert
        }}
      />
    </KeyboardAvoidingView>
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
    paddingBottom: 16,
    borderBottomWidth: 1,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 10,
    paddingBottom: 40,
  },
  section: {
    marginBottom: 16,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    fontSize: 16,
    minHeight: 120,
  },
  photoContainer: {
    position: 'relative',
    width: '100%',
    height: 200,
    borderRadius: 16,
    overflow: 'hidden',
    marginTop: 8,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  removeButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: '#fff',
    borderRadius: 14,
  },
  photoActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  photoButton: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 8,
    minHeight: 60,
  },
  photoButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  continueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
    borderRadius: 16,
    marginTop: 8,
    gap: 8,
    backgroundColor: '#D4AF37',
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  continueButtonText: {
    color: '#1A1A1A',
    fontSize: 16,
    fontWeight: '700',
  },
});

