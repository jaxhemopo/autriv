import { useState, useEffect, useCallback } from 'react';
import { AppState, Linking } from 'react-native';
import { supabase } from '../../supabaseClient';
import { NUDGE_LIBRARY } from '../../constants/nudgeLibrary';
import useStepCount from '../useStepCount';
import { UsageService } from '../../services/UsageService';
import { FoundationProgramService } from '../../services/FoundationProgramService';
import { AchievementService } from '../../services/AchievementService';

// Module-level cooldown tracking (persists across re-renders/navigation)
const nudgeCooldowns = new Map();

export const useNudgeEngine = (nutritionData, trainingData) => {
    const [activeNutritionNudge, setActiveNutritionNudge] = useState(null);
    const [activeTrainingNudge, setActiveTrainingNudge] = useState(null);

    // Multi-Nudge Bank
    const [allNutritionNudges, setAllNutritionNudges] = useState([]);
    const [allTrainingNudges, setAllTrainingNudges] = useState([]);
    const [nutritionIndex, setNutritionIndex] = useState(0);
    const [trainingIndex, setTrainingIndex] = useState(0);

    const { steps } = useStepCount();
    const [usageLimits, setUsageLimits] = useState(null);

    // Fetch Usage Limits independently (Once on mount/active)
    useEffect(() => {
        const fetchUsage = async () => {
            try {
                const { data: { user } } = await supabase.auth.getUser();
                if (user) {
                    const limits = await UsageService.getUsageLimits(user.id);
                    setUsageLimits(limits);
                }
            } catch (e) {
                console.warn('useNudgeEngine: Failed to fetch usage', e);
            }
        };
        fetchUsage();

        // Refresh on app foreground
        const subscription = AppState.addEventListener('change', nextAppState => {
            if (nextAppState === 'active') {
                fetchUsage();
            }
        });
        return () => subscription.remove();
    }, []);

    // Helper to get current hour (0-23)
    const getCurrentHour = () => new Date().getHours();

    const processNudges = useCallback(async () => {
        // 1. GATHER CONTEXT DATA
        const currentTime = getCurrentHour();

        // Nutrition Context
        const latestMeal = nutritionData?.meals?.[0] || null;
        const totalCalories = nutritionData?.summary?.calories || 0;
        const goalCalories = nutritionData?.goals?.calories || 2500;
        const targetProtein = nutritionData?.goals?.protein || 150;

        // Robust User Goal extraction
        const userGoal = nutritionData?.userProfile?.goal ||
            nutritionData?.goals?.goal ||
            'General Fitness';

        // Debug User Profile Goal
        if (__DEV__) {
            console.log('👤 Nudge Engine UserProfile:', JSON.stringify(nutritionData?.userProfile, null, 2));
            console.log('🎯 Resolved Goal:', userGoal);
        }

        const currentWeight = nutritionData?.userProfile?.weight || 70;

        // Training Context Processing
        const recentWorkouts = trainingData?.recentWorkouts || [];
        const todayStr = new Date().toISOString().split('T')[0];

        // Split workouts into Internal (Autriv/Lifting) and External (HealthKit/Cardio)
        const internalWorkouts = recentWorkouts.filter(w => w.source !== 'external' && w.source !== 'healthkit');
        const externalWorkouts = recentWorkouts.filter(w => w.source === 'external' || w.source === 'healthkit');

        if (__DEV__) {
            console.log(`🏋️‍♂️ Internal Workouts (Lifting): ${internalWorkouts.length}`, internalWorkouts.map(w => w.workout_name));
            console.log(`🏃‍♂️ External Workouts (Cardio): ${externalWorkouts.length}`, externalWorkouts.map(w => w.workout_name));
        }

        // Find today's specific sessions
        const todaysInternalWorkout = internalWorkouts.find(w => w.created_at && w.created_at.startsWith(todayStr));
        const todaysExternalWorkout = externalWorkouts.find(w => w.created_at && w.created_at.startsWith(todayStr));

        // "Is Workout Logged" triggers if ANY training occurred
        const isWorkoutLogged = !!todaysInternalWorkout || !!todaysExternalWorkout;

        // Volume comes STRICTLY from Internal/Lifting sessions
        const todaysWorkoutVolume = todaysInternalWorkout?.total_volume || todaysInternalWorkout?.volume || 0;

        // Calculate isPostWorkout (LIFTING specific)
        let isPostWorkout = false;
        if (todaysInternalWorkout && todaysInternalWorkout.created_at) {
            const workoutTime = new Date(todaysInternalWorkout.created_at);
            const now = new Date();
            const diffHours = (now - workoutTime) / (1000 * 60 * 60);
            isPostWorkout = diffHours < 2;
        }

        // Calculate Streak (Consecutive days validation)
        let workoutStreak = 0;
        if (recentWorkouts.length > 0) {
            // Logic to count consecutive days backwards from today/yesterday
            // Simplified for now: just trust passed streak or mocked count if specific logic needed
            // For now, let's look at unique dates
            const dates = [...new Set(recentWorkouts.map(w => w.created_at.split('T')[0]))].sort().reverse();
            // Check if today or yesterday is present
            if (dates.includes(todayStr)) {
                workoutStreak = 1;
                // Count backwards
                let checkDate = new Date();
                checkDate.setDate(checkDate.getDate() - 1);
                while (dates.includes(checkDate.toISOString().split('T')[0])) {
                    workoutStreak++;
                    checkDate.setDate(checkDate.getDate() - 1);
                }
            }
        }

        // Body Part Stats (Handle array vs object mismatch)
        // If trainingData.bodyPartStats is derived summary object, we might not have array for Nudge.
        // We'll create a safe fallback array or assume it's passed if available.
        // The log showed [], implying it might be available but empty? 
        // Or we use `trainingData.bodyPartStats` directly.
        const bodyPartStats = Array.isArray(trainingData?.bodyPartStats) ? trainingData.bodyPartStats : [];
        if (bodyPartStats.length === 0 && trainingData?.bodyPartStats?.mostWorkedBodyPart) {
            // Mock array wrapper for object stats if needed, or update Nudge to handle object
            // But Nudge expects array. Let's send empty for now if not compatible.
        }

        // Calculate days since cardio (Checking both Session history and Apple Health External data)
        let daysSinceCardio = 99;

        const lastCardio = recentWorkouts.find(w => {
            const type = String(w.workout_type || '').toLowerCase();
            const name = String(w.workout_name || '').toLowerCase();

            // Broad check for cardio types
            return type.includes('run') || type.includes('cardio') || type.includes('cycling') ||
                name.includes('run') || name.includes('cardio') || name.includes('conditioning');
        });

        if (lastCardio && lastCardio.created_at) {
            const lastDate = new Date(lastCardio.created_at);
            const now = new Date();
            const diffTime = Math.abs(now - lastDate);
            daysSinceCardio = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        }

        // ... existing training logic ...

        // Time diff for latest meal (in minutes) to limit Priority 1 persistence
        let minutesSinceLastMeal = 999;
        if (latestMeal && latestMeal.timestamp) { // Use timestamp from useNutritionData
            const mealTime = new Date(latestMeal.timestamp);
            const now = new Date();
            const diffMs = now - mealTime; // Time elapsed since meal
            minutesSinceLastMeal = Math.floor(diffMs / (1000 * 60));
        }


        // 1.5 USAGE CONTEXT (Passed via separate state to avoid async loop)
        // Usage is verified independently to prevent rapid polling
        const usageData = usageLimits || { ai_calls_today: 0, workouts_today: 0 };

        // Program Enhanced Context
        const activeProgram = trainingData?.activeProgram;
        const programName = activeProgram?.workout_plan?.name || '';
        const phaseNumber = activeProgram?.foundationProgress?.phaseNumber || 0;
        const workoutsCompletedInPhase = activeProgram?.workouts_completed_in_phase || 0;
        const workoutsRequiredInPhase = activeProgram?.foundationProgress?.workoutsRequired || 0;
        const isFoundationalDay = !!activeProgram?.todaySession;

        // Calculate weeks remaining (rough estimate)
        const totalWeeks = activeProgram?.workout_plan?.duration_weeks || 12;
        const currentWeek = activeProgram?.current_week || 1;
        const weeksRemaining = Math.max(0, totalWeeks - currentWeek);

        // Days since last foundational workout
        let daysSinceLastFoundational = 99;
        const lastFoundational = internalWorkouts.find(w =>
            w.workout_name?.includes('Phase') &&
            !w.workout_name?.toLowerCase().includes('mobility')
        );
        if (lastFoundational && lastFoundational.created_at) {
            const lastDate = new Date(lastFoundational.created_at);
            const now = new Date();
            daysSinceLastFoundational = Math.floor((now - lastDate) / (1000 * 60 * 60 * 24));
        }

        const totalActiveCaloriesToday = recentWorkouts
            .filter(w => w.created_at && w.created_at.startsWith(todayStr))
            .reduce((sum, w) => sum + (Number(w.calories || w.total_calories || 0)), 0);

        const contextData = {
            latestMeal,
            totalCalories,
            goalCalories,
            targetProtein,
            userGoal,
            currentWeight,

            isWorkoutLogged,
            daysSinceCardio,
            steps: steps || 0,
            currentTime,
            isPostWorkout,
            minutesSinceLastMeal,

            // Training Stats
            lastCardio,
            bodyPartStats,
            totalWorkouts: trainingData?.workoutStats?.totalWorkouts || trainingData?.totalWorkouts || 50,
            todaysWorkoutVolume,
            totalActiveCaloriesToday,

            // Usage Context
            usage: usageData,
            aiLimit: UsageService.AI_LIMIT,
            workoutLimit: UsageService.WORKOUT_LIMIT,

            // Program Context
            program: {
                name: programName,
                phaseNumber,
                workoutsCompletedInPhase,
                workoutsRequiredInPhase,
                isFoundationalDay,
                weeksRemaining,
                daysSinceLastFoundational,
                isAnabolic: programName.includes('Anabolic'),
                isPerformance: programName.includes('Performance'),
                isAesthetic: programName.includes('Aesthetic'),
                isFocusSession: activeProgram?.todaySession?.session_name?.includes('Focus')
            }
        };

        if (__DEV__) {
            console.log('🤖 Nudge Engine Context:', JSON.stringify(contextData, null, 2));
        }

        // 2. EVALUATE CONDITIONS
        // Collect ALL matches first, grouped by Priority
        const nutritionMatches = { 1: [], 2: [], 3: [] };
        const trainingMatches = { 1: [], 2: [], 3: [] };

        const nowTs = Date.now();
        const COOLDOWN_DURATION = 4 * 60 * 60 * 1000; // 4 Hours

        for (const nudge of NUDGE_LIBRARY) {
            try {
                // SPECIAL RULE: Priority 1 (Reactive) only active for 30 mins after event
                if (nudge.priority === 1 && minutesSinceLastMeal > 30 && nudge.category === 'nutrition') {
                    continue;
                }

                if (nudge.condition(contextData)) {
                    // Resolve text
                    const resolvedText = typeof nudge.text === 'function' ? nudge.text(contextData) : nudge.text;

                    // Check cooldown for prioritization
                    const lastSeen = nudgeCooldowns.get(nudge.id);
                    const isCooling = lastSeen && (nowTs - lastSeen < COOLDOWN_DURATION);

                    const activeNudge = {
                        ...nudge,
                        text: resolvedText,
                        isCooling: nudge.priority === 1 ? false : isCooling
                    };

                    if (nudge.category === 'nutrition') {
                        nutritionMatches[nudge.priority].push(activeNudge);
                    } else if (nudge.category === 'training') {
                        trainingMatches[nudge.priority].push(activeNudge);
                    }
                }
            } catch (err) {
                console.warn(`Error evaluating nudge ${nudge.id}:`, err);
            }
        }

        // Helper to collect ALL matching nudges across all priorities
        const getAllMatchingNudges = (matches) => {
            // Flatten into one array: Priority 1 first, then 2, then 3
            return [...matches[1], ...matches[2], ...matches[3]];
        };

        const nutritionBank = getAllMatchingNudges(nutritionMatches);
        const trainingBank = getAllMatchingNudges(trainingMatches);

        // 3. FALLBACKS
        const finalNutritionBank = nutritionBank.length > 0 ? nutritionBank : [{
            id: 'fallback-nutrition',
            text: "Fuel your performance. Clean whole foods are the key to longevity.",
            subMessage: ""
        }];

        const finalTrainingBank = trainingBank.length > 0 ? trainingBank : [{
            id: 'fallback-training',
            text: "Movement is medicine. 🚶‍♂️ Even a small walk counts towards your recovery.",
            actionLabel: null,
            actionUrl: null
        }];

        const getPreferredNudge = (bank) => {
            if (bank.length === 0) return null;
            const fresh = bank.find(n => !n.isCooling);
            return fresh || bank[0];
        };

        const activeNut = getPreferredNudge(finalNutritionBank);
        const activeTra = getPreferredNudge(finalTrainingBank);

        setAllNutritionNudges(finalNutritionBank);
        setAllTrainingNudges(finalTrainingBank);

        const nutIdx = finalNutritionBank.indexOf(activeNut);
        const traIdx = finalTrainingBank.indexOf(activeTra);

        setNutritionIndex(nutIdx >= 0 ? nutIdx : 0);
        setTrainingIndex(traIdx >= 0 ? traIdx : 0);

        setActiveNutritionNudge(activeNut);
        setActiveTrainingNudge(activeTra);

        if (activeNut.id && !activeNut.id.startsWith('fallback')) {
            nudgeCooldowns.set(activeNut.id, Date.now());
        }
        if (activeTra.id && !activeTra.id.startsWith('fallback')) {
            nudgeCooldowns.set(activeTra.id, Date.now());
        }

        if (__DEV__) {
            console.log(`🤖 Nudge Banks: Nut(${finalNutritionBank.length}), Tra(${finalTrainingBank.length})`);
        }

    }, [nutritionData, trainingData, steps, usageLimits]);

    // Trigger on Mount and App Foreground
    useEffect(() => {
        processNudges();

        const subscription = AppState.addEventListener('change', nextAppState => {
            if (nextAppState === 'active') {
                processNudges();
            }
        });

        return () => {
            subscription.remove();
        };
    }, [processNudges]);

    const nextNutritionNudge = useCallback(() => {
        if (allNutritionNudges.length <= 1) {
            if (__DEV__) console.log("🤖 nextNut: Bank too small", allNutritionNudges.length);
            return;
        }
        const nextIdx = (nutritionIndex + 1) % allNutritionNudges.length;
        setNutritionIndex(nextIdx);
        const selected = allNutritionNudges[nextIdx];
        setActiveNutritionNudge(selected);

        if (__DEV__) console.log(`🤖 nextNut: Cycled to ${nextIdx + 1}/${allNutritionNudges.length}`);

        if (selected.id && !selected.id.startsWith('fallback')) {
            nudgeCooldowns.set(selected.id, Date.now());
        }
    }, [allNutritionNudges, nutritionIndex]);

    const nextTrainingNudge = useCallback(() => {
        if (allTrainingNudges.length <= 1) {
            if (__DEV__) console.log("🤖 nextTra: Bank too small", allTrainingNudges.length);
            return;
        }
        const nextIdx = (trainingIndex + 1) % allTrainingNudges.length;
        setTrainingIndex(nextIdx);
        const selected = allTrainingNudges[nextIdx];
        setActiveTrainingNudge(selected);

        if (__DEV__) console.log(`🤖 nextTra: Cycled to ${nextIdx + 1}/${allTrainingNudges.length}`);

        if (selected.id && !selected.id.startsWith('fallback')) {
            nudgeCooldowns.set(selected.id, Date.now());
        }
    }, [allTrainingNudges, trainingIndex]);

    return {
        activeNutritionNudge,
        activeTrainingNudge,
        allNutritionNudges,
        allTrainingNudges,
        nutritionIndex,
        trainingIndex,
        nextNutritionNudge,
        nextTrainingNudge,
        processNudges
    };
};
