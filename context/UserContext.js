import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { AchievementService } from '../services/AchievementService';
import { SundayStrategistService } from '../services/SundayStrategistService';
import { BodyPartTrackingService } from '../services/BodyPartTrackingService';
import { AppleHealthService } from '../services/AppleHealthService';
import { UsageService } from '../services/UsageService';
import SubscriptionService from '../services/SubscriptionService';
import {
    calculateConsistencyScore,
    calculateBodyPartSplit,
    calculateRestDayBalance,
    calculatePersonalRecords,
    getTopMeals
} from '../utils/statsHelpers';
import { getLocalStartOfDayInUTC, toLocalDateString, getTodayDateString } from '../utils/dateHelpers';

const UserContext = createContext();

export const useUser = () => {
    const context = useContext(UserContext);
    if (!context) {
        throw new Error('useUser must be used within a UserProvider');
    }
    return context;
};

export const UserProvider = ({ children, session }) => {
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [
        stats,
        setStats
    ] = useState({
        bodyWeights: [],
        consistencyScore: 0,
        weeklyAverages: { calories: 0, protein: 0, carbs: 0, fat: 0 },
        topMeals: [],
        bodyPartSplit: [],
        personalRecords: {},
        restDayBalance: { weeklyWorkoutCount: 0, totalWorkouts: 0 },
        // Profile Stats
        daysActive: 0,
        mealsLogged: 0,
        workoutsCompleted: 0,
        currentStreak: 0,
        // Nutrition State (New)
        nutrition: {
            goals: { calories: 2000, protein: 150, carbs: 250, fat: 70 },
            history: [],
            dailySummaries: []
        },
        usageLimits: null
    });

    // Achievements State
    const [achievements, setAchievements] = useState([]);
    const [badgesProgress, setBadgesProgress] = useState({});
    const [newBadgesQueue, setNewBadgesQueue] = useState([]);
    const [currentBadgeNotification, setCurrentBadgeNotification] = useState(null);
    const [currentStrategyNotification, setCurrentStrategyNotification] = useState(null);

    // Subscription State
    const [isPremium, setIsPremium] = useState(false);
    const [devPremiumOverride, setDevPremiumOverride] = useState(false);

    // System State
    const [isHydrated, setIsHydrated] = useState(false);
    const [loading, setLoading] = useState(true);

    // Initial Hydration
    // Initial Hydration
    // Use a ref to track if we have already hydrated for the current user ID
    // This prevents re-hydration when the session token refreshes but the user is the same
    const lastHydratedUserRef = useRef(null);

    useEffect(() => {
        if (session?.user) {
            // Always update the user object (e.g. for token updates)
            setUser(session.user);

            // Only hydrate if we haven't hydrated for this specific user ID yet
            if (session.user.id !== lastHydratedUserRef.current) {
                console.log('⚡ [UserContext] New user detected, triggering hydration:', session.user.id);
                lastHydratedUserRef.current = session.user.id;
                hydrateUserData(session.user.id);
            } else {
                console.log('⚡ [UserContext] Session updated but user is stable, skipping hydration.');
            }
        } else {
            // Reset state on logout
            lastHydratedUserRef.current = null;
            setUser(null);
            setProfile(null);
            setAchievements([]);
            setIsHydrated(false);
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session?.user?.id]);

    const hydrateUserData = useCallback(async (userId, options = {}) => {
        const { silent = false } = options;
        if (!silent) setLoading(true);
        const start = Date.now();
        console.log('⚡ [UserContext] Starting Hydration...');

        try {
            // Run independent fetchers in parallel
            const [
                profileData,
                achievementsData,
                statsData,
                usageData,
                entitlementData
            ] = await Promise.all([
                fetchUserProfile(userId),
                AchievementService.getUserAchievements(userId),
                fetchUserStats(userId),
                UsageService.getUsageLimits(userId),
                SubscriptionService.checkEntitlements(),
                SubscriptionService.getOfferings() // Warm up the paywall cache
            ]);

            // Set Data
            setProfile(profileData);
            setAchievements(achievementsData);
            setIsPremium(devPremiumOverride || !!entitlementData);
            setStats({ ...statsData, usageLimits: usageData });

            // Calculate Badge Progress (Dependent on Achievements)
            // We do this immediately so UI is ready
            const bgProgress = await AchievementService.getBadgesProgress(userId, achievementsData);
            setBadgesProgress(bgProgress);

            console.log(`⚡ [UserContext] Hydration Complete in ${Date.now() - start}ms`);
            setIsHydrated(true);

            // Optional: Run background checks for new badges without blocking UI
            // checkingBadgesInBackground(userId);

        } catch (error) {
            console.error('⚡ [UserContext] Hydration Failed:', error);
        } finally {
            setLoading(false);
        }
    }, [fetchUserProfile, fetchUserStats]);

    const fetchUserProfile = useCallback(async (userId) => {
        const { data, error } = await supabase
            .from('user_profiles')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle();
        return data || {};
    }, []);

    const fetchUserStats = useCallback(async (userId) => {
        // Consolidated Stats Fetching
        // This replaces the scattered logic in hooks/useStatsData

        // 1. Body Weights
        const { data: weights } = await supabase
            .from('bodyweights')
            .select('*')
            .eq('user_id', userId)
            .order('timestamp', { ascending: true })
            .limit(200);

        // 2. Personal Records & Consistency
        const { data: userStatsMsg } = await supabase
            .from('user_stats')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle();

        // 3. Weekly Averages (Last 7 days)
        const today = new Date();
        const lastWeek = new Date();
        lastWeek.setDate(today.getDate() - 7);

        const { data: meals } = await supabase
            .from('meal_history')
            .select('total_calories, total_protein, total_carbs, total_fat, created_at')
            .eq('user_id', userId)
            .gte('created_at', lastWeek.toISOString());

        let avgStats = { calories: 0, protein: 0, carbs: 0, fat: 0 };
        if (meals && meals.length > 0) {
            const totals = meals.reduce((acc, m) => ({
                calories: acc.calories + (Number(m.total_calories) || 0),
                protein: acc.protein + (Number(m.total_protein) || 0),
                carbs: acc.carbs + (Number(m.total_carbs) || 0),
                fat: acc.fat + (Number(m.total_fat) || 0)
            }), { calories: 0, protein: 0, carbs: 0, fat: 0 });

            // Average over the days that actually had a log, not a flat 7. Dividing by 7
            // showed a user a few days in only a fraction of their real daily intake.
            const loggedDays = new Set(
                meals
                    .map(m => (m.created_at ? new Date(m.created_at).toISOString().split('T')[0] : null))
                    .filter(Boolean)
            ).size;
            const divisor = Math.max(1, Math.min(7, loggedDays));

            avgStats = {
                calories: Math.round(totals.calories / divisor),
                protein: Math.round(totals.protein / divisor),
                carbs: Math.round(totals.carbs / divisor),
                fat: Math.round(totals.fat / divisor),
            };
        }

        // 4. Extended Profile Stats
        const { count: mealsCount } = await supabase
            .from('meal_history')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', userId);

        // Bounded to the last year. This previously pulled every created_at a user had
        // ever logged on every hydrate (1,000+ rows for long-term users). The metrics
        // below only look back 30 days; the 1-year cap also keeps "days active"
        // meaningful without an all-time scan. A denormalized counter is the proper fix
        // for a true lifetime number (see CODE_REVIEW.md #8).
        const oneYearAgo = new Date();
        oneYearAgo.setDate(oneYearAgo.getDate() - 365);

        const { data: mealDates } = await supabase
            .from('meal_history')
            .select('created_at')
            .eq('user_id', userId)
            .gte('created_at', oneYearAgo.toISOString());

        const uniqueDates = mealDates ? new Set(mealDates.map(m => {
            return m.created_at ? new Date(m.created_at).toISOString().split('T')[0] : null;
        }).filter(Boolean)).size : 0;

        // Consistency Score Calculation (Last 30 Days)
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const recentUniqueDates = mealDates ? new Set(mealDates.filter(m => {
            const d = new Date(m.created_at);
            return d >= thirtyDaysAgo;
        }).map(m => {
            return m.created_at ? new Date(m.created_at).toISOString().split('T')[0] : null;
        }).filter(Boolean)).size : 0;

        const calculatedConsistency = Math.round((recentUniqueDates / 30) * 100);

        const { count: workoutsCount } = await supabase
            .from('user_created_workouts')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', userId);

        let currentStreak = 0;
        if (mealDates && mealDates.length > 0) {
            const sortedDates = mealDates
                .map(m => m.created_at ? new Date(m.created_at) : null)
                .filter(Boolean)
                .sort((a, b) => b - a);

            const thisDay = new Date();
            thisDay.setHours(0, 0, 0, 0);

            let checkDate = thisDay;
            for (let i = 0; i < 30; i++) {
                const hasMeal = sortedDates.some(date => {
                    const mealDate = new Date(date);
                    mealDate.setHours(0, 0, 0, 0);
                    return mealDate.getTime() === checkDate.getTime();
                });

                if (hasMeal) {
                    currentStreak++;
                    checkDate.setDate(checkDate.getDate() - 1);
                } else {
                    break;
                }
            }
        }

        // 4b. Nutrition Data (Targets & Extended History)
        // Fetch Nutrition Targets
        const { data: targetsData } = await supabase
            .from('nutrition_targets')
            .select('calorie_target, protein_target, carbs_target, fat_target')
            .eq('user_id', userId)
            .order('active_from', { ascending: false })
            .limit(1)
            .maybeSingle();

        const nutritionGoals = {
            calories: targetsData?.calorie_target || 2000,
            protein: targetsData?.protein_target || 150,
            carbs: targetsData?.carbs_target || 250,
            fat: targetsData?.fat_target || 70,
        };

        // Fetch 30 Days of Meal History for Nutrition Screen
        // We use the same 'thirtyDaysAgo' calculated below or just create a new window
        const nutritionLookback = new Date();
        nutritionLookback.setDate(nutritionLookback.getDate() - 30);

        const { data: mealHistory } = await supabase
            .from('meal_history')
            .select('id, meal_name, total_calories, total_protein, total_carbs, total_fat, created_at, is_favorite, ingredients')
            .eq('user_id', userId)
            .gte('created_at', nutritionLookback.toISOString())
            .order('created_at', { ascending: false }); // Latest first

        const nutritionHistory = (mealHistory || []).map(m => ({
            meal_id: m.id,
            meal_name: m.meal_name,
            calories: Number(m.total_calories) || 0,
            protein: Number(m.total_protein) || 0,
            carbs: Number(m.total_carbs) || 0,
            fat: Number(m.total_fat) || 0,
            timestamp: m.created_at,
            meal_date: toLocalDateString(m.created_at),
            favourite: m.is_favorite,
            ingredients: m.ingredients
        }));

        // Calculate Daily Summaries from history
        // Group by meal_date
        const summaryMap = {};
        nutritionHistory.forEach(meal => {
            if (!summaryMap[meal.meal_date]) {
                summaryMap[meal.meal_date] = { date: meal.meal_date, calories: 0, protein: 0, carbs: 0, fat: 0 };
            }
            summaryMap[meal.meal_date].calories += meal.calories;
            summaryMap[meal.meal_date].protein += meal.protein;
            summaryMap[meal.meal_date].carbs += meal.carbs;
            summaryMap[meal.meal_date].fat += meal.fat;
        });
        const dailySummaries = Object.values(summaryMap);

        // 5. Gym Stats Logic
        // Fetch last 30 days of training sessions for Body Part Split & Rest Day Balance

        // Bounded to the last year. Previously fetched every session ever on each
        // hydrate. Recent stats use 30 days; PRs use the full set, so PRs are now
        // "best in the last year". A denormalized user_records table updated on workout
        // completion is the right home for true all-time PRs (see CODE_REVIEW.md #24).
        const oneYearAgoSessions = new Date();
        oneYearAgoSessions.setDate(oneYearAgoSessions.getDate() - 365);

        const { data: allSessions } = await supabase
            .from('training_sessions')
            .select('session_date, duration_minutes, intensity, created_at, exercises, volume')
            .eq('user_id', userId)
            .gte('session_date', oneYearAgoSessions.toISOString())
            .order('session_date', { ascending: true });

        const validSessions = allSessions || [];
        const recentSessions = validSessions.filter(s => {
            const date = new Date(s.session_date || s.created_at);
            return date >= thirtyDaysAgo;
        });

        // Calculations
        const bodyPartSplit = calculateBodyPartSplit(recentSessions);
        const restDayBalance = calculateRestDayBalance(recentSessions);
        const personalRecords = calculatePersonalRecords(validSessions);

        return {
            bodyWeights: weights || [],
            bodyWeights: weights || [],
            consistencyScore: calculatedConsistency || 0,
            weeklyAverages: avgStats,
            topMeals: getTopMeals(nutritionHistory || []),
            bodyPartSplit: bodyPartSplit,
            personalRecords: personalRecords,
            restDayBalance: restDayBalance,
            daysActive: uniqueDates || 0,
            mealsLogged: mealsCount || 0,
            workoutsCompleted: workoutsCount || 0,
            currentStreak: currentStreak || 0,
            // Nutrition Data
            nutrition: {
                goals: nutritionGoals,
                history: nutritionHistory,
                dailySummaries: dailySummaries
            }
        };
    }, []);


    const refreshBadges = async (category = 'all') => {
        if (!user) return;

        try {
            console.log(`🏅 [UserContext] Refreshing badges (${category})...`);

            // 1. Run the appropriate achievement checks based on category
            let newlyEarnedBadges = [];
            if (category === 'nutrition') {
                newlyEarnedBadges = await AchievementService.checkNutritionAchievements(user.id);
            } else if (category === 'training') {
                newlyEarnedBadges = await AchievementService.checkTrainingAchievements(user.id);
            } else {
                newlyEarnedBadges = await AchievementService.checkAllAchievements(user.id);
            }

            // 2. Fetch all current achievements and progress
            const allAchievements = await AchievementService.getUserAchievements(user.id);
            const updatedProgress = await AchievementService.getBadgesProgress(user.id, allAchievements);

            setAchievements(allAchievements);
            setBadgesProgress(updatedProgress);

            // 3. Queue up any newly earned badges for notification
            if (newlyEarnedBadges.length > 0) {
                console.log('🏅 [UserContext] Newly earned badges detected:', newlyEarnedBadges.map(b => b.title));
                setNewBadgesQueue(prev => [...prev, ...newlyEarnedBadges]);
            }

            return newlyEarnedBadges;
        } catch (error) {
            console.error('🏅 [UserContext] Error refreshing badges:', error);
            return [];
        }
    };

    const refreshStrategy = async (force = false) => {
        if (!user) return;
        try {
            console.log('📊 [UserContext] Checking Weekly Strategy...');
            const { review, isNew } = await SundayStrategistService.checkAndRunSundayAnalysis(force, devPremiumOverride);
            if (isNew && review) {
                console.log('📊 [UserContext] New Weekly Strategy detected!');
                setCurrentStrategyNotification(review);
            }
            return review;
        } catch (error) {
            console.error('📊 [UserContext] Strategy refresh failed:', error);
            return null;
        }
    };

    const dismissStrategy = () => setCurrentStrategyNotification(null);

    const dismissBadge = useCallback(() => {
        setNewBadgesQueue(prev => {
            const nextQueue = prev.slice(1);
            if (nextQueue.length === 0) {
                setCurrentBadgeNotification(null);
            }
            return nextQueue;
        });
    }, []);

    // Effect to handle showing the next badge in the queue
    useEffect(() => {
        if (newBadgesQueue.length > 0 && !currentBadgeNotification) {
            setCurrentBadgeNotification(newBadgesQueue[0]);
        }
    }, [newBadgesQueue, currentBadgeNotification]);

    const refreshUsage = useCallback(async () => {
        if (!user) return;
        try {
            const usageData = await UsageService.getUsageLimits(user.id);
            setStats(prev => ({ ...prev, usageLimits: usageData }));
        } catch (error) {
            console.error('⚡ [UserContext] Failed to refresh usage:', error);
        }
    }, [user]);

    const showPaywall = useCallback(async (closable = true) => {
        const success = await SubscriptionService.presentPaywallIfNeeded(closable);
        if (success) {
            setIsPremium(true);
        }
        return success;
    }, []);

    const restorePurchases = useCallback(async () => {
        setLoading(true);
        try {
            const success = await SubscriptionService.restorePurchases();
            setIsPremium(success);
            setLoading(false);
            return success;
        } catch (error) {
            setLoading(false);
            return false;
        }
    }, []);

    const showCustomerCenter = useCallback(async () => {
        await SubscriptionService.presentCustomerCenter();
        const success = await SubscriptionService.checkEntitlements();
        setIsPremium(success);
    }, []);

    const optimisticUpdate = (type, data) => {
        // Generic handler for immediate UI updates
        // implementation depends on specific actions
    };

    const refreshData = useCallback((options = {}) => {
        if (user?.id) {
            return hydrateUserData(user.id, options);
        }
    }, [user, hydrateUserData]);

    return (
        <UserContext.Provider value={{
            user,
            profile,
            stats,
            achievements,
            badgesProgress,
            isHydrated,
            loading,
            isPremium,
            refreshData,
            refreshBadges,
            refreshStrategy,
            refreshUsage,
            showPaywall,
            restorePurchases,
            showCustomerCenter,
            currentBadgeNotification,
            currentStrategyNotification,
            dismissBadge,
            dismissStrategy,
            devPremiumOverride,
            setDevPremiumOverride
        }}>
            {children}
        </UserContext.Provider>
    );
};
