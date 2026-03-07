import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TouchableOpacity, 
  ScrollView, 
  ActivityIndicator, 
  Alert,
  SafeAreaView,
  Dimensions,
  StatusBar,
  Modal,
  Linking
} from 'react-native';
import { WorkoutGenerationService } from './WorkoutGenerationService';
import { Ionicons } from '@expo/vector-icons'; 
import { useNavigation, useRoute } from '@react-navigation/native';

// --- COMPONENT: VISUAL CARD (DUMB COMPONENT) ---
// This component no longer runs its own timer. It simply displays what the parent tells it.
const TimelineStepCard = ({ step, isActive, isCompleted, isPrepMode, timeLeft, onOptions }) => {
  
  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isRest = step.step_type === 'rest';
  const isPrepStep = step.step_type === 'prep';
  
  // Interaction allowed only if NOT a rest/prep step AND (either we haven't started OR it's the active card)
  const isClickable = !isRest && !isPrepStep && (isPrepMode || isActive); 

  // Determine border/background styles based on state
  const getCardStyle = () => {
    if (isPrepStep) return [styles.card, styles.prepCard, isActive && styles.activePrepCard];
    if (isRest) return [styles.card, styles.restCard, isActive && styles.activeRestCard];
    if (isActive) return [styles.card, styles.activeCard];
    if (isCompleted) return [styles.card, styles.completedCard];
    return styles.card;
  };

  // Determine progress bar width
  const progressPercent = isActive 
    ? Math.min(100, Math.max(0, (timeLeft / (step.duration || 1)) * 100)) 
    : (isCompleted ? 0 : 100);

  return (
    <TouchableOpacity 
      activeOpacity={isClickable ? 0.7 : 1}
      onPress={() => isClickable && onOptions(step)}
      style={getCardStyle()}
    >
      <View style={styles.cardHeader}>
        <View style={styles.cardInfo}>
          <Text style={[styles.stepType, isRest ? styles.textRest : styles.textAccent]}>
            {step.block_name || (isRest ? 'REST' : 'WORK')}
          </Text>
          <Text style={[styles.cardTitle, isCompleted && styles.textStrike]}>
            {step.name}
          </Text>
          
          {/* Equipment Tag */}
          {!isRest && !isPrepStep && (
            <View style={styles.equipRow}>
               {step.equipment && step.equipment !== 'None' ? (
                 <>
                   <Ionicons name="barbell-outline" size={12} color="#888" />
                   <Text style={styles.equipmentText}>{step.equipment}</Text>
                 </>
               ) : (
                 <>
                   <Ionicons name="body-outline" size={12} color="#888" />
                   <Text style={styles.equipmentText}>Bodyweight</Text>
                 </>
               )}
            </View>
          )}
        </View>
        
        <View style={styles.rightContainer}>
          {/* Display dynamic timeLeft if active, otherwise static duration */}
          <Text style={[
            styles.timerText, 
            isActive && !isRest && !isPrepStep ? styles.textHigh : null,
            isRest && styles.textRest
          ]}>
            {formatTime(isActive ? timeLeft : step.duration)}
          </Text>
          
          {/* Edit Button Hint */}
          {isClickable && (
             <View style={styles.optionsBtn}>
               <Ionicons name="ellipsis-horizontal-circle" size={24} color="#666" />
             </View>
          )}
        </View>
      </View>

      {/* Progress Bar (Controlled by Parent Time) */}
      {isActive && (
        <View style={styles.progressBarBg}>
          <View 
            style={[
              styles.progressBarFill, 
              { 
                width: `${progressPercent}%`,
                backgroundColor: isRest ? '#4ADE80' : (isPrepStep ? '#FFF' : '#F59E0B') 
              }
            ]} 
          />
        </View>
      )}
    </TouchableOpacity>
  );
};

