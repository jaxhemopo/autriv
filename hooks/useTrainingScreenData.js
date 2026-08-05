import { useState, useEffect, useCallback, useMemo } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { useFocusEffect } from '@react-navigation/native';
import dataRefreshManager from '../utils/DataRefreshManager';
import { WorkoutPlanningService } from '../services/WorkoutPlanningService';
import { WorkoutFolderService } from '../services/WorkoutFolderService';
import { UserProgramManagementService } from '../services/UserProgramManagementService';
import { TrainingService } from '../services/TrainingService';
import { FoundationProgramService } from '../services/FoundationProgramService';
import { FOUNDATION_PROGRAM } from '../data/foundationProgram';
import useStepCount from './useStepCount';

export const useTrainingScreenData = (navigation) => {
    const { isDarkMode, colors } = useTheme();
    const { user, profile, stats } = useUser();
    const [loading, setLoading] = useState(true);
    const [favoriteWorkouts, setFavoriteWorkouts] = useState([]);
    const [plannedWorkouts, setPlannedWorkouts] = useState([]);
    const [calendarDays, setCalendarDays] = useState(7);
    const [showWorkoutMenu, setShowWorkoutMenu] = useState(false);
    const [selectedWorkout, setSelectedWorkout] = useState(null);
    const [showFolderSelectionModal, setShowFolderSelectionModal] = useState(false);
    const [showFolderModal, setShowFolderModal] = useState(false);
    const [showDatePickerModal, setShowDatePickerModal] = useState(false);
    const [selectedDate, setSelectedDate] = useState(new Date());
    const [showTodaysWorkoutMenu, setShowTodaysWorkoutMenu] = useState(false);
    const [showCalendarMenu, setShowCalendarMenu] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [newFolderDescription, setNewFolderDescription] = useState('');
    const [folders, setFolders] = useState([]);
    const [refreshing, setRefreshing] = useState(false);
    const [workoutStats, setWorkoutStats] = useState({
        workoutsThisWeek: 0,
        totalWorkouts: 0,
        averageDuration: 0,
        favoriteExercise: 'None'
    });
    const [bodyPartStats, setBodyPartStats] = useState({
        mostWorkedBodyPart: 'None',
        leastWorkedBodyPart: 'None',
        totalBodyPartsTrained: 0
    });
    const [activeProgram, setActiveProgram] = useState(null);
    const [availablePrograms, setAvailablePrograms] = useState([]);
    const [libraryTab, setLibraryTab] = useState('routines'); // 'routines', 'programs', 'history', or 'folders'
    const [selectedFolder, setSelectedFolder] = useState(null);

    // Helper to unify workout objects from various sources (Favorites, Created, Sessions, Folders)
    const mapToStandardWorkout = useCallback((workout, source = null, folder_item_id = null) => {
        if (!workout) return null;

        const effectiveSource = source || workout.source || workout.workout_source || (workout.session_date ? 'session' : 'favorite');

        // Business IDs: Favorites use .workout_id, Others use .id (uuid)
        // Primary Key IDs: All use .id (uuid)
        const id = workout.id;

        // UNIFIED ID LOGIC: 
        // 1. If it's a template (favorite source), use workout_id (business id)
        // 2. If it's a created workout, use id (uuid)
        // 3. If it's a session, use id (uuid)
        let workout_id = workout.workout_id || workout.id;
        if (effectiveSource === 'session' && !workout_id?.toString().startsWith('session-')) {
            workout_id = `session-${workout.id}`;
        }

        // If still undefined, fallback to a composite key to avoid de-duplication collisions
        if (!workout_id) {
            workout_id = `unknown-${effectiveSource}-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
        }

        return {
            ...workout,
            id,
            workout_id,
            source: effectiveSource,
            folder_item_id: folder_item_id || workout.folder_item_id,
            displayName: workout.name || workout.workout_name || workout.session_name || workout.displayName || 'Workout',
            name: workout.name || workout.workout_name || workout.session_name || workout.displayName || 'Workout',
            type: workout.type || workout.workout_type || workout.type || 'Strength',
            description: workout.description || '',
            duration: workout.duration || (workout.estimated_duration ? Math.round(workout.estimated_duration / 60) : 0),
            exercises: workout.exercises || [],
            is_favorite: !!(workout.is_favorite || workout.is_favorited)
        };
    }, []);
    const [folderWorkouts, setFolderWorkouts] = useState([]);
    const [supabaseWorkouts, setSupabaseWorkouts] = useState([]); // Renamed to allow merging
    const { externalActivities } = useStepCount(); // Access HealthKit data
    const [isInCooldown, setIsInCooldown] = useState(false);
    const [cooldownInfo, setCooldownInfo] = useState(null);
    const [cooldownTimeRemaining, setCooldownTimeRemaining] = useState(0);
    const [nutritionContext, setNutritionContext] = useState({
        meals: [],
        summary: {},
        goals: {},
        userProfile: {},
    });
    const [hasCompletedProgram, setHasCompletedProgram] = useState(false);
    const [showProgramCTA, setShowProgramCTA] = useState(null); // null means checking

    const checkCTAPersistence = useCallback(async () => {
        try {
            const hidden = await AsyncStorage.getItem('hide_program_cta');
            if (hidden === 'true') {
                setShowProgramCTA(false);
            } else {
                setShowProgramCTA(true);
            }
        } catch (e) {
            console.error('Error fetching CTA persistence:', e);
            setShowProgramCTA(true); // Fallback to show
        }
    }, []);

    useEffect(() => {
        checkCTAPersistence();
    }, [checkCTAPersistence]);

    const hideProgramCTA = async () => {
        try {
            await AsyncStorage.setItem('hide_program_cta', 'true');
            setShowProgramCTA(false);
        } catch (e) {
            console.error('Error saving CTA persistence:', e);
        }
    };

    const resetCTAPersistence = async () => {
        try {
            await AsyncStorage.removeItem('hide_program_cta');
            setShowProgramCTA(true);
        } catch (e) {
            console.error('Error resetting CTA persistence:', e);
        }
    };

    // Optimized: Derive nutrition context from Global UserContext
    // This avoids ~300ms of fetching on every focus
    const loadNutritionContext = useCallback(() => {
        if (!stats?.nutrition) return;

        const { goals, history } = stats.nutrition;
        const today = new Date().toISOString().split('T')[0];

        // Filter history for today
        const todaysMeals = history.filter(m => m.meal_date === today);

        // Calculate summary
        const sum = todaysMeals.reduce((acc, m) => ({
            calories: acc.calories + (m.calories || 0),
            protein: acc.protein + (m.protein || 0),
            carbs: acc.carbs + (m.carbs || 0),
            fat: acc.fat + (m.fat || 0),
        }), { calories: 0, protein: 0, carbs: 0, fat: 0 });

        setNutritionContext({
            meals: todaysMeals,
            summary: sum,
            goals: goals,
            userProfile: profile || {},
        });
    }, [stats, profile]);

    useEffect(() => {
        loadNutritionContext();
    }, [loadNutritionContext]);

    const [cooldownEndTime, setCooldownEndTime] = useState(null);

    // Update cooldown display time locally
    useEffect(() => {
        if (!isInCooldown || !cooldownEndTime) {
            setCooldownTimeRemaining(0);
            return;
        }

        const updateDisplayTime = () => {
            const now = new Date();
            const endTime = new Date(cooldownEndTime);
            const diffMs = endTime - now;
            const diffHours = diffMs / (1000 * 60 * 60);

            if (diffHours <= 0) {
                setCooldownTimeRemaining(0);
                loadActiveProgram();
            } else {
                setCooldownTimeRemaining(diffHours);
            }
        };

        updateDisplayTime();
        const interval = setInterval(updateDisplayTime, 1000);
        return () => clearInterval(interval);
    }, [isInCooldown, cooldownEndTime, loadActiveProgram]);

    const loadFavoriteWorkouts = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            // 1. Fetch favorite templates
            const favoriteTemplates = await WorkoutPlanningService.getUserFavoriteWorkouts(user.id);

            // 2. Fetch favorited custom workouts
            const { data: createdWorkouts, error: createdError } = await supabase
                .from('user_created_workouts')
                .select('*')
                .eq('user_id', user.id)
                .eq('is_favorited', true);

            if (createdError) console.error('Error fetching favorited created workouts:', createdError);

            // 3. Map and Merge with de-duplication
            const mappedTemplates = favoriteTemplates.map(w => mapToStandardWorkout(w, 'favorite'));
            const mappedCreated = (createdWorkouts || []).map(w => mapToStandardWorkout(w, 'created'));

            const combined = [...mappedTemplates, ...mappedCreated];

            // De-duplicate by workout_id or composite key to be safe
            const uniqueMap = new Map();
            combined.forEach(w => {
                // If a workout exists in both (e.g. favorited custom), prefer the 'favorite' source 
                // as it's more stable for scheduling/loading.
                if (!uniqueMap.has(w.workout_id) || w.source === 'favorite') {
                    uniqueMap.set(w.workout_id, w);
                }
            });

            const allFavorites = Array.from(uniqueMap.values()).sort((a, b) =>
                new Date(b.created_at || b.added_at) - new Date(a.created_at || a.added_at)
            );

            setFavoriteWorkouts(allFavorites);
        } catch (error) {
            console.error('Error loading favorite workouts:', error);
            setFavoriteWorkouts([]);
        }
    };

    const loadPlannedWorkouts = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            if (!WorkoutPlanningService || typeof WorkoutPlanningService.getPlannedWorkouts !== 'function') {
                setPlannedWorkouts([]);
                return;
            }

            const planned = await WorkoutPlanningService.getPlannedWorkouts(user.id, calendarDays);
            setPlannedWorkouts(planned);
        } catch (error) {
            console.error('Error loading planned workouts:', error);
            setPlannedWorkouts([]);
        }
    };

    const loadFolders = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const userFolders = await WorkoutFolderService.getUserFolders(user.id);
            setFolders(userFolders);
        } catch (error) {
            console.error('Error loading folders:', error);
            setFolders([]);
        }
    };

    const loadFolderWorkouts = async (folderId) => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const folder = folders.find(f => f.id === folderId);
            if (folder) {
                setSelectedFolder(folder);
            }

            const workouts = await WorkoutFolderService.getFolderWorkouts(folderId);
            const standardWorkouts = (workouts || []).map(w => mapToStandardWorkout(w, w.workout_source, w.folder_item_id));
            setFolderWorkouts(standardWorkouts);
        } catch (error) {
            console.error('Error loading folder workouts:', error);
            setFolderWorkouts([]);
        }
    };

    const loadWorkoutStats = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const startOfWeek = new Date();
            startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
            startOfWeek.setHours(0, 0, 0, 0);

            const { data: weeklyWorkouts, error: weeklyError } = await supabase
                .from('user_created_workouts')
                .select('*')
                .eq('user_id', user.id)
                .gte('created_at', startOfWeek.toISOString());

            const { data: totalWorkouts, error: totalError } = await supabase
                .from('user_created_workouts')
                .select('*')
                .eq('user_id', user.id);

            const { data: trainingSessions, error: sessionsError } = await supabase
                .from('training_sessions')
                .select('*')
                .eq('user_id', user.id);

            if (weeklyError || totalError) return;

            const safeTrainingSessions = trainingSessions || [];
            const totalDuration = safeTrainingSessions.reduce((sum, session) => {
                const duration = session.duration_minutes || session.duration || session.estimated_duration || 0;
                return sum + (typeof duration === 'number' ? duration : 0);
            }, 0);
            const averageDuration = safeTrainingSessions.length > 0 ? Math.round(totalDuration / safeTrainingSessions.length) : 0;

            const exerciseCounts = {};
            totalWorkouts?.forEach(workout => {
                if (workout.exercises && Array.isArray(workout.exercises)) {
                    workout.exercises.forEach(exercise => {
                        const exerciseName = exercise.exercise_name || exercise.name || 'Unknown';
                        exerciseCounts[exerciseName] = (exerciseCounts[exerciseName] || 0) + 1;
                    });
                }
            });

            const favoriteExercise = Object.keys(exerciseCounts).length > 0
                ? Object.keys(exerciseCounts).reduce((a, b) => exerciseCounts[a] > exerciseCounts[b] ? a : b)
                : 'None';

            setWorkoutStats({
                workoutsThisWeek: weeklyWorkouts?.length || 0,
                totalWorkouts: totalWorkouts?.length || 0,
                averageDuration,
                favoriteExercise
            });

        } catch (error) {
            console.error('Error loading workout stats:', error);
        }
    };

    const loadActiveProgram = useCallback(async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
                setActiveProgram(null);
                return;
            }

            const foundationProgress = await FoundationProgramService.getProgress(user.id);

            if (foundationProgress) {
                const cooldownStatus = await FoundationProgramService.isInCooldown(user.id);
                setIsInCooldown(cooldownStatus.inCooldown);
                setCooldownInfo(cooldownStatus);

                if (cooldownStatus.inCooldown && cooldownStatus.hoursRemaining > 0) {
                    const now = new Date();
                    const endTime = new Date(now.getTime() + (cooldownStatus.hoursRemaining * 60 * 60 * 1000));
                    setCooldownEndTime(endTime.toISOString());
                    setCooldownTimeRemaining(cooldownStatus.hoursRemaining);
                } else {
                    setCooldownEndTime(null);
                    setCooldownTimeRemaining(0);
                }

                const availableWorkouts = foundationProgress.availableWorkouts || [];
                const workoutsCompleted = foundationProgress.workoutsCompleted || 0;
                const workoutIndex = availableWorkouts.length > 0 ? workoutsCompleted % availableWorkouts.length : 0;
                const nextWorkout = availableWorkouts[workoutIndex];
                const dayNumber = foundationProgress.progress.total_workouts_completed + 1;

                const workoutPlan = foundationProgress.progress.workout_plans || {
                    id: foundationProgress.progress.workout_plan_id,
                    name: FOUNDATION_PROGRAM.name,
                    description: FOUNDATION_PROGRAM.description,
                    level: FOUNDATION_PROGRAM.level,
                };

                setActiveProgram({
                    ...foundationProgress.progress,
                    workout_plan: workoutPlan,
                    dayNumber,
                    todaySession: nextWorkout ? {
                        id: `phase-${foundationProgress.phaseNumber}-workout-${nextWorkout.workoutNumber}`,
                        session_name: nextWorkout.workoutName,
                        program_phase: foundationProgress.phaseNumber,
                        program_day: nextWorkout.workoutNumber,
                        exercises: nextWorkout.exercises,
                        execution_style: nextWorkout.execution_style || 'standard',
                    } : null,
                    foundationProgress,
                });
                return;
            }

            setIsInCooldown(false);
            setCooldownInfo(null);
            setCooldownEndTime(null);
            setCooldownTimeRemaining(0);

            try {
                const progress = await UserProgramManagementService.getCurrentWorkoutProgress(user.id);
                if (progress && progress.workout_plans) {
                    const sessions = await TrainingService.getProgramSessions(progress.workout_plan_id);
                    const todaySession = sessions.find(s =>
                        s.program_week === progress.current_week &&
                        s.program_day === progress.current_day
                    );

                    const dayNumber = (progress.current_week - 1) * 3 + progress.current_day;

                    setActiveProgram({
                        ...progress,
                        workout_plan: progress.workout_plans,
                        dayNumber,
                        todaySession,
                    });
                } else {
                    setActiveProgram(null);
                    // Check if user has ever completed or substantially participated in a program
                    const hasCompleted = await FoundationProgramService.hasCompletedProgram(user.id);
                    setHasCompletedProgram(hasCompleted);
                }
            } catch (progressError) {
                if (progressError.code === 'PGRST200' || progressError.message?.includes('relationship')) {
                    setActiveProgram(null);
                } else {
                    throw progressError;
                }
            }
        } catch (error) {
            console.error('Error loading active program:', error);
            setActiveProgram(null);
        } finally {
            setLoading(false);
        }
    }, []);

    const loadAvailablePrograms = async () => {
        try {
            const foundationProgram = {
                id: 'foundation',
                name: FOUNDATION_PROGRAM.name,
                description: FOUNDATION_PROGRAM.description,
                level: FOUNDATION_PROGRAM.level,
                duration_weeks: FOUNDATION_PROGRAM.duration_weeks,
                duration: FOUNDATION_PROGRAM.duration_weeks,
            };

            let dbPrograms = [];
            try {
                const programs = await TrainingService.getWorkoutPlans(null, null, 50);
                dbPrograms = programs || [];
            } catch (error) {
                console.log('No workout_plans table, using Foundation program only');
            }

            // Deduplicate: Filter out database programs that match the Foundation Program name
            // This prevents duplicate "Anabolic" entries if it was seeded into the DB
            const uniqueDbPrograms = dbPrograms.filter(p =>
                p.name && p.name.trim().toLowerCase() !== foundationProgram.name.trim().toLowerCase()
            );

            const allPrograms = [foundationProgram, ...uniqueDbPrograms];
            setAvailablePrograms(allPrograms);
        } catch (error) {
            console.error('Error loading available programs:', error);
            setAvailablePrograms([{
                id: 'foundation',
                name: FOUNDATION_PROGRAM.name,
                description: FOUNDATION_PROGRAM.description,
                level: FOUNDATION_PROGRAM.level,
                duration_weeks: FOUNDATION_PROGRAM.duration_weeks,
                duration: FOUNDATION_PROGRAM.duration_weeks,
            }]);
        }
    };

    const calculateVolume = (exercises) => {
        if (!exercises || !Array.isArray(exercises)) return 0;
        let totalVolume = 0;
        exercises.forEach(exercise => {
            if (exercise.sets && Array.isArray(exercise.sets)) {
                exercise.sets.forEach(set => {
                    const weight = parseFloat(set.weight) || 0;
                    const reps = parseFloat(set.reps) || 0;
                    if (weight > 0 && reps > 0) {
                        totalVolume += weight * reps;
                    }
                });
            }
        });
        return Math.round(totalVolume);
    };

    const loadRecentWorkouts = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const [createdWorkoutsResult, trainingSessionsResult] = await Promise.all([
                supabase.from('user_created_workouts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
                supabase.from('training_sessions').select('*').eq('user_id', user.id).not('session_date', 'is', null).order('session_date', { ascending: false }).limit(50)
            ]);

            let allWorkouts = [];

            if (createdWorkoutsResult.data && createdWorkoutsResult.data.length > 0) {
                allWorkouts.push(...createdWorkoutsResult.data.map(workout => ({
                    workout_id: workout.id || workout.workout_id || `created-${workout.id}`,
                    workout_name: workout.workout_name || workout.name || 'Custom Workout',
                    workout_type: workout.workout_type || workout.type, // Added to fix Cardio detection
                    created_at: workout.created_at,
                    estimated_duration: workout.estimated_duration || 0,
                    exercises: workout.exercises || [],
                    totalVolume: calculateVolume(workout.exercises),
                    source: 'created'
                })));
            }

            if (trainingSessionsResult.data && trainingSessionsResult.data.length > 0) {
                trainingSessionsResult.data.forEach(session => {
                    const sessionName = session.name || session.session_name || session.workout_name || `Workout ${new Date(session.session_date || session.created_at).toLocaleDateString()}`;
                    const sessionDate = new Date(session.session_date || session.created_at).toDateString();

                    const exists = allWorkouts.find(w => {
                        const workoutDate = new Date(w.created_at).toDateString();
                        return w.workout_name === sessionName && workoutDate === sessionDate;
                    });

                    if (!exists) {
                        allWorkouts.push({
                            workout_id: `session-${session.id}`,
                            workout_name: sessionName,
                            workout_type: session.workout_type || 'Session', // Added to pass type if available
                            created_at: session.session_date || session.created_at,
                            estimated_duration: (session.duration || 0) * 60,
                            exercises: session.exercises || [],
                            totalVolume: calculateVolume(session.exercises),
                            source: 'session'
                        });
                    }
                });
            }

            allWorkouts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

            const standardRecentWorkouts = allWorkouts.slice(0, 50).map(w => mapToStandardWorkout(w));

            if (__DEV__) {
                console.log('🔄 All Recent Workouts loaded (standardized):', standardRecentWorkouts.length);
            }
            setSupabaseWorkouts(standardRecentWorkouts);
        } catch (error) {
            console.error('Error loading recent workouts:', error);
            setSupabaseWorkouts([]);
        }
    };

    // Merge Supabase Workouts with External (HealthKit) Activities
    const recentWorkouts = useMemo(() => {
        const externalWorkouts = externalActivities.map(activity => mapToStandardWorkout({
            workout_id: `external-${activity.startDate}`,
            name: activity.type || 'Activity',
            type: String(activity.type), // 'Running', 'Cycling', etc.
            created_at: activity.startDate,
            estimated_duration: activity.duration, // assumed seconds from useStepCount
            volume: 0,
            source: 'external'
        }, 'external'));

        const combined = [...supabaseWorkouts, ...externalWorkouts];
        // Sort by most recent
        return combined.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 50);
    }, [supabaseWorkouts, externalActivities]);

    const loadBodyPartStats = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            let bodyPartData = null;
            let error = null;

            const { data: data1, error: error1 } = await supabase.from('body_part_tracking').select('muscle_group, sets_count, total_volume').eq('user_id', user.id);

            if (!error1 && data1) {
                bodyPartData = data1.map(record => ({ ...record, body_part_name: record.muscle_group }));
            } else {
                const { data: data2, error: error2 } = await supabase.from('body_part_tracking').select('body_part_name, sets_count, total_volume').eq('user_id', user.id);
                if (!error2 && data2) {
                    bodyPartData = data2;
                } else {
                    error = error2 || error1;
                }
            }

            if (error || !bodyPartData || bodyPartData.length === 0) {
                setBodyPartStats({ mostWorkedBodyPart: 'None', leastWorkedBodyPart: 'None', totalBodyPartsTrained: 0 });
                return;
            }

            const normalizeBodyPartName = (name) => (!name ? 'Unknown' : name.toLowerCase().trim());
            const bodyPartVolumes = {};

            bodyPartData.forEach(record => {
                const bodyPartName = record.body_part_name || record.muscle_group || 'Unknown';
                const bodyPart = normalizeBodyPartName(bodyPartName);
                if (!bodyPartVolumes[bodyPart]) {
                    bodyPartVolumes[bodyPart] = { totalVolume: 0, totalSets: 0, originalName: bodyPartName };
                }
                bodyPartVolumes[bodyPart].totalVolume += record.total_volume || 0;
                bodyPartVolumes[bodyPart].totalSets += record.sets_count || 0;
            });

            const bodyParts = Object.keys(bodyPartVolumes);
            if (bodyParts.length === 0) {
                setBodyPartStats({ mostWorkedBodyPart: 'None', leastWorkedBodyPart: 'None', totalBodyPartsTrained: 0 });
                return;
            }

            const mostWorkedKey = bodyParts.reduce((a, b) => bodyPartVolumes[a].totalVolume > bodyPartVolumes[b].totalVolume ? a : b);
            const leastWorkedKey = bodyParts.reduce((a, b) => bodyPartVolumes[a].totalVolume < bodyPartVolumes[b].totalVolume ? a : b);

            const formatBodyPartName = (name) => (!name || name === 'Unknown' ? 'None' : name.charAt(0).toUpperCase() + name.slice(1));

            setBodyPartStats({
                mostWorkedBodyPart: formatBodyPartName(bodyPartVolumes[mostWorkedKey]?.originalName || mostWorkedKey),
                leastWorkedBodyPart: formatBodyPartName(bodyPartVolumes[leastWorkedKey]?.originalName || leastWorkedKey),
                totalBodyPartsTrained: bodyParts.length
            });

        } catch (error) {
            console.error('Error loading body part stats:', error);
        }
    };

    const handleWorkoutAction = (action, workout) => {
        setSelectedWorkout(workout);
        switch (action) {
            case 'start': startWorkout(workout); break;
            case 'favorite': toggleFavoriteWorkout(workout); break;
            case 'folder': setShowFolderSelectionModal(true); break;
            case 'delete': deleteWorkout(workout); break;
        }
        setShowWorkoutMenu(false);
    };

    const addToFolder = async (folderId) => {
        if (!selectedWorkout) return;
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            // Determine source - for now assuming favorite if it has an ID, otherwise custom
            const source = selectedWorkout.workout_source || 'favorite';
            const workoutId = selectedWorkout.workout_id || selectedWorkout.id;

            const result = await WorkoutFolderService.addWorkoutToFolder(folderId, workoutId, source);

            if (result) {
                Alert.alert('Success', 'Workout added to folder');
                setShowFolderSelectionModal(false);
            } else {
                Alert.alert('Error', 'Failed to add workout to folder');
            }
        } catch (error) {
            console.error('Error adding to folder:', error);
            Alert.alert('Error', 'Failed to add workout to folder');
        }
    };

    const toggleFavoriteWorkout = async (workout) => {
        if (isInCooldown) {
            Alert.alert('In Cooldown', 'You cannot modify favorites while in a program cooldown.');
            return;
        }

        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const standardWorkout = mapToStandardWorkout(workout);
            const isCurrentlyFavorite = standardWorkout.is_favorite;
            const newFavoriteStatus = !isCurrentlyFavorite;

            console.log(`🔄 Toggling favorite for "${standardWorkout.displayName}" from ${isCurrentlyFavorite} to ${newFavoriteStatus}`);

            // 1. Database Action
            if (newFavoriteStatus) {
                // ADDING FAVORITE
                let success = false;
                let finalWorkoutId = standardWorkout.workout_id;

                // Try updating if it might exist (source 'favorite')
                if (standardWorkout.source === 'favorite') {
                    const res = await WorkoutPlanningService.updateFavoriteStatus(user.id, standardWorkout.workout_id, true);
                    if (res.success) {
                        success = true;
                    }
                }

                // If update failed or not a favorite source, create it
                if (!success) {
                    const createdWorkoutId = await WorkoutPlanningService.saveFavoriteWorkout(user.id, {
                        name: standardWorkout.displayName,
                        type: standardWorkout.type || standardWorkout.workout_type || 'Strength',
                        description: standardWorkout.description || '',
                        duration: standardWorkout.duration || (standardWorkout.estimated_duration ? Math.round(standardWorkout.estimated_duration / 60) : 0),
                        exercises: standardWorkout.exercises || [],
                        muscleGroups: standardWorkout.muscle_groups || []
                    });

                    if (createdWorkoutId) {
                        finalWorkoutId = createdWorkoutId;
                        success = true;

                        // CRITICAL: If this was a created workout, sync the flag in user_created_workouts
                        if (standardWorkout.source === 'created') {
                            await supabase
                                .from('user_created_workouts')
                                .update({ is_favorited: true })
                                .eq('id', standardWorkout.id);
                        }
                    }
                }

                if (success) {
                    // Update local state with the new ID and status
                    const updated = { ...standardWorkout, is_favorite: true, workout_id: finalWorkoutId };

                    // Add to favorites list
                    setFavoriteWorkouts(prev => {
                        const exists = prev.some(w => w.workout_id === finalWorkoutId);
                        if (exists) return prev.map(w => w.workout_id === finalWorkoutId ? updated : w);
                        return [updated, ...prev];
                    });

                    // Update other lists visually
                    const updateInList = (list) => list.map(w => {
                        const mapped = mapToStandardWorkout(w);
                        if (mapped.workout_id === standardWorkout.workout_id || mapped.id === standardWorkout.id) {
                            return { ...w, is_favorite: true, workout_id: finalWorkoutId };
                        }
                        return w;
                    });
                    setSupabaseWorkouts(prev => updateInList(prev));
                    setFolderWorkouts(prev => updateInList(prev));
                    if (selectedWorkout && (selectedWorkout.workout_id === standardWorkout.workout_id || selectedWorkout.id === standardWorkout.id)) {
                        setSelectedWorkout({ ...selectedWorkout, is_favorite: true, workout_id: finalWorkoutId });
                    }
                }
            } else {
                // REMOVING FAVORITE
                const success = await WorkoutPlanningService.removeFavoriteWorkout(user.id, standardWorkout.workout_id);
                if (success) {
                    // Sync flag in user_created_workouts if source was 'created'
                    // Note: workout_id might differ now if it was saved to favorite, but we have original id
                    if (standardWorkout.source === 'created') {
                        await supabase
                            .from('user_created_workouts')
                            .update({ is_favorited: false })
                            .eq('id', standardWorkout.id);
                    } else if (standardWorkout.source === 'session') {
                        // If it's a session, there's no original 'created' record to update
                    }

                    // Remove from favorites list
                    setFavoriteWorkouts(prev => prev.filter(w => w.workout_id !== standardWorkout.workout_id));

                    // Update other lists visually
                    const updateInList = (list) => list.map(w => {
                        const mapped = mapToStandardWorkout(w);
                        if (mapped.workout_id === standardWorkout.workout_id || mapped.id === standardWorkout.id) {
                            return { ...w, is_favorite: false };
                        }
                        return w;
                    });
                    setSupabaseWorkouts(prev => updateInList(prev));
                    setFolderWorkouts(prev => updateInList(prev));
                    if (selectedWorkout && (selectedWorkout.workout_id === standardWorkout.workout_id || selectedWorkout.id === standardWorkout.id)) {
                        setSelectedWorkout({ ...selectedWorkout, is_favorite: false });
                    }
                }
            }

            // Optional background refresh
            // loadFavoriteWorkouts();
        } catch (error) {
            console.error('Error toggling favorite workout:', error);
            loadFavoriteWorkouts();
        }
    };

    const addWorkoutToCalendar = async (workout, date) => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const standardWorkout = mapToStandardWorkout(workout);
            const dateString = date.toISOString().split('T')[0];
            const workoutId = standardWorkout.workout_id;

            console.log(`📅 Scheduling "${standardWorkout.displayName}" for ${dateString}`);

            const success = await WorkoutPlanningService.planWorkout(user.id, workoutId, dateString);

            if (success) {
                Alert.alert('Success', 'Workout scheduled successfully');
                setShowDatePickerModal(false);
                loadPlannedWorkouts();
            } else {
                Alert.alert('Error', 'Failed to schedule workout');
            }
        } catch (error) {
            console.error('Error scheduling workout:', error);
            Alert.alert('Error', 'Failed to schedule workout');
        }
    };

    const deleteWorkout = (workout) => {
        const standardWorkout = mapToStandardWorkout(workout);

        Alert.alert(
            standardWorkout.folder_item_id ? 'Remove from Folder' : 'Delete Workout',
            `Are you sure you want to ${standardWorkout.folder_item_id ? 'remove' : 'delete'} "${standardWorkout.displayName}"?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: standardWorkout.folder_item_id ? 'Remove' : 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const { data: { user } } = await supabase.auth.getUser();
                            if (!user) return;

                            console.log('🗑️ Deleting workout:', standardWorkout);

                            // 1. Handle Folder Item Removal First
                            if (standardWorkout.folder_item_id) {
                                console.log('📁 Removing from folder:', standardWorkout.folder_item_id);
                                const removed = await WorkoutFolderService.removeWorkoutFromFolder(standardWorkout.folder_item_id);
                                if (removed) {
                                    setFolderWorkouts(prev => prev.filter(w => w.folder_item_id !== standardWorkout.folder_item_id));
                                    Alert.alert('Success', 'Removed from folder');
                                    return; // Stop if we just wanted to remove from folder
                                }
                            }

                            // 2. Global Deletion (only if NOT in a folder view, or if explicitly requested)
                            if (selectedFolder) {
                                // If we are in folder view and removal failed, stop
                                return;
                            }

                            // Source-based Global deletion
                            if (standardWorkout.source === 'created') {
                                const { error } = await supabase
                                    .from('user_created_workouts')
                                    .delete()
                                    .eq('id', standardWorkout.id);
                                if (error) throw error;
                            } else if (standardWorkout.source === 'favorite') {
                                const { error } = await supabase
                                    .from('user_favorite_workouts')
                                    .delete()
                                    .eq('workout_id', standardWorkout.workout_id);
                                if (error) throw error;
                            } else if (standardWorkout.source === 'session') {
                                const { error } = await supabase
                                    .from('training_sessions')
                                    .delete()
                                    .eq('id', standardWorkout.id);
                                if (error) throw error;
                            }

                            // Refresh local states
                            setFavoriteWorkouts(prev => prev.filter(w => w.workout_id !== standardWorkout.workout_id));
                            setSupabaseWorkouts(prev => prev.filter(w => w.id !== standardWorkout.id && w.workout_id !== standardWorkout.workout_id));

                            Alert.alert('Success', 'Workout deleted');
                        } catch (error) {
                            console.error('Error deleting workout:', error);
                            Alert.alert('Error', 'Failed to delete workout');
                        }
                    }
                }
            ]
        );
    };

    const rescheduleTodaysWorkout = () => {
        const today = new Date();
        const todayString = today.toISOString().split('T')[0];
        const todaysWorkout = plannedWorkouts.find(w => w.planned_date === todayString);

        if (todaysWorkout) {
            setSelectedWorkout(todaysWorkout);
            setSelectedDate(today);
            setShowTodaysWorkoutMenu(false);
            setShowDatePickerModal(true);
        }
    };

    const cancelTodaysWorkout = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const today = new Date();
            const todayString = today.toISOString().split('T')[0];
            const todaysWorkout = plannedWorkouts.find(w => w.planned_date === todayString);

            if (!todaysWorkout) return;

            const success = await WorkoutPlanningService.removePlannedWorkout(user.id, todaysWorkout.workout_id, todayString);

            if (success) {
                Alert.alert('Success', 'Workout cancelled');
                setShowTodaysWorkoutMenu(false);
                loadPlannedWorkouts();
            } else {
                Alert.alert('Error', 'Failed to cancel workout');
            }
        } catch (error) {
            console.error('Error cancelling workout:', error);
            Alert.alert('Error', 'Failed to cancel workout');
        }
    };

    const startWorkout = (workout) => {
        const type = (workout.type || workout.workout_type || '').toLowerCase();
        const name = (workout.workout_name || workout.name || '').toLowerCase();
        const isTriggerSession = type === 'trigger_session' || name.includes('trigger session');

        if (isTriggerSession) {
            const triggerWorkout = {
                workout_name: workout.name || workout.workout_name,
                workout_type: 'trigger_session',
                estimated_duration: null,
                exercises: workout.exercises || [],
                equipment_needed: ['None'],
                execution_style: 'Single Item',
                triggerSession: true
            };
            navigation.navigate('ConditioningWorkout', {
                mode: 'conditioning',
                executionStyle: 'Single Item',
                intensity: null,
                duration: null,
                focusAreas: null,
                triggerWorkout: triggerWorkout
            });
            return;
        }

        if (type === 'mobility') {
            navigation.navigate('EmptyWorkout', {
                generatedWorkout: workout,
                workoutType: 'mobility'
            });
            return;
        }

        const convertedWorkout = {
            workout_name: workout.name || workout.workout_name,
            workout_type: workout.type || workout.workout_type,
            exercises: workout.exercises || [],
            estimated_duration: workout.estimated_duration || (workout.duration ? workout.duration * 60 : 0),
            is_favorited: workout.is_favorite || false
        };
        navigation.navigate('EmptyWorkout', { generatedWorkout: convertedWorkout });
    };

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await Promise.all([
            loadFavoriteWorkouts(),
            loadPlannedWorkouts(),
            loadFolders(),
            loadWorkoutStats(),
            loadBodyPartStats(),
            loadActiveProgram(),
            loadAvailablePrograms(),
            loadRecentWorkouts(),
            loadRecentWorkouts(),
            // loadNutritionContext() // Handled by effect
        ]);
        setRefreshing(false);
    }, [loadActiveProgram]);

    // Explicit Hydration Strategy:
    // Removed auto-loading on focus to prevent excessive requests.
    // Data is loaded on mount (useEffect) and explicitly refreshed via actions or pull-to-refresh.
    /*
    useFocusEffect(
        useCallback(() => {
            const loadAll = async () => { ... };
            loadAll();
        }, [loadActiveProgram, checkCTAPersistence])
    );
    */

    // Initial Load - Runs once on mount when user matches
    useEffect(() => {
        if (user) {
            const initialLoad = async () => {
                setLoading(true);
                await Promise.all([
                    loadFavoriteWorkouts(),
                    loadPlannedWorkouts(),
                    loadFolders(),
                    loadWorkoutStats(),
                    loadBodyPartStats(),
                    loadActiveProgram(),
                    loadAvailablePrograms(),
                    // loadNutritionContext() // Handled by its own effect
                ]);
                setLoading(false);
            };
            initialLoad();
        }
    }, [user, loadActiveProgram]);

    useEffect(() => {
        const refreshCallback = async () => {
            await Promise.all([
                loadFavoriteWorkouts(),
                loadPlannedWorkouts(),
                loadFolders(),
                loadWorkoutStats(),
                loadBodyPartStats(),
                loadActiveProgram(),
                loadAvailablePrograms(),
            ]);
        };
        dataRefreshManager.registerRefreshCallback('Training', refreshCallback);
        return () => dataRefreshManager.unregisterRefreshCallback('Training');
    }, [loadActiveProgram]);

    useEffect(() => {
        if (libraryTab === 'history') {
            loadRecentWorkouts();
        }
    }, [libraryTab]);

    return {
        isDarkMode, colors, loading, favoriteWorkouts, plannedWorkouts, calendarDays, setCalendarDays,
        showWorkoutMenu, setShowWorkoutMenu, selectedWorkout, setSelectedWorkout,
        showFolderSelectionModal, setShowFolderSelectionModal, showFolderModal, setShowFolderModal,
        showDatePickerModal, setShowDatePickerModal, selectedDate, setSelectedDate,
        showTodaysWorkoutMenu, setShowTodaysWorkoutMenu, showCalendarMenu, setShowCalendarMenu,
        newFolderName, setNewFolderName, newFolderDescription, setNewFolderDescription,
        folders, refreshing, workoutStats, bodyPartStats, activeProgram, availablePrograms,
        libraryTab, setLibraryTab, selectedFolder, setSelectedFolder, folderWorkouts, setFolderWorkouts,
        recentWorkouts, isInCooldown, cooldownInfo, cooldownTimeRemaining,
        onRefresh, handleWorkoutAction, startWorkout, loadFolderWorkouts,
        loadFavoriteWorkouts, loadPlannedWorkouts, loadFolders,
        addToFolder, addWorkoutToCalendar, rescheduleTodaysWorkout, cancelTodaysWorkout,
        nutritionContext, loadNutritionContext,
        hasCompletedProgram, showProgramCTA, hideProgramCTA, resetCTAPersistence,
        setFolders, setFavoriteWorkouts // Export states for optimistic updates
    };
};
