import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Alert, PanResponder } from 'react-native';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { useFocusEffect } from '@react-navigation/native';
import dataRefreshManager from '../utils/DataRefreshManager';
import { FoodDatabaseService } from '../services/FoodDatabaseService';
import { getLocalStartOfDayInUTC, getLocalEndOfDayInUTC, toLocalDateString, getTodayDateString } from '../utils/dateHelpers';
import { UsageService } from '../services/UsageService';

// Date validation helper
const isValidDate = (d) => d instanceof Date && !isNaN(d.getTime());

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
        'piece': 50, 'pieces': 50,
        'slice': 30, 'slices': 30,
        'medium': 150, 'large': 200, 'small': 100,
        'banana': 120, 'apple': 180, 'orange': 130, 'egg': 50, 'eggs': 50,
    };

    const conversionFactor = conversions[unit];
    if (conversionFactor) {
        return Math.round(value * conversionFactor);
    }

    return Math.round(value);
};

export const useNutritionData = (navigation) => {
    const { isDarkMode, colors } = useTheme();
    const {
        user,
        profile,
        stats,
        isHydrated,
        refreshData,
        loading: contextLoading
    } = useUser();

    // Derived from Context
    const nutritionGoals = stats.nutrition?.goals || { calories: 2000, protein: 150, carbs: 250, fat: 70 };
    const dailySums = stats.nutrition?.dailySummaries || [];
    const bodyWeights = stats.bodyWeights || [];
    const userProfile = profile;

    const [isRefreshing, setIsRefreshing] = useState(false);
    const [supabaseError, setSupabaseError] = useState(null);
    const [selectedDate, setSelectedDate] = useState(getTodayDateString());
    const [currentDateKey, setCurrentDateKey] = useState(getTodayDateString());

    const [manualInput, setManualInput] = useState({
        weight: '',
        food: '',
        serving_size: '',
        calories: '',
        protein: '',
        carbs: '',
        fat: '',
        meal_date: ''
    });
    const [isWeightModalVisible, setWeightModalVisible] = useState(false);
    const [isMealModalVisible, setMealModalVisible] = useState(false);
    const [isRecentMealsModalVisible, setRecentMealsModalVisible] = useState(false);
    const [recentMeals, setRecentMeals] = useState([]);
    const [faveMeals, setFaveMeals] = useState([]);
    const [favesTab, setFavesTab] = useState('faves');
    const [isMealActionModalVisible, setIsMealActionModalVisible] = useState(false);
    const [selectedMeal, setSelectedMeal] = useState(null);
    const [isMealTypeModalVisible, setMealTypeModalVisible] = useState(false);
    const [mealType, setMealType] = useState(null);

    // Update current date key periodically
    useEffect(() => {
        const updateCurrentDate = () => {
            const newDate = getTodayDateString();
            setCurrentDateKey(newDate);
        };
        updateCurrentDate();
        const interval = setInterval(updateCurrentDate, 300000);
        return () => clearInterval(interval);
    }, []);

    // Memoized date calculations
    const dateRange = useMemo(() => {
        const macroEndDate = new Date();
        macroEndDate.setHours(23, 59, 59, 999);
        const macroStartDate = new Date(macroEndDate);
        macroStartDate.setDate(macroStartDate.getDate() - 6);
        macroStartDate.setHours(0, 0, 0, 0);

        const weightEndDate = new Date();
        weightEndDate.setHours(23, 59, 59, 999);
        const weightStartDate = new Date(weightEndDate);
        weightStartDate.setDate(weightStartDate.getDate() - 29);
        weightStartDate.setHours(0, 0, 0, 0);

        if (!isValidDate(macroStartDate) || !isValidDate(macroEndDate) || !isValidDate(weightStartDate) || !isValidDate(weightEndDate)) {
            return null;
        }

        return {
            macroStartDate,
            macroEndDate,
            macroStartDateStr: macroStartDate.toLocaleDateString('en-CA'),
            macroEndDateStr: macroEndDate.toLocaleDateString('en-CA'),
            weightStartDate,
            weightEndDate,
            weightStartDateISO: weightStartDate.toISOString(),
            weightEndDateISO: weightEndDate.toISOString(),
            today: getTodayDateString()
        };
    }, [currentDateKey]);

    // Memoized date options
    const dateOptions = useMemo(() => {
        const base = new Date();
        const options = [];
        for (let i = 2; i >= 1; i--) {
            const d = new Date(base);
            d.setDate(base.getDate() - i);
            options.push({ value: d.toLocaleDateString('en-CA'), label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) });
        }
        options.push({ value: dateRange.today, label: 'Today' });
        for (let i = 1; i <= 1; i++) {
            const d = new Date(base);
            d.setDate(base.getDate() + i);
            options.push({ value: d.toLocaleDateString('en-CA'), label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) });
        }
        return options;
    }, [dateRange.today]);

    const usageLimits = stats.usageLimits;
    const { refreshUsage } = useUser();

    // Data fetching (Delegated to Context)
    const fetchData = useCallback(async (isRefresh = false) => {
        if (!user) return;

        if (isRefresh) setIsRefreshing(true);

        // We use refreshData from context which handles the unified fetching
        // Pass silent=false if it's a manual pull-to-refresh
        const promises = [refreshData({ silent: !isRefresh }), refreshUsage()];

        await Promise.all(promises);

        if (isRefresh) setIsRefreshing(false);
    }, [user, refreshData, refreshUsage]);

    const todayMeals = useMemo(() => {
        const history = stats.nutrition?.history || [];
        // Filter history for selectedDate
        // history items have `meal_date` property in YYYY-MM-DD
        return history.filter(m => m.meal_date === selectedDate);
    }, [stats.nutrition.history, selectedDate]);

    const onRefresh = useCallback(() => fetchData(true), [fetchData]);

    useFocusEffect(
        useCallback(() => {
            if (!user) return;
            const today = getTodayDateString();
            setCurrentDateKey(today);
            const currentSelectedDate = new Date(selectedDate);
            const todayDate = new Date(today);
            if (currentSelectedDate > todayDate) setSelectedDate(today);

            // Explicit Hydration Strategy: 
            // We NO LONGER auto-refresh on focus. 
            // Data is updated via manual actions (save) or pull-to-refresh.
        }, [user, selectedDate])
    );

    // Clean up DataRefreshManager logic (optional, as Context handles most global refresh now)
    // But we keep it for manual triggers elsewhere
    useEffect(() => {
        const refreshCallback = async () => { if (user) await refreshData(); };
        dataRefreshManager.registerRefreshCallback('Nutrition', refreshCallback);
        return () => dataRefreshManager.unregisterRefreshCallback('Nutrition');
    }, [user, refreshData]);

    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            if (user) {
                const today = getTodayDateString();
                setCurrentDateKey(today);
                // We don't reset selectedDate here to allow persistence during session
            }
        });
        return unsubscribe;
    }, [navigation, user]);

    const fetchFaveAndRecentMeals = useCallback(async () => {
        if (!user) return;
        try {
            const { data: favesData } = await supabase.from('meal_history').select('id, meal_name, total_calories, total_protein, total_carbs, total_fat, is_favorite').eq('user_id', user.id).eq('is_favorite', true).order('created_at', { ascending: false }).limit(10);
            const { data: recentData } = await supabase.from('meal_history').select('id, meal_name, total_calories, total_protein, total_carbs, total_fat, is_favorite').eq('user_id', user.id).order('created_at', { ascending: false }).limit(10);

            const mappedFaves = (favesData || []).map(meal => ({
                meal_id: meal.id, meal_name: meal.meal_name, calories: meal.total_calories, protein: meal.total_protein, carbs: meal.total_carbs, fat: meal.total_fat, favourite: meal.is_favorite
            }));
            const mappedRecent = (recentData || []).map(meal => ({
                meal_id: meal.id, meal_name: meal.meal_name, calories: meal.total_calories, protein: meal.total_protein, carbs: meal.total_carbs, fat: meal.total_fat, favourite: meal.is_favorite
            }));
            setFaveMeals(mappedFaves);
            setRecentMeals(mappedRecent);
        } catch (error) {
            console.error('Error fetching favorite/recent meals:', error);
        }
    }, [user]);

    const today = useMemo(() => {
        const selectedDateData = dailySums.find(d => d.date === selectedDate);
        return selectedDateData || { calories: 0, protein: 0, carbs: 0, fat: 0 };
    }, [dailySums, selectedDate]);

    const goToPreviousDay = useCallback(() => {
        const currentDate = new Date(selectedDate);
        currentDate.setDate(currentDate.getDate() - 1);
        setSelectedDate(currentDate.toLocaleDateString('en-CA'));
    }, [selectedDate]);

    const goToNextDay = useCallback(() => {
        const currentDate = new Date(selectedDate);
        currentDate.setDate(currentDate.getDate() + 1);
        const today = getTodayDateString();
        if (currentDate.toLocaleDateString('en-CA') <= today) {
            setSelectedDate(currentDate.toLocaleDateString('en-CA'));
        }
    }, [selectedDate]);

    const goToToday = useCallback(() => setSelectedDate(getTodayDateString()), []);

    const handleManualInput = useCallback(async () => {
        if (!manualInput.food.trim()) { Alert.alert('Invalid Input', 'Food name cannot be empty.'); return; }
        if (!manualInput.serving_size.trim()) { Alert.alert('Invalid Input', 'Serving size cannot be empty.'); return; }
        const fields = ['calories', 'protein', 'carbs', 'fat'];
        for (let field of fields) {
            const val = parseFloat(manualInput[field]);
            if (isNaN(val) || val < 0) { Alert.alert('Invalid Input', `${field.charAt(0).toUpperCase() + field.slice(1)} must be a non-negative number.`); return; }
        }

        try {
            const ingredientSnapshot = [{
                name: manualInput.food,
                calories: Number(manualInput.calories),
                protein: Number(manualInput.protein),
                carbs: Number(manualInput.carbs),
                fat: Number(manualInput.fat),
                portion_amount: 100,
                portion_unit: 'g',
                original_food_id: null,
                barcode: null
            }];

            const mealDate = manualInput.meal_date || selectedDate;

            let createdAt;
            const todayStr = getTodayDateString();

            // If mealDate matches "today", use current timestamp to capture actual time
            if (mealDate === todayStr) {
                createdAt = new Date().toISOString();
            } else {
                // If it's a past date, default to 12:00 PM local time to avoid boundary issues
                // OR use getLocalStartOfDayInUTC which is 00:00 local
                // Let's stick to safe default of noon logic or just use start of day + 12h
                // Actually, the simplest fix for manual entry is to use getLocalStartOfDayInUTC + some offset?
                // The original code was new Date(mealDate).toISOString() which is usually UTC midnight (09:00 JST).
                // Let's use getLocalStartOfDayInUTC(mealDate) which returns the correct UTC for 00:00 Local.
                // To be safe, maybe add 12 hours?
                // For now, let's just use getLocalStartOfDayInUTC(mealDate). 
                // Wait, if I use `new Date(mealDate)`, in RN JS engine it treats 'YYYY-MM-DD' as UTC.
                // But we want it to be local.
                // `dateHelpers` doesn't strictly have a 'set to noon' helper, but getLocalStartOfDayInUTC is reliable for the DAY bucket.
                createdAt = getLocalStartOfDayInUTC(mealDate);
                // Note: This sets it to 00:00:00 Local.
            }

            const { error } = await supabase.from('meal_history').insert({
                user_id: user.id,
                meal_name: manualInput.food,
                created_at: createdAt,
                total_calories: Number(manualInput.calories),
                total_protein: Number(manualInput.protein),
                total_carbs: Number(manualInput.carbs),
                total_fat: Number(manualInput.fat),
                ingredients: ingredientSnapshot,
                is_favorite: false,
                status: 'complete'
            });

            if (error) {
                Alert.alert('Error', error.message || 'Failed to log meal.');
            } else {
                try {
                    const servingWeightGrams = convertServingSizeToGrams(manualInput.serving_size);
                    const foodData = {
                        name: manualInput.food.trim(),
                        calories: Number(manualInput.calories),
                        protein: Number(manualInput.protein),
                        carbs: Number(manualInput.carbs),
                        fat: Number(manualInput.fat),
                        fiber: 0, sugar: 0, sodium: 0, cholesterol: 0, saturated_fat: 0,
                        serving_weight_grams: servingWeightGrams,
                        serving_unit: 'g', serving_qty: 1,
                        brand_name: null, upc: null, full_nutrients: null, photo_url: null, search_aliases: null, category: null, source: 'manual_log'
                    };
                    await FoodDatabaseService.addFood(foodData);
                } catch (error) { console.log('Note: Food already exists or save failed:', error.message); }

                Alert.alert('Success', 'Meal logged successfully!');
                setMealModalVisible(false);
                setManualInput({ weight: '', food: '', serving_size: '', calories: '', protein: '', carbs: '', fat: '', meal_date: '' });
                fetchData();
            }
        } catch (error) {
            console.error('Error logging meal:', error);
            Alert.alert('Error', error.message || 'Failed to log meal.');
        }
    }, [manualInput, selectedDate, fetchData, user]);

    const handleWeightInput = useCallback(async () => {
        const weight = parseFloat(manualInput.weight);
        if (isNaN(weight) || weight <= 0) { Alert.alert('Invalid Input', 'Weight must be a positive number.'); return; }

        try {
            const { error } = await supabase.from('bodyweights').insert({ user_id: user.id, weight: weight, timestamp: new Date().toISOString() });
            if (error) { Alert.alert('Error', 'Failed to log weight.'); }
            else {
                const { error: profileError } = await supabase.from('user_profiles').update({ weight: weight }).eq('user_id', user.id);
                if (profileError) Alert.alert('Error', 'Weight logged, but failed to update profile weight.');
                else Alert.alert('Success', 'Weight logged successfully!');
                setWeightModalVisible(false);
                setManualInput({ ...manualInput, weight: '' });
                fetchData();
            }
        } catch (error) { console.error('Error logging weight:', error); Alert.alert('Error', 'Failed to log weight.'); }
    }, [manualInput, fetchData, user]);

    const handleMealAction = useCallback((meal) => { setSelectedMeal(meal); setIsMealActionModalVisible(true); }, []);

    const handleDeleteMeal = useCallback(async () => {
        if (!selectedMeal || !selectedMeal.meal_id) return;
        try {
            const { error } = await supabase.from('meal_history').delete().eq('id', selectedMeal.meal_id);
            if (error) throw error;
            Alert.alert('Success', 'Meal deleted successfully');
            setIsMealActionModalVisible(false);
            fetchData();
        } catch (error) {
            console.error('Error deleting meal:', error);
            Alert.alert('Error', 'Failed to delete meal');
        }
    }, [selectedMeal, fetchData]);

    const handleAddToFavorites = useCallback(async () => {
        if (!selectedMeal || !selectedMeal.meal_id) return;
        try {
            const { error } = await supabase.from('meal_history').update({ is_favorite: true }).eq('id', selectedMeal.meal_id);
            if (error) throw error;
            Alert.alert('Success', 'Added to favorites');
            setIsMealActionModalVisible(false);
            fetchData();
        } catch (error) {
            console.error('Error adding to favorites:', error);
            Alert.alert('Error', 'Failed to add to favorites');
        }
    }, [selectedMeal, fetchData]);

    const handleSelectSavedMeal = useCallback(async (meal) => {
        try {
            const ingredientSnapshot = [{
                name: meal.meal_name,
                calories: meal.calories,
                protein: meal.protein,
                carbs: meal.carbs,
                fat: meal.fat,
                portion_amount: 100, portion_unit: 'g', original_food_id: null, barcode: null
            }];

            const { error } = await supabase.from('meal_history').insert({
                user_id: user.id,
                meal_name: meal.meal_name,
                created_at: new Date().toISOString(),
                total_calories: meal.calories,
                total_protein: meal.protein,
                total_carbs: meal.carbs,
                total_fat: meal.fat,
                ingredients: ingredientSnapshot,
                is_favorite: false,
                status: 'complete'
            });

            if (error) throw error;
            Alert.alert('Success', 'Meal logged successfully');
            setRecentMealsModalVisible(false);
            fetchData();
        } catch (error) {
            console.error('Error logging saved meal:', error);
            Alert.alert('Error', 'Failed to log meal');
        }
    }, [user, fetchData]);

    const handleDateChipPress = useCallback((date) => {
        setSelectedDate(date);
    }, []);

    // Swipe gesture handler
    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_, gestureState) => Math.abs(gestureState.dx) > 10,
            onPanResponderRelease: (_, gestureState) => {
                const swipeThreshold = 50;
                if (gestureState.dx > swipeThreshold) goToPreviousDay();
                else if (gestureState.dx < -swipeThreshold) goToNextDay();
            },
        })
    ).current;

    return {
        isDarkMode, colors, user,
        userLoading: !isHydrated, // Use hydration status
        isLoading: !isHydrated, // Use hydration status
        isRefreshing,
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
        goToPreviousDay, goToNextDay, goToToday,
        handleManualInput, handleWeightInput,
        handleAddToFavorites, handleDeleteMeal, handleMealAction,
        fetchFaveAndRecentMeals,
        handleDateChipPress,
        handleSelectSavedMeal,
        today,
        nutritionGoals,
        userProfile, // Expose userProfile
        fetchData,
        dailySums,
        bodyWeights,
        usageLimits
    };
};
