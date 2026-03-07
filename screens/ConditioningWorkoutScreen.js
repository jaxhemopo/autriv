import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Dimensions,
  StatusBar,
  Linking,
  Modal,
  TextInput
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WorkoutGenerationService } from '../services/WorkoutGenerationService';
import { TrainingService } from '../services/TrainingService';
import { FoundationProgramService } from '../services/FoundationProgramService';
import { supabase } from '../supabaseClient';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import dataRefreshManager from '../utils/DataRefreshManager';

const { width } = Dimensions.get('window');

// --- COMPONENTS ---

/**
 * Stopwatch Card Component
 * Counts up from 00:00:00 with start/stop and reset buttons
 */
const StopwatchCard = ({ isActive, isDarkMode, colors }) => {
  const [elapsedTime, setElapsedTime] = useState(0); // in milliseconds
  const [isRunning, setIsRunning] = useState(false);
  const intervalRef = useRef(null);
  const startTimeRef = useRef(null);

  // Stopwatch Logic with milliseconds
  useEffect(() => {
    if (isRunning) {
      startTimeRef.current = Date.now() - elapsedTime;
      intervalRef.current = setInterval(() => {
        setElapsedTime(Date.now() - startTimeRef.current);
      }, 10); // Update every 10ms for smooth milliseconds
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isRunning, elapsedTime]);

  // Reset when step becomes inactive
  useEffect(() => {
    if (!isActive) {
      setIsRunning(false);
      setElapsedTime(0);
      startTimeRef.current = null;
    }
  }, [isActive]);

  // Formatting Time (mm:ss:ms)
  const formatTime = (milliseconds) => {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const ms = Math.floor((milliseconds % 1000) / 10); // Show centiseconds (00-99)
    return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}:${ms < 10 ? '0' : ''}${ms}`;
  };

  const handleStartStop = () => {
    setIsRunning(!isRunning);
  };

  const handleReset = () => {
    setIsRunning(false);
    setElapsedTime(0);
    startTimeRef.current = null;
  };

  return (
    <View style={[
      styles.card,
      styles.stopwatchCard,
      {
        backgroundColor: isDarkMode ? '#252525' : '#F5F5F5',
        borderColor: '#F59E0B',
      }
    ]}>
      <View style={styles.stopwatchHeader}>
        <Text style={[styles.stopwatchLabel, { color: isDarkMode ? '#888' : '#666' }]}>Stopwatch</Text>
      </View>

      <View style={styles.stopwatchTimeContainer}>
        <Text style={styles.stopwatchTime}>{formatTime(elapsedTime)}</Text>
      </View>

      <View style={styles.stopwatchControls}>
        <TouchableOpacity
          style={[styles.stopwatchButton, styles.startStopButton]}
          onPress={handleStartStop}
        >
          <Ionicons name={isRunning ? "pause" : "play"} size={20} color="#FFF" />
          <Text style={[styles.stopwatchButtonText, { color: '#FFF' }]}>{isRunning ? 'Stop' : 'Start'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.stopwatchButton,
            styles.resetButton,
            {
              backgroundColor: isDarkMode ? '#333' : '#E0E0E0',
              borderColor: isDarkMode ? '#444' : '#CCC',
            }
          ]}
          onPress={handleReset}
        >
          <Ionicons name="refresh" size={20} color={isDarkMode ? "#FFF" : "#000"} />
          <Text style={[styles.stopwatchButtonText, { color: isDarkMode ? "#FFF" : "#000" }]}>Reset</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

/**
 * Single Timer Card Component
 * Handles the countdown logic for a specific step in the timeline (Circuit mode)
 */
const TimelineStepCard = ({ step, index, isActive, isCompleted, isPrepMode, timeLeft, onCardPress, onVideoPress, showStopwatch = false, isDarkMode, colors, hideTimer = false }) => {

  // Formatting Time (mm:ss)
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const isRest = step.step_type === 'rest' || step.step_type === 'prep';

  return (
    <>
      <TouchableOpacity
        style={[
          styles.card,
          {
            // Brighter cards for trigger sessions
            backgroundColor: hideTimer
              ? (isDarkMode ? '#2A2A2A' : '#FFFFFF') // Brighter dark mode, keep white for light mode
              : (isDarkMode ? '#1E1E1E' : '#FFFFFF'),
            borderColor: hideTimer
              ? (isDarkMode ? '#555' : '#C0C0C0') // More prominent borders for trigger sessions
              : (isDarkMode ? '#333' : '#E0E0E0'),
            borderWidth: hideTimer ? 2 : 1, // Thicker border for trigger sessions
            // Add shadow for trigger sessions to make them stand out more
            ...(hideTimer && {
              shadowColor: isDarkMode ? '#000' : '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: isDarkMode ? 0.3 : 0.1,
              shadowRadius: 4,
              elevation: 3,
            })
          },
          isActive && !hideTimer && {
            borderColor: '#F59E0B',
            backgroundColor: isDarkMode ? '#252525' : '#FFF9E6',
          },
          isCompleted && !hideTimer && {
            borderColor: isDarkMode ? '#222' : '#D0D0D0',
          },
          isRest && {
            backgroundColor: isDarkMode ? '#1A2E1E' : '#E8F5E9',
            borderColor: '#4ADE80',
          }
        ]}
        onPress={() => {
          // For trigger sessions, disable clicking (no exercise swapping)
          if (hideTimer) return;

          // For regular workouts, all exercises are clickable
          const isClickable = !isRest && !(step.step_type === 'prep') && (isPrepMode || isActive);
          if (isClickable && onCardPress) {
            onCardPress(step, index);
          }
        }}
        activeOpacity={hideTimer
          ? 1 // No interaction for trigger sessions
          : ((!isRest && !(step.step_type === 'prep') && (isPrepMode || isActive)) ? 0.7 : 1)
        }
        disabled={isRest || step.step_type === 'prep' || hideTimer} // Don't allow clicking on rest/prep steps or trigger sessions
      >
        <View style={styles.cardHeader}>
          <View style={styles.cardInfo}>
            {step.block_name && step.block_name !== step.name && (
              <Text style={[
                styles.stepType,
                { color: isDarkMode ? '#888' : '#666' },
                isRest ? styles.textRest : styles.textAccent
              ]}>
                {step.block_name}
              </Text>
            )}
            <Text style={[
              styles.cardTitle,
              {
                color: hideTimer
                  ? (isDarkMode ? '#FFF' : '#000') // Brighter text for trigger sessions
                  : (isDarkMode ? '#FFF' : '#000'),
                fontWeight: hideTimer ? '600' : '500', // Bolder for trigger sessions
              },
              isCompleted && !hideTimer && styles.textStrike
            ]}>
              {step.name}
            </Text>
            {step.duration_note && (
              <Text style={[
                styles.durationNoteText,
                {
                  color: hideTimer
                    ? (isDarkMode ? '#AAA' : '#555') // Brighter text for trigger sessions
                    : (isDarkMode ? '#888' : '#666'),
                  fontWeight: hideTimer ? '500' : '400', // Slightly bolder for trigger sessions
                }
              ]}>
                {step.duration_note}
              </Text>
            )}
            {step.equipment && step.equipment !== 'None' && (
              <Text style={[styles.equipmentText, { color: isDarkMode ? '#666' : '#888' }]}>
                Using: {step.equipment}
              </Text>
            )}
          </View>

          {/* Video Button - Show if any URL exists */}
          {(step.video_url || step.short_url) && (
            <TouchableOpacity
              onPress={() => onVideoPress && onVideoPress(step)}
              style={{
                marginLeft: 12,
                padding: 8,
                justifyContent: 'center',
                alignItems: 'center'
              }}
              activeOpacity={0.7}
            >
              <Ionicons name="play-circle" size={36} color="#FF0000" />
            </TouchableOpacity>
          )}

          {/* Timer Display - Only for circuit mode, hide for trigger sessions */}
          {!showStopwatch && !hideTimer && timeLeft !== null && (
            <View style={styles.timerContainer}>
              <Text style={[
                styles.timerText,
                { color: isDarkMode ? '#FFF' : '#000' },
                isActive && !isRest ? styles.textHigh : null,
                isRest && styles.textRest
              ]}>
                {formatTime(isActive ? timeLeft : step.duration)}
              </Text>
            </View>
          )}
        </View>

        {/* Progress Bar for Active Card - Only for circuit mode, hide for trigger sessions */}
        {!showStopwatch && !hideTimer && isActive && (
          <View style={[styles.progressBarBg, { backgroundColor: isDarkMode ? '#333' : '#E0E0E0' }]}>
            <View
              style={[
                styles.progressBarFill,
                {
                  width: `${Math.min(100, Math.max(0, (timeLeft / (step.duration || 1)) * 100))}%`,
                  backgroundColor: isRest ? '#4ADE80' : '#F59E0B'
                }
              ]}
            />
          </View>
        )}
      </TouchableOpacity>

      {/* Stopwatch Card - Only for single item workouts */}
      {showStopwatch && isActive && (
        <StopwatchCard isActive={isActive} isDarkMode={isDarkMode} colors={colors} />
      )}
    </>
  );
};

export default function ConditioningWorkoutScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { isDarkMode, colors } = useTheme();
  const { refreshData } = useUser();

  // Get user ID from auth
  const [userId, setUserId] = useState(null);

  // Params passed from previous screen
  const {
    mode = 'conditioning', // 'conditioning' or 'mobility'
    executionStyle = 'Circuit Item',
    intensity = null,
    duration = 30,
    focusAreas = null,
    triggerWorkout = null // Pre-formatted trigger session workout
  } = route.params || {};

  const [workout, setWorkout] = useState(null);
  const [loading, setLoading] = useState(true);

  // Master timer state
  const [isPlaying, setIsPlaying] = useState(false); // Timer running?
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [stepTimeLeft, setStepTimeLeft] = useState(0);
  const [isWorkoutComplete, setIsWorkoutComplete] = useState(false);

  // UI State
  const [showExerciseOptions, setShowExerciseOptions] = useState(false);
  const [selectedStep, setSelectedStep] = useState(null);
  const [selectedStepIndex, setSelectedStepIndex] = useState(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [workoutName, setWorkoutName] = useState('');
  const [isFavorited, setIsFavorited] = useState(false);
  const scrollViewRef = useRef(null);
  const timerRef = useRef(null);

  // Get user ID on mount
  useEffect(() => {
    const getUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setUserId(user.id);
      }
    };
    getUser();
  }, []);

  // Circuit Setup State
  const [isSetupMode, setIsSetupMode] = useState(false);
  const [circuitDifficulty, setCircuitDifficulty] = useState('medium');
  const [circuitExercises, setCircuitExercises] = useState([]);

  // --- GENERATION LOGIC ---
  const generateWorkout = useCallback(async (keepExercises = false) => {
    if (!userId && !triggerWorkout) return;

    setLoading(true);
    // Only reset workout if not keeping exercises (i.e. full regen)
    if (!keepExercises) {
      setWorkout(null);
      setIsPlaying(false);
      setActiveStepIndex(0);
      setIsWorkoutComplete(false);
    }

    try {
      let generated;

      // Check if this is a pre-formatted trigger workout
      if (triggerWorkout) {
        console.log('🔥 [TRIGGER] Using pre-formatted trigger workout');
        generated = triggerWorkout;
        setWorkout(generated);
      } else if (mode === 'mobility') {
        generated = await WorkoutGenerationService.generateMobilityWorkout(userId, focusAreas, duration);
        setWorkout(generated);
      } else {
        // Conditioning (Circuit Item or Single Item)
        // If in setup mode and we have exercises, use them
        const exercisesToUse = keepExercises ? circuitExercises : null;
        const difficultyToUse = isSetupMode ? circuitDifficulty : (intensity || 'medium');

        generated = await WorkoutGenerationService.generateConditioningWorkout(
          userId,
          executionStyle,
          difficultyToUse,
          duration,
          exercisesToUse // Pass specific exercises if we have them
        );

        // If it's a circuit, initialize setup mode
        if (executionStyle === 'Circuit Item' || executionStyle === 'Circuit') {
          const firstEx = generated.exercises[0];
          if (firstEx && firstEx.circuit_exercises) {
            setCircuitExercises(firstEx.circuit_exercises);
            if (!keepExercises) {
              setIsSetupMode(true); // Only enter setup mode on initial load or full reset
              setCircuitDifficulty(intensity || 'medium');
            }
          }
        }
        setWorkout(generated);
      }

      // Initialize timer for the first step (only if not in setup mode)
      if (!isSetupMode && generated) {
        if (generated.exercises && generated.exercises[0].circuit_timeline) {
          setStepTimeLeft(generated.exercises[0].circuit_timeline[0].duration || 30);
        } else if (generated.exercises) {
          setStepTimeLeft(generated.exercises[0].duration_seconds || 60);
        }
      }
    } catch (error) {
      console.error("Gen Error:", error);
      Alert.alert("Error", "Could not generate workout. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [userId, mode, executionStyle, intensity, duration, focusAreas, triggerWorkout, isSetupMode, circuitDifficulty, circuitExercises]);

  // Generate workout when userId is available OR triggerWorkout is provided
  useEffect(() => {
    if (userId || triggerWorkout) {
      generateWorkout(false);
    }
  }, [userId, triggerWorkout]); // Remove generateWorkout from deps to avoid loops

  // --- CIRCUIT SETUP HANDLERS ---

  const handleStartCircuit = async () => {
    setLoading(true);
    // Regenerate the full timeline with current exercises and difficulty
    await generateWorkout(true);
    setIsSetupMode(false);
    setLoading(false);
  };

  const handleDifficultyChange = (diff) => {
    setCircuitDifficulty(diff);
    // We don't need to regen the workout yet, just update state. 
    // The "Start" button will use this difficulty to build the timeline.
  };

  const handleShuffleAll = () => {
    // Regenerate completely (new exercises)
    generateWorkout(false);
  };

  const handleSwapCircuitExercise = async (index) => {
    try {
      setLoading(true);
      const allExercises = await WorkoutGenerationService.getConditioningExercises('Circuit Item', null);
      const currentNames = new Set(circuitExercises.map(e => e.exercise_name));

      const available = allExercises.filter(ex => !currentNames.has(ex.exercise_name));
      if (available.length === 0) {
        Alert.alert('No Alternatives', 'No other exercises available.');
        setLoading(false);
        return;
      }

      const randomEx = available[Math.floor(Math.random() * available.length)];
      const newExercises = [...circuitExercises];
      newExercises[index] = randomEx;

      setCircuitExercises(newExercises);
      // We don't update 'workout' yet, just the local state for the UI
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // ... (Existing handlers: handleNextStep, Master Timer Loop, handleTogglePlay, handleReshuffle, handleCardPress, handleChangeForRandom, handleOpenVideo, handleSaveWorkout, handleFinish)

  // Helper to advance step
  const handleNextStep = useCallback(() => {
    if (!workout) return;

    // Determine timeline array
    const firstExercise = workout.exercises[0];
    const isCircuit = firstExercise?.circuit_timeline;
    const timeline = isCircuit ? firstExercise.circuit_timeline : workout.exercises;

    if (activeStepIndex < timeline.length - 1) {
      const nextIndex = activeStepIndex + 1;
      const nextStep = timeline[nextIndex];

      // 1. Update Index
      setActiveStepIndex(nextIndex);
      // 2. Reset Time for new step
      setStepTimeLeft(nextStep.duration_seconds || nextStep.duration || 30);

      // 3. Auto Scroll
      if (scrollViewRef.current) {
        // Approx card height 110px
        scrollViewRef.current.scrollTo({ y: nextIndex * 110, animated: true });
      }
    } else {
      // Finished
      setIsPlaying(false);
      setIsWorkoutComplete(true);
      Alert.alert("Workout Complete!", "Great job!");
    }
  }, [workout, activeStepIndex]);

  // --- MASTER TIMER LOOP ---
  // Skip timer for trigger sessions
  useEffect(() => {
    if (triggerWorkout && triggerWorkout.triggerSession) {
      // Disable timer for trigger sessions
      setIsPlaying(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    if (isPlaying && !isWorkoutComplete && workout && !isSetupMode) {
      timerRef.current = setInterval(() => {
        setStepTimeLeft((prev) => {
          // If time is up for current step
          if (prev <= 1) {
            handleNextStep(); // Trigger transition
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isPlaying, isWorkoutComplete, workout, handleNextStep, triggerWorkout, isSetupMode]);

  // --- HANDLERS ---
  const handleTogglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  const handleReshuffle = () => {
    // Can only reshuffle if we haven't really started or are paused at start
    if (activeStepIndex === 0) {
      generateWorkout(false);
    } else {
      Alert.alert("Reset?", "This will restart your current workout.", [
        { text: "Cancel" },
        { text: "Restart", onPress: () => generateWorkout(false) }
      ]);
    }
  };

  // Handle card press - show options modal
  const handleCardPress = (step, index) => {
    // Only allow clicking on work steps, not rest/prep
    if (step.step_type === 'rest' || step.step_type === 'prep') {
      return;
    }
    // Auto-pause when editing
    if (isPlaying) setIsPlaying(false);
    setSelectedStep(step);
    setSelectedStepIndex(index);
    setShowExerciseOptions(true);
  };

  // Handle change for random exercise
  const handleChangeForRandom = async () => {
    if (!selectedStep || selectedStepIndex === null || !workout) return;

    try {
      setLoading(true);
      setShowExerciseOptions(false);

      // Get all exercises of the same execution style
      const allExercises = await WorkoutGenerationService.getConditioningExercises(executionStyle, null);

      // Get current exercise names from the workout
      const firstExercise = workout.exercises[0];
      const currentExerciseNames = new Set();

      if (firstExercise?.circuit_timeline) {
        // Circuit mode - get all work step names
        firstExercise.circuit_timeline.forEach(step => {
          if (step.step_type === 'work') {
            currentExerciseNames.add(step.name);
          }
        });
      } else {
        // Single item mode
        workout.exercises.forEach(ex => {
          currentExerciseNames.add(ex.exercise_name);
        });
      }

      // Filter out exercises that are already in the workout
      const availableExercises = allExercises.filter(ex =>
        !currentExerciseNames.has(ex.exercise_name)
      );

      if (availableExercises.length === 0) {
        Alert.alert('No Alternatives', 'All available exercises are already in this workout.');
        setLoading(false);
        return;
      }

      // Pick a random exercise
      const randomExercise = availableExercises[Math.floor(Math.random() * availableExercises.length)];

      // Update the workout
      if (firstExercise?.circuit_timeline) {
        // Update circuit timeline
        const updatedTimeline = [...firstExercise.circuit_timeline];
        updatedTimeline[selectedStepIndex] = {
          ...updatedTimeline[selectedStepIndex],
          name: randomExercise.exercise_name,
          video_url: randomExercise.short_url,
          equipment: randomExercise.equipment
        };

        // Find which exercise index in circuit_exercises corresponds to this step
        // Count work steps before this index
        let workStepCount = 0;
        for (let i = 0; i < selectedStepIndex; i++) {
          if (updatedTimeline[i].step_type === 'work') {
            workStepCount++;
          }
        }

        const updatedCircuitExercises = [...firstExercise.circuit_exercises];
        if (workStepCount < updatedCircuitExercises.length) {
          updatedCircuitExercises[workStepCount] = randomExercise;
        }

        const updatedWorkout = {
          ...workout,
          exercises: [{
            ...firstExercise,
            circuit_timeline: updatedTimeline,
            circuit_exercises: updatedCircuitExercises
          }]
        };
        setWorkout(updatedWorkout);
      } else {
        // Single item mode
        const updatedExercises = [...workout.exercises];
        updatedExercises[selectedStepIndex] = {
          ...updatedExercises[selectedStepIndex],
          exercise_name: randomExercise.exercise_name,
          short_url: randomExercise.short_url,
          equipment: randomExercise.equipment
        };
        setWorkout({
          ...workout,
          exercises: updatedExercises
        });
      }

      Alert.alert('Exercise Changed', `Replaced with: ${randomExercise.exercise_name}`);
    } catch (error) {
      console.error('Error changing exercise:', error);
      Alert.alert('Error', 'Failed to change exercise. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Handle open video URL
  const handleOpenVideo = (stepOverride = null) => {
    // If called from button press (stepOverride is event object sometimes?), be careful.
    // In React Native onPress, it usually passes the event.
    // But if we call it as () => handleOpenVideo(step), it's fine.

    // Check if stepOverride is a synthetic event (users sometimes pass event by accident)
    const target = (stepOverride && stepOverride.video_url) ? stepOverride : selectedStep;

    if (target?.video_url || target?.short_url) {
      const url = target.video_url || target.short_url;
      Linking.openURL(url).catch(err => {
        console.error('Failed to open URL:', err);
        Alert.alert('Error', 'Could not open video URL.');
      });
    } else {
      Alert.alert('No Video', 'This exercise does not have a video URL.');
    }
    setShowExerciseOptions(false);
  };

  // Handle save workout
  const handleSaveWorkout = async () => {
    if (!workout || !userId) return;

    try {
      setLoading(true);

      // Format exercises for saving
      const exercisesToSave = workout.exercises.map(ex => {
        if (ex.circuit_timeline) {
          // Circuit workout - save the timeline structure
          return {
            exercise_name: ex.exercise_name || 'Circuit',
            category: 'circuit',
            circuit_timeline: ex.circuit_timeline,
            circuit_exercises: ex.circuit_exercises || [],
            sets: ex.sets || 3,
            execution_style: executionStyle
          };
        } else {
          // Single item workout
          return {
            exercise_name: ex.exercise_name,
            category: mode === 'mobility' ? 'mobility' : 'conditioning',
            duration: ex.duration,
            duration_seconds: ex.duration_seconds,
            short_url: ex.short_url,
            equipment: ex.equipment,
            execution_style: executionStyle
          };
        }
      });

      const workoutData = {
        user_id: userId,
        workout_name: workoutName || workout.workout_name || `${mode === 'mobility' ? 'Mobility' : 'Conditioning'} Workout`,
        workout_type: (triggerWorkout && triggerWorkout.triggerSession) ? 'trigger_session' : mode, // Force trigger_session type
        exercises: exercisesToSave,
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

      // Log to training_sessions (Consolidated Schema)
      await TrainingService.logSession(
        userId,
        new Date().toISOString().split('T')[0], // sessionDate
        workout.duration || 30, // duration (default to 30 if not tracked)
        'medium', // intensity
        '', // notes
        exercisesToSave, // exercises
        0, // volume (conditioning usually 0 load volume)
        workoutData.workout_name, // sessionName
        workoutData.workout_type // Pass the type!
      );

      // Handle program progression if applicable
      if (triggerWorkout?.isProgramWorkout && triggerWorkout?.phaseNumber && triggerWorkout?.workoutNumber) {
        console.log('🔥 [PROGRAM] Completing program workout stage:', {
          phase: triggerWorkout.phaseNumber,
          workout: triggerWorkout.workoutNumber
        });
        await FoundationProgramService.completeWorkout(
          userId,
          triggerWorkout.phaseNumber,
          triggerWorkout.workoutNumber
        );
      }

      Alert.alert("Success", "Workout saved!");
      await refreshData(); // Refresh user stats/workouts (UserContext)
      dataRefreshManager.refreshScreen('Training'); // Refresh Training lists
      setShowSaveModal(false);
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('MainTabs', { screen: 'Training' });
      }
    } catch (error) {
      console.error('Error saving workout:', error);
      Alert.alert("Error", "Failed to save workout. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Handle finish - show save option
  const handleFinish = () => {
    setWorkoutName(workout?.workout_name || '');
    setShowSaveModal(true);
  };

  // --- RENDERERS ---

  if (loading || (!userId && !triggerWorkout)) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: isDarkMode ? '#121212' : '#FFFFFF' }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#F59E0B" />
          <Text style={[styles.loadingText, { color: isDarkMode ? '#888' : '#666' }]}>
            {triggerWorkout ? 'Loading Trigger Session...' : `Building your ${mode} session...`}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!workout) return null;

  // Check if this is a trigger session (no timers)
  const isTriggerSession = triggerWorkout && triggerWorkout.triggerSession;

  // Extract the timeline if it exists (Circuit Mode), otherwise treat exercises as a simple list
  const firstExercise = workout.exercises && workout.exercises.length > 0 ? workout.exercises[0] : null;
  const isCircuitMode = firstExercise && (firstExercise.circuit_timeline || executionStyle === 'Circuit Item');
  const displayList = isCircuitMode && firstExercise?.circuit_timeline
    ? firstExercise.circuit_timeline
    : workout.exercises.map(ex => ({
      ...ex,
      step_type: 'work',
      duration: ex.duration_seconds || (duration * 60), // Fallback for single item
      block_name: ex.block_name !== ex.exercise_name ? (ex.block_name || ex.exercise_name) : null,
      name: ex.exercise_name,
      duration_note: ex.duration || ex.reps || ex.duration_note // Store the Duration field as a note for single item
    }));

  // --- SETUP MODE RENDERER ---
  if (isSetupMode) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: isDarkMode ? '#121212' : '#FFFFFF' }]}>
        <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} />
        <View style={[styles.header, { borderBottomColor: isDarkMode ? '#222' : '#E0E0E0' }]}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="close" size={24} color={isDarkMode ? "#FFF" : "#000"} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>Circuit Setup</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView style={styles.scrollView} contentContainerStyle={{ padding: 20 }}>
          {/* Difficulty Selector */}
          <Text style={[styles.sectionTitle, { color: isDarkMode ? '#FFF' : '#000', marginBottom: 12 }]}>Intensity</Text>
          <View style={styles.difficultyContainer}>
            {['easy', 'medium', 'high'].map((diff) => (
              <TouchableOpacity
                key={diff}
                style={[
                  styles.difficultyButton,
                  circuitDifficulty === diff && styles.difficultyButtonActive,
                  { borderColor: isDarkMode ? '#333' : '#E0E0E0' }
                ]}
                onPress={() => handleDifficultyChange(diff)}
              >
                <Text style={[
                  styles.difficultyText,
                  circuitDifficulty === diff && styles.difficultyTextActive,
                  { color: isDarkMode ? '#888' : '#666' }
                ]}>
                  {diff.toUpperCase()}
                </Text>
                <Text style={[styles.difficultySub, { color: isDarkMode ? '#666' : '#999' }]}>
                  {diff === 'easy' ? '20s / 40s' : diff === 'medium' ? '30s / 30s' : '40s / 20s'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Exercises List */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 12 }}>
            <Text style={[styles.sectionTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>Exercises (4)</Text>
            <TouchableOpacity onPress={handleShuffleAll}>
              <Text style={{ color: '#F59E0B', fontWeight: '600' }}>Shuffle All</Text>
            </TouchableOpacity>
          </View>

          {circuitExercises.map((ex, i) => (
            <View
              key={i}
              style={[styles.setupCard, { backgroundColor: isDarkMode ? '#1E1E1E' : '#F5F5F5' }]}
            >
              <TouchableOpacity
                style={{ flex: 1 }}
                onPress={() => handleSwapCircuitExercise(i)}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.setupCardTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>{ex.exercise_name}</Text>
                    <Text style={{ color: isDarkMode ? '#888' : '#666', fontSize: 12 }}>{ex.equipment || 'No Equipment'}</Text>
                  </View>
                  <Ionicons name="swap-vertical" size={20} color="#F59E0B" style={{ marginRight: 12 }} />
                </View>
              </TouchableOpacity>

              {(ex.short_url || ex.video_url) && (
                <TouchableOpacity
                  style={[styles.videoButton, { borderColor: isDarkMode ? '#333' : '#E0E0E0' }]}
                  onPress={() => {
                    const url = ex.short_url || ex.video_url;
                    Linking.openURL(url).catch(err => Alert.alert('Error', 'Could not open video'));
                  }}
                >
                  <Ionicons name="logo-youtube" size={24} color="#FF0000" />
                </TouchableOpacity>
              )}
            </View>
          ))}

          {/* Start Button */}
          <TouchableOpacity
            style={styles.startButton}
            onPress={handleStartCircuit}
          >
            <Text style={styles.startButtonText}>START CIRCUIT</Text>
          </TouchableOpacity>

        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDarkMode ? '#121212' : '#FFFFFF' }]}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} />

      {/* Header */}
      <View style={[styles.header, { borderBottomColor: isDarkMode ? '#222' : '#E0E0E0' }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={isDarkMode ? "#FFF" : "#000"} />
        </TouchableOpacity>
        <View>
          <Text style={[styles.headerTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>
            {isPlaying ? 'Session Active' : (workout?.workout_name || 'Conditioning')}
          </Text>
          <Text style={[styles.headerSub, { color: isDarkMode ? '#888' : '#666' }]}>
            {workout.estimated_duration || duration} Mins • {workout.difficulty || intensity || 'Medium'}
          </Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      {/* Main Timeline List */}
      <ScrollView
        ref={scrollViewRef}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Instructions if at start */}
        {activeStepIndex === 0 && !isPlaying && (
          <View style={[
            styles.infoBox,
            {
              backgroundColor: isDarkMode ? '#1E1E1E' : '#F5F5F5',
              borderLeftColor: '#F59E0B',
            }
          ]}>
            <Text style={[styles.infoTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>
              {workout.workout_name}
            </Text>
            {triggerWorkout ? (
              <Text style={[styles.infoDesc, { color: isDarkMode ? '#AAA' : '#666' }]}>
                {(triggerWorkout.phaseNumber === 4 && triggerWorkout.isPerformance) ? (
                  triggerWorkout.workoutNumber === 1 ? (
                    "Complete the 3 exercises for 4 rounds before finishing with a 15 min Treadmill.\n\n" +
                    "If form breaks, stop, regroup and attempt again with good form.\n\n" +
                    "Treadmill Details:\n" +
                    "• 2-4 mins warm up pace\n" +
                    "• 30 second sprints (High Intensity)\n" +
                    "• Low Intensity: as long as needed to perform next 30 second sprint. Continue until the 15 minutes is up.\n\n" +
                    "Tap 'Start' to begin the timer. You can pause or swap exercises at any time.\n\n"
                  ) : (
                    "Perform the following Kettlebell Complex as a circuit. Complete each move for the specified reps with minimal rest between exercises, and rest 20-30 seconds between rounds. Repeat for 4 rounds."
                  )
                ) : (
                  "Complete 2 rounds of 10-20 reps for each exercise as a superset.\n\nTap 'Start' to begin the timer. You can pause or swap exercises at any time."
                )}
              </Text>
            ) : (
              <Text style={[styles.infoDesc, { color: isDarkMode ? '#AAA' : '#666' }]}>
                Review the exercises below. Tap 'Start' to begin the timer.
                You can pause or swap exercises at any time.
              </Text>
            )}
          </View>
        )}

        {displayList.map((step, index) => {
          // For trigger sessions, show all exercises without active/completed states
          const isTriggerSession = triggerWorkout && triggerWorkout.triggerSession;
          return (
            <React.Fragment key={index}>
              <TimelineStepCard
                index={index}
                step={step}
                isPrepMode={isTriggerSession ? false : (!isPlaying && activeStepIndex === 0)} // Visual mode check
                isActive={isTriggerSession ? false : (!isWorkoutComplete && index === activeStepIndex)}
                isCompleted={isTriggerSession ? false : (index < activeStepIndex)}
                timeLeft={isTriggerSession ? null : stepTimeLeft} // No timer for trigger sessions
                onCardPress={handleCardPress}
                onVideoPress={handleOpenVideo}
                showStopwatch={false} // No stopwatch for trigger sessions
                isDarkMode={isDarkMode}
                colors={colors}
                hideTimer={isTriggerSession} // Hide timer display
              />
            </React.Fragment>
          );
        })}

        {isWorkoutComplete && (
          <View style={styles.finishBadge}>
            <Ionicons name="checkmark-circle" size={48} color="#4ADE80" />
            <Text style={[styles.finishText, { color: '#4ADE80' }]}>Session Complete</Text>
          </View>
        )}

        {/* Bottom Spacer */}
        <View style={{ height: 120 }} />
      </ScrollView>

      {/* Save Workout Modal */}
      <Modal
        visible={showSaveModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowSaveModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowSaveModal(false)}
        >
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: isDarkMode ? '#1E1E1E' : '#FFFFFF',
                borderColor: isDarkMode ? '#333' : '#E0E0E0',
              }
            ]}
            onStartShouldSetResponder={() => true}
          >
            <Text style={[styles.modalTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>
              Save Workout
            </Text>

            <TextInput
              style={[
                styles.saveInput,
                {
                  backgroundColor: isDarkMode ? '#252525' : '#F5F5F5',
                  borderColor: isDarkMode ? '#333' : '#E0E0E0',
                  color: isDarkMode ? '#FFF' : '#000',
                }
              ]}
              placeholder="Workout Name"
              placeholderTextColor={isDarkMode ? '#888' : '#999'}
              value={workoutName}
              onChangeText={setWorkoutName}
              autoFocus
            />

            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 20 }}
              onPress={() => setIsFavorited(!isFavorited)}
            >
              <Ionicons
                name={isFavorited ? "star" : "star-outline"}
                size={24}
                color="#F59E0B"
              />
              <Text style={{ marginLeft: 8, color: isDarkMode ? '#FFF' : '#000' }}>
                Add to Favorites
              </Text>
            </TouchableOpacity>

            <View style={styles.saveModalButtons}>
              <TouchableOpacity
                style={[styles.saveButton, { backgroundColor: '#F59E0B' }]}
                onPress={handleSaveWorkout}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={styles.saveButtonText}>Save & Finish</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.saveButton,
                  styles.modalCancel,
                  {
                    backgroundColor: isDarkMode ? '#333' : '#E0E0E0',
                    borderColor: isDarkMode ? '#444' : '#CCC',
                  }
                ]}
                onPress={() => {
                  setShowSaveModal(false);
                  if (navigation.canGoBack()) {
                    navigation.goBack();
                  } else {
                    navigation.navigate('MainTabs', { screen: 'Training' });
                  }
                }}
              >
                <Text style={[styles.modalCancelText, { color: isDarkMode ? '#AAA' : '#666' }]}>
                  Don't Save
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Exercise Options Modal */}
      <Modal
        visible={showExerciseOptions}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowExerciseOptions(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowExerciseOptions(false)}
        >
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: isDarkMode ? '#1E1E1E' : '#FFFFFF',
                borderColor: isDarkMode ? '#333' : '#E0E0E0',
              }
            ]}
            onStartShouldSetResponder={() => true}
          >
            <Text style={[styles.modalTitle, { color: isDarkMode ? '#FFF' : '#000' }]}>
              {selectedStep?.name || 'Exercise Options'}
            </Text>

            <TouchableOpacity
              style={[
                styles.modalOption,
                {
                  backgroundColor: isDarkMode ? '#252525' : '#F5F5F5',
                  borderColor: isDarkMode ? '#333' : '#E0E0E0',
                }
              ]}
              onPress={handleChangeForRandom}
            >
              <Ionicons name="shuffle" size={24} color="#F59E0B" />
              <Text style={[styles.modalOptionText, { color: isDarkMode ? '#FFF' : '#000' }]}>
                Change for Random
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modalOption,
                {
                  backgroundColor: isDarkMode ? '#252525' : '#F5F5F5',
                  borderColor: isDarkMode ? '#333' : '#E0E0E0',
                },
                !(selectedStep?.video_url || selectedStep?.short_url) && styles.modalOptionDisabled
              ]}
              onPress={handleOpenVideo}
              disabled={!(selectedStep?.video_url || selectedStep?.short_url)}
            >
              <Ionicons
                name="logo-youtube"
                size={24}
                color={selectedStep?.video_url || selectedStep?.short_url ? "#FF0000" : (isDarkMode ? "#666" : "#999")}
              />
              <Text style={[
                styles.modalOptionText,
                { color: isDarkMode ? '#FFF' : '#000' },
                !(selectedStep?.video_url || selectedStep?.short_url) && styles.modalOptionTextDisabled
              ]}>
                Watch Video
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modalOption,
                styles.modalCancel,
                {
                  backgroundColor: isDarkMode ? '#333' : '#E0E0E0',
                  borderColor: isDarkMode ? '#444' : '#CCC',
                }
              ]}
              onPress={() => setShowExerciseOptions(false)}
            >
              <Text style={[styles.modalCancelText, { color: isDarkMode ? '#AAA' : '#666' }]}>
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Sticky Footer */}
      <View style={[
        styles.footer,
        {
          backgroundColor: isDarkMode ? 'rgba(18,18,18,0.98)' : 'rgba(255,255,255,0.98)',
          borderTopColor: isDarkMode ? '#222' : '#E0E0E0',
        }
      ]}>
        {/* For trigger sessions, only show finish button */}
        {isTriggerSession ? (
          <TouchableOpacity
            style={[styles.mainBtn, styles.finishBtn, { flex: 1 }]}
            onPress={handleFinish}
          >
            <Ionicons
              name="checkmark-circle"
              size={24}
              color="#FFF"
            />
            <Text style={[styles.mainBtnText, { color: '#FFF', marginLeft: 8 }]}>
              FINISH & SAVE
            </Text>
          </TouchableOpacity>
        ) : (
          <>
            {!isWorkoutComplete ? (
              <>


                {/* Main Play/Pause Button */}
                <TouchableOpacity
                  style={[
                    styles.mainBtn,
                    isPlaying ? styles.pauseBtn : styles.startBtn,
                    {
                      backgroundColor: isPlaying
                        ? (isDarkMode ? '#333' : '#E0E0E0')
                        : '#F59E0B',
                      borderColor: isPlaying ? (isDarkMode ? '#555' : '#CCC') : 'transparent',
                    }
                  ]}
                  onPress={handleTogglePlay}
                >
                  <Ionicons
                    name={isPlaying ? "pause" : "play"}
                    size={24}
                    color={isPlaying ? (isDarkMode ? "#FFF" : "#000") : "#000"}
                  />
                  <Text style={[
                    styles.mainBtnText,
                    { color: isPlaying ? (isDarkMode ? '#FFF' : '#000') : '#000' }
                  ]}>
                    {isPlaying ? "PAUSE WORKOUT" : (activeStepIndex > 0 ? "RESUME" : "START WORKOUT")}
                  </Text>
                </TouchableOpacity>

                {/* Finish Button */}
                <TouchableOpacity
                  style={[
                    styles.finishBtnSmall,
                    {
                      backgroundColor: isDarkMode ? '#333' : '#E0E0E0',
                      borderColor: isDarkMode ? '#555' : '#CCC',
                    }
                  ]}
                  onPress={handleFinish}
                >
                  <Ionicons
                    name="checkmark-circle"
                    size={20}
                    color={isDarkMode ? "#FFF" : "#000"}
                  />
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={[styles.mainBtn, styles.finishBtn, { backgroundColor: '#4ADE80' }]}
                onPress={handleFinish}
              >
                <Text style={[styles.mainBtnText, { color: '#FFF' }]}>FINISH & SAVE</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </View>

    </SafeAreaView>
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
  loadingText: {
    color: '#888',
    marginTop: 12,
    fontSize: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  headerSub: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100, // Space for footer
  },
  infoBox: {
    margin: 16,
    padding: 16,
    borderRadius: 12,
    borderLeftWidth: 4,
  },
  infoTitle: {
    fontWeight: 'bold',
    fontSize: 16,
    marginBottom: 4,
  },
  infoDesc: {
    fontSize: 13,
    lineHeight: 18,
  },

  // Card Styles
  card: {
    borderRadius: 12,
    marginBottom: 12,
    padding: 16,
    borderWidth: 1,
    opacity: 0.6, // Default inactive opacity
  },
  activeCard: {
    borderColor: '#F59E0B',
    opacity: 1,
    transform: [{ scale: 1.02 }], // Slight pop
  },
  completedCard: {
    opacity: 0.4,
  },
  restCard: {
    borderColor: '#4ADE80',
    opacity: 1,
  },

  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardInfo: {
    flex: 1,
  },
  stepType: {
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  textAccent: {
    color: '#F59E0B',
  },
  textRest: {
    color: '#4ADE80',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  textStrike: {
    textDecorationLine: 'line-through',
  },
  durationNoteText: {
    fontSize: 16,
    marginTop: 6,
    fontStyle: 'italic',
  },
  equipmentText: {
    fontSize: 15,
    marginTop: 4,
  },

  timerContainer: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingLeft: 12,
  },
  timerText: {
    fontSize: 24,
    fontWeight: 'bold',
    fontVariant: ['tabular-nums'], // Fixed width numbers prevents jitter
  },
  textHigh: {
    color: '#F59E0B',
  },
  playPauseBtn: {
    marginTop: 4,
  },

  progressBarBg: {
    height: 4,
    borderRadius: 2,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 2,
  },

  finishBadge: {
    alignItems: 'center',
    marginTop: 30,
    marginBottom: 30,
  },
  finishText: {
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 10,
  },

  // Footer
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 20,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  reshuffleBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  mainBtn: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 30,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  startBtn: {
    backgroundColor: '#F59E0B',
  },
  pauseBtn: {
    backgroundColor: '#333',
    borderWidth: 1,
    borderColor: '#555',
  },
  finishBtn: {
    backgroundColor: '#4ADE80',
  },
  finishBtnSmall: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  mainBtnText: {
    color: '#000',
    fontSize: 18,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  // Stopwatch Card Styles
  stopwatchCard: {
    borderColor: '#F59E0B',
    marginTop: 8,
    marginBottom: 12,
  },
  stopwatchHeader: {
    alignItems: 'center',
    marginBottom: 8,
  },
  stopwatchLabel: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  stopwatchTimeContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    paddingVertical: 12,
  },
  stopwatchTime: {
    color: '#F59E0B',
    fontSize: 48,
    fontWeight: 'bold',
    fontVariant: ['tabular-nums'],
    letterSpacing: 2,
    textShadowColor: 'rgba(245, 158, 11, 0.3)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  stopwatchControls: {
    flexDirection: 'row',
    gap: 12,
  },
  stopwatchButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
  },
  startStopButton: {
    backgroundColor: '#F59E0B',
  },
  resetButton: {
    borderWidth: 1,
  },
  stopwatchButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    borderRadius: 16,
    padding: 24,
    width: '80%',
    maxWidth: 400,
    borderWidth: 1,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 12,
    borderWidth: 1,
  },
  modalOptionText: {
    fontSize: 16,
    marginLeft: 12,
    fontWeight: '500',
  },
  modalOptionTextDisabled: {
    opacity: 0.5,
  },
  modalOptionDisabled: {
    opacity: 0.5,
  },
  modalCancel: {
    marginTop: 8,
  },
  modalCancelText: {
    fontSize: 16,
    textAlign: 'center',
  },
  saveInput: {
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 16,
    fontSize: 16,
  },
  saveModalButtons: {
    marginTop: 8,
  },
  saveButton: {
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 12,
  },
  saveButtonText: {
    color: '#000',
    fontSize: 16,
    fontWeight: 'bold',
  },
  // Setup Mode Styles
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  difficultyContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  difficultyButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  difficultyButtonActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderColor: '#F59E0B',
  },
  difficultyText: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  difficultyTextActive: {
    color: '#F59E0B',
  },
  difficultySub: {
    fontSize: 10,
  },
  setupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  setupCardTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  videoButton: {
    padding: 8,
    marginLeft: 8,
    borderLeftWidth: 1,
  },
  startButton: {
    backgroundColor: '#F59E0B',
    paddingVertical: 18,
    borderRadius: 30,
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 40,
  },
  startButtonText: {
    color: '#000',
    fontSize: 18,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
});
