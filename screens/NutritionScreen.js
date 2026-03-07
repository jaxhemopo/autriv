// screens/NutritionScreen.js
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  Dimensions,
  TouchableOpacity,
  Alert,
  TextInput,
  Platform,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  KeyboardAvoidingView,
  StatusBar,
  Keyboard,
  PanResponder,
  Image
} from 'react-native';

import { Picker } from '@react-native-picker/picker';

import { LineChart, BarChart } from 'react-native-chart-kit';
import { LineChart as GiftedLineChart } from 'react-native-gifted-charts';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgLinearGradient, Stop } from 'react-native-svg';
import { supabase } from '../supabaseClient';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import dataRefreshManager from '../utils/DataRefreshManager';
import { FoodDatabaseService } from '../services/FoodDatabaseService';
import { useTheme } from '../context/ThemeContext';
import { useNutritionData } from '../hooks/useNutritionData';
import { useFeedback } from '../hooks/useFeedback';
import { useNudgeEngine } from '../hooks/engine/useNudgeEngine';
import { useTrainingScreenData } from '../hooks/useTrainingScreenData';
import FeedbackAlert from '../components/FeedbackAlert';
import ProgramScout from '../components/AiCoach/ProgramScout';
import StepCountCard from '../components/StepCountCard';



// UI Design: Refer to UI_Design_Brief.md for MVP styling goals.
// const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const screenWidth = Dimensions.get('window').width;

// Enhanced chart configuration with modern gradients
const getMacroColor = (macro) => {
  switch (macro) {
    case 'protein': return '#D4AF37'; // Autriv gold
    case 'carbs': return '#fbbf24'; // Autriv amber
    case 'fat': return '#f87171'; // Autriv red
    case 'calories': return '#8B5CF6'; // Modern purple
    default: return '#c0c0c0'; // Autriv gray
  }
};





// Memoized constants
const MACROS = ['protein', 'carbs', 'fat', 'calories'];
// Instead, fetch the authenticated user's ID where needed.
// Example:
// import { createClient } from '@supabase/supabase-js';
// const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
// const { data: { user } } = await supabase.auth.getUser();
// Use user.id where USER_ID was used.

// Date validation helper
const isValidDate = (d) => d instanceof Date && !isNaN(d.getTime());

// Robust date input guard
function isValidDateInput(input) {
  return typeof input === 'string' && !isNaN(new Date(input).getTime());
}

// Convert serving size to grams for macro calculations
const convertServingSizeToGrams = (servingSize) => {
  if (!servingSize || typeof servingSize !== 'string') return 0;

  const input = servingSize.toLowerCase().trim();

  // Extract number and unit
  const match = input.match(/^([\d.]+)\s*([a-zA-Z]+)/);
  if (!match) return 0;

  const value = parseFloat(match[1]);
  const unit = match[2];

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

  // If no conversion found, assume it's already in grams
  return Math.round(value);
};

