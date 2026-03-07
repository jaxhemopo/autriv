import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import {
    calculateConsistencyScore,
    calculateMaintenanceCalories,
    calculateVolumeTrend,
    calculateRestDayBalance,
    getTopMeals,
    calculatePersonalRecords,
    calculateWeeklyAverages,
    calculateBodyPartSplit
} from '../utils/statsHelpers';

export const useStatsData = () => {
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [stats, setStats] = useState({
        consistencyScore: 0,
        maintenanceCalories: 2000,
        weeklyAverages: { calories: 0, protein: 0, carbs: 0, fat: 0 },
        volumeTrend: [],
        bodyPartSplit: [],
        restDayBalance: { trainingDays: 0, restDays: 30, ratio: 0, totalWorkouts: 0, weeklyWorkoutCount: 0 },
        topMeals: [],
        bodyWeights: [],
        personalRecords: {
            squat: { oneRepMax: 0, bestSet: null },
            bench: { oneRepMax: 0, bestSet: null },
            deadlift: { oneRepMax: 0, bestSet: null }
        }
    });

    const fetchStats = useCallback(async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            // Fetch last 30 days of meal history
            const thirtyDaysAgo = new Date();
            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
            const thirtyDaysAgoStr = thirtyDaysAgo.toISOString();

            const { data: mealHistory, error: mealError } = await supabase
                .from('meal_history')
                .select('created_at, total_calories, total_protein, total_carbs, total_fat, meal_name')
                .eq('user_id', user.id)
                .gte('created_at', thirtyDaysAgoStr);

            if (mealError) throw mealError;

            const validMealHistory = mealHistory || [];

            // Process daily sums and counts
            const dailySums = {};
            const dailyStats = {}; // { date: { mealCount, workoutCount } }

            validMealHistory.forEach(meal => {
                if (!meal.created_at) return;
                const date = meal.created_at.split('T')[0];

                if (!dailySums[date]) dailySums[date] = { date, calories: 0 };
                dailySums[date].calories += meal.total_calories || 0;

                if (!dailyStats[date]) dailyStats[date] = { mealCount: 0, workoutCount: 0 };
                dailyStats[date].mealCount += 1;
            });
            const dailySumsArray = Object.values(dailySums);

            // Fetch training sessions (Primary source for Volume, Consistency, and PRs)
            // Fetch ALL sessions for PRs, but we'll filter for recent stats
            const { data: allSessions, error: allSessionsError } = await supabase
                .from('training_sessions')
                .select('session_date, duration_minutes, intensity, created_at, exercises, volume')
                .eq('user_id', user.id)
                .order('session_date', { ascending: true });

            if (allSessionsError) throw allSessionsError;
            const validSessions = allSessions || [];

            // Filter for recent (last 30 days) for volume/consistency stats
            const recentSessions = validSessions.filter(s => {
                const date = new Date(s.session_date || s.created_at);
                return date >= thirtyDaysAgo;
            });

            // Update dailyStats with workout counts (using recent sessions)
            recentSessions.forEach(session => {
                const date = session.session_date || session.created_at.split('T')[0];
                if (!dailyStats[date]) dailyStats[date] = { mealCount: 0, workoutCount: 0 };
                dailyStats[date].workoutCount += 1;
            });

            // Fetch body weights (last 12 weeks)
            const twelveWeeksAgo = new Date();
            twelveWeeksAgo.setDate(twelveWeeksAgo.getDate() - 84);

            const { data: weights, error: weightError } = await supabase
                .from('bodyweights')
                .select('weight, timestamp')
                .eq('user_id', user.id)
                .gte('timestamp', twelveWeeksAgo.toISOString())
                .order('timestamp', { ascending: true });

            if (weightError) throw weightError;

            // Calculate Stats
            const consistencyScore = calculateConsistencyScore(dailyStats, 30);
            const maintenanceCalories = calculateMaintenanceCalories(dailySumsArray);
            const weeklyAverages = calculateWeeklyAverages(validMealHistory);

            // Calculate Body Part Split using recent sessions
            const recentBodyPartSplit = calculateBodyPartSplit(recentSessions);

            // Use training sessions for volume trend
            // Prefer 'volume' column, fallback to duration * 10 (rough estimate) or just duration
            // Map sessions to { date, volume }
            // We want chronological order for the chart (Oldest -> Newest)
            // validSessions is already ordered by session_date ASC
            const volumeTrend = validSessions
                .slice(-7) // Take last 7 sessions (most recent)
                .map(s => ({
                    date: new Date(s.session_date || s.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                    volume: s.volume || (s.duration_minutes ? s.duration_minutes * 10 : 0) // Fallback if volume is 0
                }));
            // Removed .reverse() to keep chronological order (Left=Old, Right=New)

            const restDayBalance = calculateRestDayBalance(recentSessions); // Uses session dates
            const topMeals = getTopMeals(validMealHistory);
            const personalRecords = calculatePersonalRecords(validSessions); // Uses all sessions (with exercises)

            setStats({
                consistencyScore,
                maintenanceCalories,
                weeklyAverages,
                volumeTrend,
                bodyPartSplit: recentBodyPartSplit,
                restDayBalance,
                topMeals,
                bodyWeights: weights || [],
                personalRecords
            });

        } catch (error) {
            console.error('Error fetching stats:', error);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        fetchStats();
    }, [fetchStats]);

    return {
        loading,
        refreshing,
        stats,
        onRefresh
    };
};
