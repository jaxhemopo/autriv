import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Modal,
  TextInput,
  RefreshControl,
  Platform,
  Linking,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Menu } from 'react-native-paper';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';

import { WorkoutPlanningService } from '../services/WorkoutPlanningService';
import { WorkoutFolderService } from '../services/WorkoutFolderService';
import { UserProgramManagementService } from '../services/UserProgramManagementService';
import { TrainingService } from '../services/TrainingService';
import { FoundationProgramService } from '../services/FoundationProgramService';
import { WorkoutGenerationService } from '../services/WorkoutGenerationService';
import { FOUNDATION_PROGRAM } from '../data/foundationProgram';
import { useFocusEffect } from '@react-navigation/native';
import dataRefreshManager from '../utils/DataRefreshManager';
import RefreshNotification from '../components/RefreshNotification';

import { useTrainingScreenData } from '../hooks/useTrainingScreenData';
import { useFeedback } from '../hooks/useFeedback';
import FeedbackAlert from '../components/FeedbackAlert';
import { useNudgeEngine } from '../hooks/engine/useNudgeEngine';
import { useNutritionData } from '../hooks/useNutritionData'; // If needed for cross-context

import ProgramScout from '../components/AiCoach/ProgramScout';
import ActiveProgramCard from '../components/training/ActiveProgramCard';
import ProgramCTACard from '../components/training/ProgramCTACard';
import FocusSessionModal from '../components/training/FocusSessionModal';
import { getFocusSessionsByMuscle } from '../data/aestheticProgram';


const formatDuration = (seconds) => {
  if (!seconds) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
};

// ---- Agentic "Today" helpers -------------------------------------------------
// Structured surfaces for DOING, conversation for CHANGING: this screen shows
// the plan and today's session; the Coach route is where the plan changes.

// Local (not UTC) YYYY-MM-DD — mirrors CoachScreen's localToday().
const localToday = () => {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
};

