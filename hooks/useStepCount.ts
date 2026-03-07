import { useState, useEffect, useCallback } from 'react';
import { Platform, NativeModules, AppState, AppStateStatus } from 'react-native';
import { supabase } from '../supabaseClient';
import { AchievementService } from '../services/AchievementService';

// Fix: Use require for CommonJS module + Manual Patch for New Architecture
const AppleHealthKit = require('react-native-health');

// Patch AppleHealthKit if running on iOS New Architecture (Lazy Loading issue)
if (Platform.OS === 'ios' && !AppleHealthKit.initHealthKit && NativeModules.AppleHealthKit) {
    AppleHealthKit.initHealthKit = NativeModules.AppleHealthKit.initHealthKit;
    AppleHealthKit.getStepCount = NativeModules.AppleHealthKit.getStepCount;
    AppleHealthKit.Constants = NativeModules.AppleHealthKit.Constants;
    AppleHealthKit.getSamples = NativeModules.AppleHealthKit.getSamples;
}

import { HealthValue, HealthKitPermissions } from 'react-native-health';
import { initialize, requestPermission, readRecords } from 'react-native-health-connect';

export interface ExternalActivity {
    type: string;
    duration: number; // in seconds
    calories: number;
    distance?: number;
    startDate: string;
    endDate: string;
}

export interface StepCountData {
    steps: number;
    externalActivities: ExternalActivity[];
    loading: boolean;
    error: string | null;
    refresh: () => void;
}

