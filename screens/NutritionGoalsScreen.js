import React, { useState, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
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
  Platform
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { MacroCalculatorService } from '../services/MacroCalculatorService';

export default function NutritionGoalsScreen({ navigation }) {
  const { colors, isDarkMode } = useTheme();

  const handleRedoOnboarding = async () => {
    Alert.alert(
      'Redo Onboarding',
      'This will reset your nutrition goals and preferences. Are you sure you want to continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Continue', 
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: { user: currentUser } } = await supabase.auth.getUser();
              if (!currentUser) {
                Alert.alert('Error', 'No authenticated user found');
                return;
              }

              // Update onboarding_complete to false
              const { error } = await supabase
                .from('users')
                .update({ onboarding_complete: false })
                .eq('user_id', currentUser.id);

              if (error) {
                console.error('Error updating onboarding status:', error);
                Alert.alert('Error', 'Failed to reset onboarding. Please try again.');
                return;
              }

              // Navigate to the first onboarding screen
              navigation.reset({
                index: 0,
                routes: [{ name: 'Onboarding' }],
              });
            } catch (error) {
              console.error('Error in redo onboarding:', error);
              Alert.alert('Error', 'Failed to reset onboarding. Please try again.');
            }
          }
        }
      ]
    );
  };
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [user, setUser] = useState(null);
  const [nutritionGoals, setNutritionGoals] = useState({
    calories: 2000,
    protein: 150,
    carbs: 250,
    fat: 70
  });

  // Load user and nutrition goals
  useFocusEffect(
    React.useCallback(() => {
      loadUserAndGoals();
    }, [])
  );

  const loadUserAndGoals = async () => {
    try {
      setLoading(true);
      
      // Get current user
      const { data: { user: currentUser }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      setUser(currentUser);

      if (!currentUser) {
        Alert.alert('Error', 'No authenticated user found');
        return;
      }

      // Fetch current nutrition goals
      const { data: goals, error: goalsError } = await supabase
        .from('nutrition_targets')
        .select('calorie_target, protein_target, carbs_target, fat_target')
        .eq('user_id', currentUser.id)
        .order('active_from', { ascending: false })
        .limit(1)
        .single();

      if (goalsError && goalsError.code !== 'PGRST116') {
        console.error('Error fetching nutrition goals:', goalsError);
      }

      if (goals) {
        setNutritionGoals({
          calories: goals.calorie_target || 2000,
          protein: goals.protein_target || 150,
          carbs: goals.carbs_target || 250,
          fat: goals.fat_target || 70
        });
      }

    } catch (error) {
      console.error('Error loading nutrition goals:', error);
      Alert.alert('Error', 'Failed to load nutrition goals');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGoals = async () => {
    if (!user) {
      Alert.alert('Error', 'No authenticated user found');
      return;
    }

    // Validate inputs
    const goals = {
      calories: parseInt(nutritionGoals.calories) || 0,
      protein: parseInt(nutritionGoals.protein) || 0,
      carbs: parseInt(nutritionGoals.carbs) || 0,
      fat: parseInt(nutritionGoals.fat) || 0
    };

    if (goals.calories < 1000 || goals.calories > 5000) {
      Alert.alert('Invalid Calories', 'Calories must be between 1,000 and 5,000');
      return;
    }

    if (goals.protein < 20 || goals.protein > 500) {
      Alert.alert('Invalid Protein', 'Protein must be between 20g and 500g');
      return;
    }

    if (goals.carbs < 50 || goals.carbs > 800) {
      Alert.alert('Invalid Carbs', 'Carbs must be between 50g and 800g');
      return;
    }

    if (goals.fat < 20 || goals.fat > 200) {
      Alert.alert('Invalid Fat', 'Fat must be between 20g and 200g');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('nutrition_targets')
        .upsert({
          user_id: user.id,
          calorie_target: goals.calories,
          protein_target: goals.protein,
          carbs_target: goals.carbs,
          fat_target: goals.fat,
          active_from: new Date().toISOString()
        }, { onConflict: 'user_id' });

      if (error) {
        throw error;
      }

      Alert.alert(
        'Success!',
        `Your nutrition goals have been updated successfully!\n\nNew targets:\n• Calories: ${goals.calories} kcal\n• Protein: ${goals.protein}g\n• Carbs: ${goals.carbs}g\n• Fat: ${goals.fat}g`,
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack()
          }
        ]
      );

    } catch (error) {
      console.error('Error saving nutrition goals:', error);
      Alert.alert('Error', 'Failed to save nutrition goals. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const updateGoal = (macro, value) => {
    setNutritionGoals(prev => ({
      ...prev,
      [macro]: value
    }));
  };

  const handleRecalculateFromProfile = async () => {
    try {
      setLoading(true);
      
      if (!user) {
        Alert.alert('Error', 'No authenticated user found');
        return;
      }

      // Fetch user profile
      const { data: userProfile, error: profileError } = await supabase
        .from('user_profiles')
        .select('age, gender, height, weight')
        .eq('user_id', user.id)
        .single();

      if (profileError || !userProfile) {
        Alert.alert(
          'Profile Not Found',
          'Please complete your profile in the onboarding flow first.',
          [{ text: 'OK' }]
        );
        return;
      }

      // Check if we have all required data
      if (!userProfile.age || !userProfile.gender || !userProfile.height || !userProfile.weight) {
        Alert.alert(
          'Incomplete Profile',
          'Please complete your profile (age, gender, height, weight) before recalculating.',
          [{ text: 'OK' }]
        );
        return;
      }

      // Ask for activity level and goal
      Alert.alert(
        'Recalculate Goals',
        'To recalculate your nutrition goals, we need your activity level and goal. Would you like to continue?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Continue',
            onPress: () => {
              // For now, use default activity level and goal
              // In a full implementation, you could show a modal to select these
              const activityLevel = 'moderate'; // Default
              const goal = 'maintain'; // Default

              // Calculate using MacroCalculatorService
              const results = MacroCalculatorService.calculateComplete({
                weightKg: parseFloat(userProfile.weight),
                heightCm: parseFloat(userProfile.height),
                age: parseInt(userProfile.age),
                gender: userProfile.gender,
                activityLevel,
                goal
              });

              // Update the nutrition goals state
              setNutritionGoals({
                calories: results.targetCalories,
                protein: results.macros.protein,
                carbs: results.macros.carbs,
                fat: results.macros.fat
              });

              Alert.alert(
                'Goals Recalculated',
                `Your nutrition goals have been recalculated based on your profile:\n\n• Calories: ${results.targetCalories} kcal\n• Protein: ${results.macros.protein}g\n• Carbs: ${results.macros.carbs}g\n• Fat: ${results.macros.fat}g\n\nClick "Save Goals" to apply these changes.`,
                [{ text: 'OK' }]
              );
            }
          }
        ]
      );
    } catch (error) {
      console.error('Error recalculating from profile:', error);
      Alert.alert('Error', 'Failed to recalculate goals. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const renderMacroInput = (macro, label, icon, color, unit, min, max) => (
    <LinearGradient
      colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.macroCard,
        {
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
      <View style={styles.macroCardContent}>
        <View style={styles.macroHeader}>
          <View style={styles.macroIconContainer}>
            <Ionicons name={icon} size={24} color={color} />
          </View>
          <View style={styles.macroInfo}>
            <Text style={[styles.macroLabel, { color: colors.text }]}>{label}</Text>
            <Text style={styles.macroUnit}>
              Target: {min}-{max} {unit}
            </Text>
          </View>
        </View>
        
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.macroInput}
            value={nutritionGoals[macro].toString()}
            onChangeText={(value) => updateGoal(macro, value)}
            keyboardType="numeric"
            placeholder={`Enter ${label.toLowerCase()} target`}
            placeholderTextColor="#666666"
          />
          <Text style={styles.inputUnit}>{unit}</Text>
        </View>
      </View>
    </LinearGradient>
  );

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading nutrition goals...
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView 
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Header */}
        <View style={[
          styles.header, 
          { 
            paddingTop: 50, 
            backgroundColor: colors.background, 
            borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border 
          }
        ]}>
          <TouchableOpacity 
            onPress={() => navigation.goBack()} 
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: '#FFFFFF' }]}>
            Nutrition Goals
          </Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView 
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          contentInsetAdjustmentBehavior="never"
        >
          {/* Transparent spacer for status bar */}
          <View style={{ height: 40, backgroundColor: 'transparent' }} />
          
          {/* Description */}
          <LinearGradient
            colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.descriptionCard}
          >
            <Ionicons name="information-circle" size={24} color="#D4AF37" />
            <Text style={styles.descriptionText}>
              Set your daily nutrition targets. These goals will be used to track your progress and provide personalized recommendations.
            </Text>
          </LinearGradient>

          {/* Recalculate Button */}
          <LinearGradient
            colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.recalculateButton}
          >
            <TouchableOpacity
              style={styles.recalculateButtonTouchable}
              onPress={handleRecalculateFromProfile}
              disabled={loading}
            >
              <Ionicons name="calculator" size={20} color="#D4AF37" />
              <Text style={styles.recalculateButtonText}>
                Recalculate from Profile
              </Text>
            </TouchableOpacity>
          </LinearGradient>

          {/* Macro Inputs */}
          {renderMacroInput('calories', 'Calories', 'flame', '#8B5CF6', 'kcal', 1000, 5000)}
          {renderMacroInput('protein', 'Protein', 'fitness', '#D4AF37', 'g', 20, 500)}
          {renderMacroInput('carbs', 'Carbohydrates', 'leaf', '#fbbf24', 'g', 50, 800)}
          {renderMacroInput('fat', 'Fat', 'water', '#f87171', 'g', 20, 200)}

          {/* Save Button */}
          <TouchableOpacity
            style={[styles.saveButton, saving && styles.saveButtonDisabled]}
            onPress={handleSaveGoals}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="checkmark-circle" size={24} color="#fff" />
            )}
            <Text style={styles.saveButtonText}>
              {saving ? 'Saving...' : 'Save Goals'}
            </Text>
          </TouchableOpacity>

          {/* Tips */}
          <LinearGradient
            colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.tipsCard}
          >
            <Text style={styles.tipsTitle}>💡 Tips</Text>
            <Text style={styles.tipsText}>
              • Protein: 1.6-2.2g per kg body weight{'\n'}
              • Carbs: 45-65% of total calories{'\n'}
              • Fat: 20-35% of total calories{'\n'}
              • Calories: Based on your activity level and goals
            </Text>
          </LinearGradient>

          {/* Redo Onboarding Button */}
          <TouchableOpacity
            style={styles.redoOnboardingButton}
            onPress={handleRedoOnboarding}
          >
            <Ionicons name="refresh" size={20} color="#D93025" />
            <Text style={styles.redoOnboardingButtonText}>
              Redo Onboarding
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  headerSpacer: {
    width: 40,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 10,
    paddingBottom: 40,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  descriptionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 16,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  descriptionText: {
    flex: 1,
    marginLeft: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  macroCard: {
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  macroCardContent: {
    padding: 16,
  },
  macroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  macroIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 215, 0, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  macroInfo: {
    flex: 1,
  },
  macroLabel: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
    color: '#FFFFFF',
  },
  macroUnit: {
    fontSize: 14,
    color: '#AAAAAA',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  macroInput: {
    flex: 1,
    height: 50,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    fontWeight: '600',
    marginRight: 12,
  },
  inputUnit: {
    fontSize: 16,
    fontWeight: '600',
    minWidth: 30,
    color: '#AAAAAA',
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#D4AF37',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 16,
    marginTop: 16,
    marginBottom: 16,
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  saveButtonDisabled: {
    backgroundColor: '#666666',
  },
  saveButtonText: {
    color: '#1A1A1A',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
  },
  tipsCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 16,
    overflow: 'hidden',
  },
  tipsTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
    color: '#FFFFFF',
  },
  tipsText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#AAAAAA',
  },
  recalculateButton: {
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  recalculateButtonTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
  },
  recalculateButtonText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
    color: '#D4AF37',
  },
  redoOnboardingButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#D93025',
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 20,
    marginTop: 8,
    marginBottom: 16,
  },
  redoOnboardingButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#D93025',
    marginLeft: 8,
  },
}); 