// --- MAIN SCREEN ---
export default function ConditioningWorkoutScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  
  const { 
    userId = 'user_123', 
    mode = 'conditioning', 
    executionStyle = 'Circuit', 
    intensity = 'medium', 
    duration = 20,
    focusAreas = null 
  } = route.params || {};

  const [workout, setWorkout] = useState(null);
  const [loading, setLoading] = useState(true);
  
  // --- MASTER STATE ---
  const [isPlaying, setIsPlaying] = useState(false); // Timer running?
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [stepTimeLeft, setStepTimeLeft] = useState(0);
  const [isWorkoutComplete, setIsWorkoutComplete] = useState(false);
  
  // UI State
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedStep, setSelectedStep] = useState(null);
  const scrollViewRef = useRef(null);
  const timerRef = useRef(null);

  // --- 1. GENERATION ---
  const generateWorkout = useCallback(async () => {
    setLoading(true);
    setIsPlaying(false); // Ensure paused on regen
    setActiveStepIndex(0);
    setIsWorkoutComplete(false);
    
    try {
      let generated;
      if (mode === 'mobility') {
        generated = await WorkoutGenerationService.generateMobilityWorkout(userId, focusAreas, duration);
      } else {
        generated = await WorkoutGenerationService.generateConditioningWorkout(userId, executionStyle, intensity, duration);
      }
      
      setWorkout(generated);
      
      // Initialize timer for the first step (Step 0 - Get Ready)
      if (generated && generated.exercises && generated.exercises[0].circuit_timeline) {
          setStepTimeLeft(generated.exercises[0].circuit_timeline[0].duration);
      } else if (generated && generated.exercises) {
          setStepTimeLeft(generated.exercises[0].duration_seconds || 60);
      }

    } catch (error) {
      console.error("Gen Error:", error);
      Alert.alert("Error", "Could not generate workout. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [userId, mode, executionStyle, intensity, duration, focusAreas]);

  useEffect(() => {
    generateWorkout();
  }, [generateWorkout]);

  // --- 2. MASTER TIMER LOOP ---
  useEffect(() => {
    if (isPlaying && !isWorkoutComplete && workout) {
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
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [isPlaying, isWorkoutComplete, workout, activeStepIndex]); // Dependencies critical

  // Helper to advance step
  const handleNextStep = () => {
    // Determine timeline array
    const isCircuit = workout.exercises[0].category === 'circuit';
    const timeline = isCircuit ? workout.exercises[0].circuit_timeline : workout.exercises;

    if (activeStepIndex < timeline.length - 1) {
      const nextIndex = activeStepIndex + 1;
      const nextStep = timeline[nextIndex];
      
      // 1. Update Index
      setActiveStepIndex(nextIndex);
      // 2. Reset Time for new step
      // Use explicit duration_seconds if available, else duration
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
  };

  // --- ACTIONS ---
  const handleTogglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  const handleReshuffle = () => {
      // Can only reshuffle if we haven't really started or are paused at start
      if(activeStepIndex === 0) {
          generateWorkout();
      } else {
          Alert.alert("Reset?", "This will restart your current workout.", [
              { text: "Cancel" },
              { text: "Restart", onPress: generateWorkout }
          ]);
      }
  };

  const handleOptions = (step) => {
    if (isPlaying) setIsPlaying(false); // Auto-pause when editing
    setSelectedStep(step);
    setModalVisible(true);
  };

  // Swap Logic
  const handleSwapExercise = async (forceBodyweight = false) => {
    setModalVisible(false);
    if (!selectedStep || !workout) return;

    setLoading(true);
    const oldName = selectedStep.name;
    const isCircuit = workout.exercises[0].category === 'circuit';
    
    const currentNames = isCircuit 
        ? workout.exercises[0].circuit_exercises.map(e => e.exercise_name)
        : workout.exercises.map(e => e.exercise_name);

    const newExercise = await WorkoutGenerationService.getReplacementConditioningExercise(
        currentNames, 
        workout.equipment_needed,
        forceBodyweight 
    );

    setLoading(false);

    if (!newExercise) {
        Alert.alert("No Alternative", "Could not find a suitable replacement exercise.");
        return;
    }

    // Update Workout State
    setWorkout(prev => {
        const newWorkout = JSON.parse(JSON.stringify(prev)); 
        
        if (isCircuit) {
            // Update Summary
            const exIndex = newWorkout.exercises[0].circuit_exercises.findIndex(e => e.exercise_name === oldName);
            if (exIndex !== -1) newWorkout.exercises[0].circuit_exercises[exIndex] = newExercise;

            // Update Timeline (Replace all instances)
            newWorkout.exercises[0].circuit_timeline = newWorkout.exercises[0].circuit_timeline.map(step => {
                if (step.name === oldName) {
                    // Preserve step duration, only swap exercise details
                    return {
                        ...step,
                        name: newExercise.exercise_name,
                        video_url: newExercise.short_url,
                        equipment: newExercise.equipment
                    };
                }
                return step;
            });
        } else {
            // Single Item
            const index = newWorkout.exercises.findIndex(e => e.exercise_name === oldName);
            if (index !== -1) {
                newWorkout.exercises[index] = {
                    ...newWorkout.exercises[index],
                    ...newExercise,
                    exercise_name: newExercise.exercise_name,
                    video_url: newExercise.short_url,
                    equipment: newExercise.equipment
                };
            }
        }
        return newWorkout;
    });
  };

  const handleOpenVideo = () => {
    setModalVisible(false);
    if (selectedStep?.video_url) {
        Linking.openURL(selectedStep.video_url).catch(() => {
            Alert.alert("Error", "Could not open video link.");
        });
    } else {
        Alert.alert("No Video", "No video link available for this exercise.");
    }
  };

  // --- RENDER ---
  if (loading && !workout) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#F59E0B" />
          <Text style={styles.loadingText}>Building Session...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!workout) return null;

  const isCircuit = workout.exercises[0].category === 'circuit';
  const timeline = isCircuit ? workout.exercises[0].circuit_timeline : workout.exercises;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      
      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color="#FFF" />
        </TouchableOpacity>
        <View>
          <Text style={styles.headerTitle}>
            {isPlaying ? 'Workout Active' : 'Ready?'}
          </Text>
          <Text style={styles.headerSub}>{workout.estimated_duration} Mins • {intensity}</Text>
        </View>
        <TouchableOpacity onPress={handleReshuffle}>
            <Ionicons name="shuffle" size={24} color={activeStepIndex === 0 ? "#F59E0B" : "#444"} />
        </TouchableOpacity>
      </View>

      {/* EXERCISE LIST */}
      <ScrollView 
        ref={scrollViewRef}
        style={styles.scrollView} 
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Instructions if at start */}
        {activeStepIndex === 0 && !isPlaying && (
            <View style={styles.infoBox}>
                <Text style={styles.infoTitle}>{workout.workout_name}</Text>
                <Text style={styles.infoDesc}>
                    Review the exercises below. Tap 'Start' to begin the timer. 
                    You can pause or swap exercises at any time.
                </Text>
            </View>
        )}

        {timeline.map((step, index) => (
          <TimelineStepCard
            key={index}
            index={index}
            step={step}
            isPrepMode={!isPlaying && activeStepIndex === 0} // Visual mode check
            isActive={index === activeStepIndex}
            isCompleted={index < activeStepIndex}
            timeLeft={stepTimeLeft} // Pass down the master time
            onOptions={handleOptions}
          />
        ))}

        {/* Bottom Spacer */}
        <View style={{ height: 120 }} />
      </ScrollView>

      {/* STICKY FOOTER */}
      <View style={styles.footer}>
        {!isWorkoutComplete ? (
            <TouchableOpacity 
                style={[styles.mainBtn, isPlaying ? styles.pauseBtn : styles.startBtn]} 
                onPress={handleTogglePlay}
            >
                <Ionicons name={isPlaying ? "pause" : "play"} size={24} color={isPlaying ? "#FFF" : "#000"} />
                <Text style={[styles.mainBtnText, isPlaying && { color: '#FFF' }]}>
                    {isPlaying ? "PAUSE WORKOUT" : (activeStepIndex > 0 ? "RESUME" : "START WORKOUT")}
                </Text>
            </TouchableOpacity>
        ) : (
            <TouchableOpacity 
                style={[styles.mainBtn, styles.finishBtn]} 
                onPress={() => navigation.goBack()}
            >
                <Text style={[styles.mainBtnText, { color: '#FFF' }]}>FINISH & SAVE</Text>
            </TouchableOpacity>
        )}
      </View>

      {/* OPTIONS MODAL */}
      <Modal
        transparent={true}
        visible={modalVisible}
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <TouchableOpacity 
            style={styles.modalOverlay} 
            activeOpacity={1} 
            onPress={() => setModalVisible(false)}
        >
            <View style={styles.modalContent}>
                <Text style={styles.modalTitle}>{selectedStep?.name}</Text>
                
                <TouchableOpacity style={styles.modalOption} onPress={handleOpenVideo}>
                    <View style={styles.modalIconBg}>
                        <Ionicons name="logo-youtube" size={20} color="#F59E0B" />
                    </View>
                    <Text style={styles.modalOptionText}>Open Video Link</Text>
                </TouchableOpacity>
                
                <TouchableOpacity style={styles.modalOption} onPress={() => handleSwapExercise(false)}>
                    <View style={styles.modalIconBg}>
                        <Ionicons name="shuffle" size={20} color="#F59E0B" />
                    </View>
                    <Text style={styles.modalOptionText}>Swap Exercise (Random)</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.modalOption} onPress={() => handleSwapExercise(true)}>
                    <View style={styles.modalIconBg}>
                        <Ionicons name="body" size={20} color="#F59E0B" />
                    </View>
                    <Text style={styles.modalOptionText}>Swap for Bodyweight</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.modalClose} onPress={() => setModalVisible(false)}>
                    <Text style={styles.modalCloseText}>Close</Text>
                </TouchableOpacity>
            </View>
        </TouchableOpacity>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#121212' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#888', marginTop: 12 },
  
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderColor: '#222',
    backgroundColor: '#121212',
  },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold' },
  headerSub: { color: '#888', fontSize: 12 },

  infoBox: {
    backgroundColor: '#1E1E1E',
    margin: 16,
    padding: 16,
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#F59E0B',
  },
  infoTitle: { color: '#FFF', fontWeight: 'bold', fontSize: 16, marginBottom: 4 },
  infoDesc: { color: '#AAA', fontSize: 13, lineHeight: 18 },

  scrollView: { flex: 1 },
  scrollContent: { paddingBottom: 40 },

  // CARD STYLES
  card: {
    backgroundColor: '#1E1E1E',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#333',
  },
  restCard: { backgroundColor: '#1A2E1E', borderColor: '#1E3E25' },
  prepCard: { backgroundColor: '#222', borderStyle: 'dashed', borderColor: '#444' },
  
  activeCard: {
    backgroundColor: '#252525',
    borderColor: '#F59E0B',
    transform: [{ scale: 1.02 }],
    shadowColor: "#F59E0B",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  activePrepCard: {
    borderColor: '#FFF',
    backgroundColor: '#333',
  },
  activeRestCard: {
    borderColor: '#4ADE80',
    backgroundColor: '#1F3A25',
  },
  completedCard: { opacity: 0.4 },

  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepType: { fontSize: 10, fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
  textAccent: { color: '#F59E0B' },
  textRest: { color: '#4ADE80' },
  
  cardTitle: { color: '#FFF', fontSize: 16, fontWeight: '600', maxWidth: '85%' },
  textStrike: { textDecorationLine: 'line-through', color: '#888' },

  equipRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  equipmentText: { color: '#888', fontSize: 12, marginLeft: 6 },

  rightContainer: { alignItems: 'flex-end' },
  timerText: { fontSize: 20, fontWeight: 'bold', color: '#FFF', fontVariant: ['tabular-nums'] },
  textHigh: { color: '#F59E0B', fontSize: 24 },
  
  optionsBtn: { padding: 4, marginTop: 4 },

  progressBarBg: { height: 4, backgroundColor: '#333', borderRadius: 2, marginTop: 12 },
  progressBarFill: { height: '100%', borderRadius: 2 },

  // FOOTER
  footer: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    padding: 20,
    backgroundColor: 'rgba(18,18,18,0.98)',
    borderTopWidth: 1, borderColor: '#222',
  },
  mainBtn: {
    paddingVertical: 16,
    borderRadius: 30,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  startBtn: { backgroundColor: '#F59E0B' },
  pauseBtn: { backgroundColor: '#333', borderWidth: 1, borderColor: '#555' },
  finishBtn: { backgroundColor: '#4ADE80' },
  
  mainBtnText: { color: '#000', fontSize: 18, fontWeight: 'bold', letterSpacing: 0.5 },

  // FINISH
  finishBadge: { alignItems: 'center', marginTop: 40 },
  finishText: { color: '#FFF', fontSize: 22, fontWeight: 'bold', marginVertical: 16 },
  finishBtnMain: { backgroundColor: '#F59E0B', paddingHorizontal: 40, paddingVertical: 14, borderRadius: 30 },
  finishBtnText: { color: '#000', fontWeight: 'bold', fontSize: 16 },

  // MODAL
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#1E1E1E', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24 },
  modalTitle: { color: '#FFF', fontSize: 20, fontWeight: 'bold', marginBottom: 20, textAlign: 'center' },
  modalOption: { 
    flexDirection: 'row', alignItems: 'center', 
    padding: 16, marginBottom: 12, 
    backgroundColor: '#2A2A2A', borderRadius: 12 
  },
  modalIconBg: { width: 32, alignItems: 'center' },
  modalOptionText: { color: '#FFF', fontSize: 16, marginLeft: 12, fontWeight: '500' },
  modalClose: { marginTop: 10, alignItems: 'center', padding: 12 },
  modalCloseText: { color: '#888', fontSize: 16 },
});