const parseLocalDate = (s) => {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

const toLocalYMD = (d) => {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
};

const addDays = (date, n) => {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
};

const daysBetween = (a, b) => Math.round((b.getTime() - a.getTime()) / 86400000);

// split slots may be strings ("Push", "rest") or objects ({ focus: 'Push', ... }).
const slotLabel = (slot) => {
  if (slot == null) return null;
  if (typeof slot === 'string') return slot;
  if (typeof slot === 'object') {
    return slot.focus || slot.name || slot.title || slot.label || slot.type || null;
  }
  return String(slot);
};

const isRestSlot = (slot) => {
  const label = slotLabel(slot);
  if (label == null) return true;
  const l = String(label).toLowerCase();
  return l.includes('rest') || l === 'off';
};

// Start of the current 7-day window: week_anchor_date walked forward to this week.
// No program state → fall back to a Monday-start calendar week.
const deriveWeekStart = (programState, todayD) => {
  const anchor = parseLocalDate(programState?.week_anchor_date);
  if (anchor) {
    const diff = daysBetween(anchor, todayD);
    return addDays(anchor, Math.floor(diff / 7) * 7);
  }
  const dow = (todayD.getDay() + 6) % 7;
  return addDays(todayD, -dow);
};

// Card-type chip icons — kept in sync with CoachScreen's TYPE_ICONS.
const AGENT_TYPE_ICONS = {
  strength: 'barbell-outline',
  mobility: 'body-outline',
  'rehab-prehab': 'bandage-outline',
  conditioning: 'walk-outline',
};

// Estimated time only if derivable from the card; minutes, tolerant of seconds.
const estimateCardMinutes = (card) => {
  if (!card) return null;
  const direct = card.duration_minutes ?? card.estimated_minutes ?? card.est_minutes ?? card.estimated_duration;
  if (typeof direct === 'number' && direct > 0) {
    return direct > 240 ? Math.round(direct / 60) : Math.round(direct);
  }
  return null;
};

const TrainingScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets() || { top: 0, bottom: 0, left: 0, right: 0 };
  const {
    isDarkMode, colors, loading, favoriteWorkouts, plannedWorkouts, calendarDays,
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
    nutritionContext, // Destructured from useTrainingScreenData
    hasCompletedProgram, showProgramCTA, hideProgramCTA,
    setFolders, setFavoriteWorkouts // Destructure setFavoriteWorkouts
  } = useTrainingScreenData(navigation);

  // AI Coach Engine
  // Fetch Nutrition Data for Context is now handled internally by useTrainingScreenData
  // const { todayMeals, dailySums, nutritionGoals, userProfile } = useNutritionData(navigation); // REMOVED to prevent loop
  const [showFocusModal, setShowFocusModal] = useState(false);

  // ── Agentic "Today" state (agent_workout_cards + agent_program_state) ──
  // Pattern-copied from CoachScreen: RLS-scoped reads with quiet error handling.
  // Missing tables / RLS deny / network → degrade to the "build" hero, never crash.
  const [agentCards, setAgentCards] = useState([]); // this week's cards
  const [programState, setProgramState] = useState(null); // active agent_program_state row
  const [agentLoaded, setAgentLoaded] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false); // demoted Library & tools section

  const loadAgentToday = useCallback(async () => {
    let state = null;
    try {
      const { data, error } = await supabase.from('agent_program_state').select('*');
      if (error) {
        console.warn('[TrainingScreen] agent_program_state fetch error:', error.message);
      } else {
        const rows = Array.isArray(data) ? data : [];
        state =
          rows.find((r) => r && (r.active === true || r.is_active === true || r.status === 'active')) ||
          rows[0] ||
          null;
      }
    } catch (err) {
      console.warn('[TrainingScreen] agent_program_state fetch threw:', err?.message || err);
    }
    setProgramState(state);

    try {
      const todayD = parseLocalDate(localToday());
      const weekStart = deriveWeekStart(state, todayD);
      const { data, error } = await supabase
        .from('agent_workout_cards')
        .select('*')
        .gte('card_date', toLocalYMD(weekStart))
        .lte('card_date', toLocalYMD(addDays(weekStart, 6)))
        .order('created_at', { ascending: true });
      if (error) {
        console.warn('[TrainingScreen] agent_workout_cards fetch error:', error.message);
      } else {
        setAgentCards(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.warn('[TrainingScreen] agent_workout_cards fetch threw:', err?.message || err);
    }
    setAgentLoaded(true);
  }, []);

  // Refetch on focus so "Mark done" in Coach reflects here immediately.
  useFocusEffect(
    useCallback(() => {
      loadAgentToday();
    }, [loadAgentToday])
  );

  // Pull-to-refresh covers both the legacy hook data and the agent surfaces.
  const handleRefresh = useCallback(async () => {
    await Promise.all([onRefresh(), loadAgentToday()]);
  }, [onRefresh, loadAgentToday]);

  // Derived "Today" view-model: today's card, today's split focus, week strip days.
  const agentToday = useMemo(() => {
    const todayYmd = localToday();
    const todayD = parseLocalDate(todayYmd);
    const split =
      Array.isArray(programState?.split) && programState.split.length > 0 ? programState.split : null;
    const anchor = parseLocalDate(programState?.week_anchor_date);

    // today_focus = split[(today − week_anchor_date) mod split.length]
    const focusFor = (dateD) => {
      if (!split || !anchor) return null;
      const idx = ((daysBetween(anchor, dateD) % split.length) + split.length) % split.length;
      return split[idx];
    };

    const cardsFor = (ymd) => agentCards.filter((c) => c && c.card_date === ymd);
    const todayCards = cardsFor(todayYmd);
    const card = todayCards.find((c) => c.status !== 'skipped') || null;
    const todaySlot = focusFor(todayD);
    const todayIsRest = split && anchor ? isRestSlot(todaySlot) : false;

    const weekStart = deriveWeekStart(programState, todayD);
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(weekStart, i);
      const ymd = toLocalYMD(d);
      const dayCards = cardsFor(ymd);
      days.push({
        ymd,
        date: d,
        isToday: ymd === todayYmd,
        done: dayCards.some((c) => c.status === 'done'),
        rest: split && anchor ? isRestSlot(focusFor(d)) : false,
      });
    }

    return {
      card,
      todayFocusLabel: slotLabel(todaySlot),
      todayIsRest,
      hasProgram: !!programState,
      days,
    };
  }, [agentCards, programState]);

  const nudgeTrainingContext = React.useMemo(() => {
    // Find last cardio session
    const lastCardio = recentWorkouts?.find(w =>
      ['Cardio', 'Run', 'Conditioning'].includes(w.workout_type) ||
      (w.exercises && w.exercises.some(e => e.exercise_type === 'cardio'))
    );

    return {
      todaysWorkout: plannedWorkouts?.[0],
      activeProgram,
      recentWorkouts, // This now includes external Apple Health workouts
      lastCardioDate: lastCardio?.created_at,
      streak: workoutStats?.streak || 0,
      steps: 0
    };
  }, [plannedWorkouts, activeProgram, recentWorkouts, workoutStats]);

  const nudgeNutritionContext = React.useMemo(() => ({
    meals: nutritionContext?.meals || [],
    summary: nutritionContext?.summary || {},
    goals: nutritionContext?.goals || {},
    userProfile: nutritionContext?.userProfile || {}
  }), [nutritionContext]);

  const {
    activeTrainingNudge,
    nextTrainingNudge,
    trainingIndex,
    allTrainingNudges
  } = useNudgeEngine(nudgeNutritionContext, nudgeTrainingContext);

  // Feedback Integration
  const feedbackData = React.useMemo(() => ({
    training: {
      lastWorkoutDate: recentWorkouts?.[0]?.created_at,
      recentVolume: workoutStats?.volume || 0,
    },
    userGoals: {}
  }), [recentWorkouts, workoutStats]);

  const { feedbackItems, dismissFeedback } = useFeedback(feedbackData);

  // Hardcoded trigger session exercises (rest of the component logic...)
  // Hardcoded trigger session exercises
  const TRIGGER_SESSION_EXERCISES = [
    {
      name: 'Box Push Ups',
      video_url: 'https://www.youtube.com/watch?v=Ql92yyMhIV8',
      reps: '10-20',
      sets: 2
    },
    {
      name: 'Bodyweight Lunges',
      video_url: 'https://www.youtube.com/shorts/znEIXTGPCV0',
      reps: '10-20',
      sets: 2
    },
    {
      name: 'Dips (Bench/Chair)',
      video_url: 'https://www.youtube.com/shorts/N3hB8rDErZI',
      reps: '10-20',
      sets: 2
    },
    {
      name: 'Calf Raises',
      video_url: 'https://www.youtube.com/shorts/jsOeqL0pXI4',
      reps: '10-20',
      sets: 2
    }
  ];

  const handleTriggerSession = () => {
    // Format as single item workout (no timers, just stacked exercises)
    // 2 rounds, each exercise 10-20 reps as superset
    // Create exercises list - show all exercises twice (2 rounds)
    const exercises = [];

    // Round 1
    TRIGGER_SESSION_EXERCISES.forEach((ex) => {
      exercises.push({
        exercise_name: ex.name,
        block_name: 'ROUND 1',
        duration_note: `${ex.reps} reps`,
        equipment: 'None',
        video_url: ex.video_url,
        short_url: ex.video_url,
        duration_seconds: null, // No timer
        execution_style: 'Single Item'
      });
    });

    // Round 2
    TRIGGER_SESSION_EXERCISES.forEach((ex) => {
      exercises.push({
        exercise_name: ex.name,
        block_name: 'ROUND 2',
        duration_note: `${ex.reps} reps`,
        equipment: 'None',
        video_url: ex.video_url,
        short_url: ex.video_url,
        duration_seconds: null, // No timer
        execution_style: 'Single Item'
      });
    });

    // Create single item workout format (no circuit timeline)
    const triggerWorkout = {
      workout_name: 'Trigger Session',
      workout_type: 'trigger_session', // Use correct type
      estimated_duration: null, // No timer-based duration
      exercises: exercises,
      equipment_needed: ['None'],
      execution_style: 'Single Item',
      triggerSession: true // Flag to identify this as a trigger session
    };

    navigation.navigate('ConditioningWorkout', {
      mode: 'conditioning',
      executionStyle: 'Single Item',
      intensity: null,
      duration: null,
      focusAreas: null,
      triggerWorkout: triggerWorkout // Pass the pre-formatted workout
    });
  };

  const handleRandomMobilitySession = async () => {
    try {
      // Get current user
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert('Error', 'User not authenticated');
        return;
      }

      // Generate mobility workout (same as WorkoutGeneratorScreen)
      const generatedWorkout = await WorkoutGenerationService.generateMobilityWorkout(
        user.id,
        null, // focusAreas (optional)
        20   // duration in minutes
      );

      if (generatedWorkout) {
        // Navigate to EmptyWorkoutScreen with generated workout (same as WorkoutGeneratorScreen)
        navigation.navigate('EmptyWorkout', {
          generatedWorkout: generatedWorkout,
          workoutType: 'mobility'
        });
      }
    } catch (error) {
      if (__DEV__) console.error('Error generating mobility workout:', error);
      Alert.alert('Error', `Failed to generate mobility workout: ${error.message || 'Please try again.'}`);
    }
  };

  const handleGenerateFocusSession = (muscles) => {
    if (!muscles || muscles.length === 0) return;

    const exercises = getFocusSessionsByMuscle(muscles);
    if (!exercises || exercises.length === 0) {
      Alert.alert('No Exercises Found', 'No specific focus exercises found for these muscles. Try selecting slightly different groups.');
      return;
    }

    // Create a "Light Session" workout
    const focusWorkout = {
      workout_name: `Focus: ${muscles.join(', ')}`,
      workout_type: 'Strength', // or 'Recovery'?
      estimated_duration: 30,
      exercises: exercises.map((ex, i) => ({
        exercise_name: ex.name,
        sets: 3,
        reps: '12-15', // Default for focus work
        order: i + 1,
        equipment: ex.equipment, // "None, Dumbbells", etc.
        video_url: ex.URL || null,
        duration_seconds: null,
        focus_area: ex.focusArea.join(', '),
        notes: `Focus: ${ex.category}`
      })),
      focusSession: true
    };

    setShowFocusModal(false);
    navigation.navigate('EmptyWorkout', { generatedWorkout: focusWorkout });
  };

  const toggleFavoriteWorkout = async (workout) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const newFavoriteStatus = !workout.is_favorite;

      // Optimistic Update
      const updatedWorkout = { ...workout, is_favorite: newFavoriteStatus };
      if (newFavoriteStatus) {
        setFavoriteWorkouts(prev => [...prev, updatedWorkout]);
      } else {
        setFavoriteWorkouts(prev => prev.filter(w => w.workout_id !== workout.workout_id));
      }

      if (newFavoriteStatus) {
        await WorkoutPlanningService.updateFavoriteStatus(user.id, workout.workout_id, true);
      } else {
        await WorkoutPlanningService.updateFavoriteStatus(user.id, workout.workout_id, false);
      }

      // Background refresh to confirm
      loadFavoriteWorkouts();
    } catch (error) {
      if (__DEV__) console.error('Error toggling favorite workout:', error);
      // Revert on error
      loadFavoriteWorkouts();
    }
  };











  const createFolder = async () => {
    if (folders.length >= 4) {
      Alert.alert('Limit Reached', 'You can sort your workouts into a maximum of 4 folders.');
      return;
    }

    if (!newFolderName.trim()) {
      Alert.alert('Error', 'Please enter a folder name');
      return;
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const folder = await WorkoutFolderService.createFolder(user.id, {
        name: newFolderName.trim(),
        description: newFolderDescription.trim()
      });

      if (folder) {
        setFolders([folder, ...folders]);
        setShowFolderModal(false);
        setNewFolderName('');
        setNewFolderDescription('');
        Alert.alert('Success', 'Folder created successfully!');
      } else {
        Alert.alert('Error', 'Failed to create folder');
      }
    } catch (error) {
      if (__DEV__) console.error('Error creating folder:', error);
      Alert.alert('Error', 'Failed to create folder');
    }
  };

  const toggleCalendarDays = (days) => {
    setCalendarDays(days);
    setShowCalendarMenu(false);
    loadPlannedWorkouts();
  };

  const handleAddExercise = () => {
    setShowCalendarMenu(false);
    navigation.navigate('SubmitExercise');
  };

  const getCalendarDays = () => {
    const days = [];
    const today = new Date();

    for (let i = 0; i < calendarDays; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      days.push(date);
    }

    return days;
  };

  const formatDate = (date) => {
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
  };

  const getWorkoutForDate = (date) => {
    const dateString = date.toISOString().split('T')[0];
    return plannedWorkouts.find(workout => workout.planned_date === dateString);
  };

  const getWorkoutStatus = (date) => {
    const dateString = date.toISOString().split('T')[0];
    const plannedWorkout = plannedWorkouts.find(workout => workout.planned_date === dateString);

    if (!plannedWorkout) return 'none';

    // Check if workout was completed on this date
    // For now, we'll assume planned workouts are pending
    // In a real implementation, you'd check against completed workouts
    return plannedWorkout.is_completed ? 'completed' : 'planned';
  };

  const getCalendarDayStyle = (date, isToday) => {
    const status = getWorkoutStatus(date);
    const baseStyle = { backgroundColor: colors.card };

    if (isToday) {
      baseStyle.borderColor = colors.primary;
      baseStyle.borderWidth = 2;
    }

    // Add status-specific styling
    switch (status) {
      case 'planned':
        baseStyle.borderColor = '#F59E0B'; // Orange for pending
        baseStyle.borderWidth = 2;
        break;
      case 'completed':
        baseStyle.borderColor = '#D4AF37'; // Green for completed
        baseStyle.borderWidth = 2;
        break;
    }

    return baseStyle;
  };



  const getWorkoutDisplay = (date) => {
    const workout = getWorkoutForDate(date);
    const status = getWorkoutStatus(date);

    if (!workout) return null;

    let backgroundColor, textColor, icon;

    // Determine icon based on workout type
    const getWorkoutIcon = (workoutType) => {
      const type = (workoutType || '').toLowerCase();

      if (type.includes('conditioning') || type.includes('cardio') || type.includes('running')) {
        return 'footsteps'; // Running icon
      } else if (type.includes('yoga') || type.includes('stretching') || type.includes('mobility')) {
        return 'body'; // Body icon for flexibility work
      } else if (type.includes('strength') || type.includes('power') || type.includes('gym')) {
        return 'fitness'; // Dumbbell icon for gym workouts
      } else if (type.includes('sport') || type.includes('game') || type.includes('match')) {
        return 'football'; // Sports icon
      } else if (type.includes('swimming') || type.includes('pool')) {
        return 'water'; // Swimming icon
      } else if (type.includes('cycling') || type.includes('bike')) {
        return 'bicycle'; // Cycling icon
      } else {
        return 'fitness'; // Default to dumbbell for general workouts
      }
    };

    switch (status) {
      case 'planned':
        backgroundColor = '#F59E0B20'; // Orange background
        textColor = '#F59E0B'; // Orange text
        icon = getWorkoutIcon(workout.workout_type || workout.type); // Dynamic icon based on type
        break;
      case 'completed':
        backgroundColor = '#D4AF3720'; // Green background
        textColor = '#D4AF37'; // Green text
        icon = 'checkmark-circle'; // Checkmark for completed
        break;
      default:
        backgroundColor = colors.primary + '20';
        textColor = colors.primary;
        icon = getWorkoutIcon(workout.workout_type || workout.type);
    }

    return {
      workout,
      backgroundColor,
      textColor,
      icon
    };
  };

  const handleCalendarDayPress = (date) => {
    const workout = getWorkoutForDate(date);
    const status = getWorkoutStatus(date);

    if (workout && status === 'planned') {
      // Start the planned workout
      const convertedWorkout = {
        workout_name: workout.workout_name || workout.name || 'Planned Workout',
        workout_type: workout.workout_type || workout.type || 'Custom',
        exercises: workout.exercises || [],
        estimated_duration: workout.estimated_duration || (workout.duration ? workout.duration * 60 : 0),
        is_favorited: workout.is_favorite || false,
        planned_date: workout.planned_date
      };

      // Ensure exercises array exists and has proper structure
      if (!convertedWorkout.exercises || convertedWorkout.exercises.length === 0) {
        convertedWorkout.exercises = [
          {
            exercise_name: 'Add Exercise',
            id: 'placeholder-1',
            category: 'Custom',
            muscle_groups: [],
            sets: []
          }
        ];
      }

      navigation.navigate('EmptyWorkout', {
        generatedWorkout: convertedWorkout,
        plannedWorkoutId: workout.workout_id,
        plannedDate: workout.planned_date
      });
    } else {
      // Navigate to planner to create/edit workout
      navigation.navigate('WorkoutPlanner', { selectedDate: date.toISOString().split('T')[0] });
    }
  };





  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <RefreshNotification isVisible={refreshing} message="Refreshing workout data..." />
      <FocusSessionModal
        visible={showFocusModal}
        onClose={() => setShowFocusModal(false)}
        onGenerate={handleGenerateFocusSession}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 96, paddingTop: (insets?.top || 0) + 10 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#D4AF37']}
            tintColor="#D4AF37"
          />
        }
      >
        {/* HERO — Today's session. Structured surface for DOING; the card dock
            and logging live in Coach, so every CTA routes there. */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
              borderColor: agentToday.card
                ? '#D4AF37'
                : (isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border),
            },
          ]}
        >
          <Text style={styles.heroKicker}>Today's session</Text>
          {!agentLoaded ? (
            <Text style={[styles.heroSub, { color: colors.textSecondary }]}>Loading today…</Text>
          ) : agentToday.card ? (
            <>
              <View style={styles.heroTitleRow}>
                <Text style={[styles.heroTitle, { flex: 1, color: colors.text }]} numberOfLines={2}>
                  {agentToday.card.title || 'Session'}
                </Text>
                {typeof agentToday.card.workout_type === 'string' ? (
                  <View style={styles.heroTypeChip}>
                    <Ionicons
                      name={AGENT_TYPE_ICONS[agentToday.card.workout_type] || 'clipboard-outline'}
                      size={11}
                      color="#D4AF37"
                      style={{ marginRight: 4 }}
                    />
                    <Text style={styles.heroTypeChipText}>{agentToday.card.workout_type}</Text>
                  </View>
                ) : null}
              </View>
              {(() => {
                const exercises = Array.isArray(agentToday.card.exercises) ? agentToday.card.exercises : [];
                const names = exercises
                  .map((ex) => (ex && typeof ex.name === 'string' ? ex.name : null))
                  .filter(Boolean);
                const preview = names.slice(0, 4);
                const est = estimateCardMinutes(agentToday.card);
                return (
                  <>
                    <Text style={[styles.heroMeta, { color: colors.textSecondary }]}>
                      {exercises.length} exercise{exercises.length === 1 ? '' : 's'}
                      {est ? ` · ~${est} min` : ''}
                    </Text>
                    {preview.length > 0 && (
                      <Text style={[styles.heroPreview, { color: colors.textSecondary }]} numberOfLines={2}>
                        {preview.join(' · ')}
                        {names.length > preview.length ? `  +${names.length - preview.length} more` : ''}
                      </Text>
                    )}
                  </>
                );
              })()}
              {agentToday.card.status === 'done' ? (
                <View style={styles.heroDoneRow}>
                  <Ionicons name="checkmark-circle" size={18} color="#D4AF37" style={{ marginRight: 6 }} />
                  <Text style={styles.heroDoneText}>Done — nice work</Text>
                </View>
              ) : (
                <TouchableOpacity onPress={() => navigation.navigate('Coach')} activeOpacity={0.85}>
                  <LinearGradient
                    colors={['#D4AF37', '#BF953F']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={styles.heroCta}
                  >
                    <Ionicons name="play" size={18} color="#1A1A1A" />
                    <Text style={styles.heroCtaText}>Start today's session</Text>
                  </LinearGradient>
                </TouchableOpacity>
              )}
            </>
          ) : agentToday.todayIsRest ? (
            <>
              <Text style={[styles.heroTitle, { color: colors.text }]}>Rest day</Text>
              <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
                Recovery is part of the plan. Nothing to do here — walk, stretch, eat well.
              </Text>
            </>
          ) : (
            <>
              <Text style={[styles.heroTitle, { color: colors.text }]}>
                {agentToday.todayFocusLabel ? `${agentToday.todayFocusLabel} day` : 'No session yet'}
              </Text>
              <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
                {agentToday.todayFocusLabel
                  ? 'Your plan calls for training today — the coach can build it in seconds.'
                  : 'Ask the coach to put together a session that fits today.'}
              </Text>
              <TouchableOpacity onPress={() => navigation.navigate('Coach')} activeOpacity={0.85}>
                <LinearGradient
                  colors={['#D4AF37', '#BF953F']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={styles.heroCta}
                >
                  <Ionicons name="construct-outline" size={18} color="#1A1A1A" />
                  <Text style={styles.heroCtaText}>Build today's session</Text>
                </LinearGradient>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* WEEK STRIP — done ✓ (gold fill), today (gold ring), upcoming (muted), rest (dimmer) */}
        <View style={styles.weekStrip}>
          {agentToday.hasProgram && (programState?.current_week || programState?.phase_name) ? (
            <Text style={styles.weekLabel}>
              {programState?.current_week ? `Week ${programState.current_week}` : 'This week'}
              {programState?.phase_name ? ` · ${programState.phase_name}` : ''}
            </Text>
          ) : null}
          <View style={styles.weekRow}>
            {agentToday.days.map((day) => (
              <View key={day.ymd} style={[styles.weekDay, day.rest && !day.done && { opacity: 0.35 }]}>
                <Text style={[styles.weekDayLetter, { color: day.isToday ? '#D4AF37' : colors.textSecondary }]}>
                  {day.date.toLocaleDateString('en-US', { weekday: 'narrow' })}
                </Text>
                <View
                  style={[
                    styles.weekDot,
                    day.done
                      ? { backgroundColor: '#D4AF37', borderColor: '#D4AF37' }
                      : day.isToday
                        ? { borderColor: '#D4AF37', borderWidth: 2, backgroundColor: 'transparent' }
                        : {
                            borderColor: isDarkMode ? 'rgba(255,255,255,0.15)' : colors.border,
                            backgroundColor: 'transparent',
                          },
                  ]}
                >
                  {day.done ? (
                    <Ionicons name="checkmark" size={14} color="#1A1A1A" />
                  ) : (
                    <Text style={[styles.weekDotText, { color: day.isToday ? '#D4AF37' : colors.textSecondary }]}>
                      {day.date.getDate()}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Feedback Alert */}
        <FeedbackAlert
          feedback={feedbackItems}
          onDismiss={dismissFeedback}
          onPress={(item) => {
            if (item.action === 'start_workout') {
              // Optional: Handle specific actions
            }
          }}
        />

        {/* LIBRARY & TOOLS — demoted manual surfaces: generator, builder,
            programs, folders, history, ProgramScout. Everything stays reachable. */}
        <TouchableOpacity
          style={[
            styles.libraryToggle,
            {
              backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
              borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border,
            },
          ]}
          onPress={() => setLibraryOpen((v) => !v)}
          activeOpacity={0.8}
        >
          <Ionicons name="albums-outline" size={18} color="#D4AF37" style={{ marginRight: 12 }} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.libraryToggleTitle, { color: colors.text }]}>Library & tools</Text>
            <Text style={[styles.libraryToggleSub, { color: colors.textSecondary }]}>
              Generate, build, programs, folders, history
            </Text>
          </View>
          <Ionicons name={libraryOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        {libraryOpen && (
        <>
        <ProgramScout
          message={activeTrainingNudge?.text}
          actionText={activeTrainingNudge?.actionLabel}
          isLoading={!activeTrainingNudge}
          onPress={nextTrainingNudge}
          currentIndex={trainingIndex}
          total={allTrainingNudges.length}
          onActionPress={() => {
            if (activeTrainingNudge?.actionUrl) {
              // handle deep link if present
              // Linking.openURL(activeTrainingNudge.actionUrl);
            } else {
              // Default Action: Trigger Session / Warmup
              handleTriggerSession();
            }
          }}
        />

        {/* My Active Program or CTA */}
        {activeProgram ? (
          <ActiveProgramCard
            activeProgram={activeProgram}
            isDarkMode={isDarkMode}
            colors={colors}
            isInCooldown={isInCooldown}
            cooldownTimeRemaining={cooldownTimeRemaining}
            handleTriggerSession={handleTriggerSession}
            handleRandomMobilitySession={handleRandomMobilitySession}
            handleFocusSession={activeProgram?.workout_plan?.name?.includes('Aesthetic') ? () => setShowFocusModal(true) : undefined}
            navigation={navigation}
          />
        ) : (!loading && showProgramCTA === true) && (
          <ProgramCTACard
            isDarkMode={isDarkMode}
            colors={colors}
            hasCompletedProgram={hasCompletedProgram}
            onHide={hideProgramCTA}
            onSelect={() => setLibraryTab('programs')}
          />
        )}

        {/* Quick Actions Section */}
        <View style={styles.quickActionsSection}>
          <Text style={[styles.quickActionsTitle, { color: '#D4AF37' }]}>QUICK ACTIONS</Text>
          <View style={styles.quickActionsContainer}>
            <TouchableOpacity
              onPress={() => navigation.navigate('WorkoutGenerator')}
              activeOpacity={0.8}
            >
              <LinearGradient
                colors={['#D4AF37', '#BF953F']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={styles.primaryActionButton}
              >
                <Ionicons name="flash" size={24} color="#1A1A1A" />
                <Text style={styles.primaryActionButtonText}>GENERATE WORKOUT</Text>
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => navigation.navigate('EmptyWorkout')}
              activeOpacity={0.8}
              style={styles.secondaryActionButton}
            >
              <Ionicons name="add" size={20} color="#D4AF37" />
              <Text style={styles.secondaryActionButtonText}>EMPTY LOG</Text>
            </TouchableOpacity>
          </View>

          {Platform.OS === 'ios' && (
            <View style={{ marginTop: 16 }}>
              <TouchableOpacity
                onPress={async () => {
                  const schemes = [
                    'fitnessapp://', // Primary choice
                    'activity://',   // Fallback to Activity rings
                    'x-apple-health://' // Deep fallback to Health
                  ];

                  let opened = false;
                  for (const url of schemes) {
                    try {
                      console.log('Attempting to open:', url);
                      // proceed directly to openURL as canOpenURL often returns false without Info.plist entries
                      await Linking.openURL(url);
                      opened = true;
                      break; // Success!
                    } catch (err) {
                      console.log(`Failed ${url}, trying next...`);
                    }
                  }

                  if (!opened) {
                    Alert.alert(
                      'Could not open Fitness',
                      'Please ensure Apple Fitness or Activity app is installed.',
                      [{ text: 'OK' }]
                    );
                  }
                }}
                activeOpacity={0.8}
                style={{
                  backgroundColor: '#1A1A1A',
                  borderWidth: 1,
                  borderColor: '#D4AF37',
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                }}
              >
                <Ionicons name="logo-apple" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                <Text style={{
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: '600',
                  letterSpacing: 0.5
                }}>
                  Start Apple Fitness Run/Cycle
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* My Library Section */}
        <LinearGradient
          colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#F5F7FA']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.section,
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
          <View style={styles.sectionContent}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionLabel, { color: '#D4AF37' }]}>MY LIBRARY</Text>
              <TouchableOpacity
                style={styles.libraryOptionsButton}
                onPress={() => navigation.navigate('SubmitExercise')}
                activeOpacity={0.7}
              >
                <Ionicons name="add-circle-outline" size={24} color="#D4AF37" />
              </TouchableOpacity>
            </View>

            {/* Library Tabs */}
            <View style={styles.libraryTabs}>
              <TouchableOpacity
                style={styles.libraryTab}
                onPress={() => {
                  setLibraryTab('routines');
                  setSelectedFolder(null); // Clear folder selection when switching tabs
                }}
              >
                <Text style={[
                  styles.libraryTabText,
                  libraryTab === 'routines' && styles.libraryTabTextActive,
                ]}>
                  ROUTINES
                </Text>
                {libraryTab === 'routines' && <View style={styles.libraryTabIndicator} />}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.libraryTab}
                onPress={() => {
                  setLibraryTab('programs');
                  setSelectedFolder(null);
                }}
              >
                <Text style={[
                  styles.libraryTabText,
                  libraryTab === 'programs' && styles.libraryTabTextActive,
                ]}>
                  PROGRAMS
                </Text>
                {libraryTab === 'programs' && <View style={styles.libraryTabIndicator} />}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.libraryTab}
                onPress={() => {
                  setLibraryTab('history');
                  setSelectedFolder(null);
                }}
              >
                <Text style={[
                  styles.libraryTabText,
                  libraryTab === 'history' && styles.libraryTabTextActive,
                ]}>
                  HISTORY
                </Text>
                {libraryTab === 'history' && <View style={styles.libraryTabIndicator} />}
              </TouchableOpacity>
            </View>

            {/* Folder Selector - Only show for Routines tab */}
            {libraryTab === 'routines' && (
              <View style={[styles.folderSelectorContainer, { borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)' }]}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.folderSelectorScroll}
                >
                  <TouchableOpacity
                    style={[
                      styles.folderSelectorItem,
                      !selectedFolder && styles.folderSelectorItemActive,
                      {
                        backgroundColor: !selectedFolder
                          ? (isDarkMode ? 'rgba(212, 175, 55, 0.1)' : 'rgba(212, 175, 55, 0.15)')
                          : (isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)')
                      }
                    ]}
                    onPress={() => {
                      setSelectedFolder(null);
                      setFolderWorkouts([]);
                    }}
                  >
                    <Text style={[
                      styles.folderSelectorText,
                      { color: !selectedFolder ? '#D4AF37' : colors.textSecondary }
                    ]}>
                      All
                    </Text>
                  </TouchableOpacity>
                  {folders.map(folder => (
                    <TouchableOpacity
                      key={folder.id}
                      style={[
                        styles.folderSelectorItem,
                        selectedFolder?.id === folder.id && styles.folderSelectorItemActive,
                        {
                          borderColor: selectedFolder?.id === folder.id ? folder.color : 'transparent',
                          backgroundColor: selectedFolder?.id === folder.id
                            ? (isDarkMode ? 'rgba(212, 175, 55, 0.1)' : 'rgba(212, 175, 55, 0.15)')
                            : (isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)')
                        }
                      ]}
                      onPress={() => loadFolderWorkouts(folder.id)}
                    >
                      <Text style={[
                        styles.folderSelectorText,
                        { color: selectedFolder?.id === folder.id ? folder.color : colors.textSecondary }
                      ]}>
                        {folder.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    style={[
                      styles.folderSelectorItem,
                      styles.folderSelectorNew,
                      { backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.02)' }
                    ]}
                    onPress={() => setShowFolderModal(true)}
                  >
                    <Ionicons name="add" size={16} color="#D4AF37" />
                    <Text style={[styles.folderSelectorText, { color: '#D4AF37', marginLeft: 4 }]}>
                      New Folder
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>
            )}

            {/* Library Content */}
            {libraryTab === 'routines' ? (
              <View style={styles.libraryContent}>
                {selectedFolder ? (
                  // Show folder workouts if a folder is selected
                  folderWorkouts.length > 0 ? (
                    folderWorkouts.map((workout, index) => {
                      // Construct actionable object with folder_item_id
                      const actionableWorkout = {
                        ...workout,
                        folder_item_id: workout.folder_item_id, // Ensure this maps correctly
                        workout_id: workout.workout_id || workout.id
                      };
                      return (
                        <LinearGradient
                          key={`${workout.workout_id || workout.id || 'workout'}-${index}`}
                          colors={isDarkMode ? ['#333333', '#222222'] : ['#E5E5EA', '#FFFFFF']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={[styles.workoutCard, {
                            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border
                          }]}
                        >
                          <TouchableOpacity
                            style={styles.workoutCardTouchable}
                            onPress={() => {
                              setSelectedWorkout(actionableWorkout);
                              setShowWorkoutMenu(true);
                            }}
                          >
                            <View style={styles.workoutHeader}>
                              <Text style={[styles.workoutName, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>
                                {workout.name || workout.workout_name || 'Custom Workout'}
                              </Text>
                              <Text style={[styles.workoutType, { color: isDarkMode ? colors.textSecondary : '#6B7280' }]}>
                                {workout.type || workout.workout_type}
                              </Text>
                            </View>
                            <Text style={[styles.workoutDescription, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                              {workout.description || 'No description'}
                            </Text>
                            <View style={styles.workoutStats}>
                              <View style={styles.statItem}>
                                <Ionicons name="time" size={14} color={isDarkMode ? "#AAAAAA" : "#6B7280"} />
                                <Text style={[styles.statText, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>{workout.duration || (workout.estimated_duration ? Math.round(workout.estimated_duration / 60) : 0)} min</Text>
                              </View>
                              <View style={styles.statItem}>
                                <Ionicons name="fitness" size={14} color="#D4AF37" />
                                <Text style={[styles.statText, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                                  {workout.exercises ? workout.exercises.length : 0} exercises
                                </Text>
                              </View>
                            </View>
                          </TouchableOpacity>
                        </LinearGradient>
                      )
                    })
                  ) : (
                    <View style={styles.emptyLibraryState}>
                      <Ionicons name="folder-outline" size={48} color="#AAAAAA" />
                      <Text style={styles.emptyLibraryText}>
                        No workouts in this folder
                      </Text>
                    </View>
                  )
                ) : favoriteWorkouts.length > 0 ? (
                  favoriteWorkouts.map((workout, index) => (
                    <LinearGradient
                      key={`${workout.workout_id || workout.id || 'workout'}-${index}`}
                      colors={isDarkMode ? ['#333333', '#222222'] : ['#E5E5EA', '#FFFFFF']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={[styles.workoutCard, {
                        borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border
                      }]}
                    >
                      <TouchableOpacity
                        style={styles.workoutCardTouchable}
                        onPress={() => {
                          setSelectedWorkout(workout);
                          setShowWorkoutMenu(true);
                        }}
                      >
                        <View style={styles.workoutHeader}>
                          <Text style={[styles.workoutName, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>{workout.name}</Text>
                          <Text style={[styles.workoutType, { color: isDarkMode ? colors.textSecondary : '#6B7280' }]}>
                            {workout.type}
                          </Text>
                        </View>
                        <Text style={[styles.workoutDescription, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                          {workout.description}
                        </Text>
                        <View style={styles.workoutStats}>
                          <View style={styles.statItem}>
                            <Ionicons name="time" size={14} color={isDarkMode ? "#AAAAAA" : "#6B7280"} />
                            <Text style={[styles.statText, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>{workout.duration} min</Text>
                          </View>
                          <View style={styles.statItem}>
                            <Ionicons name="fitness" size={14} color="#D4AF37" />
                            <Text style={[styles.statText, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                              {workout.exercises ? workout.exercises.length : 0} exercises
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                    </LinearGradient>
                  ))
                ) : (
                  <View style={styles.emptyLibraryState}>
                    <Ionicons name="library-outline" size={48} color="#AAAAAA" />
                    <Text style={styles.emptyLibraryText}>
                      No workout templates yet
                    </Text>
                  </View>
                )}

                <LinearGradient
                  colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[
                    styles.createWorkoutCard,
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
                  <TouchableOpacity
                    style={styles.createWorkoutCardTouchable}
                    onPress={() => navigation.navigate('WorkoutPlanner')}
                  >
                    <Ionicons name="add-circle" size={32} color="#D4AF37" />
                    <Text style={styles.createWorkoutText}>Create My Workout</Text>
                  </TouchableOpacity>
                </LinearGradient>
              </View>
            ) : libraryTab === 'programs' ? (
              <View style={styles.libraryContent}>
                {availablePrograms.length > 0 ? (
                  availablePrograms.map((program) => {
                    // Get program details - handle both database and local program structures
                    const programName = program.name || 'PROGRAM';
                    let durationWeeks = program.duration_weeks || program.duration;

                    // Specific fallback for Aesthetic (10 weeks) vs default (12 weeks)
                    if (!durationWeeks) {
                      durationWeeks = programName.toLowerCase().includes('aesthetic') ? 10 : 12;
                    }
                    const programLevel = program.level || 'Intermediate';
                    const programDescription = program.description || '';

                    // Extract focus/type from description or use default
                    let focusText = 'Hypertrophy';
                    if (programDescription.toLowerCase().includes('strength')) {
                      focusText = 'Strength';
                    } else if (programDescription.toLowerCase().includes('shred') || programDescription.toLowerCase().includes('cut')) {
                      focusText = 'Shred';
                    } else if (programDescription.toLowerCase().includes('hypertrophy') || programDescription.toLowerCase().includes('muscle')) {
                      focusText = 'Hypertrophy';
                    }

                    return (
                      <TouchableOpacity
                        key={program.id || program.name}
                        style={styles.programNetflixCard}
                        onPress={() => navigation.navigate('ProgramSelection', { program: program })}
                      >
                        <LinearGradient
                          colors={isDarkMode ? ['#333333', '#222222'] : ['#E5E5EA', '#FFFFFF']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={[
                            styles.programCardGradient,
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
                          <View style={styles.programNetflixContent}>
                            <View style={styles.programNetflixLeft}>
                              <Text style={styles.programNetflixTitle}>
                                {programName.toUpperCase()}
                              </Text>
                              <Text style={[styles.programNetflixSubtitle, { color: isDarkMode ? '#FFFFFF' : colors.textSecondary }]}>
                                {durationWeeks} Weeks • {focusText}
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={24} color="#D4AF37" />
                          </View>
                        </LinearGradient>
                      </TouchableOpacity>
                    );
                  })
                ) : (
                  <View style={styles.emptyLibraryState}>
                    <Ionicons name="library-outline" size={48} color="#AAAAAA" />
                    <Text style={styles.emptyLibraryText}>
                      No programs available
                    </Text>
                  </View>
                )}
              </View>
            ) : libraryTab === 'history' ? (
              <View style={styles.libraryContent}>
                {recentWorkouts && recentWorkouts.length > 0 ? (
                  <>
                    {recentWorkouts.slice(0, 2).map((workout, index) => (
                      <View key={`${workout.id || workout.workout_id}-${index}`} style={[styles.historyCard, { borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border }]}>
                        <TouchableOpacity
                          style={styles.historyCardTouchable}
                          onPress={() => navigation.navigate('WorkoutDetail', { workout })}
                        >
                          <View style={styles.historyCardHeader}>
                            <Ionicons
                              name={workout.workout_type === 'Conditioning' ? "footsteps" : "barbell"}
                              size={16}
                              color="#D4AF37"
                            />
                            <Text style={[styles.historyDate, { color: colors.textSecondary }]}>
                              {new Date(workout.created_at).toLocaleDateString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric'
                              })}
                            </Text>
                          </View>
                          <Text style={[styles.historyWorkoutName, { color: colors.text }]}>
                            {workout.workout_name || 'Workout'}
                          </Text>
                          <View style={styles.historyCardFooter}>
                            <Text style={[styles.historyVolume, { color: colors.textSecondary }]}>
                              {formatDuration(workout.duration * 60)}
                            </Text>
                            <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                          </View>
                        </TouchableOpacity>
                      </View>
                    ))}
                    {recentWorkouts.length > 0 && (
                      <TouchableOpacity
                        style={[styles.historyButtonContainer, { backgroundColor: isDarkMode ? 'rgba(212, 175, 55, 0.1)' : 'rgba(212, 175, 55, 0.05)', borderColor: '#D4AF37' }]}
                        onPress={() => navigation.navigate('WorkoutHistory')}
                      >
                        <View style={styles.historyButtonInner}>
                          <View style={styles.historyButtonTextContainer}>
                            <Text style={[styles.historyButtonTitle, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>View Full History</Text>
                            <Text style={[styles.historyButtonSubtitle, { color: colors.textSecondary }]}>View your past workouts</Text>
                          </View>
                          <View style={[styles.historyButtonIconCircle, { backgroundColor: '#D4AF37' }]}>
                            <Ionicons name="arrow-forward" size={20} color="#000000" />
                          </View>
                        </View>
                      </TouchableOpacity>
                    )}
                  </>
                ) : (
                  <View style={styles.emptyLibraryState}>
                    <Ionicons name="time-outline" size={48} color="#D4AF37" />
                    <Text style={styles.emptyLibraryText}>No workout history yet</Text>
                  </View>
                )}
              </View>
            ) : null}
          </View>
        </LinearGradient>
        </>
        )}

      </ScrollView>

      {/* COACH DOCK — pinned pill; conversation is where the plan CHANGES */}
      <TouchableOpacity
        style={[
          styles.coachDock,
          { backgroundColor: isDarkMode ? '#222222' : '#FFFFFF', borderColor: '#D4AF37' },
        ]}
        onPress={() => navigation.navigate('Coach')}
        activeOpacity={0.85}
      >
        <View style={styles.coachDockIcon}>
          <Ionicons name="chatbubbles" size={18} color="#D4AF37" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.coachDockTitle, { color: colors.text }]}>Ask coach</Text>
          <Text style={[styles.coachDockSub, { color: colors.textSecondary }]} numberOfLines={1}>
            Change today · swap an exercise · short on time
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#D4AF37" />
      </TouchableOpacity>

      {/* Workout Menu Modal */}
      <Modal
        visible={showWorkoutMenu}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Workout Options</Text>
              <TouchableOpacity onPress={() => setShowWorkoutMenu(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('start', selectedWorkout)}
            >
              <Ionicons name="play" size={20} color={colors.primary} />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Start Workout</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('favorite', selectedWorkout)}
            >
              <Ionicons
                name={selectedWorkout?.is_favorite ? "heart" : "heart-outline"}
                size={20}
                color="#EF4444"
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                {selectedWorkout?.is_favorite ? 'Remove from Favorites' : 'Add to Favorites'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('folder', selectedWorkout)}
            >
              <Ionicons name="folder" size={20} color={colors.primary} />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Add to Folder</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('delete', selectedWorkout)}
            >
              <Ionicons
                name={selectedFolder ? "remove-circle-outline" : "trash-outline"}
                size={20}
                color="#EF4444"
              />
              <Text style={[styles.menuItemText, { color: '#EF4444' }]}>
                {selectedFolder ? 'Remove from Folder' : 'Delete Workout'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Folder Selection Modal */}
      <Modal
        visible={showFolderSelectionModal}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Select Folder</Text>
              <TouchableOpacity onPress={() => setShowFolderSelectionModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            {folders.length > 0 ? (
              folders.map(folder => (
                <TouchableOpacity
                  key={folder.id}
                  style={styles.folderMenuItem}
                  onPress={() => addToFolder(folder.id)}
                >
                  <View style={[styles.folderMenuIcon, { backgroundColor: folder.color + '20' }]}>
                    <Ionicons name="folder" size={20} color={folder.color} />
                  </View>
                  <Text style={[styles.folderMenuText, { color: colors.text }]}>{folder.name}</Text>
                </TouchableOpacity>
              ))
            ) : (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No folders available. Create a folder first.
              </Text>
            )}

            <TouchableOpacity
              style={[styles.folderMenuItem, { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 10, paddingTop: 15 }]}
              onPress={() => {
                setShowFolderSelectionModal(false);
                setShowFolderModal(true);
              }}
            >
              <View style={[styles.folderMenuIcon, { backgroundColor: colors.primary + '20' }]}>
                <Ionicons name="add" size={20} color={colors.primary} />
              </View>
              <Text style={[styles.folderMenuText, { color: colors.primary }]}>Create New Folder</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Create Folder Modal */}
      <Modal
        visible={showFolderModal}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Create Folder</Text>
              <TouchableOpacity onPress={() => setShowFolderModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.background, color: colors.text }]}
              placeholder="Folder name"
              placeholderTextColor={colors.textSecondary}
              value={newFolderName}
              onChangeText={setNewFolderName}
            />

            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.background, color: colors.text }]}
              placeholder="Description (optional)"
              placeholderTextColor={colors.textSecondary}
              value={newFolderDescription}
              onChangeText={setNewFolderDescription}
              multiline
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.background }]}
                onPress={() => setShowFolderModal(false)}
              >
                <Text style={[styles.modalButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.primary }]}
                onPress={createFolder}
              >
                <Text style={[styles.modalButtonText, { color: '#fff' }]}>Create</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Date Picker Modal */}
      <Modal
        visible={showDatePickerModal}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Select Date</Text>
              <TouchableOpacity onPress={() => setShowDatePickerModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.datePickerContainer}>
              <Text style={[styles.datePickerLabel, { color: colors.text }]}>
                Choose when to schedule this workout:
              </Text>
              <Text style={[styles.selectedDateText, { color: colors.primary }]}>
                {selectedDate.toLocaleDateString('en-US', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric'
                })}
              </Text>

              <View style={styles.dateButtons}>
                <TouchableOpacity
                  style={[styles.dateButton, { backgroundColor: colors.background }]}
                  onPress={() => {
                    const newDate = new Date(selectedDate);
                    newDate.setDate(newDate.getDate() - 1);
                    setSelectedDate(newDate);
                  }}
                >
                  <Ionicons name="chevron-back" size={20} color={colors.text} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.dateButton, { backgroundColor: colors.background }]}
                  onPress={() => {
                    const newDate = new Date(selectedDate);
                    newDate.setDate(newDate.getDate() + 1);
                    setSelectedDate(newDate);
                  }}
                >
                  <Ionicons name="chevron-forward" size={20} color={colors.text} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.background }]}
                onPress={() => setShowDatePickerModal(false)}
              >
                <Text style={[styles.modalButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.primary }]}
                onPress={() => addWorkoutToCalendar(selectedWorkout, selectedDate)}
              >
                <Text style={[styles.modalButtonText, { color: '#fff' }]}>Add to Calendar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Calendar Menu Modal */}
      <Modal
        visible={showCalendarMenu}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowCalendarMenu(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowCalendarMenu(false)}
        >
          <View
            style={[styles.menuModalContent, { backgroundColor: colors.card }]}
            onStartShouldSetResponder={() => true}
          >
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => toggleCalendarDays(7)}
            >
              <Ionicons name="calendar" size={20} color={calendarDays === 7 ? colors.primary : colors.text} />
              <Text style={[styles.menuItemText, { color: calendarDays === 7 ? colors.primary : colors.text }]}>
                7 Days
              </Text>
              {calendarDays === 7 && (
                <Ionicons name="checkmark" size={20} color={colors.primary} style={{ marginLeft: 'auto' }} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => toggleCalendarDays(14)}
            >
              <Ionicons name="calendar-outline" size={20} color={calendarDays === 14 ? colors.primary : colors.text} />
              <Text style={[styles.menuItemText, { color: calendarDays === 14 ? colors.primary : colors.text }]}>
                14 Days
              </Text>
              {calendarDays === 14 && (
                <Ionicons name="checkmark" size={20} color={colors.primary} style={{ marginLeft: 'auto' }} />
              )}
            </TouchableOpacity>

            <View style={[styles.menuDivider, { backgroundColor: colors.border }]} />

            <TouchableOpacity
              style={styles.menuItem}
              onPress={handleAddExercise}
            >
              <Ionicons name="add-circle" size={20} color={colors.primary} />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Add Exercise</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Today's Workout Menu Modal */}
      <Modal
        visible={showTodaysWorkoutMenu}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Workout Options</Text>
              <TouchableOpacity onPress={() => setShowTodaysWorkoutMenu(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={rescheduleTodaysWorkout}
            >
              <Ionicons name="calendar" size={20} color="#D4AF37" />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Reschedule</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                Alert.alert(
                  'Cancel Workout',
                  'Are you sure you want to cancel today\'s workout?',
                  [
                    { text: 'No', style: 'cancel' },
                    { text: 'Yes', style: 'destructive', onPress: cancelTodaysWorkout }
                  ]
                );
              }}
            >
              <Ionicons name="close-circle" size={20} color="#EF4444" />
              <Text style={[styles.menuItemText, { color: '#EF4444' }]}>Cancel Workout</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 20,
  },
  quickActionsSection: {
    marginBottom: 20,
  },
  quickActionsTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: '#D4AF37',
    marginBottom: 16,
  },
  quickActionsContainer: {
    gap: 12,
  },
  primaryActionButton: {
    borderRadius: 12,
    paddingVertical: 18,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
    marginBottom: 12,
  },
  primaryActionButtonText: {
    color: '#1A1A1A',
    fontWeight: '700',
    fontSize: 16,
    letterSpacing: 0.5,
    textShadowColor: 'rgba(255, 255, 255, 0.3)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  secondaryActionButton: {
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: '#D4AF37',
    backgroundColor: 'transparent',
  },
  secondaryActionButtonText: {
    color: '#D4AF37',
    fontWeight: '700',
    fontSize: 14,
    letterSpacing: 0.5,
  },
  activeProgramCard: {
    borderRadius: 16,
    padding: 16,
    marginTop: 12,
    marginBottom: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  activeProgramDayText: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  activeProgramName: {
    fontSize: 14,
    fontWeight: '500',
  },
  progressBar: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: '#333333',
    marginBottom: 4,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#AAAAAA',
  },
  activeProgramHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  activeProgramInfo: {
    flex: 1,
  },
  activeProgramLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  activeProgramDay: {
    fontSize: 20,
    fontWeight: '700',
  },
  activeProgramIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  programDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  programDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  actionButtonsContainer: {
    gap: 12,
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: '#D4AF37',
    marginBottom: 0,
  },
  libraryOptionsButton: {
    padding: 8,
    marginRight: -8,
  },
  activeProgramContent: {
    marginTop: 12,
  },
  activeProgramDayText: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  activeProgramName: {
    fontSize: 14,
  },
  cooldownContainer: {
    marginBottom: 12,
    alignItems: 'center',
  },
  cooldownLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  cooldownTimer: {
    fontSize: 16,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  cooldownSubtext: {
    fontSize: 12,
    fontWeight: '400',
    fontStyle: 'italic',
    textAlign: 'center',
  },
  disabledButton: {
    opacity: 0.6,
  },
  cooldownOptionsContainer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  cooldownOptionButton: {
    flex: 1,
  },
  cooldownOptionGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    gap: 8,
  },
  cooldownOptionText: {
    color: '#1A1A1A',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  beginWorkoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginTop: 16,
    gap: 8,
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  beginWorkoutButtonText: {
    color: '#1A1A1A',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  gradientButton: {
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  gradientButtonText: {
    color: '#1A1A1A',
    fontWeight: '700',
    fontSize: 16,
    textShadowColor: 'rgba(255, 255, 255, 0.3)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
    marginLeft: 8,
  },
  mainActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 2,
    gap: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  mainActionButtonText: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  libraryTabs: {
    flexDirection: 'row',
    gap: 24,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 4,
    paddingBottom: 0,
    marginTop: 0,
  },
  libraryTab: {
    paddingVertical: 4,
    position: 'relative',
  },
  libraryTabText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: '#666666',
  },
  libraryTabTextActive: {
    color: '#D4AF37',
  },
  libraryTabIndicator: {
    position: 'absolute',
    bottom: -1,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: '#D4AF37',
  },
  folderSelectorContainer: {
    marginTop: 0,
    marginBottom: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  folderSelectorScroll: {
    paddingHorizontal: 4,
    gap: 8,
  },
  folderSelectorItem: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'transparent',
    marginRight: 8,
  },
  folderSelectorItemActive: {
    borderWidth: 1,
  },
  folderSelectorNew: {
    borderColor: '#D4AF37',
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
  },
  folderSelectorText: {
    fontSize: 14,
    fontWeight: '600',
  },
  libraryContent: {
    gap: 12,
  },
  historyCard: {
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  historyCardTouchable: {
    padding: 16,
  },
  historyCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  historyDate: {
    fontSize: 12,
    fontWeight: '600',
  },
  historyWorkoutName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  historyCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyVolume: {
    fontSize: 14,
    fontWeight: '500',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  programNetflixCard: {
    height: 160,
    borderRadius: 16,
    marginBottom: 16,
    marginTop: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  programCardGradient: {
    flex: 1,
    padding: 16,
    justifyContent: 'center',
  },
  programNetflixContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flex: 1,
  },
  programNetflixLeft: {
    flex: 1,
  },
  programNetflixTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#D4AF37',
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  programNetflixSubtitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  programCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  programCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  programCardTitle: {
    fontSize: 18,
    fontWeight: '700',
    flex: 1,
  },
  programLevelBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  programLevelText: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  programCardDescription: {
    fontSize: 14,
    marginBottom: 12,
    lineHeight: 20,
  },
  programCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  programTags: {
    flexDirection: 'row',
    gap: 6,
    flex: 1,
  },
  programTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  programTagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  emptyLibraryState: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyLibraryText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#AAAAAA',
    marginTop: 12,
  },
  progressBarContainer: {
    marginTop: 12,
  },
  progressBar: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 4,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressText: {
    fontSize: 12,
  },
  section: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 16,
    overflow: 'hidden',
  },
  sectionContent: {
    padding: 16,
    paddingTop: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 0,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
  },


  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    borderRadius: 16,
    marginBottom: 12,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  cardIconContainer: {
    width: 52,
    height: 52,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  cardContent: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  recommendationCard: {
    flexDirection: 'row',
    padding: 16,
    borderRadius: 12,
    alignItems: 'flex-start',
  },
  recommendationContent: {
    flex: 1,
    marginLeft: 12,
  },
  recommendationTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  recommendationText: {
    fontSize: 14,
    lineHeight: 20,
  },

  addButton: {
    padding: 8,
  },
  workoutsContainer: {
    padding: 20,
    borderRadius: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  workoutCard: {
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  workoutCardTouchable: {
    padding: 16,
  },
  workoutHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  workoutName: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },
  workoutDescription: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 12,
    lineHeight: 20,
  },
  workoutStats: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 8,
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statText: {
    fontSize: 14,
    fontWeight: '500',
  },
  workoutDate: {
    fontSize: 14,
    fontWeight: '600',
    color: '#AAAAAA',
  },
  workoutType: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 215, 0, 0.1)',
  },
  workoutTypeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#D4AF37',
  },
  addWorkoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    marginTop: 12,
  },
  addWorkoutText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  menuButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  menuModalContent: {
    position: 'absolute',
    top: 60,
    right: 20,
    borderRadius: 12,
    paddingVertical: 8,
    minWidth: 180,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
  },
  menuDivider: {
    height: 1,
    marginVertical: 8,
    marginHorizontal: 16,
  },
  calendarScroll: {
    marginTop: 12,
  },
  calendarDay: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    paddingHorizontal: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    transform: [{ scale: 1 }],
  },
  calendarDayText: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
    textAlign: 'center',
  },
  calendarWorkout: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  calendarWorkoutText: {
    fontSize: 12,
    fontWeight: '600',
  },
  calendarEmptyText: {
    fontSize: 9,
    textAlign: 'center',
  },
  createWorkoutCard: {
    borderRadius: 16,
    marginTop: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  createWorkoutCardTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  createWorkoutText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#D4AF37', // Gold stays the same
    marginLeft: 8,
  },
  favoriteButton: {
    padding: 4,
  },
  historyButtonContainer: {
    marginTop: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  historyButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    justifyContent: 'space-between',
  },
  historyButtonTextContainer: {
    flex: 1,
  },
  historyButtonTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
  },
  historyButtonSubtitle: {
    fontSize: 13,
  },
  historyButtonIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalContent: {
    width: '80%',
    borderRadius: 15,
    padding: 20,
    alignItems: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginBottom: 15,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 12,
  },
  menuItemText: {
    marginLeft: 12,
    fontSize: 15,
    fontWeight: '500',
    flex: 1,
  },
  folderMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 20,
    borderRadius: 10,
    marginBottom: 10,
    width: '100%',
  },
  folderMenuIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  folderMenuText: {
    marginLeft: 15,
    fontSize: 16,
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptySubtext: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
  },
  modalInput: {
    width: '100%',
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
    textAlignVertical: 'top',
    minHeight: 50,
    fontSize: 16,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    marginTop: 15,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignItems: 'center',
    marginHorizontal: 5,
  },
  modalButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  datePickerContainer: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 20,
  },
  datePickerLabel: {
    fontSize: 16,
    marginBottom: 15,
    textAlign: 'center',
  },
  selectedDateText: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 20,
    textAlign: 'center',
  },
  dateButtons: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 20,
  },
  dateButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  todaysWorkoutCard: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  todaysWorkoutHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  todaysWorkoutInfo: {
    flex: 1,
  },
  todaysWorkoutActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  todaysWorkoutMenuButton: {
    padding: 4,
    borderRadius: 4,
  },
  todaysWorkoutName: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  todaysWorkoutType: {
    fontSize: 16,
    marginBottom: 2,
  },
  todaysWorkoutExercises: {
    fontSize: 14,
  },
  todaysWorkoutIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 12,
  },
  startNowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  startNowButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  statsContainer: {
    borderRadius: 16,
    padding: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statCard: {
    width: '48%',
    alignItems: 'center',
    marginBottom: 16,
  },
  statCardRow: {
    width: '30%',
    alignItems: 'center',
    marginBottom: 16,
  },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  // ---- Agentic "Today" home ----
  heroCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    marginBottom: 16,
  },
  heroKicker: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: '#D4AF37',
    marginBottom: 8,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  heroTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#D4AF37',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  heroTypeChipText: {
    color: '#D4AF37',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  heroMeta: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  heroPreview: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  heroSub: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 14,
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  heroCtaText: {
    color: '#1A1A1A',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  heroDoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
  },
  heroDoneText: {
    color: '#D4AF37',
    fontSize: 14,
    fontWeight: '700',
  },
  weekStrip: {
    marginBottom: 16,
  },
  weekLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: '#D4AF37',
    marginBottom: 10,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  weekDay: {
    flex: 1,
    alignItems: 'center',
  },
  weekDayLetter: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  weekDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekDotText: {
    fontSize: 12,
    fontWeight: '600',
  },
  libraryToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  libraryToggleTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  libraryToggleSub: {
    fontSize: 12,
    marginTop: 2,
  },
  coachDock: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  coachDockIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(212, 175, 55, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachDockTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  coachDockSub: {
    fontSize: 11,
    marginTop: 1,
  },
});

export default TrainingScreen;