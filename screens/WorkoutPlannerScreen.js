import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  TextInput,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Keyboard,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { WorkoutPlanningService } from '../services/WorkoutPlanningService';
import { supabase } from '../supabaseClient';


const EXERCISE_CATEGORIES = [
  { name: 'Chest', icon: 'body', color: '#FF6B6B' },
  { name: 'Back', icon: 'body', color: '#4ECDC4' },
  { name: 'Shoulders', icon: 'body', color: '#45B7D1' },
  { name: 'Arms', icon: 'body', color: '#96CEB4' },
  { name: 'Legs', icon: 'body', color: '#FFEAA7' },
  { name: 'Core', icon: 'body', color: '#DDA0DD' },
];

const POPULAR_EXERCISES = [
  'Bench Press', 'Squats', 'Deadlifts', 'Pull-ups', 'Push-ups',
  'Overhead Press', 'Rows', 'Lunges', 'Planks', 'Dips'
];

const WorkoutPlannerScreen = ({ navigation, route }) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const selectedDate = route.params?.selectedDate;
  
  const [workoutName, setWorkoutName] = useState('');
  const [selectedExercises, setSelectedExercises] = useState([]);
  const [showExerciseModal, setShowExerciseModal] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [databaseExercises, setDatabaseExercises] = useState([]);
  const [isLoadingExercises, setIsLoadingExercises] = useState(false);
  
  // Animation values
  const modalTranslateY = new Animated.Value(0);
  const searchBarScale = new Animated.Value(1);
  const keyboardHeight = new Animated.Value(0);

  useEffect(() => {
    if (selectedDate) {
      setWorkoutName(`Workout - ${new Date(selectedDate).toLocaleDateString()}`);
    }
  }, [selectedDate]);

  const handleSaveWorkout = async () => {
    if (!workoutName.trim()) {
      Alert.alert('Error', 'Please enter a workout name');
      return;
    }

    if (selectedExercises.length === 0) {
      Alert.alert('Error', 'Please add at least one exercise');
      return;
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const workoutData = {
        name: workoutName.trim(),
        type: 'Custom',
        description: `Custom workout with ${selectedExercises.length} exercises`,
        duration: selectedExercises.length * 5, // 5 minutes per exercise
        exercises: selectedExercises,
        muscleGroups: [], // Will be populated based on exercises
        is_default: false,
        is_favorite: true
      };

      const result = await WorkoutPlanningService.saveFavoriteWorkout(user.id, workoutData);
      
      if (result) {
        Alert.alert('Success', 'Workout created successfully!', [
          { text: 'OK', onPress: () => navigation.goBack() }
        ]);
      } else {
        Alert.alert('Error', 'Failed to create workout');
      }
    } catch (error) {
      console.error('Error saving workout:', error);
      Alert.alert('Error', 'Failed to save workout');
    }
  };

  const addExercise = (exerciseName) => {
    // Find the exercise in databaseExercises to get the full data including video URL
    const exerciseFromDb = databaseExercises.find(ex => ex.exercise_name === exerciseName);
    
    const newExercise = {
      name: exerciseName,
      short_url: exerciseFromDb?.URL || exerciseFromDb?.short_url || null // Include video URL if available
    };
    
    setSelectedExercises([...selectedExercises, newExercise]);
    setShowExerciseModal(false);
    setSearchQuery(''); // Clear search when adding exercise
    setSelectedCategory(null); // Clear selected category
    setIsSearchFocused(false); // Clear search focus
    setDatabaseExercises([]); // Clear database results
  };

  const removeExercise = (index) => {
    setSelectedExercises(selectedExercises.filter((_, i) => i !== index));
  };



  const getAllExercises = () => {
    // Get all exercises from all categories
    const exerciseMap = {
      'Chest': ['Bench Press', 'Push-ups', 'Dumbbell Press', 'Incline Press', 'Decline Press', 'Chest Flyes', 'Dips', 'Cable Flyes', 'Pec Deck'],
      'Back': ['Deadlifts', 'Pull-ups', 'Rows', 'Lat Pulldown', 'Face Pulls', 'Reverse Flyes', 'T-Bar Rows', 'Cable Rows', 'Shrugs'],
      'Shoulders': ['Overhead Press', 'Lateral Raises', 'Front Raises', 'Rear Delt Flyes', 'Arnold Press', 'Upright Rows', 'Shoulder Shrugs'],
      'Arms': ['Bicep Curls', 'Tricep Dips', 'Hammer Curls', 'Preacher Curls', 'Skull Crushers', 'Concentration Curls', 'Tricep Pushdowns', 'Overhead Extensions'],
      'Legs': ['Squats', 'Lunges', 'Leg Press', 'Leg Extensions', 'Leg Curls', 'Romanian Deadlifts', 'Hip Thrusts', 'Calf Raises', 'Bulgarian Split Squats'],
      'Core': ['Planks', 'Crunches', 'Sit-ups', 'Russian Twists', 'Leg Raises', 'Mountain Climbers', 'Bicycle Crunches', 'Dead Bug', 'Bird Dog']
    };
    
    return Object.values(exerciseMap).flat();
  };

  const getExercisesForCategory = (category) => {
    const exerciseMap = {
      'Chest': ['Bench Press', 'Push-ups', 'Dumbbell Press', 'Incline Press', 'Decline Press', 'Chest Flyes', 'Dips', 'Cable Flyes', 'Pec Deck'],
      'Back': ['Deadlifts', 'Pull-ups', 'Rows', 'Lat Pulldown', 'Face Pulls', 'Reverse Flyes', 'T-Bar Rows', 'Cable Rows', 'Shrugs'],
      'Shoulders': ['Overhead Press', 'Lateral Raises', 'Front Raises', 'Rear Delt Flyes', 'Arnold Press', 'Upright Rows', 'Shoulder Shrugs'],
      'Arms': ['Bicep Curls', 'Tricep Dips', 'Hammer Curls', 'Preacher Curls', 'Skull Crushers', 'Concentration Curls', 'Tricep Pushdowns', 'Overhead Extensions'],
      'Legs': ['Squats', 'Lunges', 'Leg Press', 'Leg Extensions', 'Leg Curls', 'Romanian Deadlifts', 'Hip Thrusts', 'Calf Raises', 'Bulgarian Split Squats'],
      'Core': ['Planks', 'Crunches', 'Sit-ups', 'Russian Twists', 'Leg Raises', 'Mountain Climbers', 'Bicycle Crunches', 'Dead Bug', 'Bird Dog']
    };
    return exerciseMap[category] || [];
  };

  const searchExercisesFromDatabase = async (query) => {
    if (!query.trim()) {
      setDatabaseExercises([]);
      return;
    }

    setIsLoadingExercises(true);
    try {
      // Query new exercise catalog
      const { data, error } = await supabase
        .from('exercisedb')
        .select('"Exercise Name", URL, "Muscle Group", Equipment, Level')
        .ilike('"Exercise Name"', `%${query}%`)
        .limit(20);

      if (error) throw error;

      // Map to UI shape
      const mapped = (data || []).map(row => {
        // Parse comma-separated muscle groups
        const muscleGroupStr = row['Muscle Group'] || '';
        const muscle_groups = muscleGroupStr.split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
        
        // Parse comma-separated equipment
        const equipmentStr = row.Equipment || '';
        const equipment_needed = equipmentStr.split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
        
        return {
          exercise_name: row['Exercise Name'],
          short_url: row.URL || null,
          muscle_groups,
          equipment_needed,
          difficulty_level: (row.Level || 'intermediate').toLowerCase()
        };
      });
      setDatabaseExercises(mapped);
    } catch (error) {
      console.error('Error searching exercises:', error);
      setDatabaseExercises([]);
    } finally {
      setIsLoadingExercises(false);
    }
  };

  const getFilteredExercises = () => {
    if (!searchQuery.trim()) {
      return [];
    }
    
    // Return database results if available, otherwise fallback to local
    if (databaseExercises.length > 0) {
      return databaseExercises.map(exercise => exercise.exercise_name);
    }
    
    const allExercises = getAllExercises();
    return allExercises.filter(exercise => 
      exercise.toLowerCase().includes(searchQuery.toLowerCase())
    );
  };

  // Search exercises when query changes
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      searchExercisesFromDatabase(searchQuery);
    }, 300); // Debounce search

    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  // Keyboard listeners for smooth animations
  useEffect(() => {
    const keyboardWillShowListener = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (event) => {
        Animated.parallel([
          Animated.timing(keyboardHeight, {
            toValue: event.endCoordinates.height,
            duration: Platform.OS === 'ios' ? 250 : 0,
            useNativeDriver: false,
          }),
          Animated.timing(modalTranslateY, {
            toValue: -50,
            duration: Platform.OS === 'ios' ? 250 : 0,
            useNativeDriver: true,
          }),
          Animated.spring(searchBarScale, {
            toValue: 1.02,
            tension: 100,
            friction: 8,
            useNativeDriver: true,
          }),
        ]).start();
      }
    );

    const keyboardWillHideListener = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        Animated.parallel([
          Animated.timing(keyboardHeight, {
            toValue: 0,
            duration: Platform.OS === 'ios' ? 250 : 0,
            useNativeDriver: false,
          }),
          Animated.timing(modalTranslateY, {
            toValue: 0,
            duration: Platform.OS === 'ios' ? 250 : 0,
            useNativeDriver: true,
          }),
          Animated.spring(searchBarScale, {
            toValue: 1,
            tension: 100,
            friction: 8,
            useNativeDriver: true,
          }),
        ]).start();
      }
    );

    return () => {
      keyboardWillShowListener.remove();
      keyboardWillHideListener.remove();
    };
  }, []);

  // Reset animations when modal opens/closes
  useEffect(() => {
    if (showExerciseModal) {
      modalTranslateY.setValue(0);
      searchBarScale.setValue(1);
      keyboardHeight.setValue(0);
    }
  }, [showExerciseModal]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Create Workout</Text>
        <TouchableOpacity onPress={handleSaveWorkout} style={styles.saveButton}>
          <Text style={[styles.saveButtonText, { color: colors.primary }]}>Save</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          
          {/* Workout Name */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Workout Name</Text>
            <TextInput
              style={[styles.nameInput, { backgroundColor: colors.card, color: colors.text }]}
              placeholder="Enter workout name..."
              placeholderTextColor={colors.textSecondary}
              value={workoutName}
              onChangeText={setWorkoutName}
            />
          </View>


          {/* Add Exercise Button */}
            <View style={styles.section}>
                  <TouchableOpacity
              style={[styles.addExerciseButton, { backgroundColor: colors.primary }]}
              onPress={() => setShowExerciseModal(true)}
                  >
              <Ionicons name="add" size={20} color="#fff" />
              <Text style={styles.addExerciseText}>Add Exercise</Text>
                  </TouchableOpacity>
              </View>

          {/* Selected Exercises */}
          {selectedExercises.length > 0 && (
          <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Exercises ({selectedExercises.length})
              </Text>
            {selectedExercises.map((exercise, index) => (
              <View key={index} style={[styles.exerciseCard, { backgroundColor: colors.card }]}>
                <View style={styles.exerciseHeader}>
                  <Text style={[styles.exerciseName, { color: colors.text }]}>{exercise.name}</Text>
                  <TouchableOpacity onPress={() => removeExercise(index)}>
                    <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
              </View>
            )}

          </View>
      </ScrollView>

          {/* Exercise Selection Modal */}
      <Modal
        visible={showExerciseModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          setShowExerciseModal(false);
          setSearchQuery('');
          setSelectedCategory(null);
          setIsSearchFocused(false);
          setDatabaseExercises([]);
        }}
      >
        <KeyboardAvoidingView 
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Animated.View 
            style={[
              styles.modalContent, 
              { 
                backgroundColor: colors.background,
                transform: [{ translateY: modalTranslateY }],
                marginBottom: keyboardHeight,
              }
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Add Exercise</Text>
              <TouchableOpacity onPress={() => {
                setShowExerciseModal(false);
                setSearchQuery('');
                setSelectedCategory(null);
                setIsSearchFocused(false);
                setDatabaseExercises([]);
              }}>
                      <Ionicons name="close" size={24} color={colors.text} />
                    </TouchableOpacity>
                </View>
                
            <ScrollView 
              style={styles.modalScrollView}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={isSearchFocused ? styles.modalContentFocused : styles.modalContentNormal}
            >
              {/* Search Bar */}
              <View style={styles.modalSection}>
                <Animated.View style={{ transform: [{ scale: searchBarScale }] }}>
                    <TextInput
                    style={[
                      styles.searchInput, 
                      { 
                        backgroundColor: colors.card, 
                        color: colors.text,
                        borderColor: isSearchFocused ? colors.primary : 'transparent',
                      }
                    ]}
                      placeholder="Search exercises..."
                      placeholderTextColor={colors.textSecondary}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                    onFocus={() => setIsSearchFocused(true)}
                    onBlur={() => setIsSearchFocused(false)}
                    returnKeyType="search"
                    autoCorrect={false}
                    autoCapitalize="none"
                    clearButtonMode="while-editing"
                    selectionColor={colors.primary}
                  />
                </Animated.View>
                {isLoadingExercises && (
                  <Animated.View style={styles.loadingContainer}>
                    <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Searching...</Text>
                  </Animated.View>
                )}
              </View>

              {/* Search Results */}
              {searchQuery.trim() && (
                <View style={styles.modalSection}>
                  <Text style={[styles.modalSectionTitle, { color: colors.text }]}>
                    Search Results ({getFilteredExercises().length})
                  </Text>
                  <View style={styles.exerciseGrid}>
                    {getFilteredExercises().map((exercise, index) => (
                        <TouchableOpacity
                          key={index}
                          style={[styles.exerciseItem, { backgroundColor: colors.card }]}
                        onPress={() => addExercise(exercise)}
                        >
                          <Text style={[styles.exerciseItemText, { color: colors.text }]}>{exercise}</Text>
                        </TouchableOpacity>
                      ))}
              </View>
            </View>
          )}

              {/* Popular Exercises */}
              {!searchQuery.trim() && (
                <View style={styles.modalSection}>
                  <Text style={[styles.modalSectionTitle, { color: colors.text }]}>Popular</Text>
                <View style={styles.exerciseGrid}>
                  {POPULAR_EXERCISES.map((exercise, index) => (
                    <TouchableOpacity
                      key={index}
                      style={[styles.exerciseItem, { backgroundColor: colors.card }]}
                      onPress={() => addExercise(exercise)}
                    >
                      <Text style={[styles.exerciseItemText, { color: colors.text }]}>{exercise}</Text>
                </TouchableOpacity>
                  ))}
              </View>
            </View>
              )}

              {/* Categories */}
              {!searchQuery.trim() && (
                <View style={styles.modalSection}>
                  <Text style={[styles.modalSectionTitle, { color: colors.text }]}>By Category</Text>
                <View style={styles.categoryGrid}>
                  {EXERCISE_CATEGORIES.map((category, index) => (
                    <TouchableOpacity
                      key={index}
                      style={[styles.categoryCard, { backgroundColor: colors.card }]}
                      onPress={() => setSelectedCategory(category)}
                    >
                      <View style={[styles.categoryIcon, { backgroundColor: category.color }]}>
                        <Ionicons name={category.icon} size={20} color="#fff" />
            </View>
                      <Text style={[styles.categoryName, { color: colors.text }]}>{category.name}</Text>
                    </TouchableOpacity>
                  ))}
            </View>
            </View>
              )}

              {/* Category Exercises */}
              {!searchQuery.trim() && selectedCategory && (
                <View style={styles.modalSection}>
                  <Text style={[styles.modalSectionTitle, { color: colors.text }]}>
                    {selectedCategory.name} Exercises
                  </Text>
                  <View style={styles.exerciseGrid}>
                    {getExercisesForCategory(selectedCategory.name).map((exercise, index) => (
              <TouchableOpacity
                        key={index}
                        style={[styles.exerciseItem, { backgroundColor: colors.card }]}
                        onPress={() => addExercise(exercise)}
              >
                        <Text style={[styles.exerciseItemText, { color: colors.text }]}>{exercise}</Text>
              </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {/* New Exercise Section */}
              <View style={styles.modalSection}>
                <Text style={[styles.modalSectionTitle, { color: colors.text }]}>Don't See Your Exercise?</Text>
                
              <TouchableOpacity
                  style={[styles.newExerciseButton, { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}
                  onPress={() => {
                    setShowExerciseModal(false);
                    navigation.navigate('SubmitExercise');
                  }}
                >
                  <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
                  <Text style={[styles.newExerciseButtonText, { color: colors.primary }]}>Submit New Exercise</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '600',
  },
  saveButton: {
    padding: 8,
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 20,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
  },
  nameInput: {
    padding: 16,
    borderRadius: 12,
    fontSize: 16,
  },
  addExerciseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    gap: 8,
  },
  addExerciseText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  exerciseCard: {
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  exerciseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  exerciseName: {
    fontSize: 16,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalContent: {
    maxHeight: '80%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '600',
  },
  modalScrollView: {
    maxHeight: 400,
  },
  searchInput: {
    padding: 16,
    borderRadius: 12,
    fontSize: 16,
    marginBottom: 8,
    borderWidth: 2,
    borderColor: 'transparent',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  loadingText: {
    fontSize: 14,
    fontStyle: 'italic',
  },
  modalContentFocused: {
    paddingBottom: 20,
  },
  modalContentNormal: {
    paddingBottom: 20,
  },
  modalSection: {
    marginBottom: 24,
  },
  modalSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  exerciseGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  exerciseItem: {
    width: '48%',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    alignItems: 'center',
  },
  exerciseItemText: {
    fontSize: 14,
    fontWeight: '500',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  categoryCard: {
    width: '30%',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    alignItems: 'center',
  },
  categoryIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryName: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  newExerciseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    gap: 8,
  },
  newExerciseButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
});

export default WorkoutPlannerScreen;