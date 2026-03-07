import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, Alert, TextInput, Modal, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { useFocusEffect } from '@react-navigation/native';
import dataRefreshManager from '../utils/DataRefreshManager';
import RefreshNotification from '../components/RefreshNotification';
import { toLocalDateString, getLocalStartOfDayInUTC, getLocalEndOfDayInUTC } from '../utils/dateHelpers';

export default function MealHistoryScreen({ navigation }) {
  const { isDarkMode, colors } = useTheme();
  const [meals, setMeals] = useState([]);
  const [weights, setWeights] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [user, setUser] = useState(null);
  const [userLoading, setUserLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('meals'); // 'meals' or 'weights'
  const [editingWeight, setEditingWeight] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editWeightValue, setEditWeightValue] = useState('');
  const [editWeightNote, setEditWeightNote] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let isActive = true;
    (async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data || !data.user) {
        setUser(null);
        setUserLoading(false);
        setError('You must be logged in to view your meal history.');
        console.warn('MealHistoryScreen: No authenticated user', error);
      } else if (isActive) {
        setUser(data.user);
        setUserLoading(false);
        setError(null);
        console.log('MealHistoryScreen: Authenticated user:', data.user.id);
      }
    })();
    return () => { isActive = false; };
  }, []);

  const fetchMeals = useCallback(async () => {
    if (!user) {
      setError('You must be logged in to view your meal history.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // Query meal_history table (snapshot model)
      // Note: meal_history uses created_at (timestamp) instead of meal_date
      // Extract date from created_at for UI compatibility
      const { data: mealsData, error: mealsError } = await supabase
        .from('meal_history')
        .select('id, meal_name, total_calories, total_protein, total_carbs, total_fat, is_favorite, created_at, ingredients')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (mealsError) throw mealsError;

      // Map to expected format for UI compatibility
      const mappedMeals = (mealsData || []).map(meal => {
        // Extract date string from created_at timestamp for UI
        // Extract date string from created_at timestamp for UI
        const mealDate = toLocalDateString(meal.created_at);

        return {
          meal_id: meal.id, // Map id to meal_id for UI compatibility
          meal_name: meal.meal_name,
          meal_date: mealDate, // Extract date from created_at
          calories: meal.total_calories,
          protein: meal.total_protein,
          carbs: meal.total_carbs,
          fat: meal.total_fat,
          favourite: meal.is_favorite, // Map is_favorite to favourite for UI compatibility
          timestamp: meal.created_at,
          ingredients: meal.ingredients // Include ingredients JSONB for future use
        };
      });

      setMeals(mappedMeals);
    } catch (err) {
      setError(err.message || 'Failed to fetch meals.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const fetchWeights = useCallback(async () => {
    if (!user) {
      setError('You must be logged in to view your weight history.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data: weightsData, error: weightsError } = await supabase
        .from('bodyweights')
        .select('weight_id, weight, timestamp, note')
        .eq('user_id', user.id)
        .order('timestamp', { ascending: false });
      if (weightsError) throw weightsError;
      setWeights(weightsData || []);
    } catch (err) {
      setError(err.message || 'Failed to fetch weight history.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (activeTab === 'meals') {
      fetchMeals();
    } else {
      fetchWeights();
    }
  }, [fetchMeals, fetchWeights, activeTab]);

  // Refresh data when screen comes into focus
  useFocusEffect(
    useCallback(() => {
      if (user) {
        if (activeTab === 'meals') {
          fetchMeals();
        } else {
          fetchWeights();
        }
      }
    }, [user, activeTab, fetchMeals, fetchWeights])
  );

  // Register with DataRefreshManager
  useEffect(() => {
    const refreshCallback = async () => {
      if (user) {
        if (activeTab === 'meals') {
          await fetchMeals();
        } else {
          await fetchWeights();
        }
      }
    };

    dataRefreshManager.registerRefreshCallback('MealHistory', refreshCallback);

    return () => {
      dataRefreshManager.unregisterRefreshCallback('MealHistory');
    };
  }, [user, activeTab, fetchMeals, fetchWeights]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    if (activeTab === 'meals') {
      await fetchMeals();
    } else {
      await fetchWeights();
    }
    setRefreshing(false);
  }, [activeTab, fetchMeals, fetchWeights]);

  // Group meals by date
  const groupedMeals = meals.reduce((acc, meal) => {
    (acc[meal.meal_date] = acc[meal.meal_date] || []).push(meal);
    return acc;
  }, {});
  const sortedDates = Object.keys(groupedMeals).sort((a, b) => b.localeCompare(a));

  // Group weights by date
  const groupedWeights = weights.reduce((acc, weight) => {
    const date = toLocalDateString(weight.timestamp);
    (acc[date] = acc[date] || []).push(weight);
    return acc;
  }, {});
  const sortedWeightDates = Object.keys(groupedWeights).sort((a, b) => b.localeCompare(a));

  const toggleFavourite = async (meal) => {
    const newStatus = !meal.favourite;
    const { error } = await supabase
      .from('meal_history')
      .update({ is_favorite: newStatus })
      .eq('id', meal.meal_id) // Use meal_id which maps to id in meal_history
      .eq('user_id', user.id);
    if (!error) {
      // Update UI: refetch meals
      fetchMeals();
    } else {
      Alert.alert('Error', 'Failed to update favourite status.');
    }
  };

  const handleEditWeight = (weight) => {
    setEditingWeight(weight);
    setEditWeightValue(weight.weight.toString());
    setEditWeightNote(weight.note || '');
    setShowEditModal(true);
  };

  const handleDeleteWeight = (weight) => {
    Alert.alert(
      'Delete Weight Entry',
      `Are you sure you want to delete the weight entry of ${weight.weight} kg?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase
                .from('bodyweights')
                .delete()
                .eq('weight_id', weight.weight_id)
                .eq('user_id', user.id);

              if (error) throw error;

              // Refresh weights
              fetchWeights();
              Alert.alert('Success', 'Weight entry deleted successfully.');
            } catch (err) {
              Alert.alert('Error', 'Failed to delete weight entry.');
            }
          }
        }
      ]
    );
  };

  const handleSaveWeight = async () => {
    if (!editWeightValue || isNaN(parseFloat(editWeightValue))) {
      Alert.alert('Error', 'Please enter a valid weight.');
      return;
    }

    try {
      const { error } = await supabase
        .from('bodyweights')
        .update({
          weight: parseFloat(editWeightValue),
          note: editWeightNote.trim() || null
        })
        .eq('weight_id', editingWeight.weight_id)
        .eq('user_id', user.id);

      if (error) throw error;

      // Refresh weights and close modal
      fetchWeights();
      setShowEditModal(false);
      setEditingWeight(null);
      Alert.alert('Success', 'Weight entry updated successfully.');
    } catch (err) {
      Alert.alert('Error', 'Failed to update weight entry.');
    }
  };

  return (
    <View style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <RefreshNotification isVisible={refreshing} message="Refreshing history data..." />
      {/* Transparent spacer for status bar */}
      <View style={{ height: 40, backgroundColor: 'transparent' }} />
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="chevron-back" size={28} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>History</Text>
      </View>

      {/* Tab Navigation */}
      <View style={[styles.tabContainer, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'meals' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }
          ]}
          onPress={() => setActiveTab('meals')}
        >
          <Ionicons
            name="restaurant"
            size={20}
            color={activeTab === 'meals' ? colors.primary : colors.textSecondary}
          />
          <Text style={[
            styles.tabText,
            { color: activeTab === 'meals' ? colors.primary : colors.textSecondary }
          ]}>
            Meals
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'weights' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }
          ]}
          onPress={() => setActiveTab('weights')}
        >
          <Ionicons
            name="scale"
            size={20}
            color={activeTab === 'weights' ? colors.primary : colors.textSecondary}
          />
          <Text style={[
            styles.tabText,
            { color: activeTab === 'weights' ? colors.primary : colors.textSecondary }
          ]}>
            Weights
          </Text>
        </TouchableOpacity>
      </View>
      {/* Placeholder for future filter/search */}
      {/* <View style={styles.filterBar}><Text>Filter (coming soon)</Text></View> */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
        </View>
      ) : error ? (
        <View style={styles.errorContainer}>
          <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
        </View>
      ) : (activeTab === 'meals' && meals.length === 0) || (activeTab === 'weights' && weights.length === 0) ? (
        <View style={styles.emptyContainer}>
          <Ionicons
            name={activeTab === 'meals' ? "restaurant-outline" : "scale-outline"}
            size={48}
            color={colors.textSecondary}
          />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {activeTab === 'meals' ? 'No meals logged yet' : 'No weight entries yet'}
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          contentInsetAdjustmentBehavior="never"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
        >
          {/* Transparent spacer for status bar */}
          <View style={{ height: 40, backgroundColor: 'transparent' }} />

          {activeTab === 'meals' ? (
            // Meals Content
            sortedDates.map(date => (
              <View key={date} style={styles.dateGroup}>
                <Text style={[styles.dateHeader, { color: colors.text }]}>{date}</Text>
                {groupedMeals[date].map(meal => (
                  <TouchableOpacity
                    key={meal.meal_id}
                    style={[styles.mealCard, { backgroundColor: colors.card }]}
                    onPress={() => {
                      // Navigate to RefinedMealAnalysisScreen in edit mode
                      navigation.navigate('RefinedMealAnalysis', {
                        editingMealId: meal.meal_id,
                        originalDate: meal.timestamp, // Pass original created_at to preserve date
                        mealName: meal.meal_name,
                        userId: user.id
                      });
                    }}
                    activeOpacity={0.7}
                  >
                    {/* Heart toggle in top right */}
                    <TouchableOpacity
                      style={styles.heartToggle}
                      onPress={(e) => {
                        e.stopPropagation(); // Prevent card tap when clicking heart
                        toggleFavourite(meal);
                      }}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons
                        name={meal.favourite ? 'heart' : 'heart-outline'}
                        size={22}
                        color={meal.favourite ? '#D4AF37' : colors.textSecondary}
                      />
                    </TouchableOpacity>
                    <View style={styles.mealHeaderRow}>
                      <Text style={[styles.mealName, { color: colors.text }]}>{meal.meal_name}</Text>
                    </View>
                    <Text style={[styles.mealMacros, { color: colors.textSecondary }]}>{meal.calories} kcal | P: {meal.protein}g C: {meal.carbs}g F: {meal.fat}g</Text>
                    <Text style={[styles.mealTime, { color: colors.textSecondary }]}>{meal.timestamp ? new Date(meal.timestamp).toLocaleTimeString() : ''}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ))
          ) : (
            // Weights Content
            sortedWeightDates.map(date => (
              <View key={date} style={styles.dateGroup}>
                <Text style={[styles.dateHeader, { color: colors.text }]}>{date}</Text>
                {groupedWeights[date].map(weight => (
                  <View key={weight.weight_id} style={[styles.weightCard, { backgroundColor: colors.card }]}>
                    {/* Action buttons in top right */}
                    <View style={styles.weightActions}>
                      <TouchableOpacity
                        style={styles.actionButton}
                        onPress={() => handleEditWeight(weight)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      >
                        <Ionicons name="pencil" size={16} color={colors.primary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.actionButton}
                        onPress={() => handleDeleteWeight(weight)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      >
                        <Ionicons name="trash" size={16} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                    <View style={styles.weightHeaderRow}>
                      <Ionicons name="scale" size={20} color={colors.primary} />
                      <Text style={[styles.weightValue, { color: colors.text }]}>{weight.weight} kg</Text>
                    </View>
                    <Text style={[styles.weightTime, { color: colors.textSecondary }]}>
                      {new Date(weight.timestamp).toLocaleTimeString()}
                    </Text>
                    {weight.note && (
                      <Text style={[styles.weightNote, { color: colors.textSecondary }]}>
                        {weight.note}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* Edit Weight Modal */}
      <Modal
        visible={showEditModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowEditModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Edit Weight Entry</Text>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.text }]}>Weight (kg)</Text>
              <TextInput
                style={[styles.textInput, {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                  color: colors.text
                }]}
                value={editWeightValue}
                onChangeText={setEditWeightValue}
                placeholder="Enter weight"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                autoFocus
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.text }]}>Note (optional)</Text>
              <TextInput
                style={[styles.textInput, {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                  color: colors.text
                }]}
                value={editWeightNote}
                onChangeText={setEditWeightNote}
                placeholder="Add a note"
                placeholderTextColor={colors.textSecondary}
                multiline
                numberOfLines={3}
              />
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton, { backgroundColor: colors.border }]}
                onPress={() => setShowEditModal(false)}
              >
                <Text style={[styles.cancelButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton, { backgroundColor: colors.primary }]}
                onPress={handleSaveWeight}
              >
                <Text style={styles.saveButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    paddingTop: 20, // Extra top padding for status bar
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backButton: {
    marginRight: 8,
    padding: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1e293b',
    flex: 1,
    textAlign: 'center',
    marginRight: 36, // to balance the back button
  },
  tabContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 8,
  },
  tabText: {
    fontSize: 16,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 16,
    textAlign: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    color: '#64748b',
    fontSize: 16,
    marginTop: 12,
    textAlign: 'center',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  dateGroup: {
    marginBottom: 24,
  },
  dateHeader: {
    fontSize: 16,
    fontWeight: '700',
    color: '#D4AF37',
    marginBottom: 8,
  },
  mealCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  mealHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  mealName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1e293b',
    flex: 1,
  },
  favoriteIcon: {
    marginLeft: 8,
  },
  mealMacros: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 2,
  },
  mealTime: {
    fontSize: 12,
    color: '#94a3b8',
  },
  heartToggle: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 10,
  },
  weightCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  weightHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
  },
  weightValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1e293b',
  },
  weightTime: {
    fontSize: 12,
    color: '#94a3b8',
  },
  weightNote: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 4,
    fontStyle: 'italic',
  },
  weightActions: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    gap: 8,
    zIndex: 10,
  },
  actionButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    width: '85%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 20,
    textAlign: 'center',
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 8,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: '#f1f5f9',
  },
  saveButton: {
    backgroundColor: '#D4AF37',
  },
  cancelButtonText: {
    color: '#64748b',
    fontWeight: '600',
    fontSize: 16,
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
}); 