export const useStepCount = (): StepCountData => {
    const [steps, setSteps] = useState<number>(0);
    const [externalActivities, setExternalActivities] = useState<ExternalActivity[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const fetchData = useCallback(async () => {
        setLoading(true);
        setError(null);

        try {
            if (Platform.OS === 'ios') {
                const HealthKit = NativeModules.AppleHealthKit;

                if (!HealthKit) {
                    setError('HealthKit native module not found');
                    setLoading(false);
                    return;
                }

                const permissions = {
                    permissions: {
                        read: ["StepCount", "Workout"],
                    },
                };

                HealthKit.initHealthKit(permissions, (err: string) => {
                    if (err) {
                        console.error('Error initializing HealthKit:', err);
                        setError('HealthKit initialization failed');
                        setLoading(false);
                        return;
                    }

                    // 1. Fetch Steps
                    const stepOptions = {
                        date: new Date().toISOString(),
                        includeManuallyAdded: true,
                    };

                    HealthKit.getStepCount(stepOptions, (stepErr: Object, stepResult: HealthValue) => {
                        if (!stepErr) {
                            setSteps(stepResult.value);
                        }
                    });

                    // 2. Fetch Recent Activities (Last 7 days)
                    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
                    const workoutOptions = {
                        startDate: sevenDaysAgo,
                        includeManuallyAdded: true, // often needed
                        limit: 50
                    };

                    // Use getAnchoredWorkouts for actual HKWorkout objects
                    if (HealthKit.getAnchoredWorkouts) {
                        HealthKit.getAnchoredWorkouts(workoutOptions, (workoutErr: Object, response: any) => {
                            // response is { anchor: string, data: [...] } or just [...] depending on version, usually { data: ... }
                            if (workoutErr) {
                                console.error('Error fetching workouts (anchored):', workoutErr);
                            } else {
                                const results = response.data || response; // Handle both wrapper structures
                                if (Array.isArray(results)) {
                                    const filtered = results
                                        .filter(item => {
                                            const name = String(item.activityName || item.activityType || '').toLowerCase();
                                            return name.includes('run') || name.includes('cycl') || name.includes('walk') || name.includes('cardio');
                                        })
                                        .map(item => ({
                                            type: String(item.activityName || item.activityType || 'External Workout'),
                                            duration: item.duration || 0,
                                            calories: item.calories || item.totalEnergyBurned || 0,
                                            distance: item.distance || item.totalDistance || 0,
                                            startDate: item.startDate || item.start || new Date().toISOString(),
                                            endDate: item.endDate || item.end || new Date().toISOString(),
                                        }));

                                    if (__DEV__) console.log('🍎 HealthKit Workouts Parsed:', JSON.stringify(filtered));
                                    setExternalActivities(filtered);
                                }
                            }
                            setLoading(false);
                        });
                    } else if (HealthKit.getSamples) {
                        // Fallback - but 'Workout' type is likely invalid for getSamples
                        console.warn('HealthKit.getAnchoredWorkouts not found, skipping external workout fetch');
                        setLoading(false);
                    } else {
                        setLoading(false);
                    }
                });
            } else if (Platform.OS === 'android') {
                // Android: Health Connect - Basic step implementation preserved
                const isInitialized = await initialize();
                if (!isInitialized) {
                    setError('Health Connect is not available');
                    setLoading(false);
                    return;
                }

                await requestPermission([
                    { accessType: 'read', recordType: 'Steps' },
                ]);

                const today = new Date();
                today.setHours(0, 0, 0, 0);

                const result = await readRecords('Steps', {
                    timeRangeFilter: {
                        operator: 'after',
                        startTime: today.toISOString(),
                    },
                });

                const totalSteps = result.records.reduce((sum, record) => sum + record.count, 0);
                setSteps(totalSteps);
                setLoading(false);
            } else {
                setError('Platform not supported');
                setLoading(false);
            }
        } catch (e: any) {
            console.error('Error in fetchData:', e);
            setError(e.message || 'Unknown error');
            setLoading(false);
        }
    }, []);

    const processBurnSurplus = async (activities: ExternalActivity[]) => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            // 1. Get User Profile & Targets
            const [profileResult, targetResult] = await Promise.all([
                supabase.from('user_profiles').select('daily_burn_assumption').eq('user_id', user.id).single(),
                supabase.from('nutrition_targets').select('base_calorie_target, calorie_target').eq('user_id', user.id).single()
            ]);

            const dailyBurnAssumption = profileResult.data?.daily_burn_assumption || 0;
            const baseCalorieTarget = targetResult.data?.base_calorie_target;
            const currentTarget = targetResult.data?.calorie_target;

            if (!baseCalorieTarget) return; // No base set, can't calculate offset

            // 2. Sum Today's Active Burn
            const today = new Date().toISOString().split('T')[0];
            const todaysActivities = activities.filter(a => a.startDate.startsWith(today));
            const totalActiveBurn = todaysActivities.reduce((sum, a) => sum + (a.calories || 0), 0);

            // 3. Calculate Surplus ("The Sword")
            const surplus = totalActiveBurn - dailyBurnAssumption;
            const adjustment = Math.max(0, surplus);
            const newTarget = baseCalorieTarget + adjustment;

            // 4. Update DB if different (Idempotent)
            if (newTarget !== currentTarget) {
                console.log(`⚔️ [The Sword] Updating Calories: Base ${baseCalorieTarget} + Surplus ${adjustment} = ${newTarget}`);
                await supabase
                    .from('nutrition_targets')
                    .update({ calorie_target: newTarget })
                    .eq('user_id', user.id);
            }

            // 5. Check Badge #21 (Iron Lung)
            const hugeBurn = todaysActivities.find(a => a.calories > 300);
            if (hugeBurn) {
                await AchievementService.awardAchievement(user.id, 'iron_lung', {
                    calories: hugeBurn.calories,
                    activity: hugeBurn.type
                });
            }

        } catch (error) {
            console.error('Error processing burn surplus:', error);
        }
    };

    useEffect(() => {
        fetchData(); // Initial load

        // Listen for AppState changes to refresh on return logic (e.g. back from Apple Fitness)
        const subscription = AppState.addEventListener('change', (nextAppState) => {
            if (nextAppState === 'active') {
                console.log('⚡ App returned to active, refreshing step count & activities...');
                fetchData();
            }
        });

        return () => {
            subscription.remove();
        };
    }, [fetchData]);

    // Process surplus when activities change
    useEffect(() => {
        if (externalActivities.length > 0) {
            processBurnSurplus(externalActivities);
        }
    }, [externalActivities]);

    return { steps, externalActivities, loading, error, refresh: fetchData };
};

export default useStepCount;