export default function NutritionScreen({ navigation }) {
  const {
    isDarkMode, colors, user, userLoading, isLoading, isRefreshing,
    supabaseError, selectedDate, dateRange, dateOptions,
    manualInput, setManualInput,
    isWeightModalVisible, setWeightModalVisible,
    isMealModalVisible, setMealModalVisible,
    todayMeals,
    isRecentMealsModalVisible, setRecentMealsModalVisible,
    recentMeals, faveMeals, favesTab, setFavesTab,
    isMealActionModalVisible, setIsMealActionModalVisible,
    selectedMeal, setSelectedMeal,
    isMealTypeModalVisible, setMealTypeModalVisible,
    mealType, setMealType,
    panResponder,
    onRefresh,
    goToPreviousDay, goToNextDay,
    handleManualInput, handleWeightInput,
    handleAddToFavorites, handleDeleteMeal, handleMealAction,
    handleDateChipPress,
    handleSelectSavedMeal,
    today,
    nutritionGoals,
    fetchData,
    dailySums,
    bodyWeights,
    fetchFaveAndRecentMeals,
    userProfile
  } = useNutritionData(navigation);

  // Feedback Integration
  const feedbackData = useMemo(() => ({
    nutrition: {
      totalCalories: today.calories,
      targetCalories: nutritionGoals.calories,
      totalProtein: today.protein,
      targetProtein: nutritionGoals.protein,
    },
    userGoals: {} // Add more context if needed
  }), [today, nutritionGoals]);

  const { feedbackItems, dismissFeedback } = useFeedback(feedbackData);

  // --- Time Picker Logic ---
  const [isTimePickerVisible, setTimePickerVisible] = useState(false);
  const [editingMealForTime, setEditingMealForTime] = useState(null);
  const [selectedHour, setSelectedHour] = useState('12');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [isInfoModalVisible, setInfoModalVisible] = useState(false);

  const openTimePicker = useCallback((meal) => {
    setEditingMealForTime(meal);
    const date = meal.timestamp ? new Date(meal.timestamp) : new Date();
    setSelectedHour(date.getHours().toString());
    setSelectedMinute(date.getMinutes().toString());
    setTimePickerVisible(true);
  }, []);

  const saveMealTime = useCallback(async () => {
    if (!editingMealForTime) return;

    try {
      // Create new date preserving the original date but changing time
      const date = new Date(editingMealForTime.timestamp || new Date());
      date.setHours(parseInt(selectedHour));
      date.setMinutes(parseInt(selectedMinute));

      const { error } = await supabase
        .from('meal_history')
        .update({ created_at: date.toISOString() })
        .eq('id', editingMealForTime.meal_id);

      if (error) throw error;

      setTimePickerVisible(false);
      setEditingMealForTime(null);
      fetchData(); // Refresh data
      // Alert.alert('Success', 'Time updated');
    } catch (error) {
      console.error('Error updating meal time:', error);
      Alert.alert('Error', 'Failed to update time');
    }
  }, [editingMealForTime, selectedHour, selectedMinute, fetchData]);

  // Helper function to determine meal type from timestamp
  const determineMealTypeFromTimestamp = useCallback((timestamp) => {
    if (!timestamp) return 'snack';

    const hour = new Date(timestamp).getHours();
    if (hour >= 5 && hour < 11) return 'breakfast';
    if (hour >= 11 && hour < 16) return 'lunch';
    if (hour >= 16 && hour < 21) return 'dinner';
    return 'snack';
  }, []);

  // Helper function to get meal type display info
  const getMealTypeInfo = useCallback((mealType, timestamp) => {
    // Handle null/undefined meal_type by determining from timestamp
    if (!mealType && timestamp) {
      mealType = determineMealTypeFromTimestamp(timestamp);
    }

    switch (mealType) {
      case 'breakfast':
        return { icon: '🌅', label: 'Breakfast', color: '#f59e0b' };
      case 'lunch':
        return { icon: '☀️', label: 'Lunch', color: '#D4AF37' };
      case 'dinner':
        return { icon: '🌙', label: 'Dinner', color: '#D4AF37' };
      case 'snack':
        return { icon: '🍿', label: 'Snack', color: '#6b7280' };
      default:
        return { icon: '🍽️', label: 'Meal', color: '#6b7280' };
    }
  }, [determineMealTypeFromTimestamp]);

  const handleScrollEnd = useCallback((e) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / (screenWidth - 40));
    setTabIndex(index);
  }, []);

  // --- When opening Log Meal modal for a new meal, use empty strings ---
  const openLogMealModal = useCallback(() => {
    setManualInput({
      weight: '',
      food: '',
      calories: '',
      protein: '',
      carbs: '',
      fat: '',
      meal_date: dateRange.today,
    });
    setMealModalVisible(true);
    fetchFaveAndRecentMeals(); // Fetch favorite/recent meals when opening modal
  }, [dateRange.today, fetchFaveAndRecentMeals]);

  // AI Coach Engine - Nudge Logic
  const nudgeNutritionContext = useMemo(() => ({
    meals: todayMeals,
    summary: today,
    goals: nutritionGoals,
    userProfile: userProfile
  }), [todayMeals, today, nutritionGoals, userProfile]);

  const nudgeTrainingContext = useMemo(() => ({}), []);

  const {
    activeNutritionNudge,
    nextNutritionNudge,
    nutritionIndex,
    allNutritionNudges
  } = useNudgeEngine(nudgeNutritionContext, nudgeTrainingContext);

  // Memoized render functions

  const renderMealCard = useCallback(({ item: meal, index }) => (
    <TouchableOpacity
      style={[styles.mealCard, { backgroundColor: colors.card }]}
      onPress={() => {
        // Navigate to RefinedMealAnalysisScreen in edit mode when clicking meal card
        navigation.navigate('RefinedMealAnalysis', {
          editingMealId: meal.meal_id,
          originalDate: meal.timestamp, // Pass original created_at to preserve date
          mealName: meal.meal_name,
          userId: user.id
        });
      }}
      activeOpacity={0.7}
    >
      <View style={styles.mealCardHeader}>
        <View style={styles.mealCardTitleRow}>
          <Text style={[styles.mealCardTitle, { color: colors.text }]}>{meal.meal_name || 'Unnamed Meal'}</Text>
          {meal.favourite && (
            <Ionicons name="heart" size={16} color="#D4AF37" style={styles.favoriteIcon} />
          )}
        </View>
        <TouchableOpacity
          style={styles.mealActionButton}
          onPress={(e) => {
            e.stopPropagation(); // Prevent card tap when clicking action button
            handleMealAction(meal);
          }}
          accessibilityLabel="Meal actions"
          accessibilityHint="Opens menu to edit, favorite, or delete this meal"
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#AAAAAA" />
        </TouchableOpacity>
      </View>
      <View style={styles.mealCardContent}>
        <Text style={[styles.mealCardCalories, { color: colors.text }]}>{Math.round(meal.calories || 0)} kcal</Text>
        <View style={styles.mealCardMacros}>
          <Text style={[styles.mealCardMacro, { color: colors.text }]}>P: {Math.round(meal.protein || 0)}g</Text>
          <Text style={[styles.mealCardMacro, { color: colors.text }]}>C: {Math.round(meal.carbs || 0)}g</Text>
          <Text style={[styles.mealCardMacro, { color: colors.text }]}>F: {Math.round(meal.fat || 0)}g</Text>
        </View>
        <TouchableOpacity
          onPress={(e) => {
            e.stopPropagation();
            // Logic to edit time would go here, for now just visual update
            Alert.alert("Edit Time", "Feature to edit time coming soon.");
          }}
        >
          <Text style={[styles.mealCardTime, { color: colors.textSecondary, textDecorationLine: 'underline' }]}>
            {meal.timestamp ? new Date(meal.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'N/A'}
          </Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  ), [handleMealAction, colors, navigation, user]);

  const renderDateChip = useCallback(({ item }) => (
    <TouchableOpacity
      style={[
        styles.dateChip,
        manualInput.meal_date === item.value && styles.dateChipSelected,
        { backgroundColor: manualInput.meal_date === item.value ? '#D4AF37' : colors.card }
      ]}
      onPress={() => handleDateChipPress(item.value)}
      accessibilityRole="button"
      accessibilityLabel={`Select date ${item.label}`}
      accessibilityState={{ selected: manualInput.meal_date === item.value }}
    >
      <Text style={[
        styles.dateChipText,
        manualInput.meal_date === item.value && styles.dateChipTextSelected,
        { color: manualInput.meal_date === item.value ? '#ffffff' : colors.text }
      ]}>
        {item.label}
      </Text>
    </TouchableOpacity>
  ), [manualInput.meal_date, handleDateChipPress, colors]);

  // Only after all hooks:
  // if (isLoading) { return ... }
  // if (supabaseError) { return ... }
  // ...rest of component...

  // Loading state
  if (userLoading) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading user session...</Text>
        </View>
      </SafeAreaView>
    );
  }
  if (isLoading) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading your nutrition data...</Text>
        </View>
      </SafeAreaView>
    );
  }
  if (supabaseError) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.errorContainer}>
          <Ionicons name="warning" size={24} color="#ef4444" />
          <Text style={[styles.errorText, { color: colors.text }]}>{supabaseError}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => fetchData()} accessibilityRole="button" accessibilityLabel="Retry loading data">
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }
  if (!user) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading user session...</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Guard: If user or dateRange is not ready, show loading
  if (!user || !dateRange) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} accessible={true}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: colors.background }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        accessible={true}
      >
        <ScrollView
          style={[styles.container, { paddingHorizontal: 20, backgroundColor: colors.background }]}
          contentContainerStyle={{ paddingBottom: 0, paddingTop: 0, backgroundColor: colors.background }}
          contentInsetAdjustmentBehavior="never"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              colors={['#D4AF37']}
              tintColor="#D4AF37"
            />
          }
          showsVerticalScrollIndicator={false}
          accessible={true}
        >
          {/* Transparent spacer for status bar */}
          <View style={{ height: 40, backgroundColor: 'transparent' }} />

          {/* Feedback Alert */}
          <FeedbackAlert
            feedback={feedbackItems}
            onDismiss={dismissFeedback}
          />

          {/* Summary Card - Side-by-Side Cockpit Layout */}
          <View style={[styles.summaryCardContainer]} accessible={true} accessibilityLabel="Nutrition summary card" {...panResponder.panHandlers}>
            <LinearGradient
              colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[
                styles.cardGradient,
                {
                  borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                  // Light mode: soft shadow
                  ...(isDarkMode ? {} : {
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.05,
                    shadowRadius: 8,
                    elevation: 3,
                  }),
                }
              ]}
            >
              {/* Date Header Inside Card */}
              <View style={styles.summaryCardHeader}>
                <Text style={[styles.summaryCardHeaderText, { color: colors.text }]}>
                  {selectedDate === new Date().toLocaleDateString('en-CA') ? 'Today' :
                    new Date(selectedDate).toLocaleDateString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric'
                    })}
                </Text>
                <View style={styles.summaryCardHeaderNav}>
                  <TouchableOpacity
                    style={styles.summaryCardNavButton}
                    onPress={goToPreviousDay}
                    accessibilityRole="button"
                    accessibilityLabel="Go to previous day"
                  >
                    <Ionicons name="chevron-back" size={18} color={colors.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.summaryCardNavButton}
                    onPress={goToNextDay}
                    disabled={selectedDate >= new Date().toLocaleDateString('en-CA')}
                    accessibilityRole="button"
                    accessibilityLabel="Go to next day"
                  >
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={selectedDate >= new Date().toLocaleDateString('en-CA') ? colors.textSecondary : colors.text}
                    />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.summaryCardContent}>
                {/* LEFT SIDE: Calorie Ring (40%) */}
                <View style={styles.summaryCardLeft}>
                  <View style={styles.ringWrapperCompact}>
                    <View style={styles.ringGlowContainerCompact}>
                      <Svg width={140} height={140} style={styles.ringSvgCompact}>
                        <Defs>
                          <SvgLinearGradient id="goldGradient" x1="0%" y1="0%" x2="100%" y2="0%" gradientUnits="userSpaceOnUse">
                            <Stop offset="0%" stopColor="#D4AF37" stopOpacity="1" />
                            <Stop offset="100%" stopColor="#BF953F" stopOpacity="1" />
                          </SvgLinearGradient>
                        </Defs>

                        {/* Background Track */}
                        <Circle
                          cx="70"
                          cy="70"
                          r="62"
                          stroke={isDarkMode ? "#333333" : "#E5E5EA"}
                          strokeWidth="10"
                          fill="none"
                          strokeLinecap="round"
                        />

                        {/* Progress Arc */}
                        {(() => {
                          const caloriePercent = (today.calories / (nutritionGoals.calories || 2000)) * 100;
                          const isOver = caloriePercent > 100;
                          const displayPercent = Math.min(caloriePercent, 100);
                          const circumference = 2 * Math.PI * 62;
                          const strokeDashoffset = isOver ? 0 : circumference - (displayPercent / 100) * circumference;
                          const rotation = -90; // Start from top

                          return (
                            <Circle
                              cx="70"
                              cy="70"
                              r="62"
                              stroke={isOver ? "#FF4444" : "url(#goldGradient)"}
                              strokeWidth="10"
                              fill="none"
                              strokeLinecap="round"
                              strokeDasharray={circumference}
                              strokeDashoffset={strokeDashoffset}
                              transform={`rotate(${rotation} 70 70)`}
                            />
                          );
                        })()}
                      </Svg>
                    </View>

                    {/* Center Text - Remaining Calories */}
                    <View style={styles.ringCenterTextCompact}>
                      {(() => {
                        const remaining = Math.round((nutritionGoals.calories || 2000) - (today.calories || 0));
                        const isOver = remaining < 0;
                        return (
                          <>
                            <Text style={[
                              styles.ringNumberCompact,
                              styles.monospaceText,
                              {
                                color: isOver ? '#FF4444' : colors.text,
                                fontWeight: isOver ? '800' : '700'
                              }
                            ]}>
                              {isOver ? Math.abs(remaining) : remaining}
                            </Text>
                            <Text style={[
                              styles.ringLabelCompact,
                              {
                                color: isOver ? '#FF6666' : '#AAAAAA'
                              }
                            ]}>
                              {isOver ? 'Over' : 'Remaining'}
                            </Text>
                            <Text style={[styles.ringGoalText, { color: '#666666' }]}>
                              Goal: {Math.round(nutritionGoals.calories || 2000)} kcal
                            </Text>
                          </>
                        );
                      })()}
                    </View>
                  </View>
                </View>

                {/* RIGHT SIDE: Macro Bars (60%) */}
                <View style={styles.summaryCardRight}>
                  {/* Protein Bar */}
                  <View style={styles.macroBarCompact}>
                    <View style={styles.macroBarLabelRow}>
                      <Text style={[styles.macroBarLabel, { color: colors.text }]}>Protein</Text>
                      <Text style={[styles.macroBarValue, styles.monospaceText, { color: colors.primary }]}>
                        {Math.round(today.protein || 0)} / {Math.round(nutritionGoals.protein || 150)}g
                      </Text>
                    </View>
                    <View style={styles.macroBarWrapperCompact}>
                      <View style={[styles.macroBarBackgroundCompact, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                        <View
                          style={[
                            styles.macroBarFillCompact,
                            {
                              width: `${Math.min((today.protein / (nutritionGoals.protein || 150)) * 100, 100)}%`,
                            }
                          ]}
                        >
                          <LinearGradient
                            colors={isDarkMode ? ['#D4AF37', '#BF953F'] : ['#D4AF37', '#C9A227']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={styles.macroBarGradientCompact}
                          />
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* Carbs Bar */}
                  <View style={styles.macroBarCompact}>
                    <View style={styles.macroBarLabelRow}>
                      <Text style={[styles.macroBarLabel, { color: colors.text }]}>Carbs</Text>
                      <Text style={[styles.macroBarValue, styles.monospaceText, { color: isDarkMode ? '#D97706' : '#B45309' }]}>
                        {Math.round(today.carbs || 0)} / {Math.round(nutritionGoals.carbs || 250)}g
                      </Text>
                    </View>
                    <View style={styles.macroBarWrapperCompact}>
                      <View style={[styles.macroBarBackgroundCompact, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                        <View
                          style={[
                            styles.macroBarFillCompact,
                            {
                              width: `${Math.min((today.carbs / (nutritionGoals.carbs || 250)) * 100, 100)}%`,
                            }
                          ]}
                        >
                          <LinearGradient
                            colors={isDarkMode ? ['#D97706', '#B45309'] : ['#F59E0B', '#D97706']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={styles.macroBarGradientCompact}
                          />
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* Fat Bar */}
                  <View style={styles.macroBarCompact}>
                    <View style={styles.macroBarLabelRow}>
                      <Text style={[styles.macroBarLabel, { color: colors.text }]}>Fat</Text>
                      <Text style={[styles.macroBarValue, styles.monospaceText, { color: isDarkMode ? '#F87171' : '#DC2626' }]}>
                        {Math.round(today.fat || 0)} / {Math.round(nutritionGoals.fat || 70)}g
                      </Text>
                    </View>
                    <View style={styles.macroBarWrapperCompact}>
                      <View style={[styles.macroBarBackgroundCompact, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                        <View
                          style={[
                            styles.macroBarFillCompact,
                            {
                              width: `${Math.min((today.fat / (nutritionGoals.fat || 70)) * 100, 100)}%`,
                            }
                          ]}
                        >
                          <LinearGradient
                            colors={isDarkMode ? ['#F87171', '#EF4444'] : ['#DC2626', '#B91C1C']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={styles.macroBarGradientCompact}
                          />
                        </View>
                      </View>
                    </View>
                  </View>
                </View>
              </View>
            </LinearGradient>
          </View>

          {/* Step Count Card */}
          <StepCountCard />
          <View style={{ marginBottom: 16 }}>
            <ProgramScout
              message={activeNutritionNudge?.text}
              subMessage={activeNutritionNudge?.subMessage}
              isLoading={!activeNutritionNudge}
              onPress={nextNutritionNudge}
              currentIndex={nutritionIndex}
              total={allNutritionNudges.length}
            />
          </View>

          {/* Selected Date's Meals */}
          {/* Selected Date's Meals */}
          <View style={[styles.mealsContainer]}>
            <LinearGradient
              colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[
                styles.cardGradient,
                {
                  borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                  // Light mode: soft shadow
                  ...(isDarkMode ? {} : {
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.05,
                    shadowRadius: 8,
                    elevation: 3,
                  }),
                }
              ]}
            >
              <View style={styles.cardContent}>
                <View style={styles.mealsHeader}>
                  <View style={styles.mealsTitleContainer}>
                    <Ionicons name="restaurant" size={20} color="#D4AF37" />
                    <Text style={[styles.mealsTitle, { color: colors.text }]}>
                      {selectedDate === new Date().toLocaleDateString('en-CA') ? 'Today\'s Meals' :
                        new Date(selectedDate).toLocaleDateString('en-US', {
                          weekday: 'long'
                        }) + '\'s Meals'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setInfoModalVisible(true)}
                      style={{ marginLeft: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Meal info"
                    >
                      <Ionicons name="information-circle-outline" size={20} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={styles.addMealButtonWrapper}
                    onPress={() => navigation.navigate('Log')}
                    accessibilityRole="button"
                    accessibilityLabel="Add meal"
                  >
                    <LinearGradient
                      colors={['#D4AF37', '#BF953F']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.addMealButtonGradient}
                    >
                      <View style={styles.addMealButtonInner}>
                        <Ionicons name="add-circle" size={20} color="#1A1A1A" />
                      </View>
                    </LinearGradient>
                  </TouchableOpacity>
                </View>

                {todayMeals.length > 0 ? (
                  <View style={styles.mealsList}>
                    {todayMeals.map((meal, index) => (
                      <TouchableOpacity
                        key={meal.meal_id || index}
                        style={[styles.mealCard, {
                          backgroundColor: isDarkMode ? '#2A2A2A' : colors.card,
                          borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.05)' : colors.border,
                          ...(isDarkMode ? {} : {
                            shadowColor: '#000',
                            shadowOffset: { width: 0, height: 2 },
                            shadowOpacity: 0.05,
                            shadowRadius: 8,
                            elevation: 2,
                          }),
                        }]}
                        onPress={() => {
                          // Navigate to RefinedMealAnalysisScreen in edit mode (same pattern as MealHistoryScreen)
                          navigation.navigate('RefinedMealAnalysis', {
                            editingMealId: meal.meal_id,
                            originalDate: meal.timestamp, // Pass original created_at to preserve date
                            mealName: meal.meal_name,
                            userId: user.id
                          });
                        }}
                        activeOpacity={0.7}
                      >
                        <View style={styles.mealHeader}>
                          <View style={styles.mealTitleRow}>
                            <Text style={[styles.mealName, { color: colors.text }]}>
                              {meal.meal_name || 'Unnamed Meal'}
                            </Text>
                            <TouchableOpacity
                              style={styles.mealTypeButton}
                              onPress={(e) => {
                                e.stopPropagation(); // Prevent card tap when clicking time
                                openTimePicker(meal);
                              }}
                            >
                              <View style={[styles.mealTypeChip, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                                <Ionicons name="time-outline" size={14} color="#D4AF37" style={{ marginRight: 4 }} />
                                <Text style={styles.mealTypeLabel}>
                                  {meal.timestamp ? new Date(meal.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'N/A'}
                                </Text>
                                <Ionicons name="pencil" size={10} color="#64748b" style={{ marginLeft: 4 }} />
                              </View>
                            </TouchableOpacity>
                          </View>
                          <View style={styles.mealActions}>
                            <TouchableOpacity
                              style={styles.mealActionButton}
                              onPress={(e) => {
                                e.stopPropagation(); // Prevent card tap when clicking action button
                                setSelectedMeal(meal);
                                setIsMealActionModalVisible(true);
                              }}
                            >
                              <Ionicons name="ellipsis-vertical" size={16} color={colors.textSecondary} />
                            </TouchableOpacity>
                          </View>
                        </View>
                        <View style={styles.mealMacros}>
                          <View style={styles.macroItem}>
                            <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>Calories</Text>
                            <Text style={[styles.macroValue, { color: colors.text }]}>{Math.round(meal.calories || 0)}</Text>
                          </View>
                          <View style={styles.macroItem}>
                            <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>Protein</Text>
                            <Text style={[styles.macroValue, { color: colors.text }]}>{Math.round(meal.protein || 0)}g</Text>
                          </View>
                          <View style={styles.macroItem}>
                            <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>Carbs</Text>
                            <Text style={[styles.macroValue, { color: colors.text }]}>{Math.round(meal.carbs || 0)}g</Text>
                          </View>
                          <View style={styles.macroItem}>
                            <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>Fat</Text>
                            <Text style={[styles.macroValue, { color: colors.text }]}>{Math.round(meal.fat || 0)}g</Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={styles.noMealsContainer}>
                    <Ionicons name="restaurant-outline" size={48} color={colors.textSecondary} />
                    <Text style={[styles.noMealsText, { color: colors.textSecondary }]}>
                      No meals logged for {selectedDate === new Date().toLocaleDateString('en-CA') ? 'today' :
                        new Date(selectedDate).toLocaleDateString('en-US', {
                          weekday: 'long'
                        }).toLowerCase()}
                    </Text>
                    <TouchableOpacity
                      style={[styles.addFirstMealButton, { backgroundColor: '#D4AF37' }]}
                      onPress={() => navigation.navigate('Log')}
                    >
                      <Ionicons name="add" size={16} color="#fff" />
                      <Text style={[styles.addFirstMealButtonText, { color: '#fff' }]}>Add First Meal</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </LinearGradient>
          </View>

          <TouchableOpacity
            style={[styles.viewHistoryButton, {
              backgroundColor: isDarkMode ? '#2A2A2A' : colors.card,
              borderWidth: 1,
              borderColor: isDarkMode ? '#333333' : colors.border,
              marginTop: 14,
              ...(isDarkMode ? {} : {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.08,
                shadowRadius: 12,
                elevation: 3,
              }),
            }]}
            onPress={() => navigation.navigate('MealHistory')}
            accessibilityRole="button"
            accessibilityLabel="View full meal history"
            accessibilityHint="Navigates to your complete meal history grouped by date"
          >
            <Text style={[styles.viewHistoryButtonText, { color: '#D4AF37' }]}>View Full Meal History</Text>
            <Ionicons name="chevron-forward" size={16} color="#D4AF37" />
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Weight Modal */}
      <Modal
        visible={isWeightModalVisible}
        onRequestClose={() => setWeightModalVisible(false)}
        animationType="slide"
        presentationStyle="pageSheet"
        accessible={true}
      >
        <View style={styles.modal} accessible={true} accessibilityLabel="Log weight modal">
          <Text style={styles.modalTitle}>Log Weight</Text>
          <TextInput
            style={styles.input}
            placeholder="Weight (kg)"
            keyboardType="numeric"
            value={manualInput.weight}
            onChangeText={(text) => setManualInput({ ...manualInput, weight: text })}
            placeholderTextColor="#94a3b8"
            accessibilityLabel="Weight input"
            accessibilityHint="Enter your current weight in kilograms"
          />
          <View style={styles.modalButtonContainer}>
            <TouchableOpacity style={styles.inputModalButton} onPress={handleWeightInput} accessibilityRole="button" accessibilityLabel="Submit weight">
              <Text style={styles.inputModalButtonText}>Submit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.inputCancelButton} onPress={() => setWeightModalVisible(false)} accessibilityRole="button" accessibilityLabel="Cancel weight">
              <Text style={styles.inputCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Meal Modal */}
      <Modal
        visible={isMealModalVisible}
        onRequestClose={() => {
          setMealModalVisible(false);
          Keyboard.dismiss();
        }}
        animationType="slide"
        presentationStyle="pageSheet"
        accessible={true}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, backgroundColor: colors.background }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
        >
          <View style={[styles.modal, { backgroundColor: colors.background }]} accessible={true} accessibilityLabel="Log meal modal">
            <Text style={[styles.modalTitle, { color: colors.text }]}>Log Meal</Text>

            <TextInput
              style={[styles.input, {
                backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                color: colors.text,
                borderColor: isDarkMode ? '#404040' : colors.border,
                borderWidth: 1,
              }]}
              placeholder="Food Name"
              value={manualInput.food}
              onChangeText={(text) => setManualInput({ ...manualInput, food: text })}
              placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              accessibilityLabel="Food name input"
            />
            <TextInput
              style={[styles.input, {
                backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                color: colors.text,
                borderColor: isDarkMode ? '#404040' : colors.border,
                borderWidth: 1,
              }]}
              placeholder="Serving Size (e.g., 200g, 1 cup, 100ml)"
              value={manualInput.serving_size}
              onChangeText={(text) => setManualInput({ ...manualInput, serving_size: text })}
              placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              accessibilityLabel="Serving size input"
            />
            <View style={{ width: '85%', marginBottom: 12 }}>
              <Text style={[styles.dateLabel, { color: colors.text }]}>Date</Text>
              <FlatList
                data={dateOptions}
                renderItem={renderDateChip}
                keyExtractor={(item) => item.value}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dateSelectorContainer}
              />
            </View>
            <TextInput
              style={[styles.input, {
                backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                color: colors.text,
                borderColor: isDarkMode ? '#404040' : colors.border,
                borderWidth: 1,
              }]}
              placeholder="Calories"
              keyboardType="numeric"
              returnKeyType="done"
              value={manualInput.calories}
              onChangeText={(text) => setManualInput({ ...manualInput, calories: text })}
              onSubmitEditing={() => Keyboard.dismiss()}
              placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              accessibilityLabel="Calories input"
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
              returnKeyType="done"
              value={manualInput.protein}
              onChangeText={(text) => setManualInput({ ...manualInput, protein: text })}
              onSubmitEditing={() => Keyboard.dismiss()}
              placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              accessibilityLabel="Protein input"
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
              returnKeyType="done"
              value={manualInput.carbs}
              onChangeText={(text) => setManualInput({ ...manualInput, carbs: text })}
              onSubmitEditing={() => Keyboard.dismiss()}
              placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              accessibilityLabel="Carbs input"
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
              value={manualInput.fat}
              onChangeText={(text) => setManualInput({ ...manualInput, fat: text })}
              onSubmitEditing={() => Keyboard.dismiss()}
              placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
              accessibilityLabel="Fat input"
            />

            <View style={styles.modalButtonContainerColumn}>
              <TouchableOpacity style={styles.inputModalButtonFull} onPress={handleManualInput} accessibilityRole="button" accessibilityLabel="Submit meal">
                <Text style={styles.inputModalButtonText}>Submit</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.inputCancelButtonFull, {
                backgroundColor: isDarkMode ? '#404040' : colors.card,
                borderColor: isDarkMode ? '#606060' : colors.border,
              }]} onPress={() => {
                setMealModalVisible(false);
                Keyboard.dismiss();
              }} accessibilityRole="button" accessibilityLabel="Cancel meal">
                <Text style={[styles.inputCancelButtonText, { color: isDarkMode ? '#e0e0e0' : colors.text }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Favorites/Recent Meals Modal */}
      <Modal
        visible={isRecentMealsModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setRecentMealsModalVisible(false)}
      >
        <View style={styles.centeredModalContainer}>
          <View style={[styles.favesModalCard, {
            backgroundColor: isDarkMode ? '#1a1a1a' : '#ffffff',
            borderColor: isDarkMode ? '#404040' : '#e2e8f0',
          }]}>
            <View style={styles.favesTabRow}>
              <TouchableOpacity
                style={[styles.favesTabBtn, favesTab === 'faves' && styles.favesTabBtnActive, {
                  backgroundColor: favesTab === 'faves'
                    ? (isDarkMode ? '#c0c0c0' : '#D4AF37')
                    : (isDarkMode ? '#404040' : colors.pillTabBackground),
                  borderColor: isDarkMode ? '#606060' : colors.border,
                }]}
                onPress={() => setFavesTab('faves')}
              >
                <Text style={[styles.favesTabText, favesTab === 'faves' && styles.favesTabTextActive, {
                  color: favesTab === 'faves'
                    ? (isDarkMode ? '#000000' : '#ffffff')
                    : colors.text
                }]}>Favourites</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.favesTabBtn, favesTab === 'recent' && styles.favesTabBtnActive, {
                  backgroundColor: favesTab === 'recent'
                    ? (isDarkMode ? '#c0c0c0' : '#D4AF37')
                    : (isDarkMode ? '#404040' : colors.pillTabBackground),
                  borderColor: isDarkMode ? '#606060' : colors.border,
                }]}
                onPress={() => setFavesTab('recent')}
              >
                <Text style={[styles.favesTabText, favesTab === 'recent' && styles.favesTabTextActive, {
                  color: favesTab === 'recent'
                    ? (isDarkMode ? '#000000' : '#ffffff')
                    : colors.text
                }]}>Recent</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={favesTab === 'faves' ? faveMeals : recentMeals}
              keyExtractor={item => item.meal_id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.faveMealCard, {
                    backgroundColor: isDarkMode ? '#404040' : '#f8fafc',
                    borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                  }]}
                  onPress={() => handleSelectSavedMeal(item)}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[styles.faveMealName, { color: colors.text }]}>{item.meal_name}</Text>
                    {item.favourite && <Ionicons name="heart" size={16} color="#D4AF37" style={{ marginLeft: 6 }} />}
                  </View>
                  <Text style={[styles.faveMealMacros, { color: colors.textSecondary }]}>{item.calories} kcal | P: {item.protein}g C: {item.carbs}g F: {item.fat}g</Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={<Text style={[styles.emptyText, { color: colors.textSecondary }]}>No meals found</Text>}
              style={{ width: '100%', marginTop: 8 }}
            />
            <TouchableOpacity style={[styles.inputCancelButtonFull, {
              backgroundColor: isDarkMode ? '#404040' : '#f1f5f9',
              borderColor: isDarkMode ? '#606060' : '#e2e8f0',
            }]} onPress={() => setRecentMealsModalVisible(false)} accessibilityRole="button" accessibilityLabel="Close favourites modal">
              <Text style={[styles.inputCancelButtonText, { color: isDarkMode ? '#e0e0e0' : '#64748b' }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Meal Action Modal */}
      <Modal
        visible={isMealActionModalVisible && !!selectedMeal}
        onRequestClose={() => {
          setIsMealActionModalVisible(false);
          setSelectedMeal(null);
        }}
        animationType="fade"
        transparent={true}
        accessible={true}
      >
        <View style={styles.centeredModalContainer} accessible={true} accessibilityLabel="Meal actions modal">
          <View style={[styles.compactModalCard, {
            backgroundColor: isDarkMode ? '#2A2A2A' : '#ffffff',
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : '#e2e8f0',
            borderWidth: 1,
          }]} accessible={true}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Meal Actions</Text>
            <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>{selectedMeal?.meal_name || 'Unnamed Meal'}</Text>
            <View style={styles.actionButtonContainer}>
              <TouchableOpacity
                style={[styles.actionButton, {
                  backgroundColor: isDarkMode ? '#404040' : '#f8fafc',
                  borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                }]}
                onPress={handleAddToFavorites}
                accessibilityRole="button"
                accessibilityLabel={selectedMeal?.favourite ? "Remove from favorites" : "Add to favorites"}
              >
                <Ionicons
                  name={selectedMeal?.favourite ? "heart" : "heart-outline"}
                  size={24}
                  color="#D4AF37"
                />
                <Text style={[styles.actionButtonText, { color: colors.text }]}>
                  {selectedMeal?.favourite ? 'Remove from Favorites' : 'Add to Favorites'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionButton, {
                  backgroundColor: isDarkMode ? '#404040' : '#f8fafc',
                  borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                }]}
                onPress={handleDeleteMeal}
                accessibilityRole="button"
                accessibilityLabel="Delete meal"
              >
                <Ionicons name="trash" size={24} color={isDarkMode ? '#f87171' : '#F44336'} />
                <Text style={[styles.actionButtonText, { color: colors.text }]}>Delete</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={[styles.mealActionCancelButton, {
                backgroundColor: isDarkMode ? '#404040' : '#f1f5f9',
                borderColor: isDarkMode ? '#606060' : '#e2e8f0',
              }]}
              onPress={() => setIsMealActionModalVisible(false)}
              accessibilityRole="button"
              accessibilityLabel="Cancel meal action"
            >
              <Text style={[styles.inputCancelButtonText, { color: isDarkMode ? '#e0e0e0' : '#64748b' }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Meal Type Selection Modal */}
      {isMealTypeModalVisible && editingMealType && (
        <Modal
          visible={isMealTypeModalVisible}
          onRequestClose={() => setIsMealTypeModalVisible(false)}
          animationType="slide"
          transparent={true}
          presentationStyle="overFullScreen"
          accessible={true}
        >
          <View style={styles.centeredModalContainer} accessible={true} accessibilityLabel="Meal type selection modal">
            <View style={[styles.compactModalCard, {
              backgroundColor: isDarkMode ? '#1a1a1a' : '#ffffff',
              borderColor: isDarkMode ? '#404040' : '#e2e8f0',
            }]} accessible={true}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Change Meal Type</Text>
              <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                {editingMealType.meal_name || 'Unnamed Meal'}
              </Text>

              <View style={styles.mealTypeOptions}>
                {['breakfast', 'lunch', 'dinner', 'snack'].map((mealType) => {
                  const mealTypeInfo = getMealTypeInfo(mealType);
                  const currentMealType = editingMealType.meal_type || determineMealTypeFromTimestamp(editingMealType.timestamp);
                  const isSelected = currentMealType === mealType;

                  return (
                    <TouchableOpacity
                      key={mealType}
                      style={[
                        styles.mealTypeOption,
                        {
                          backgroundColor: isSelected ? mealTypeInfo.color + '20' : 'transparent',
                          borderColor: isSelected ? mealTypeInfo.color : colors.border,
                        }
                      ]}
                      onPress={() => handleMealTypeUpdate(mealType)}
                    >
                      <Text style={styles.mealTypeOptionIcon}>{mealTypeInfo.icon}</Text>
                      <Text style={[
                        styles.mealTypeOptionLabel,
                        { color: isSelected ? mealTypeInfo.color : colors.text }
                      ]}>
                        {mealTypeInfo.label}
                      </Text>
                      {isSelected && (
                        <Ionicons name="checkmark" size={20} color={mealTypeInfo.color} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.border }]}
                onPress={() => setIsMealTypeModalVisible(false)}
              >
                <Text style={[styles.modalButtonText, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {/* Time Picker Modal */}
      <Modal
        visible={isTimePickerVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setTimePickerVisible(false)}
      >
        <View style={styles.centeredModalContainer}>
          <TouchableOpacity activeOpacity={1} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setTimePickerVisible(false)} />
          <View style={[styles.compactModalCard, { backgroundColor: isDarkMode ? '#1A1A1A' : '#FFFFFF', width: '80%' }]}>
            <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 4 }]}>
              Edit Time
            </Text>
            <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
              {editingMealForTime?.meal_name || 'Meal'}
            </Text>

            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 20 }}>
              {/* Hour Picker */}
              <View style={{ width: 80, height: 150, overflow: 'hidden' }}>
                <Picker
                  selectedValue={selectedHour}
                  onValueChange={(itemValue) => setSelectedHour(itemValue)}
                  itemStyle={{ color: colors.text, fontSize: 18, height: 150 }}
                  dropdownIconColor={colors.text}
                >
                  {Array.from({ length: 24 }).map((_, i) => (
                    <Picker.Item key={i} label={i.toString().padStart(2, '0')} value={i.toString()} color={colors.text} />
                  ))}
                </Picker>
              </View>
              <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>:</Text>
              {/* Minute Picker */}
              <View style={{ width: 80, height: 150, overflow: 'hidden' }}>
                <Picker
                  selectedValue={selectedMinute}
                  onValueChange={(itemValue) => setSelectedMinute(itemValue)}
                  itemStyle={{ color: colors.text, fontSize: 18, height: 150 }}
                  dropdownIconColor={colors.text}
                >
                  {Array.from({ length: 60 }).map((_, i) => (
                    <Picker.Item key={i} label={i.toString().padStart(2, '0')} value={i.toString()} color={colors.text} />
                  ))}
                </Picker>
              </View>
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 10 }}>
              <TouchableOpacity
                style={[styles.inputCancelButton, { flex: 1, marginTop: 0 }]}
                onPress={() => setTimePickerVisible(false)}
              >
                <Text style={styles.inputCancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.inputModalButton, { flex: 1, marginRight: 0 }]}
                onPress={saveMealTime}
              >
                <Text style={[styles.inputModalButtonText, { color: '#ffffff' }]}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Info Modal */}
      <Modal
        visible={isInfoModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setInfoModalVisible(false)}
      >
        <View style={styles.centeredModalContainer}>
          <TouchableOpacity activeOpacity={1} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setInfoModalVisible(false)} />
          <View style={[styles.compactModalCard, { backgroundColor: isDarkMode ? '#1A1A1A' : '#FFFFFF', width: '85%' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <Ionicons name="information-circle" size={24} color="#D4AF37" style={{ marginRight: 8 }} />
              <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 0 }]}>
                Meal Cards Guide
              </Text>
            </View>

            <ScrollView style={{ maxHeight: 400 }}>
              <View style={{ marginBottom: 16 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Menu Options (...)</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                  Click the ... settings to <Text style={{ fontWeight: '700', color: colors.text }}>Delete</Text> or <Text style={{ fontWeight: '700', color: colors.text }}>Add to Favorites</Text> for future use.
                </Text>
              </View>

              <View style={{ marginBottom: 16 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Edit Details</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                  Click on the <Text style={{ fontWeight: '700', color: colors.text }}>Meal Card</Text> itself to edit ingredients or modify the meal.
                </Text>
              </View>

              <View style={{ marginBottom: 16 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Edit Time</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                  Click on the <Text style={{ fontWeight: '700', color: colors.text }}>Time</Text> display to adjust when you ate.
                </Text>
              </View>

              <View style={{ marginBottom: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 }}>Date Consistency</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                  Dates can only be selected during creation (Yesterday or Today) to encourage consistency and discipline.
                </Text>
              </View>
            </ScrollView>

            <TouchableOpacity
              style={[styles.inputModalButtonFull, { marginTop: 16 }]}
              onPress={() => setInfoModalVisible(false)}
            >
              <Text style={[styles.inputModalButtonText, { color: '#ffffff', fontWeight: 'bold' }]}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View >
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    padding: 20,
  },
  donutContainer: {
    flexDirection: 'column',
    alignItems: 'center',
    marginBottom: 20,
    borderRadius: 16,
    overflow: 'hidden',
  },
  cardGradient: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  cardContent: {
    padding: 16,
  },

  chartContainer: {
    width: screenWidth - 20,
    alignItems: 'left',
    paddingHorizontal: 1,
    paddingVertical: 1,
    marginLeft: -1,
    marginRight: 2,
  },

  weightChartContainer: {
    borderRadius: 2,
    alignItems: 'left',         // Rounded corners
    overflow: 'hidden',         // Clips content to rounded corners
    marginVertical: 2,          // Vertical spacing
    shadowColor: '#000',        // Shadow color
    shadowOffset: { width: 0, height: 4 },  // Shadow position
    shadowOpacity: 0.1,         // Shadow transparency
    shadowRadius: 8,            // Shadow blur
    elevation: 4,               // Android shadow
  },
  futuristicChartContainer: {
    borderRadius: 20,
    padding: 20,
    marginVertical: 2,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 8,
    borderWidth: 0,
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  macroIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  macroDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 8,
  },
  macroTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1e293b',
    letterSpacing: 1,
  },




  modal: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  loadingText: {
    fontSize: 16,
    textAlign: 'center',
    marginTop: 16,
    color: '#64748b',
    fontWeight: '500',
  },
  errorText: {
    fontSize: 14,
    textAlign: 'center',
    marginTop: 12,
    color: '#ef4444',
    fontWeight: '500',
  },
  errorContainer: {
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#fef2f2',
    borderRadius: 12,
    marginHorizontal: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  modalButtonContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginTop: 24,
    gap: 8,
  },
  modalButtonContainerColumn: {
    flexDirection: 'column',
    width: '100%',
    marginTop: 24,
  },
  inputModalButtonFull: {
    width: '100%',
    paddingVertical: 12,
    backgroundColor: '#D4AF37',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputCancelButtonFull: {
    width: '100%',
    paddingVertical: 12,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginTop: 10,
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'center',
    marginBottom: 8,
    fontStyle: 'italic',
  },
  input: {
    width: '85%',
    height: 48,
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 16,
    paddingHorizontal: 16,
    color: '#1e293b',
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  dateLabel: {
    color: '#1e293b',
    marginBottom: 8,
    fontSize: 14,
    fontWeight: '500',
  },
  chartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 1,
  },
  weightInfoContainer: {
    flex: 1,
  },
  currentWeightContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8, // Moves the "Current: ..." text down
  },
  currentWeightLabel: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  currentWeight: {
    fontSize: 16,
    color: '#D4AF37',
    fontWeight: '600',
  },
  addWeightButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#D4AF37',
  },
  swipeIndicator: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 16,
    paddingVertical: 8,
  },
  dotIndicator: {
    flexDirection: 'row',
    gap: 12,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#cbd5e1',
  },
  activeDot: {
    backgroundColor: '#D4AF37',
  },
  mealCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    marginTop: 5,
    marginBottom: 5,
    marginHorizontal: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 6,
  },
  mealCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  mealCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  mealCardTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1e293b',
  },
  mealActionButton: {
    padding: 4,
  },
  mealCardContent: {
    gap: 4,
  },
  mealCardCalories: {
    fontSize: 16,
    fontWeight: '500',
    color: '#FFFFFF',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  mealCardMacros: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 4,
  },
  mealCardMacro: {
    fontSize: 14,
    color: '#64748b',
  },
  mealCardTime: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 4,
  },

  modalSubtitle: {
    fontSize: 16,
    color: '#64748b',
    marginBottom: 20,
    textAlign: 'center',
  },
  actionButtonContainer: {
    gap: 12,
    marginBottom: 24,
  },
  actionButton: {
    width: '100%',
    paddingVertical: 14,
    marginBottom: 12,
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonIcon: {
    marginRight: 12,
  },
  actionButtonText: {
    color: '#1e293b',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  // For destructive (Delete) button, override background and text color inline in the TouchableOpacity if needed.
  dateSelectorContainer: {
    paddingHorizontal: 4,
    gap: 8,
  },
  dateChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    minWidth: 80,
    alignItems: 'center',
  },
  dateChipSelected: {
    backgroundColor: '#D4AF37',
    borderColor: '#D4AF37',
  },
  dateChipText: {
    color: '#64748b',
    fontSize: 14,
    fontWeight: '500',
  },
  dateChipTextSelected: {
    color: '#ffffff',
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryButton: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 24,
    backgroundColor: '#D4AF37',
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },

  favoriteIcon: {
    marginLeft: 8,
  },

  viewHistoryButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  viewHistoryButtonText: {
    fontSize: 16,
    color: '#D4AF37',
    fontWeight: '600',
  },
  // Removed old XP styles - replaced with RPG health/mana/energy/power system
  calorieRingContainer: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
  },
  calorieRingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginBottom: 20,
  },
  ringWrapper: {
    width: 180,
    height: 180,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    position: 'relative',
  },
  ringGlowContainer: {
    width: 180,
    height: 180,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  ringGlowContainerCompact: {
    width: 140,
    height: 140,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  ringSvg: {
    width: 180,
    height: 180,
  },
  ringCenterText: {
    position: 'absolute',
    width: 180,
    height: 180,
    justifyContent: 'center',
    alignItems: 'center',
    top: 0,
    left: 0,
  },
  ringNumber: {
    fontSize: 36,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
    textAlign: 'center',
  },
  ringLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: '#AAAAAA',
    textAlign: 'center',
  },
  healthBarContainer: {
    width: '100%',
    marginBottom: 0,
    paddingTop: 6,
    paddingRight: 8,
    paddingLeft: 8,
    paddingBottom: 2,
  },
  healthBarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  healthBarTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1e293b',
    fontStyle: 'italic',
    marginTop: 0,
    marginBottom: 0,
  },
  headerText: {
    letterSpacing: -0.5,
  },
  monospaceText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  healthBarWrapper: {
    height: 14,
    backgroundColor: '#404040',
    borderRadius: 8,
    marginBottom: 8,
    overflow: 'hidden',
  },
  healthBarBackground: {
    height: '100%',
    backgroundColor: '#404040',
    borderRadius: 8,
  },
  healthBarFill: {
    height: '100%',
    borderRadius: 8,
    overflow: 'hidden',
  },
  healthBarGradient: {
    flex: 1,
    borderRadius: 8,
  },
  healthBarProgress: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 1,
  },
  healthBarRemainingContainer: {
    // Removed marginLeft: 'auto' since parent now uses justifyContent: 'space-between'
  },
  healthBarRemaining: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  macroRemainingLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  healthBarPercentage: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  healthBarAchievement: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fef3c7',
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginTop: 4,
  },
  healthBarAchievementText: {
    fontSize: 12,
    color: '#d97706',
    fontWeight: '600',
  },
  healthBarWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginTop: 4,
    borderWidth: 1,
  },
  healthBarWarningText: {
    fontSize: 12,
    fontWeight: '600',
  },
  rpgStatsContainer: {
    width: '100%',
    marginBottom: 0,
    borderRadius: 16,
    overflow: 'hidden',
  },
  statBar: {
    marginBottom: 16,
  },
  statBarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 0,
  },
  statBarTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statBarIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#e0f2fe',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
  },
  statBarTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
    fontStyle: 'italic',
    marginTop: 0,
    marginBottom: 0,
  },
  statBarValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e293b',
  },
  statBarWrapper: {
    height: 8,
    backgroundColor: '#404040',
    borderRadius: 4,
    marginTop: 4,
    overflow: 'hidden',
  },
  statBarBackground: {
    height: '100%',
    backgroundColor: '#404040',
    borderRadius: 4,
  },
  statBarFill: {
    height: '100%',
    borderRadius: 4,
    overflow: 'hidden',
  },
  macroBarGradient: {
    flex: 1,
    borderRadius: 4,
  },

  statBarAlert: {
    fontSize: 12,
    color: '#ef4444',
    fontWeight: '600',
    marginLeft: 8,
  },
  barTextContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  barText: {
    fontSize: 12,
    fontWeight: '700',
  },
  centeredModalContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  compactModalCard: {
    width: '90%',
    maxWidth: 400,
    maxHeight: '80%',
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    padding: 24,
    alignItems: 'stretch', // stretch children to full width
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 4,
  },
  inputModalButton: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: '#D4AF37',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  inputModalButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  inputCancelButton: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  inputCancelButtonText: {
    color: '#64748b',
    fontSize: 15,
    fontWeight: '600',
  },
  // For meal action modal Cancel button:
  mealActionCancelButton: {
    width: '60%',
    alignSelf: 'center',
    paddingVertical: 14,
    backgroundColor: '#fff',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginTop: 20,
  },

  favesModalCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    margin: 20,
    maxHeight: '80%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  favesTabRow: {
    flexDirection: 'row',
    marginBottom: 16,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 4,
  },
  favesTabBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
  },
  favesTabBtnActive: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  favesTabText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#64748b',
  },
  favesTabTextActive: {
    color: '#D4AF37',
    fontWeight: '600',
  },
  faveMealCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  // Date Selector Styles
  dateSelectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    marginBottom: 16,
  },
  dateNavButtonMinimal: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDisplayTextMinimal: {
    fontSize: 18,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
  },
  dateNavButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
  },
  dateDisplayButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(16, 185, 129, 0.05)',
  },
  dateDisplayText: {
    fontSize: 16,
    fontWeight: '600',
  },
  // Summary Card - Side-by-Side Layout
  summaryCardContainer: {
    marginBottom: 20,
    borderRadius: 16,
    overflow: 'hidden',
  },
  summaryCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
  },
  summaryCardHeaderText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  summaryCardHeaderNav: {
    flexDirection: 'row',
    gap: 8,
  },
  summaryCardNavButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCardContent: {
    flexDirection: 'row',
    padding: 16,
    paddingTop: 0,
  },
  summaryCardLeft: {
    width: '40%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCardRight: {
    width: '60%',
    paddingLeft: 16,
    justifyContent: 'space-between',
  },
  ringWrapperCompact: {
    width: 140,
    height: 140,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  ringSvgCompact: {
    width: 140,
    height: 140,
  },
  ringCenterTextCompact: {
    position: 'absolute',
    width: 140,
    height: 140,
    justifyContent: 'center',
    alignItems: 'center',
    top: 0,
    left: 0,
  },
  ringNumberCompact: {
    fontSize: 28,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
    textAlign: 'center',
  },
  ringLabelCompact: {
    fontSize: 11,
    fontWeight: '500',
    color: '#AAAAAA',
    textAlign: 'center',
    marginBottom: 2,
  },
  ringGoalText: {
    fontSize: 10,
    fontWeight: '400',
    color: '#666666',
    textAlign: 'center',
  },
  macroBarCompact: {
    marginBottom: 12,
  },
  macroBarLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  macroBarLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  macroBarValue: {
    fontSize: 13,
    fontWeight: '500',
  },
  macroBarWrapperCompact: {
    height: 6,
    borderRadius: 4,
    overflow: 'hidden',
  },
  macroBarBackgroundCompact: {
    height: '100%',
    backgroundColor: '#333333',
    borderRadius: 4,
  },
  macroBarFillCompact: {
    height: '100%',
    borderRadius: 4,
    overflow: 'hidden',
  },
  macroBarGradientCompact: {
    flex: 1,
    borderRadius: 4,
  },
  // Meals Section Styles
  mealsContainer: {
    borderRadius: 16,
    marginBottom: 20,
    overflow: 'hidden',
  },
  mealsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  mealsTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mealsTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  addMealButtonWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
  },
  addMealButtonGradient: {
    width: '100%',
    height: '100%',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMealButtonInner: {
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
  mealsList: {
    gap: 12,
  },
  mealCard: {
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  mealHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  mealName: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },
  mealActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mealActionButton: {
    padding: 4,
  },
  mealTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flex: 1,
    marginRight: 8,
  },
  mealTypeButton: {
    marginLeft: 8,
  },
  mealTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 0,
    gap: 6,
  },
  mealTypeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D4AF37',
    textTransform: 'uppercase',
  },
  mealTypeOptions: {
    gap: 8,
    marginBottom: 20,
  },
  mealTypeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
  },
  mealTypeOptionIcon: {
    fontSize: 20,
  },
  mealTypeOptionLabel: {
    fontSize: 16,
    fontWeight: '500',
    flex: 1,
  },
  mealMacros: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  macroItem: {
    alignItems: 'center',
    flex: 1,
  },
  macroLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 4,
  },
  macroValue: {
    fontSize: 14,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  noMealsContainer: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  noMealsText: {
    fontSize: 16,
    textAlign: 'center',
    marginTop: 12,
    marginBottom: 16,
  },
  addFirstMealButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addFirstMealButtonText: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 4,
  },

  statsGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  statCard: {
    flex: 1,
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 0,
    backgroundColor: '#f8fafc',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: '#6b7280',
  },
  faveMealName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 4,
  },
  faveMealMacros: {
    fontSize: 14,
    color: '#64748b',
  },
  emptyText: {
    textAlign: 'center',
    color: '#94a3b8',
    fontSize: 16,
    fontStyle: 'italic',
    marginTop: 20,
  },
});