import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Linking,
  Vibration,
  Keyboard,
  TouchableWithoutFeedback
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';
import { BodyPartTrackingService } from '../services/BodyPartTrackingService';
import { FoundationProgramService } from '../services/FoundationProgramService';
import { FOUNDATION_PROGRAM } from '../data/foundationProgram';
import { TrainingService } from '../services/TrainingService';
import { UsageService } from '../services/UsageService';
import dataRefreshManager from '../utils/DataRefreshManager';
import { useUser } from '../context/UserContext';

export default function EmptyWorkoutScreen({ navigation, route }) {
  const { isDarkMode, colors } = useTheme();
  const { refreshBadges } = useUser();

  // --- STATE MANAGEMENT ---

  // Data
  const [exercises, setExercises] = useState([]);
  const [workoutName, setWorkoutName] = useState('');
  const [previousSessionData, setPreviousSessionData] = useState({}); // { exerciseName: { weight, reps, unit } }
  const [exerciseList, setExerciseList] = useState([]);
  const [currentWorkoutType, setCurrentWorkoutType] = useState('strength'); // Track workout type for filtering

  // UI & Modals
  // UI & Modals
  const [showExerciseModal, setShowExerciseModal] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [showSupersetModal, setShowSupersetModal] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedExerciseForOptions, setSelectedExerciseForOptions] = useState(null);
  const [isFavorited, setIsFavorited] = useState(false);
  const [pendingSupersetGroup, setPendingSupersetGroup] = useState(null);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [manualDuration, setManualDuration] = useState('');

  // Timers
  const [workoutTimer, setWorkoutTimer] = useState(0);
  const workoutTimerRef = useRef(null);

  // Rest Timer
  const [restTimer, setRestTimer] = useState(0);
  const [restTimerActive, setRestTimerActive] = useState(false);
  const [restTimerDuration, setRestTimerDuration] = useState(90);
  const [restTimerExerciseIndex, setRestTimerExerciseIndex] = useState(null);
  const [restTimerSetIndex, setRestTimerSetIndex] = useState(null);
  const restTimerRef = useRef(null);

  // Active Set Timers (For Endurance/Mobility Cards)
  const [activeCardTimers, setActiveCardTimers] = useState({}); // { exerciseIndex: seconds }
  const cardTimerRefs = useRef({});

  // Per-Set Timers (For Timed Strength Cards)
  const [setTimerValues, setSetTimerValues] = useState({}); // { "exIndex-setIndex": seconds }
  const [activeSetTimers, setActiveSetTimers] = useState({}); // { "exIndex-setIndex": boolean }
  const setTimerRefs = useRef({});

  // Layout Refs
  const scrollViewRef = useRef(null);
  const exerciseLayouts = useRef({});

  // --- 1. INITIALIZATION & PARSING LOGIC (THE FIX) ---

  // Workout Timer
  useEffect(() => {
    workoutTimerRef.current = setInterval(() => {
      setWorkoutTimer(prev => prev + 1);
    }, 1000);
    return () => {
      clearInterval(workoutTimerRef.current);
      // Clean up all card timers
      Object.keys(cardTimerRefs.current).forEach(key => {
        if (cardTimerRefs.current[key]) {
          clearInterval(cardTimerRefs.current[key]);
        }
      });
    };
  }, []);

  // Rest Timer
  useEffect(() => {
    if (restTimerActive && restTimer > 0) {
      restTimerRef.current = setInterval(() => {
        setRestTimer(prev => {
          if (prev <= 1) {
            setRestTimerActive(false);
            Vibration.vibrate();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      clearInterval(restTimerRef.current);
    }
    return () => clearInterval(restTimerRef.current);
  }, [restTimerActive, restTimer]);

  const formatWorkoutTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const formatRestTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // --- HELPER: CARD TIMER ---
  const toggleCardTimer = (index) => {
    if (cardTimerRefs.current[index]) {
      // Stop Timer
      clearInterval(cardTimerRefs.current[index]);
      cardTimerRefs.current[index] = null;
      setActiveCardTimers(prev => ({ ...prev }));
    } else {
      // Start Timer
      cardTimerRefs.current[index] = setInterval(() => {
        setActiveCardTimers(prev => ({
          ...prev,
          [index]: (prev[index] || 0) + 1
        }));
      }, 1000);
      setActiveCardTimers(prev => ({ ...prev }));
    }
  };

  const toggleSetTimer = (exIndex, setIndex) => {
    const key = `${exIndex}-${setIndex}`;

    if (setTimerRefs.current[key]) {
      // STOP TIMER
      clearInterval(setTimerRefs.current[key]);
      setTimerRefs.current[key] = null;

      // Update state to reflect stopped
      setActiveSetTimers(prev => ({ ...prev, [key]: false }));

      // Save value to input
      const finalTime = setTimerValues[key] || 0;
      if (finalTime > 0) {
        updateSet(exIndex, setIndex, 'reps', String(finalTime)); // Save to "Time" column (mapped to reps)
      }
    } else {
      // START TIMER
      // Initialize value if needed
      if (!setTimerValues[key]) {
        setSetTimerValues(prev => ({ ...prev, [key]: 0 }));
      }

      setTimerRefs.current[key] = setInterval(() => {
        setSetTimerValues(prev => ({
          ...prev,
          [key]: (prev[key] || 0) + 1
        }));
      }, 1000);

      setActiveSetTimers(prev => ({ ...prev, [key]: true }));
    }
  };

  // --- DATA PARSING LOGIC ---
  const parseDurationString = (durationStr) => {
    if (!durationStr) return { type: 'strength', target: null };

    const str = String(durationStr).toLowerCase();

    // Case 1: "30s on, 30s off" (Interval/Circuit)
    if (str.includes('on') && str.includes('off')) {
      return { type: 'interval', target: durationStr };
    }

    // Case 2: "30-60 sec" or "45 minutes" (Time Based)
    if (str.includes('sec') || str.includes('min') || str.includes('second')) {
      return { type: 'time', target: durationStr };
    }

    // Case 3: "10-15 reps" (Rep Based Mobility)
    if (str.includes('reps')) {
      return { type: 'reps_only', target: durationStr };
    }

    return { type: 'strength', target: null };
  };

  const parseSecondsFromDuration = (durationStr) => {
    if (!durationStr) return 0;
    const str = String(durationStr).toLowerCase();
    const match = str.match(/(\d+)/);
    const val = match ? parseInt(match[1], 10) : 0;

    // If it contains "min", multiply by 60, otherwise assume seconds
    if (str.includes('min')) {
      return val * 60;
    }
    return val;
  };

  // Load exercises based on workout type
  const loadExercisesByType = async (workoutType = 'strength') => {
    try {
      if (workoutType === 'conditioning') {
        // Load from conditioningdb
        const { data, error } = await supabase
          .from('conditioningdb')
          .select('"Conditioning Name", "Video URL", Type, Intensity, Duration, Equipment, Benefits, "Execution Style"')
          .order('"Conditioning Name"')
          .limit(1000);

        if (error) throw error;

        if (data) {
          const mapped = data.map(row => ({
            exercise_name: row['Conditioning Name'],
            short_url: row['Video URL'] || null,
            muscle_groups: [],
            category: 'Conditioning',
            type: row.Type,
            intensity: row.Intensity,
            duration: row.Duration,
            execution_style: row['Execution Style']
          }));
          setExerciseList(mapped);
        }
      } else if (workoutType === 'mobility') {
        // Load from mobilitydb
        const { data, error } = await supabase
          .from('mobilitydb')
          .select('exercise_name, url, focus_area, type, equipment, duration')
          .order('exercise_name')
          .limit(1000);

        if (error) throw error;

        if (data) {
          const mapped = data.map(row => ({
            exercise_name: row.exercise_name,
            short_url: row.url || null,
            muscle_groups: row.focus_area ? [row.focus_area.toLowerCase()] : [],
            category: 'Mobility',
            focus_area: row.focus_area,
            type: row.type,
            duration: row.duration
          }));
          setExerciseList(mapped);
        }
      } else {
        // Default: Load from exercisedb (strength)
        const { data, error } = await supabase
          .from('exercisedb')
          .select('"Exercise Name", URL, "Muscle Group", Equipment, Level, timed, "Est. Time Per Set (sec)"')
          .order('"Exercise Name"')
          .limit(1000);

        if (error) throw error;

        if (data) {
          const mapped = data.map(row => ({
            exercise_name: row['Exercise Name'],
            short_url: row.URL,
            muscle_groups: row['Muscle Group'] ? row['Muscle Group'].split(',').map(m => m.trim().toLowerCase()) : [],
            category: 'Strength',
            timed: row.timed, // Capture the timed boolean
            est_time_per_set: row['Est. Time Per Set (sec)'] // Capture estimated time
          }));
          setExerciseList(mapped);
        }
      }
    } catch (error) {
      console.error('Error loading exercises:', error);
      setExerciseList([]);
    }
  };

  // Master Data Loader: Exercises + Incoming Workout Params
  useEffect(() => {
    const initData = async () => {
      // Determine workout type from route params
      const workoutTypeParam = route?.params?.workoutType || route?.params?.generatedWorkout?.workout_type || 'strength';
      setCurrentWorkoutType(workoutTypeParam);

      // Load exercises based on workout type
      await loadExercisesByType(workoutTypeParam);

      // B. Handle TRIGGER SESSION (Route Param)
      const triggerSession = route?.params?.triggerSession;
      const triggerExerciseData = route?.params?.triggerExerciseData;
      if (triggerSession && triggerExerciseData) {
        setWorkoutName('Trigger Session');

        // Use hardcoded video URLs from triggerExerciseData
        const videoMap = {};
        triggerExerciseData.forEach(ex => {
          videoMap[ex.name] = ex.video_url;
        });

        const foundationWorkout = route?.params?.foundationWorkout;
        const mappedExercises = foundationWorkout.exercises.map((ex, i) => {
          const setsCount = parseInt(ex.sets.toString().split('-')[0]) || 2;
          const sets = Array.from({ length: setsCount }, () => ({
            reps: ex.reps || '',
            weight: '',
            unit: 'kg',
            completed: false,
            isSuggested: true
          }));

          return {
            id: `trigger-${i}`,
            exercise_name: ex.name,
            muscle_groups: [],
            equipment_needed: 'None',
            short_url: videoMap[ex.name] || null,
            sets: sets,
            card_type: 'strength',
            superset_group: null,
          };
        });

        setExercises(mappedExercises);
        setCurrentWorkoutType('strength');
        return;
      }

      // C. Handle FOUNDATION PROGRAM (Route Param)
      const foundationWorkout = route?.params?.foundationWorkout;
      if (foundationWorkout && foundationWorkout.exercises) {
        setWorkoutName(foundationWorkout.session_name || 'Foundation Workout');

        // Fetch videos for these specific exercises (Case-Insensitive)
        const exerciseNames = foundationWorkout.exercises.map(ex => ex.name);
        // We fetch records matching ANY of the names (case-insensitive search in Supabase is harder with list, so we fetch candidates)
        // Given typically small workout size, fetching by exact names is a good first pass, then manual filter
        const { data: exerciseData } = await supabase
          .from('exercisedb')
          .select('"Exercise Name", URL');

        const videoMap = {};
        if (exerciseData) {
          exerciseNames.forEach(exactName => {
            const match = exerciseData.find(row => row['Exercise Name']?.toLowerCase() === exactName.toLowerCase());
            if (match) videoMap[exactName] = match.URL;
          });
        }

        // Group exercises by superset number to create unique group IDs
        const supersetGroups = {};
        foundationWorkout.exercises.forEach((ex, i) => {
          if (ex.superset) {
            const groupKey = `superset_${ex.superset}`;
            if (!supersetGroups[groupKey]) {
              supersetGroups[groupKey] = `foundation_superset_${Date.now()}_${ex.superset}`;
            }
          }
        });

        const mappedExercises = foundationWorkout.exercises.map((ex, i) => {
          const setsCount = parseInt(ex.sets.toString().split('-')[0]) || 1;
          // Create sets
          const sets = Array.from({ length: setsCount }, () => ({
            reps: ex.reps || '',
            weight: '',
            unit: 'kg',
            completed: false,
            isSuggested: true // Important for ghost input
          }));

          // Get superset group ID if exercise is part of a superset
          const supersetGroupId = ex.superset ? supersetGroups[`superset_${ex.superset}`] : null;

          return {
            id: `found-${i}`,
            exercise_name: ex.name,
            category: 'Strength',
            card_type: 'strength', // Foundation exercises are always strength
            muscle_groups: [],
            short_url: videoMap[ex.name] || null,
            sets: sets,
            superset_group: supersetGroupId
          };
        });
        setExercises(mappedExercises);
        return; // Exit if foundation loaded
      }

      // C. Handle AI GENERATED WORKOUT (Route Param)
      const generatedWorkoutData = route?.params?.generatedWorkout;
      if (generatedWorkoutData && generatedWorkoutData.exercises) {
        setWorkoutName(generatedWorkoutData.workout_name || 'Generated Workout');
        const workoutType = route?.params?.workoutType || generatedWorkoutData.workout_type || 'strength';
        setCurrentWorkoutType(workoutType);

        // Fetch video URLs for exercises that don't have them
        const exercisesNeedingVideos = generatedWorkoutData.exercises.filter(ex => !ex.short_url);
        if (exercisesNeedingVideos.length > 0) {
          const exerciseNames = exercisesNeedingVideos
            .map(ex => ex.exercise_name || ex.name)
            .filter(name => name);

          if (exerciseNames.length > 0) {
            // Try to fetch from exercisedb first (strength exercises)
            let { data: videoData } = await supabase
              .from('exercisedb')
              .select('"Exercise Name", URL');

            // If not found, try conditioningdb
            if (!videoData || videoData.length === 0) {
              const { data: condData } = await supabase
                .from('conditioningdb')
                .select('"Conditioning Name", "Video URL"');
              if (condData) {
                videoData = condData.map(row => ({
                  'Exercise Name': row['Conditioning Name'],
                  URL: row['Video URL']
                }));
              }
            }

            // If still not found, try mobilitydb
            if (!videoData || videoData.length === 0) {
              const { data: mobData } = await supabase
                .from('mobilitydb')
                .select('exercise_name, url');
              if (mobData) {
                videoData = mobData.map(row => ({
                  'Exercise Name': row.exercise_name,
                  URL: row.url
                }));
              }
            }

            const videoMap = {};
            if (videoData) {
              exerciseNames.forEach(name => {
                const match = videoData.find(row => row['Exercise Name']?.toLowerCase() === name.toLowerCase());
                if (match) videoMap[name] = match.URL;
              });
            }

            // Enrichment: Add video URLs to exercises if they were somehow missing 
            // (Service now handles this, but we keep enrichment for safety)
            generatedWorkoutData.exercises.forEach(ex => {
              if (!ex.short_url) {
                const foundUrl = videoMap[ex.exercise_name || ex.name];
                if (foundUrl) {
                  ex.short_url = foundUrl;
                }
              }
            });
          }
        }

        const mappedExercises = generatedWorkoutData.exercises.map((ex, i) => {
          // DETERMINE CARD TYPE
          let cardType = 'strength';
          let sets = [];
          let initialSeconds = 0;

          // Check Execution Style (Conditioning)
          if (ex.execution_style === 'Circuit Item') cardType = 'circuit';
          else if (ex.execution_style === 'Single Item') cardType = 'endurance';

          // Check Duration Column (Mobility/Conditioning)
          const durationInfo = parseDurationString(ex.duration || ex.reps); // AI often puts duration in reps field
          if (workoutType === 'mobility' || workoutType === 'conditioning') {
            if (durationInfo.type === 'time') cardType = 'time';
            else if (durationInfo.type === 'reps_only') cardType = 'reps_only';
            else if (durationInfo.type === 'interval') cardType = 'circuit';
            else if (workoutType === 'mobility') cardType = 'time'; // Default to Time for Mobility if ambiguous
          }
          // For strength workouts, keep cardType as 'strength' even if timed, so we use the strength renderer with timed props


          // Build Sets based on Card Type
          if (cardType === 'circuit') {
            // Circuit: Usually 3 rounds
            sets = Array.from({ length: 3 }, () => ({
              reps: ex.duration || 'Interval',
              weight: '',
              unit: 'sec',
              completed: false,
              isSuggested: true
            }));
          } else if (cardType === 'time' || cardType === 'endurance') {
            // Time: 1 big set usually (Mobility/Endurance only)
            initialSeconds = parseSecondsFromDuration(ex.duration || ex.reps);

            sets = [{
              reps: ex.duration || 'Duration',
              weight: '',
              unit: 'min',
              completed: false,
              isSuggested: true
            }];
          } else {
            // Strength/Reps Only (Includes Timed Strength)
            const setsCount = ex.sets ? (parseInt(ex.sets.toString().split('-')[0]) || 3) : 3;
            sets = Array.from({ length: setsCount }, () => ({
              reps: ex.reps || (ex.timed ? '' : '7-13'),
              weight: '',
              unit: ex.timed ? 'sec' : 'kg',
              completed: false,
              isSuggested: true
            }));
          }

          return {
            id: ex.id || `gen-${i}`,
            exercise_name: ex.exercise_name || ex.name || 'Unknown Exercise',
            category: ex.category || workoutType || 'Strength',
            card_type: cardType, // IMPORTANT: We store the type here
            target_info: ex.duration || ex.reps, // Store the raw string for display
            muscle_groups: ex.focus_area ? ex.focus_area.split(',') : [],
            short_url: ex.short_url || null, // Preserve video URL from generated workout
            sets: sets,
            superset_group: null,
            timed: ex.timed, // Preserve timed property
            est_time_per_set: ex.est_time_per_set, // Preserve est time
            initial_seconds: initialSeconds, // Store parsed initial seconds
            intensity: ex.intensity // Preserve intensity
          };
        });
        setExercises(mappedExercises);
      }
    };

    initData();
  }, [route?.params]);

  // Load "Ghost Stats" (Previous Session Data)
  useEffect(() => {
    const loadHistory = async () => {
      if (exercises.length === 0) return;

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const currentNames = exercises.map(e => e.exercise_name);

      // Fetch recent workouts
      const { data: recentWorkouts } = await supabase
        .from('user_created_workouts')
        .select('exercises')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20);

      const history = {};

      if (recentWorkouts) {
        recentWorkouts.forEach(workout => {
          if (!workout.exercises) return;
          workout.exercises.forEach(ex => {
            if (currentNames.includes(ex.exercise_name) && !history[ex.exercise_name]) {
              // Find best set
              const bestSet = ex.sets.filter(s => s.completed).pop() || ex.sets[ex.sets.length - 1];
              if (bestSet) {
                history[ex.exercise_name] = {
                  weight: bestSet.weight,
                  reps: bestSet.reps,
                  unit: bestSet.unit || 'kg'
                };
              }
            }
          });
        });
      }
      setPreviousSessionData(history);
    };

    loadHistory();
  }, [exercises.length]);

  // --- ACTIONS & LOGIC ---

  const addExercise = async () => {
    // Reload exercises based on current workout type when opening modal
    await loadExercisesByType(currentWorkoutType);
    setShowExerciseModal(true);
  };

  const selectExercise = (exercise) => {
    // Determine card type based on exercise category and workout type
    let cardType = 'strength';
    let sets = [];
    let initialSeconds = 0;

    if (exercise.category === 'Conditioning') {
      // Conditioning exercises can be circuit or endurance based on execution style
      if (exercise.execution_style === 'Circuit Item') {
        cardType = 'circuit';
        sets = Array.from({ length: 3 }, () => ({
          reps: exercise.duration || 'Interval',
          weight: '',
          unit: 'sec',
          completed: false,
          isSuggested: true
        }));
      } else {
        cardType = 'endurance';
        initialSeconds = parseSecondsFromDuration(exercise.duration);

        sets = [{
          reps: exercise.duration || 'Duration',
          weight: '',
          unit: 'min',
          completed: false,
          isSuggested: true
        }];
      }
    } else if (exercise.category === 'Mobility') {
      // Mobility exercises are typically time-based (seconds)
      cardType = 'time';
      const rawVal = exercise.duration || '';
      const seconds = parseInt(rawVal.match(/(\d+)/)?.[1] || '30', 10);
      initialSeconds = seconds;

      sets = [{
        reps: exercise.duration || '30s',
        weight: '',
        unit: 'sec',
        completed: false,
        isSuggested: true
      }];
    } else {
      // Strength exercises
      cardType = 'strength'; // Always use strength card layout

      if (exercise.timed) {
        sets = [{
          reps: exercise.duration || 'Duration',
          weight: '',
          unit: 'sec', // Default unit for timed strength
          completed: false,
          isSuggested: true
        }];
      } else {
        sets = [{ reps: '', weight: '', unit: 'kg', completed: false }];
      }
    }

    const newExercise = {
      ...exercise,
      id: Date.now().toString(),
      card_type: cardType,
      target_info: exercise.duration || exercise.reps || '',
      sets: sets,
      superset_group: pendingSupersetGroup || null,
      timed: exercise.timed, // Ensure timed prop is passed
      est_time_per_set: exercise.est_time_per_set, // Ensure est time is passed
      initial_seconds: initialSeconds, // Store parsed initial seconds
      intensity: exercise.intensity // Ensure intensity is passed
    };

    setExercises([...exercises, newExercise]);
    setPendingSupersetGroup(null);
    setShowExerciseModal(false);
  };

  // Smart Inline Update + Autofill
  const updateSet = (exerciseIndex, setIndex, field, value) => {
    const newExercises = [...exercises];
    const currentSet = newExercises[exerciseIndex].sets[setIndex];

    currentSet[field] = value;
    currentSet.isSuggested = false;

    // Smart Autofill: Propagate to next sets if they are empty/suggested
    if (setIndex === 0 || (setIndex > 0 && !newExercises[exerciseIndex].sets[setIndex - 1].isSuggested)) {
      for (let i = setIndex + 1; i < newExercises[exerciseIndex].sets.length; i++) {
        const nextSet = newExercises[exerciseIndex].sets[i];
        if (!nextSet.completed && (nextSet.isSuggested || (!nextSet.weight && !nextSet.reps))) {
          nextSet[field] = value;
          nextSet.isSuggested = true;
        }
      }
    }
    setExercises(newExercises);
  };

  const toggleSetComplete = (exerciseIndex, setIndex) => {
    const newExercises = [...exercises];
    const exercise = newExercises[exerciseIndex];
    const set = exercise.sets[setIndex];

    set.completed = !set.completed;

    // Logic: If completed, stop timer if running for this card
    if (set.completed && activeCardTimers[exerciseIndex]) {
      toggleCardTimer(exerciseIndex); // Stop the timer
    }

    if (set.completed) {
      // Superset Logic
      if (exercise.superset_group) {
        const nextInSuperset = newExercises.findIndex((ex, idx) =>
          idx > exerciseIndex && ex.superset_group === exercise.superset_group
        );

        if (nextInSuperset !== -1 && exerciseLayouts.current[nextInSuperset]) {
          scrollViewRef.current?.scrollTo({ y: exerciseLayouts.current[nextInSuperset].y, animated: true });
        } else {
          // Last in superset -> Rest Timer (only for strength cards)
          if (exercise.card_type === 'strength' || !exercise.card_type) {
            startRestTimerForSet(exerciseIndex, setIndex);
          }
        }
      } else {
        // Standard Logic -> Rest Timer (only for strength cards)
        if ((exercise.card_type === 'strength' || !exercise.card_type) && setIndex < exercise.sets.length - 1) {
          startRestTimerForSet(exerciseIndex, setIndex);
        }
      }
    }
    setExercises(newExercises);
  };

  const startRestTimerForSet = (exIndex, setIndex) => {
    setRestTimerExerciseIndex(exIndex);
    setRestTimerSetIndex(setIndex);
    setRestTimer(restTimerDuration);
    setRestTimerActive(true);
  };

  const addSet = (exerciseIndex) => {
    const newExercises = [...exercises];
    const exercise = newExercises[exerciseIndex];
    // Only allow adding sets for strength cards
    if (exercise.card_type && exercise.card_type !== 'strength') return;

    const previousSet = exercise.sets[exercise.sets.length - 1];

    exercise.sets.push({
      reps: previousSet ? previousSet.reps : '',
      weight: previousSet ? previousSet.weight : '',
      unit: previousSet ? previousSet.unit : 'kg',
      completed: false,
      isSuggested: true
    });
    setExercises(newExercises);
  };

  const toggleUnit = (exerciseIndex) => {
    const newExercises = [...exercises];
    const exercise = newExercises[exerciseIndex];
    const currentUnit = exercise.sets[0]?.unit || 'kg';
    let newUnit = 'kg';

    if (exercise.timed) {
      // Cycle: kg -> lbs -> sec -> kg
      if (currentUnit === 'kg') newUnit = 'lbs';
      else if (currentUnit === 'lbs') newUnit = 'sec';
      else newUnit = 'kg';
    } else {
      // Toggle: kg -> lbs
      newUnit = currentUnit === 'kg' ? 'lbs' : 'kg';
    }

    exercise.sets.forEach(set => set.unit = newUnit);
    setExercises(newExercises);
  };

  // Options / Superset Actions
  const handleSupersetAction = (action, targetExerciseIndex = null, targetSupersetGroup = null) => {
    if (!selectedExerciseForOptions) return;
    const exerciseIndex = selectedExerciseForOptions.index;
    const newExercises = [...exercises];
    const exercise = newExercises[exerciseIndex];

    if (action === 'pair_with_existing') {
      // Pair with an existing exercise
      if (targetExerciseIndex !== null) {
        // Use the target exercise's superset group if it has one, otherwise create new
        const targetGroup = newExercises[targetExerciseIndex].superset_group || `superset_${Date.now()}`;
        exercise.superset_group = targetGroup;
        newExercises[targetExerciseIndex].superset_group = targetGroup;
      }
    } else if (action === 'add_to_existing_superset') {
      // Add to an existing superset group
      if (targetSupersetGroup) {
        exercise.superset_group = targetSupersetGroup;
      }
    } else if (action === 'add_new_exercise') {
      // Create new superset and add new exercise
      const newGroup = exercise.superset_group || `superset_${Date.now()}`;
      exercise.superset_group = newGroup;
      setPendingSupersetGroup(newGroup);
      setShowSupersetModal(false);
      setShowOptionsModal(false);
      setShowExerciseModal(true);
      return;
    } else if (action === 'create_new_superset') {
      // Create a new superset group for this exercise
      const newGroup = `superset_${Date.now()}`;
      exercise.superset_group = newGroup;
    } else if (action === 'remove') {
      exercise.superset_group = null;
    }

    setExercises(newExercises);
    setShowSupersetModal(false);
    setShowOptionsModal(false);
    setSelectedExerciseForOptions(null);
  };

  const removeExercise = () => {
    const updatedExercises = exercises.filter((_, index) => index !== selectedExerciseForOptions.index);
    setExercises(updatedExercises);
    setShowOptionsModal(false);
  };

  // Save Logic
  const handleFinish = () => {
    if (exercises.length === 0) return;
    setWorkoutName(workoutName || `Workout ${new Date().toLocaleDateString()}`);
    // Initialize manual duration with current timer value (rounded up to minutes)
    const currentDurationMins = Math.max(1, Math.ceil(workoutTimer / 60)).toString();
    setManualDuration(currentDurationMins);
    setShowSaveModal(true);
  };

  // --- RENDERERS ---

  // 1. RENDER STRENGTH CARD (Standard)
  const renderStrengthCard = (exercise, index) => {
    const prevStats = previousSessionData[exercise.exercise_name];
    const currentUnit = exercise.sets[0]?.unit || 'kg';

    return (
      <>
        <View style={styles.columnHeaderRow}>
          <Text style={[styles.colHeader, { width: 30, textAlign: 'center', color: colors.textSecondary }]}>SET</Text>
          <Text style={[styles.colHeader, { flex: 1, textAlign: 'center', color: colors.textSecondary }]}>PREV</Text>
          <TouchableOpacity
            onPress={() => toggleUnit(index)}
            activeOpacity={0.7}
          >
            <Text style={[styles.colHeader, { width: 70, textAlign: 'center', color: '#D4AF37' }]}>
              {currentUnit.toUpperCase()}
            </Text>
          </TouchableOpacity>
          <Text style={[styles.colHeader, { width: exercise.timed ? 90 : 60, textAlign: 'center', color: exercise.timed ? '#D4AF37' : colors.textSecondary }]}>
            {exercise.timed ? 'TIME' : 'REPS'}
          </Text>
          <Text style={[styles.colHeader, { width: 40, textAlign: 'center', color: colors.textSecondary }]}>✓</Text>
        </View>
        {exercise.sets.map((set, setIndex) => {
          const timerKey = `${index}-${setIndex}`;
          const isTimerRunning = activeSetTimers[timerKey];
          const timerValue = setTimerValues[timerKey];

          return (
            <View key={setIndex} style={[styles.setRow, set.completed && styles.setRowCompleted]}>
              <View style={{ width: 30, alignItems: 'center' }}>
                <View style={styles.setBadge}>
                  <Text style={styles.setBadgeText}>{setIndex + 1}</Text>
                </View>
              </View>
              <View style={{ flex: 1, alignItems: 'center' }}>
                {prevStats && (
                  <TouchableOpacity
                    onPress={() => {
                      updateSet(index, setIndex, 'weight', String(prevStats.weight));
                      updateSet(index, setIndex, 'reps', String(prevStats.reps));
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.ghostText, { color: colors.textTertiary }]}>
                      {prevStats.weight}{prevStats.unit} × {prevStats.reps}
                    </Text>
                  </TouchableOpacity>
                )}
                {!prevStats && <Text style={[styles.ghostText, { color: colors.textTertiary }]}>-</Text>}
              </View>

              {/* Column 3: Weight (Always Weight, even for timed) */}
              <TextInput
                style={[
                  styles.inputBox,
                  {
                    width: 70,
                    backgroundColor: isDarkMode ? '#111' : colors.input,
                    color: set.isSuggested ? colors.textTertiary : colors.text,
                    borderColor: isDarkMode ? '#333' : colors.border,
                  },
                  set.isSuggested && styles.inputSuggested
                ]}
                value={set.weight.toString()}
                onChangeText={(t) => updateSet(index, setIndex, 'weight', t)}
                keyboardType="numeric"
                placeholder="-"
                placeholderTextColor={colors.inputPlaceholder}
                selectTextOnFocus
              />

              {/* Column 4: Reps OR Time */}
              <View style={{ flexDirection: 'row', alignItems: 'center', width: exercise.timed ? 90 : 60, justifyContent: 'center' }}>
                <TextInput
                  style={[
                    styles.inputBox,
                    {
                      width: exercise.timed ? 50 : 60,
                      backgroundColor: isDarkMode ? '#111' : colors.input,
                      color: set.isSuggested ? colors.textTertiary : colors.text,
                      borderColor: isTimerRunning ? '#D4AF37' : (isDarkMode ? '#333' : colors.border),
                    },
                    set.isSuggested && styles.inputSuggested
                  ]}
                  // If timer is running, show timer value. Else show stored reps value.
                  value={isTimerRunning ? String(timerValue) : set.reps.toString()}
                  onChangeText={(t) => updateSet(index, setIndex, 'reps', t)}
                  keyboardType="numeric"
                  placeholder={exercise.timed ? "sec" : "-"}
                  placeholderTextColor={colors.inputPlaceholder}
                  selectTextOnFocus
                  editable={!isTimerRunning}
                />

                {/* Timer Button for Timed Exercises */}
                {exercise.timed && (
                  <TouchableOpacity
                    onPress={() => toggleSetTimer(index, setIndex)}
                    style={{ marginLeft: 4, padding: 4 }}
                  >
                    <Ionicons
                      name={isTimerRunning ? "stop-circle" : "play-circle"}
                      size={24}
                      color={isTimerRunning ? "#FF4444" : "#D4AF37"}
                    />
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                style={styles.checkboxContainer}
                onPress={() => toggleSetComplete(index, setIndex)}
              >
                <View style={[styles.checkbox, set.completed && styles.checkboxActive]}>
                  {set.completed && <Ionicons name="checkmark" size={20} color="#000" />}
                </View>
              </TouchableOpacity>
            </View>
          );
        })}
        <TouchableOpacity style={styles.addSetRow} onPress={() => addSet(index)}>
          <Text style={styles.addSetText}>+ ADD SET</Text>
        </TouchableOpacity>
      </>
    );
  };

  // 2. RENDER TIMER CARD (Mobility/Endurance)
  const renderTimerCard = (exercise, index) => {
    const isRunning = !!cardTimerRefs.current[index];
    const timeElapsed = activeCardTimers[index] || 0;

    // Countdown Logic
    let displayTime = timeElapsed;
    if (exercise.initial_seconds && exercise.initial_seconds > 0) {
      const remaining = Math.max(0, exercise.initial_seconds - timeElapsed);
      displayTime = remaining;
    } else {
      // Fallback: If no initial_seconds, try to parse from target_info on the fly
      const totalSecs = parseSecondsFromDuration(exercise.target_info || exercise.sets[0]?.reps);
      if (totalSecs > 0) {
        displayTime = Math.max(0, totalSecs - timeElapsed);
      }
    }

    return (
      <View style={styles.timerCardContent}>
        <View style={styles.timerDisplayContainer}>
          <Text style={[styles.bigTimerText, { color: colors.text }]}>{formatTime(displayTime)}</Text>
          <Text style={[styles.targetText, { color: colors.textSecondary }]}>Target: {exercise.target_info || exercise.sets[0]?.reps || 'Duration'}</Text>
        </View>
        <View style={styles.timerControls}>
          <TouchableOpacity
            style={[styles.timerButton, isRunning ? styles.stopButton : styles.startButton]}
            onPress={() => toggleCardTimer(index)}
          >
            <Text style={[styles.timerButtonText, { color: colors.text }]}>{isRunning ? 'STOP' : 'START'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.checkButton}
            onPress={() => toggleSetComplete(index, 0)}
          >
            <Ionicons name="checkmark-circle" size={48} color={exercise.sets[0]?.completed ? "#D4AF37" : (isDarkMode ? "#333" : colors.border)} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // 3. RENDER CIRCUIT CARD (Intervals)
  const renderCircuitCard = (exercise, index) => (
    <>
      <View style={styles.circuitInfo}>
        <Ionicons name="repeat" size={16} color="#D4AF37" />
        <Text style={styles.circuitText}>Interval: {exercise.target_info || exercise.sets[0]?.reps || '30s on, 30s off'}</Text>
      </View>
      {exercise.sets.map((set, setIndex) => (
        <View key={setIndex} style={[styles.setRow, set.completed && styles.setRowCompleted]}>
          <Text style={[styles.setBadgeText, { width: 60, color: colors.textSecondary }]}>Round {setIndex + 1}</Text>
          <View style={{ flex: 1 }} />
          <TouchableOpacity style={[styles.circuitCheckButton, { backgroundColor: isDarkMode ? '#333' : colors.input }]} onPress={() => toggleSetComplete(index, setIndex)}>
            <Text style={styles.circuitCheckText}>{set.completed ? 'COMPLETED' : 'MARK DONE'}</Text>
          </TouchableOpacity>
        </View>
      ))}
    </>
  );

  const saveWorkout = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('No user');

      // Check workout limits
      const canLog = await UsageService.canLogWorkout(user.id);
      if (!canLog) {
        Alert.alert(
          "Daily Limit Reached",
          "You have reached the limit of 5 workouts per day. Please try again tomorrow."
        );
        return;
      }

      // Normalize workout type - convert cardio_block/circuit_block to conditioning
      let normalizedWorkoutType = currentWorkoutType;
      if (currentWorkoutType === 'cardio_block' || currentWorkoutType === 'circuit_block') {
        normalizedWorkoutType = 'conditioning';
      }

      const workoutData = {
        user_id: user.id,
        workout_name: workoutName,
        workout_type: normalizedWorkoutType || 'strength',
        exercises: exercises,
        is_active: true,
        is_favorited: isFavorited
      };

      // Only save to "Routines" (user_created_workouts) if favorited
      // This prevents the "saved twice" bug where it appears in both Routines and History
      if (isFavorited) {
        const { error: createdError } = await supabase
          .from('user_created_workouts')
          .insert([workoutData]);
        if (createdError) console.error('Error saving to library:', createdError);
      }

      // Parse manual duration
      const finalDurationMins = parseInt(manualDuration) || Math.max(1, Math.ceil(workoutTimer / 60));

      // Log to training_sessions (Consolidated Schema)
      // Calculate volume for strength exercises
      let totalVolume = 0;
      exercises.forEach(ex => {
        if (ex.card_type === 'strength' || !ex.card_type) {
          ex.sets.forEach(set => {
            if (set.completed && set.weight && set.reps) {
              const weight = parseFloat(set.weight) || 0;
              const reps = parseFloat(set.reps) || 0;
              totalVolume += weight * reps;
            }
          });
        }
      });

      await TrainingService.logSession(
        user.id,
        new Date().toISOString().split('T')[0], // sessionDate
        finalDurationMins, // duration in minutes (from manual input)
        'medium', // intensity (default)
        '', // notes
        exercises, // exercises
        Math.round(totalVolume), // volume
        workoutName, // sessionName
        normalizedWorkoutType || 'strength' // Pass the type!
      );

      // Record workout for usage limits
      await UsageService.recordWorkout(user.id);

      // Foundation Tracking (skip for trigger sessions)
      const triggerSession = route?.params?.triggerSession;
      const foundationWorkout = route?.params?.foundationWorkout;
      console.log('💾 [SAVE] Checking if should complete workout:', {
        hasFoundationWorkout: !!foundationWorkout,
        isTriggerSession: !!triggerSession,
        phaseNumber: route?.params?.phaseNumber,
        workoutNumber: route?.params?.workoutNumber
      });

      if (foundationWorkout && !triggerSession) {
        console.log('💾 [SAVE] Calling completeWorkout...');
        // CRITICAL: Await the database update to complete before navigating
        const result = await FoundationProgramService.completeWorkout(
          user.id,
          route.params.phaseNumber,
          route.params.workoutNumber
        );
        console.log('💾 [SAVE] completeWorkout result:', result);

        // Add a small delay to ensure database write is fully committed
        await new Promise(resolve => setTimeout(resolve, 500));
        console.log('💾 [SAVE] Database update complete. Ready to navigate.');
        // Trigger generic refresh for Training screen to pick up new cooldown/progress
        dataRefreshManager.refreshScreen('Training');
      } else {
        console.log('💾 [SAVE] Skipping completeWorkout - trigger session or no foundation workout');
        // Update global data refresh manager
        await dataRefreshManager.refreshAllScreens();
      }

      // Trigger achievement check for training
      refreshBadges('training').catch(e => console.error('🏅 [Badges] Trigger failed:', e));

      Alert.alert("Success", "Workout saved!");
      // Navigate back - useFocusEffect in TrainingScreen will refresh cooldown status
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('MainTabs', { screen: 'Training' });
      }

    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Failed to save workout.");
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* HEADER */}
      <View style={[
        styles.header,
        {
          backgroundColor: colors.background,
          borderBottomColor: isDarkMode ? '#333' : colors.border,
        }
      ]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconButton}>
          <Ionicons name="close" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.timerContainer}>
          <Text style={styles.timerText}>{formatWorkoutTimer(workoutTimer)}</Text>
        </View>
        <TouchableOpacity onPress={() => setShowInfoModal(true)} style={{ marginRight: 8 }}>
          <Ionicons name="information-circle-outline" size={26} color={colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={handleFinish} style={styles.finishButton}>
          <Text style={styles.finishButtonText}>FINISH</Text>
        </TouchableOpacity>
      </View>

      {/* EXERCISE LIST */}
      <ScrollView
        ref={scrollViewRef}
        style={styles.content}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {exercises.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="barbell-outline" size={64} color="#333" />
            <Text style={styles.emptyText}>Start your session</Text>
            <TouchableOpacity style={styles.bigAddButton} onPress={addExercise}>
              <Text style={styles.bigAddButtonText}>+ ADD EXERCISE</Text>
            </TouchableOpacity>
          </View>
        ) : (
          exercises.map((exercise, index) => {
            const isSuperset = !!exercise.superset_group;
            const isFirstSuperset = isSuperset && (index === 0 || exercises[index - 1].superset_group !== exercise.superset_group);
            const isLastSuperset = isSuperset && (index === exercises.length - 1 || exercises[index + 1].superset_group !== exercise.superset_group);

            return (
              <View
                key={exercise.id || index}
                onLayout={(e) => exerciseLayouts.current[index] = e.nativeEvent.layout}
                style={[
                  styles.cardContainer,
                  {
                    backgroundColor: isDarkMode ? '#2A2A2A' : colors.card,
                    ...(isDarkMode ? {} : {
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.08,
                      shadowRadius: 12,
                      elevation: 3,
                    }),
                  },
                  isSuperset && styles.supersetContainer,
                  isSuperset && !isLastSuperset && { marginBottom: 2 }
                ]}
              >
                {/* Superset Connector */}
                {isSuperset && (
                  <View style={styles.supersetBar}>
                    {isFirstSuperset && <Ionicons name="link" size={12} color="#1A1A1A" style={styles.supersetIcon} />}
                  </View>
                )}

                {/* CARD HEADER */}
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      {isSuperset && <Text style={styles.supersetTag}>SUPERSET</Text>}
                      <Text style={[styles.exerciseTitle, { color: colors.text }]}>{exercise.exercise_name}</Text>
                    </View>
                    {(exercise.card_type === 'strength' || !exercise.card_type) && (
                      <TouchableOpacity onPress={() => toggleUnit(index)}>
                        <Text style={[styles.unitBadge, { color: colors.textSecondary }]}>
                          {exercise.sets[0]?.unit?.toUpperCase() || 'KG'} <Ionicons name="swap-horizontal" size={10} color="#D4AF37" />
                        </Text>
                      </TouchableOpacity>
                    )}
                    {exercise.timed && (
                      <Text style={[styles.exerciseSub, { color: '#D4AF37', fontWeight: 'bold', marginTop: 4 }]}>
                        Target: {exercise.est_time_per_set ? `${exercise.est_time_per_set}s` : (exercise.target_info || exercise.sets[0]?.reps || 'Duration')}
                      </Text>
                    )}
                    {exercise.card_type && exercise.card_type !== 'strength' && (
                      <Text style={[styles.exerciseSub, { color: colors.textSecondary, marginTop: 4 }]}>
                        {exercise.card_type === 'circuit'
                          ? 'Circuit Training'
                          : 'Mobility'}
                      </Text>
                    )}</View>
                  <View style={styles.headerActions}>
                    {exercise.short_url && (
                      <TouchableOpacity
                        style={styles.videoButton}
                        onPress={() => Linking.openURL(exercise.short_url)}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="logo-youtube" size={18} color="#FF0000" />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={styles.optionsButton}
                      onPress={() => {
                        setSelectedExerciseForOptions({ ...exercise, index });
                        setShowOptionsModal(true);
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="ellipsis-horizontal" size={20} color="#AAAAAA" />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* POLYMORPHIC RENDERER */}
                {exercise.card_type === 'time' || exercise.card_type === 'endurance'
                  ? renderTimerCard(exercise, index)
                  : exercise.card_type === 'circuit'
                    ? renderCircuitCard(exercise, index)
                    : renderStrengthCard(exercise, index)
                }

                {/* Inline Rest Timer (only for strength cards) */}
                {restTimerActive && restTimerExerciseIndex === index && (exercise.card_type === 'strength' || !exercise.card_type) && (
                  <View style={styles.inlineTimer}>
                    <Ionicons name="time" size={14} color="#D4AF37" />
                    <Text style={styles.inlineTimerText}>Rest: {formatRestTime(restTimer)}</Text>
                    <TouchableOpacity onPress={() => setRestTimerActive(false)}>
                      <Text style={styles.skipText}>SKIP</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* FOOTER */}
      <View style={[
        styles.footer,
        {
          backgroundColor: colors.background,
          borderTopColor: isDarkMode ? '#333' : colors.border,
        }
      ]}>
        <TouchableOpacity style={styles.addExerciseButton} onPress={addExercise}>
          <Text style={styles.addExerciseButtonText}>ADD EXERCISE</Text>
        </TouchableOpacity>
      </View>

      {/* --- MODALS --- */}

      {/* Search */}
      <Modal visible={showExerciseModal} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add Exercise</Text>
            <TouchableOpacity onPress={() => setShowExerciseModal(false)}>
              <Text style={styles.modalClose}>Close</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.searchBar}
            placeholder="Search exercises..."
            placeholderTextColor="#666"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoFocus
          />
          <ScrollView>
            {exerciseList
              .filter(e => e.exercise_name.toLowerCase().includes(searchQuery.toLowerCase()))
              .map((ex, i) => (
                <TouchableOpacity key={i} style={styles.searchItem} onPress={() => selectExercise(ex)}>
                  <Text style={styles.searchItemText}>{ex.exercise_name}</Text>
                  <Text style={styles.searchItemSub}>{ex.muscle_groups.join(', ')}</Text>
                </TouchableOpacity>
              ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Options Modal */}
      <Modal visible={showOptionsModal} transparent animationType="fade">
        <TouchableOpacity style={styles.modalOverlay} onPress={() => setShowOptionsModal(false)}>
          <View style={[styles.optionsSheet, {
            backgroundColor: isDarkMode ? '#1A1A1A' : '#FFFFFF',
            borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)'
          }]}>
            <Text style={[styles.optionsTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>Options</Text>

            <TouchableOpacity style={[styles.optionRow, { borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)' }]} onPress={() => {
              setShowOptionsModal(false);
              setShowSupersetModal(true);
            }}>
              <Ionicons name="link" size={20} color={isDarkMode ? "#FFF" : "#000"} />
              <Text style={[styles.optionText, { color: isDarkMode ? "#FFF" : "#000" }]}>Add to Superset</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.optionRow, { borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)' }]} onPress={removeExercise}>
              <Ionicons name="trash" size={20} color="#FF4444" />
              <Text style={[styles.optionText, { color: '#FF4444' }]}>Remove Exercise</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Superset Selection Modal */}
      <Modal visible={showSupersetModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            onPress={() => setShowSupersetModal(false)}
            activeOpacity={1}
          />
          <View
            style={[styles.optionsSheet, {
              backgroundColor: isDarkMode ? '#1A1A1A' : '#FFFFFF'
            }]}
            onStartShouldSetResponder={() => true}
          >
            <Text style={[styles.optionsTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>Add to Superset</Text>

            <ScrollView showsVerticalScrollIndicator={false}>
              {selectedExerciseForOptions && (
                <>
                  {/* Option 1: Create New Superset with New Exercise */}
                  <TouchableOpacity
                    style={[styles.supersetOptionButton, {
                      backgroundColor: isDarkMode ? '#333333' : '#F3F4F6',
                      borderColor: isDarkMode ? 'rgba(255, 215, 0, 0.2)' : 'rgba(212, 175, 55, 0.3)'
                    }]}
                    onPress={() => handleSupersetAction('add_new_exercise')}
                  >
                    <Ionicons name="add-circle-outline" size={24} color="#D4AF37" />
                    <View style={styles.supersetOptionTextContainer}>
                      <Text style={[styles.supersetOptionTitle, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>Add New Exercise</Text>
                      <Text style={[styles.supersetOptionSubtitle, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>Create superset with a new exercise</Text>
                    </View>
                  </TouchableOpacity>

                  {/* Option 2: Pair with Existing Exercise */}
                  {exercises.length > 1 && (
                    <>
                      <Text style={[styles.supersetSectionTitle, { color: '#D4AF37' }]}>Pair with Existing Exercise</Text>
                      {exercises
                        .filter((ex, idx) => idx !== selectedExerciseForOptions.index)
                        .map((ex, idx) => {
                          const actualIndex = exercises.findIndex(e => e === ex);
                          const isAlreadyInSuperset = ex.superset_group !== null && ex.superset_group !== undefined;
                          return (
                            <TouchableOpacity
                              key={actualIndex}
                              style={[styles.supersetOptionButton, {
                                backgroundColor: isDarkMode ? '#333333' : '#F3F4F6',
                                borderColor: isDarkMode ? 'rgba(255, 215, 0, 0.2)' : 'rgba(212, 175, 55, 0.3)'
                              }]}
                              onPress={() => handleSupersetAction('pair_with_existing', actualIndex)}
                            >
                              <Ionicons
                                name={isAlreadyInSuperset ? "link" : "link-outline"}
                                size={24}
                                color="#D4AF37"
                              />
                              <View style={styles.supersetOptionTextContainer}>
                                <Text style={[styles.supersetOptionTitle, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>{ex.exercise_name}</Text>
                                <Text style={[styles.supersetOptionSubtitle, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                                  {isAlreadyInSuperset ? 'Add to existing superset' : 'Create new superset pair'}
                                </Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                    </>
                  )}

                  {/* Option 3: Add to Existing Superset Group */}
                  {(() => {
                    // Get all unique superset groups (excluding the current exercise)
                    const supersetGroups = [...new Set(
                      exercises
                        .filter((ex, idx) => idx !== selectedExerciseForOptions.index && ex.superset_group)
                        .map(ex => ex.superset_group)
                    )];

                    if (supersetGroups.length > 0) {
                      return (
                        <>
                          <Text style={[styles.supersetSectionTitle, { color: '#D4AF37' }]}>Add to Existing Superset</Text>
                          {supersetGroups.map((group, idx) => {
                            const exercisesInGroup = exercises.filter(ex => ex.superset_group === group);
                            return (
                              <TouchableOpacity
                                key={idx}
                                style={[styles.supersetOptionButton, {
                                  backgroundColor: isDarkMode ? '#333333' : '#F3F4F6',
                                  borderColor: isDarkMode ? 'rgba(255, 215, 0, 0.2)' : 'rgba(212, 175, 55, 0.3)'
                                }]}
                                onPress={() => handleSupersetAction('add_to_existing_superset', null, group)}
                              >
                                <Ionicons name="link" size={24} color="#D4AF37" />
                                <View style={styles.supersetOptionTextContainer}>
                                  <Text style={[styles.supersetOptionTitle, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>
                                    Superset Group ({exercisesInGroup.length} exercises)
                                  </Text>
                                  <Text style={[styles.supersetOptionSubtitle, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                                    {exercisesInGroup.map(e => e.exercise_name).join(', ')}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </>
                      );
                    }
                    return null;
                  })()}

                  {/* Option 4: Remove from Superset (if already in one) */}
                  {selectedExerciseForOptions.superset_group && (
                    <TouchableOpacity
                      style={[styles.cancelSupersetButton, {
                        borderColor: isDarkMode ? '#666666' : '#D1D5DB'
                      }]}
                      onPress={() => handleSupersetAction('remove')}
                    >
                      <Ionicons name="unlink" size={20} color={isDarkMode ? "#AAAAAA" : "#6B7280"} />
                      <Text style={[styles.cancelSupersetText, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>Remove from Superset</Text>
                    </TouchableOpacity>
                  )}

                  {/* Cancel Button */}
                  <TouchableOpacity
                    style={[styles.cancelSupersetButton, {
                      borderColor: isDarkMode ? '#666666' : '#D1D5DB'
                    }]}
                    onPress={() => {
                      setShowSupersetModal(false);
                      setSelectedExerciseForOptions(null);
                    }}
                  >
                    <Text style={[styles.cancelSupersetText, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>Cancel</Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Info Modal */}
      <Modal visible={showInfoModal} transparent animationType="fade" onRequestClose={() => setShowInfoModal(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => setShowInfoModal(false)} />
          <View style={{ backgroundColor: isDarkMode ? '#1C1C1E' : '#FFF', margin: 24, padding: 24, borderRadius: 16, maxHeight: '60%' }}>
            <ScrollView>
              <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.text, marginBottom: 16 }}>Workout Guide</Text>

              <View style={{ backgroundColor: 'rgba(212, 175, 55, 0.1)', padding: 12, borderRadius: 8, marginBottom: 16, borderWidth: 1, borderColor: 'rgba(212, 175, 55, 0.3)' }}>
                <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>
                  <Text style={{ fontWeight: 'bold', color: '#D4AF37' }}>🔥 Warm Up:</Text> Make sure to warm up before beginning the workout. If you need guidance, generate a <Text style={{ fontWeight: 'bold' }}>Mobility Session</Text> from our Generate Workout section.
                </Text>
              </View>

              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8, fontWeight: 'bold' }}>1. Logging Sets</Text>
              <Text style={{ color: colors.textSecondary, marginBottom: 16, lineHeight: 22 }}>
                • Tap the <Ionicons name="swap-horizontal" size={14} /> icon to define units (KG, LBS, etc).{'\n'}
                • Enter weight and reps. Check the box to complete.{'\n'}
                • Use ghost values (grey text) from previous sessions to guide you.
              </Text>

              <Text style={{ color: colors.textSecondary, marginBottom: 12 }}>
                <Text style={{ fontWeight: 'bold', color: colors.text }}>Submit New Exercise:</Text>{'\n'}
                Can't find your exercise? Go to "My Library" in the Training tab and tap the (+) button to add it to the database.
              </Text>

              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8, fontWeight: 'bold' }}>2. Timers</Text>
              <Text style={{ color: colors.textSecondary, marginBottom: 16, lineHeight: 22 }}>
                • <Text style={{ fontWeight: 'bold' }}>Rest Timer:</Text> Runs between sets. Tap the clock icon if it doesn't auto-start.{'\n'}
                • <Text style={{ fontWeight: 'bold' }}>Exercise Timer:</Text> For timed exercises/planks, tap the Play button next to the input.
              </Text>

              <Text style={{ fontSize: 16, color: colors.text, marginBottom: 8, fontWeight: 'bold' }}>3. Supersets</Text>
              <Text style={{ color: colors.textSecondary, marginBottom: 16, lineHeight: 22 }}>
                Tap the <Ionicons name="ellipsis-horizontal" size={14} /> menu on an exercise to link it with others for supersets.
              </Text>
            </ScrollView>
            <TouchableOpacity onPress={() => setShowInfoModal(false)} style={{ alignSelf: 'center', marginTop: 16, padding: 12, backgroundColor: '#D4AF37', borderRadius: 8, width: '100%', alignItems: 'center' }}>
              <Text style={{ color: '#000', fontWeight: 'bold' }}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Save Modal - Bottom Sheet */}
      <Modal visible={showSaveModal} transparent animationType="slide" onRequestClose={() => setShowSaveModal(false)}>
        <View style={styles.modalOverlay}>
          {/* This invisible touch area lets you close the modal by tapping the background */}
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setShowSaveModal(false)}
          />

          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={[styles.bottomSheet, { backgroundColor: isDarkMode ? '#1C1C1E' : '#FFFFFF' }]}
          >
            {/* Grey Drag Handle Bar */}
            <View style={[styles.dragHandle, { backgroundColor: isDarkMode ? '#3A3A3C' : '#D1D5DB' }]} />

            <View style={styles.sheetContent}>
              <Ionicons name="trophy" size={50} color="#D4AF37" style={{ marginBottom: 16 }} />

              <Text style={[styles.sheetTitle, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>Workout Complete!</Text>

              <TextInput
                style={[styles.nameInput, {
                  backgroundColor: isDarkMode ? '#2C2C2E' : '#F3F4F6',
                  borderColor: isDarkMode ? '#3A3A3C' : '#D1D5DB',
                  color: isDarkMode ? '#FFFFFF' : '#000000'
                }]}
                value={workoutName}
                onChangeText={setWorkoutName}
                placeholder="Workout Name"
                placeholderTextColor={isDarkMode ? '#666' : '#9CA3AF'}
                returnKeyType="done"
                onSubmitEditing={Keyboard.dismiss}
              />

              {/* Editable Duration Field */}
              <View style={{ width: '100%', marginBottom: 16 }}>
                <Text style={{ color: colors.textSecondary, marginBottom: 4, fontSize: 12 }}>Duration (Mins)</Text>
                <TextInput
                  style={[styles.nameInput, {
                    backgroundColor: isDarkMode ? '#2C2C2E' : '#F3F4F6',
                    borderColor: isDarkMode ? '#3A3A3C' : '#D1D5DB',
                    color: isDarkMode ? '#FFFFFF' : '#000000',
                    fontSize: 16
                  }]}
                  value={manualDuration}
                  onChangeText={setManualDuration}
                  keyboardType="numeric"
                  returnKeyType="done"
                  onSubmitEditing={Keyboard.dismiss}
                  selectTextOnFocus
                />
              </View>

              {/* The SAVE and CANCEL Buttons */}
              <View style={styles.actionButtonContainer}>
                {/* Cancel Button */}
                <TouchableOpacity
                  style={[styles.sheetButton, styles.cancelButton, {
                    backgroundColor: isDarkMode ? '#2C2C2E' : '#F3F4F6',
                    borderColor: isDarkMode ? '#3A3A3C' : '#D1D5DB'
                  }]}
                  onPress={() => setShowSaveModal(false)}
                >
                  <Text style={[styles.cancelButtonText, { color: isDarkMode ? '#FFFFFF' : '#374151' }]}>Cancel</Text>
                </TouchableOpacity>

                {/* Save Button */}
                <TouchableOpacity
                  style={[styles.sheetButton, { backgroundColor: '#D4AF37' }]}
                  onPress={saveWorkout}
                >
                  <Text style={styles.saveButtonText}>Save Workout</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  // --- CONTAINER ---
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },

  // --- HEADER ---
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  iconButton: {
    padding: 8,
  },
  timerText: {
    color: '#D4AF37',
    fontSize: 20,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
  },
  finishButton: {
    backgroundColor: 'rgba(255, 215, 0, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D4AF37',
  },
  finishButtonText: {
    color: '#D4AF37',
    fontWeight: 'bold',
    fontSize: 12,
  },

  // --- CARDS ---
  cardContainer: {
    borderRadius: 16,
    paddingVertical: 16,
    marginBottom: 16,
    overflow: 'hidden',
  },
  supersetContainer: {
    borderLeftWidth: 4,
    borderLeftColor: '#D4AF37',
    marginLeft: 0,
    borderTopLeftRadius: 4,
    borderBottomLeftRadius: 4,
  },
  supersetBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: '#D4AF37',
    justifyContent: 'center',
    alignItems: 'center',
  },
  supersetIcon: {
    backgroundColor: '#D4AF37',
    padding: 2,
    borderRadius: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  videoButton: {
    padding: 4,
    borderRadius: 6,
    backgroundColor: 'transparent',
  },
  optionsButton: {
    padding: 6,
  },
  exerciseTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    flexShrink: 1,
  },
  supersetTag: {
    color: '#D4AF37',
    fontSize: 10,
    fontWeight: 'bold',
    marginRight: 6,
    borderWidth: 1,
    borderColor: '#D4AF37',
    paddingHorizontal: 4,
    borderRadius: 4,
  },
  unitBadge: {
    color: '#666',
    fontSize: 10,
    fontWeight: 'bold',
    marginTop: 4,
  },

  // --- GRID ---
  columnHeaderRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 8,
    opacity: 0.7,
  },
  colHeader: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#FFFFFF', // Will be overridden inline
  },

  // --- ROWS ---
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  setRowCompleted: {
    opacity: 0.4, // Dim when done
  },
  setBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setBadgeText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  ghostText: {
    fontSize: 12,
  },

  // --- INPUTS ---
  inputBox: {
    fontSize: 18,
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textAlign: 'center',
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    marginHorizontal: 4,
  },
  inputSuggested: {
    // Color applied inline
  },

  // --- CHECKBOX ---
  checkboxContainer: {
    width: 40,
    alignItems: 'center',
  },
  checkbox: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: '#D4AF37',
  },

  // --- ACTIONS ---
  addSetRow: {
    paddingVertical: 12,
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#333',
    marginTop: 8,
  },
  addSetText: {
    color: '#D4AF37',
    fontWeight: 'bold',
    fontSize: 12,
    letterSpacing: 1,
  },
  inlineTimer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D4AF37',
    backgroundColor: 'rgba(212, 175, 55, 0.15)', // Gold background
  },
  inlineTimerText: {
    marginHorizontal: 8,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 18,
    fontWeight: 'bold',
    color: '#D4AF37',
  },
  skipText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#D4AF37',
    textTransform: 'uppercase',
  },

  // --- FOOTER ---
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 20,
    backgroundColor: '#1A1A1A',
    borderTopWidth: 1,
    borderTopColor: '#333',
  },
  addExerciseButton: {
    backgroundColor: '#D4AF37',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#D4AF37',
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  addExerciseButtonText: {
    color: '#000',
    fontWeight: 'bold',
    fontSize: 16,
    letterSpacing: 1,
  },

  // --- MODALS ---
  modalContainer: {
    flex: 1,
  },
  modalHeader: {
    padding: 20,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  modalClose: {
    color: '#D4AF37',
    fontSize: 16,
  },
  searchBar: {
    margin: 16,
    padding: 12,
    borderRadius: 8,
    fontSize: 16,
  },
  searchItem: {
    padding: 16,
    borderBottomWidth: 1,
  },
  searchItemText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  searchItemSub: {
    fontSize: 12,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  bottomSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 40,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  dragHandle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 20,
  },
  sheetContent: {
    alignItems: 'center',
    width: '100%',
  },
  sheetTitle: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 16,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  nameInput: {
    padding: 16,
    borderRadius: 8,
    fontSize: 16,
    marginBottom: 32,
    borderWidth: 1,
    width: '100%',
  },
  actionButtonContainer: {
    flexDirection: 'row',
    gap: 15,
    width: '100%',
  },
  sheetButton: {
    flex: 1,
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    borderWidth: 1,
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  saveButtonText: {
    color: '#000000',
    fontSize: 16,
    fontWeight: 'bold',
  },
  optionsSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 24,
    maxHeight: '80%',
  },
  optionsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    gap: 12,
  },
  optionText: {
    fontSize: 16,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 100,
  },
  emptyText: {
    fontSize: 18,
    marginVertical: 16,
  },
  bigAddButton: {
    borderWidth: 2,
    borderColor: '#D4AF37',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
  },
  bigAddButtonText: {
    color: '#D4AF37',
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  supersetOptionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
  },
  supersetOptionTextContainer: {
    flex: 1,
    marginLeft: 12,
  },
  supersetOptionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  supersetOptionSubtitle: {
    fontSize: 12,
  },
  supersetSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 8,
    marginBottom: 12,
  },
  cancelSupersetButton: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginTop: 8,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  cancelSupersetText: {
    fontSize: 16,
    fontWeight: '600',
  },
  // Timer Card Styles
  timerCardContent: {
    alignItems: 'center',
    paddingBottom: 8,
  },
  timerDisplayContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },
  bigTimerText: {
    fontSize: 48,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    marginBottom: 8,
  },
  targetText: {
    fontSize: 14,
  },
  timerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 32,
  },
  timerButton: {
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 24,
    borderWidth: 2,
  },
  startButton: {
    borderColor: '#D4AF37',
    backgroundColor: 'rgba(255, 215, 0, 0.1)',
  },
  stopButton: {
    borderColor: '#FF4444',
    backgroundColor: 'rgba(255, 68, 68, 0.1)',
  },
  timerButtonText: {
    fontWeight: 'bold',
    fontSize: 16,
  },
  checkButton: {
    marginLeft: 16,
  },
  // Circuit Card Styles
  circuitInfo: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  circuitText: {
    color: '#D4AF37',
    fontSize: 12,
    fontWeight: '600',
  },
  circuitCheckButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D4AF37',
  },
  circuitCheckText: {
    color: '#D4AF37',
    fontSize: 10,
    fontWeight: 'bold',
  },
  exerciseSub: {
    fontSize: 10,
    marginTop: 4,
    color: '#666',
  },
});