import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Alert,
  StatusBar,
  ScrollView,
  ActivityIndicator,
  Platform,
  ToastAndroid
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../supabaseClient';
import { normalizeIngredientsFromSnapshot } from '../utils/mealAnalysisHelpers';

function showToast(msg) {
  if (Platform.OS === 'android') {
    ToastAndroid.show(msg, ToastAndroid.SHORT);
  } else {
    Alert.alert('Success', msg);
  }
}

export default function FavoritesAndRecentScreen({ navigation, route }) {
  const { isDarkMode, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [lastMeals, setLastMeals] = useState([]);
  const [favouriteMeals, setFavouriteMeals] = useState([]);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('favorites'); // 'favorites' or 'recent'

  // Check if we're coming from add ingredient flow
  const { isAddingIngredient, onIngredientAdded, currentMealData } = route.params || {};

  useEffect(() => {
    let isActive = true;
    (async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data || !data.user) {
        setUser(null);
        setLoading(false);
        console.warn('FavoritesAndRecentScreen: No authenticated user', error);
      } else if (isActive) {
        setUser(data.user);
        setLoading(false);
        console.log('FavoritesAndRecentScreen: Authenticated user:', data.user.id);
      }
    })();
    return () => { isActive = false; };
  }, []);

  const fetchLastMeals = async () => {
    if (!user) {
      console.warn('fetchLastMeals: No authenticated user');
      return;
    }
    const userId = user.id;
    console.log('Fetching recent meals from meal_history for userId:', userId);
    const { data: mealsData, error: mealsError } = await supabase
      .from('meal_history')
      .select('id, meal_name, total_calories, total_protein, total_carbs, total_fat, is_favorite, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (mealsError) {
      console.error('fetchLastMeals error:', mealsError);
      setLastMeals([]);
    } else if (mealsData) {
      // Map to expected format for UI compatibility
      const mappedMeals = mealsData.map(meal => {
        // Extract date string from created_at timestamp for UI
        const mealDate = meal.created_at ? new Date(meal.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];

        return {
          meal_id: meal.id,
          meal_name: meal.meal_name,
          meal_date: mealDate, // Extract date from created_at
          calories: meal.total_calories,
          protein: meal.total_protein,
          carbs: meal.total_carbs,
          fat: meal.total_fat,
          favourite: meal.is_favorite
        };
      });
      setLastMeals(mappedMeals);
    } else {
      setLastMeals([]);
    }
  };

  const fetchFavouriteMeals = async () => {
    if (!user) {
      console.warn('fetchFavouriteMeals: No authenticated user');
      return;
    }
    const userId = user.id;
    console.log('Fetching favourite meals from meal_history for userId:', userId);
    const { data: favouriteMealsData, error: favouriteMealsError } = await supabase
      .from('meal_history')
      .select('id, meal_name, total_calories, total_protein, total_carbs, total_fat, is_favorite, created_at')
      .eq('user_id', userId)
      .eq('is_favorite', true)
      .order('created_at', { ascending: false })
      .limit(50);
    if (favouriteMealsError) {
      console.error('fetchFavouriteMeals error:', favouriteMealsError);
      setFavouriteMeals([]);
    } else if (favouriteMealsData) {
      // Map to expected format for UI compatibility
      const mappedMeals = favouriteMealsData.map(meal => {
        // Extract date string from created_at timestamp for UI
        const mealDate = meal.created_at ? new Date(meal.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];

        return {
          meal_id: meal.id,
          meal_name: meal.meal_name,
          meal_date: mealDate, // Extract date from created_at
          calories: meal.total_calories,
          protein: meal.total_protein,
          carbs: meal.total_carbs,
          fat: meal.total_fat,
          favourite: meal.is_favorite
        };
      });
      setFavouriteMeals(mappedMeals);
    } else {
      setFavouriteMeals([]);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      if (!user) {
        console.warn('useFocusEffect: No authenticated user, skipping fetches');
        return;
      }
      fetchLastMeals();
      fetchFavouriteMeals();
    }, [user])
  );



  const handleMealTap = async (meal) => {
    if (!user) {
      console.warn('handleMealTap: No authenticated user');
      return;
    }

    // Fetch full meal data including ingredients JSONB
    const { data: fullMealData, error: fetchError } = await supabase
      .from('meal_history')
      .select('id, meal_name, ingredients, total_calories, total_protein, total_carbs, total_fat')
      .eq('id', meal.meal_id)
      .eq('user_id', user.id)
      .single();

    if (fetchError || !fullMealData) {
      console.error('Error fetching meal details:', fetchError);
      Alert.alert('Error', 'Failed to load meal details.');
      return;
    }

    // Transform ingredients from JSONB snapshots to ingredient format
    const ingredients = normalizeIngredientsFromSnapshot(fullMealData.ingredients);
    console.log('📦 Loaded ingredients from snapshot:', ingredients.length);

    // If we're adding as ingredient, add EACH ingredient individually
    if (isAddingIngredient && onIngredientAdded) {
      if (ingredients && ingredients.length > 0) {
        ingredients.forEach(ingredient => {
          console.log('Adding ingredient from meal:', ingredient.name);
          onIngredientAdded(ingredient);
        });
        showToast('Ingredients added');
      }
      navigation.goBack();
      return;
    }

    // Otherwise, navigate to analysis screen with all ingredients pre-populated
    // This allows user to edit the meal as a new entry (creates new meal, not editing existing)
    navigation.navigate('RefinedMealAnalysis', {
      textInput: '',
      photos: [],
      userId: user.id,
      mealName: meal.meal_name, // Pass meal name to set it in the screen
      // Pre-populate with ALL ingredients from snapshot
      preAddedIngredients: ingredients,
    });
  };

  const toggleFavourite = async (meal) => {
    const newStatus = !meal.favourite;
    const { error } = await supabase
      .from('meal_history')
      .update({ is_favorite: newStatus })
      .eq('id', meal.meal_id) // Use meal_id which maps to id in meal_history
      .eq('user_id', user.id);
    if (!error) {
      fetchLastMeals();
      fetchFavouriteMeals();
    } else {
      Alert.alert('Error', 'Failed to update favourite status.');
    }
  };

  const renderMealCard = ({ item }) => (
    <TouchableOpacity
      style={[
        styles.mealCard,
        {
          backgroundColor: isDarkMode ? '#2A2A2A' : colors.card,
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
      onPress={() => handleMealTap(item)}
      activeOpacity={0.85}
    >
      <TouchableOpacity
        style={[styles.heartToggle, {
          backgroundColor: isDarkMode ? 'rgba(26, 26, 26, 0.9)' : 'transparent',
          borderColor: isDarkMode ? '#404040' : 'transparent',
        }]}
        onPress={() => toggleFavourite(item)}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <Ionicons
          name={item.favourite ? 'heart' : 'heart-outline'}
          size={22}
          color={item.favourite ? '#D4AF37' : colors.textSecondary}
        />
      </TouchableOpacity>
      <View style={styles.mealCardContent}>
        <Text style={[styles.mealCardTitle, { color: colors.text }]} numberOfLines={2} ellipsizeMode="tail">
          {item.meal_name}
        </Text>
        <Text style={[styles.mealCardSub, { color: colors.textSecondary }]}>{item.meal_date}</Text>
        <Text style={[styles.mealCardMacros, { color: colors.textSecondary }]}>
          {`${item.calories || 0}cal • ${item.protein || 0}p • ${item.carbs || 0}c • ${item.fat || 0}f`}
        </Text>
      </View>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StatusBar
          translucent={true}
          backgroundColor="transparent"
          barStyle={isDarkMode ? "light-content" : "dark-content"}
        />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
        </View>
      </View>
    );
  }

  const currentData = activeTab === 'favorites' ? favouriteMeals : lastMeals;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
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

        <Text style={[styles.headerTitle, { color: colors.text }]}>
          {isAddingIngredient ? 'Add from Saved' : 'Favorites & Recent'}
        </Text>

        <View style={{ width: 40 }} />
      </View>

      {/* Tabs */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[
            styles.tab,
            {
              borderColor: activeTab === 'favorites'
                ? '#D4AF37'
                : (isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border),
            },
            activeTab === 'favorites' && [styles.activeTab, { backgroundColor: '#D4AF37' }]
          ]}
          onPress={() => setActiveTab('favorites')}
        >
          <Ionicons
            name="heart"
            size={18}
            color={activeTab === 'favorites' ? '#fff' : '#D4AF37'}
          />
          <Text style={[
            styles.tabText,
            { color: activeTab === 'favorites' ? '#fff' : colors.text }
          ]}>
            Favorites
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tab,
            {
              borderColor: activeTab === 'recent'
                ? '#D4AF37'
                : (isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border),
            },
            activeTab === 'recent' && [styles.activeTab, { backgroundColor: '#D4AF37' }]
          ]}
          onPress={() => setActiveTab('recent')}
        >
          <Ionicons
            name="time"
            size={18}
            color={activeTab === 'recent' ? '#fff' : '#D4AF37'}
          />
          <Text style={[
            styles.tabText,
            { color: activeTab === 'recent' ? '#fff' : colors.text }
          ]}>
            Recent
          </Text>
        </TouchableOpacity>
      </View>

      {/* Meal List */}
      {currentData.length > 0 ? (
        <FlatList
          data={currentData}
          keyExtractor={item => item.meal_id}
          renderItem={renderMealCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No {activeTab === 'favorites' ? 'favorite' : 'recent'} meals yet
              </Text>
            </View>
          }
        />
      ) : (
        <View style={styles.emptyContainer}>
          <Ionicons
            name={activeTab === 'favorites' ? 'heart-outline' : 'time-outline'}
            size={48}
            color={colors.textSecondary}
            style={styles.emptyIcon}
          />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            No {activeTab === 'favorites' ? 'favorite' : 'recent'} meals yet
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
  tabContainer: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingBottom: 16,
    gap: 12,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
  },
  activeTab: {
    borderWidth: 0,
  },
  tabText: {
    fontSize: 16,
    fontWeight: '600',
  },
  listContent: {
    padding: 10,
    paddingTop: 0,
  },
  mealCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    position: 'relative',
  },
  mealCardContent: {
    paddingRight: 45,
    flex: 1,
  },
  mealCardTitle: {
    fontWeight: '700',
    fontSize: 16,
    marginBottom: 8,
  },
  mealCardSub: {
    fontSize: 12,
    marginBottom: 4,
  },
  mealCardMacros: {
    fontSize: 13,
    marginTop: 4,
  },
  heartToggle: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 10,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyIcon: {
    marginBottom: 16,
    opacity: 0.5,
  },
  emptyText: {
    fontSize: 16,
    color: '#AAAAAA',
    fontStyle: 'italic',
    textAlign: 'center',
  },
});
