import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';

const EXERCISE_TYPES = ['Strength', 'Mobility'];

const MUSCLE_GROUPS = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Forearms',
  'Quadriceps', 'Hamstrings', 'Glutes', 'Calves', 'Adductors', 'Abductors',
  'Core', 'Abs', 'Obliques', 'Lower Back', 'Upper Back', 'Lats', 'Rhomboids',
  'Trapezius', 'Rear Deltoids', 'Lateral Deltoids', 'Hip Flexors', 'Full Body'
];

const EQUIPMENT_OPTIONS = [
  'Bodyweight', 'Dumbbells', 'Barbell', 'Kettlebell', 'Resistance Bands',
  'Cable Machine', 'Machine', 'Bench', 'Rack', 'Pull-up Bar', 'Dip Station',
  'Medicine Ball', 'Box', 'TRX', 'Yoga Mat', 'None', 'Other'
];

const MOVEMENT_PATTERNS = [
  'Compound', 'Isolation', 'Isometric', 'Rotational', 'Explosive',
  'Ballistic', 'Lateral', 'Pulling', 'Pushing', 'Core', 'Interval'
];

const DIFFICULTY_LEVELS = [
  { label: 'Beginner', value: 'Beginner' },
  { label: 'Intermediate', value: 'Intermediate' },
  { label: 'Advanced', value: 'Advanced' }
];

// Conditioning options
const CONDITIONING_TYPES = ['Cardio', 'HIIT', 'LISS', 'Interval', 'Circuit', 'Other'];
const CONDITIONING_INTENSITIES = ['Low', 'Moderate', 'High', 'Max'];
const EXECUTION_STYLES = ['Single Item', 'Circuit Item'];

// Mobility options
const MOBILITY_TYPES = [
  'Dynamic Stretch', 'Static Stretch', 'Activation', 'Carrying',
  'Self-Myofascial Release', 'Dynamic Mobility', 'Active Stretch',
  'Isometric Mobility', 'Restorative Stretch', 'Strength, Active Stretch',
  'Strength, Stability', 'Strength, Dynamic', 'Dynamic Movement'
];

const SubmitExerciseScreen = ({ navigation }) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [exerciseType, setExerciseType] = useState('Strength');

  // Strength fields
  const [exerciseName, setExerciseName] = useState('');
  const [url, setUrl] = useState('');
  const [selectedMuscleGroups, setSelectedMuscleGroups] = useState([]);
  const [movementPattern, setMovementPattern] = useState('');
  const [selectedEquipment, setSelectedEquipment] = useState([]);
  const [level, setLevel] = useState('');
  const [notes, setNotes] = useState('');
  const [contraindications, setContraindications] = useState('');
  const [substitutions, setSubstitutions] = useState('');

  // Conditioning fields
  const [conditioningName, setConditioningName] = useState('');
  const [conditioningVideoURL, setConditioningVideoURL] = useState('');
  const [conditioningType, setConditioningType] = useState('');
  const [intensity, setIntensity] = useState('');
  const [duration, setDuration] = useState('');
  const [conditioningEquipment, setConditioningEquipment] = useState('');
  const [benefits, setBenefits] = useState('');
  const [executionStyle, setExecutionStyle] = useState(''); // Single Item or Circuit Item
  const [appId, setAppId] = useState('');

  // Mobility fields
  const [mobilityName, setMobilityName] = useState('');
  const [mobilityURL, setMobilityURL] = useState('');
  const [focusArea, setFocusArea] = useState('');
  const [mobilityType, setMobilityType] = useState('');
  const [mobilityEquipment, setMobilityEquipment] = useState('');
  const [mobilityDurationValue, setMobilityDurationValue] = useState('');
  const [mobilityUnit, setMobilityUnit] = useState('secs'); // 'secs' or 'reps'
  const [program, setProgram] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);

  const toggleMuscleGroup = (muscleGroup) => {
    setSelectedMuscleGroups(prev =>
      prev.includes(muscleGroup)
        ? prev.filter(mg => mg !== muscleGroup)
        : [...prev, muscleGroup]
    );
  };

  const toggleEquipment = (equipment) => {
    setSelectedEquipment(prev =>
      prev.includes(equipment)
        ? prev.filter(eq => eq !== equipment)
        : [...prev, equipment]
    );
  };

  const handleSubmit = async () => {
    // Validation based on exercise type
    if (exerciseType === 'Strength') {
      if (!exerciseName.trim()) {
        Alert.alert('Error', 'Exercise name is required');
        return;
      }
      if (selectedMuscleGroups.length === 0) {
        Alert.alert('Error', 'Please select at least one muscle group');
        return;
      }
      if (selectedEquipment.length === 0) {
        Alert.alert('Error', 'Please select at least one equipment type');
        return;
      }
      if (!movementPattern) {
        Alert.alert('Error', 'Please select a movement pattern');
        return;
      }
      if (!level) {
        Alert.alert('Error', 'Please select a difficulty level');
        return;
      }
    } else if (exerciseType === 'Conditioning') {
      if (!conditioningName.trim()) {
        Alert.alert('Error', 'Conditioning name is required');
        return;
      }
      if (!conditioningType) {
        Alert.alert('Error', 'Please select a type');
        return;
      }
      if (!intensity) {
        Alert.alert('Error', 'Please select an intensity level');
        return;
      }
      if (!duration.trim()) {
        Alert.alert('Error', 'Duration is required');
        return;
      }
      if (!executionStyle) {
        Alert.alert('Error', 'Please select execution style (Single Item or Circuit Item)');
        return;
      }
    } else if (exerciseType === 'Mobility') {
      if (!mobilityName.trim()) {
        Alert.alert('Error', 'Exercise name is required');
        return;
      }
      if (!focusArea.trim()) {
        Alert.alert('Error', 'Focus area is required');
        return;
      }
      if (!mobilityType) {
        Alert.alert('Error', 'Please select a type');
        return;
      }
    }

    setIsSubmitting(true);

    try {
      let mappedRow;
      let tableName;

      if (exerciseType === 'Strength') {
        // Map to exerciseDb schema
        mappedRow = {
          "Exercise Name": exerciseName.trim(),
          "URL": url.trim() || null,
          "Muscle Group": selectedMuscleGroups.length > 0
            ? selectedMuscleGroups.join(', ')
            : null,
          "Movement Pattern": movementPattern || null,
          "Category": exerciseType,
          "Equipment": selectedEquipment.length > 0
            ? selectedEquipment.join(', ')
            : null,
          "Level": level || 'Beginner',
          "Notes": notes.trim() || null,
          "Contraindications": contraindications.trim() || null,
          "Substitutions": substitutions.trim() || null,
        };
        tableName = 'exercisedb';
      } else if (exerciseType === 'Conditioning') {
        // Map to conditioningDb schema
        mappedRow = {
          "Conditioning Name": conditioningName.trim(),
          "Video URL": conditioningVideoURL.trim() || null,
          "Type": conditioningType,
          "Intensity": intensity,
          "Duration": duration.trim(),
          "Equipment": conditioningEquipment.trim() || null,
          "Benefits": benefits.trim() || null,
          "Execution Style": executionStyle, // Single Item or Circuit Item - CRUCIAL for generation
          "App ID": appId.trim() || null,
        };
        tableName = 'conditioningdb';
      } else if (exerciseType === 'Mobility') {
        // Map to mobilityDb schema
        mappedRow = {
          "exercise_name": mobilityName.trim(),
          "url": mobilityURL.trim() || null,
          "focus_area": focusArea.trim(),
          "type": mobilityType,
          "equipment": mobilityEquipment.trim() || null,
          "duration": mobilityDurationValue.trim() ? `${mobilityDurationValue.trim()} ${mobilityUnit}` : null,
          "program": program.trim() || null,
        };
        tableName = 'mobilitydb';
      }

      const { data, error } = await supabase
        .from(tableName)
        .insert([mappedRow])
        .select()
        .single();

      if (error) throw error;

      Alert.alert(
        'Success!',
        `Exercise has been successfully added to the ${exerciseType} database.`,
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack()
          }
        ]
      );

    } catch (error) {
      console.error('Error submitting exercise:', error);
      console.error('Error details:', JSON.stringify(error, null, 2));
      Alert.alert('Error', `Failed to submit exercise: ${error.message || 'Unknown error'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStrengthForm = () => (
    <>
      {/* Exercise Name */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Exercise Name *</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Barbell Squat"
          placeholderTextColor={colors.textSecondary}
          value={exerciseName}
          onChangeText={setExerciseName}
        />
      </View>

      {/* URL */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Video URL (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          YouTube or other video link demonstrating the exercise
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="https://www.youtube.com/watch?v=..."
          placeholderTextColor={colors.textSecondary}
          value={url}
          onChangeText={setUrl}
          keyboardType="url"
          autoCapitalize="none"
        />
      </View>

      {/* Muscle Groups */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Muscle Groups *</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Select all muscle groups this exercise targets
        </Text>
        <View style={styles.tagContainer}>
          {MUSCLE_GROUPS.map((muscleGroup) => (
            <TouchableOpacity
              key={muscleGroup}
              style={[
                styles.tag,
                {
                  backgroundColor: selectedMuscleGroups.includes(muscleGroup)
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => toggleMuscleGroup(muscleGroup)}
            >
              <Text
                style={[
                  styles.tagText,
                  {
                    color: selectedMuscleGroups.includes(muscleGroup)
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {muscleGroup}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Movement Pattern */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Movement Pattern *</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Select the primary movement pattern
        </Text>
        <View style={styles.tagContainer}>
          {MOVEMENT_PATTERNS.map((pattern) => (
            <TouchableOpacity
              key={pattern}
              style={[
                styles.tag,
                {
                  backgroundColor: movementPattern === pattern
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => setMovementPattern(pattern)}
            >
              <Text
                style={[
                  styles.tagText,
                  {
                    color: movementPattern === pattern
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {pattern}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Equipment */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Equipment Needed *</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Select all equipment required for this exercise
        </Text>
        <View style={styles.tagContainer}>
          {EQUIPMENT_OPTIONS.map((equipment) => (
            <TouchableOpacity
              key={equipment}
              style={[
                styles.tag,
                {
                  backgroundColor: selectedEquipment.includes(equipment)
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => toggleEquipment(equipment)}
            >
              <Text
                style={[
                  styles.tagText,
                  {
                    color: selectedEquipment.includes(equipment)
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {equipment}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Difficulty Level */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Difficulty Level *</Text>
        <View style={styles.difficultyContainer}>
          {DIFFICULTY_LEVELS.map((levelOption) => (
            <TouchableOpacity
              key={levelOption.value}
              style={[
                styles.difficultyButton,
                {
                  backgroundColor: level === levelOption.value
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => setLevel(levelOption.value)}
            >
              <Text
                style={[
                  styles.difficultyButtonText,
                  {
                    color: level === levelOption.value
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {levelOption.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Notes */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Notes (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Additional information about the exercise
        </Text>
        <TextInput
          style={[styles.textArea, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Fundamental lower body exercise"
          placeholderTextColor={colors.textSecondary}
          value={notes}
          onChangeText={setNotes}
          multiline
          numberOfLines={3}
        />
      </View>

      {/* Contraindications */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Contraindications (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          When this exercise should be avoided (e.g., "Knee injury", "Lower back pain")
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Knee injury, Lower back pain"
          placeholderTextColor={colors.textSecondary}
          value={contraindications}
          onChangeText={setContraindications}
        />
      </View>

      {/* Substitutions */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Substitutions (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Alternative exercises (comma-separated)
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Box Squats, Goblet Squats"
          placeholderTextColor={colors.textSecondary}
          value={substitutions}
          onChangeText={setSubstitutions}
        />
      </View>
    </>
  );

  const renderConditioningForm = () => (
    <>
      {/* Conditioning Name */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Conditioning Name *</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., HIIT - Burpee Blast"
          placeholderTextColor={colors.textSecondary}
          value={conditioningName}
          onChangeText={setConditioningName}
        />
      </View>

      {/* Video URL */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Video URL (Optional)</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="https://www.youtube.com/watch?v=..."
          placeholderTextColor={colors.textSecondary}
          value={conditioningVideoURL}
          onChangeText={setConditioningVideoURL}
          keyboardType="url"
          autoCapitalize="none"
        />
      </View>

      {/* Type */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Type *</Text>
        <View style={styles.tagContainer}>
          {CONDITIONING_TYPES.map((type) => (
            <TouchableOpacity
              key={type}
              style={[
                styles.tag,
                {
                  backgroundColor: conditioningType === type
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => setConditioningType(type)}
            >
              <Text
                style={[
                  styles.tagText,
                  {
                    color: conditioningType === type
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {type}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Intensity */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Intensity *</Text>
        <View style={styles.tagContainer}>
          {CONDITIONING_INTENSITIES.map((intensityOption) => (
            <TouchableOpacity
              key={intensityOption}
              style={[
                styles.tag,
                {
                  backgroundColor: intensity === intensityOption
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => setIntensity(intensityOption)}
            >
              <Text
                style={[
                  styles.tagText,
                  {
                    color: intensity === intensityOption
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {intensityOption}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Duration */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Duration *</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          e.g., "20 minutes (30s on, 30s off)" or "45 minutes"
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="20 minutes (30s on, 30s off)"
          placeholderTextColor={colors.textSecondary}
          value={duration}
          onChangeText={setDuration}
        />
      </View>

      {/* Equipment */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Equipment (Optional)</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Treadmill, None, Battle Ropes"
          placeholderTextColor={colors.textSecondary}
          value={conditioningEquipment}
          onChangeText={setConditioningEquipment}
        />
      </View>

      {/* Benefits */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Benefits (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Comma-separated list of benefits
        </Text>
        <TextInput
          style={[styles.textArea, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Cardiovascular Health, Endurance"
          placeholderTextColor={colors.textSecondary}
          value={benefits}
          onChangeText={setBenefits}
          multiline
          numberOfLines={2}
        />
      </View>

      {/* Execution Style - CRUCIAL for workout generation */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Execution Style *</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Single Item: Standalone exercise. Circuit Item: Part of a circuit/workout.
        </Text>
        <View style={styles.difficultyContainer}>
          {EXECUTION_STYLES.map((style) => (
            <TouchableOpacity
              key={style}
              style={[
                styles.difficultyButton,
                {
                  backgroundColor: executionStyle === style
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => setExecutionStyle(style)}
            >
              <Text
                style={[
                  styles.difficultyButtonText,
                  {
                    color: executionStyle === style
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {style}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* App ID */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>App ID (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Unique identifier for this exercise
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., COND-001"
          placeholderTextColor={colors.textSecondary}
          value={appId}
          onChangeText={setAppId}
          autoCapitalize="characters"
        />
      </View>
    </>
  );

  const renderMobilityForm = () => (
    <>
      {/* Exercise Name */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Exercise Name *</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., 90/90 STRETCH"
          placeholderTextColor={colors.textSecondary}
          value={mobilityName}
          onChangeText={setMobilityName}
        />
      </View>

      {/* URL */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Video URL (Optional)</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="https://www.youtube.com/watch?v=..."
          placeholderTextColor={colors.textSecondary}
          value={mobilityURL}
          onChangeText={setMobilityURL}
          keyboardType="url"
          autoCapitalize="none"
        />
      </View>

      {/* Focus Area */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Focus Area *</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Comma-separated list of areas this exercise targets
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., Hips, Thoracic Spine"
          placeholderTextColor={colors.textSecondary}
          value={focusArea}
          onChangeText={setFocusArea}
        />
      </View>

      {/* Type */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Type *</Text>
        <View style={styles.tagContainer}>
          {MOBILITY_TYPES.map((type) => (
            <TouchableOpacity
              key={type}
              style={[
                styles.tag,
                {
                  backgroundColor: mobilityType === type
                    ? colors.primary
                    : colors.card,
                  borderColor: colors.border
                }
              ]}
              onPress={() => setMobilityType(type)}
            >
              <Text
                style={[
                  styles.tagText,
                  {
                    color: mobilityType === type
                      ? '#fff'
                      : colors.text
                  }
                ]}
              >
                {type}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Equipment */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Equipment (Optional)</Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="e.g., None, Resistance Band, Foam Roller"
          placeholderTextColor={colors.textSecondary}
          value={mobilityEquipment}
          onChangeText={setMobilityEquipment}
        />
      </View>

      {/* Duration */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Duration (per side/set) (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Enter the value and select the unit
        </Text>

        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {/* Numeric Input */}
          <TextInput
            style={[
              styles.textInput,
              {
                backgroundColor: colors.card,
                color: colors.text,
                borderColor: colors.border,
                flex: 1,
                marginRight: 12
              }
            ]}
            placeholder="e.g. 30"
            placeholderTextColor={colors.textSecondary}
            value={mobilityDurationValue}
            onChangeText={setMobilityDurationValue}
            keyboardType="numeric"
          />

          {/* Unit Toggles */}
          <View style={{ flexDirection: 'row' }}>
            {['secs', 'reps'].map((unit) => (
              <TouchableOpacity
                key={unit}
                style={[
                  styles.tag,
                  {
                    backgroundColor: mobilityUnit === unit
                      ? colors.primary
                      : colors.card,
                    borderColor: colors.border,
                    marginRight: 8,
                    marginBottom: 0, // Override default margin
                    minWidth: 60,
                    justifyContent: 'center',
                    alignItems: 'center'
                  }
                ]}
                onPress={() => setMobilityUnit(unit)}
              >
                <Text
                  style={[
                    styles.tagText,
                    {
                      color: mobilityUnit === unit
                        ? '#fff'
                        : colors.text
                    }
                  ]}
                >
                  {unit}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* Program */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Program (Optional)</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          e.g., "Performance:Mobility 1" or "Beginner:Mobility"
        </Text>
        <TextInput
          style={[styles.textInput, { backgroundColor: colors.card, color: colors.text, borderColor: colors.border }]}
          placeholder="Performance:Mobility 1"
          placeholderTextColor={colors.textSecondary}
          value={program}
          onChangeText={setProgram}
        />
      </View>
    </>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border, paddingTop: insets.top }]}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Submit Exercise</Text>
          <View style={{ width: 24 }} />
        </View>

        {/* Exercise Type Selector */}
        <View style={[styles.typeSelector, { backgroundColor: colors.card }]}>
          {EXERCISE_TYPES.map((type) => (
            <TouchableOpacity
              key={type}
              style={[
                styles.typeButton,
                {
                  backgroundColor: exerciseType === type ? colors.primary : 'transparent',
                }
              ]}
              onPress={() => setExerciseType(type)}
            >
              <Text
                style={[
                  styles.typeButtonText,
                  {
                    color: exerciseType === type ? '#fff' : colors.text,
                  }
                ]}
              >
                {type}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <ScrollView
          style={styles.content}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 20 }}
        >
          {exerciseType === 'Strength' && renderStrengthForm()}
          {exerciseType === 'Conditioning' && renderConditioningForm()}
          {exerciseType === 'Mobility' && renderMobilityForm()}

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitButton,
              {
                backgroundColor: colors.primary,
                opacity: isSubmitting ? 0.7 : 1
              }
            ]}
            onPress={handleSubmit}
            disabled={isSubmitting}
          >
            <Text style={styles.submitButtonText}>
              {isSubmitting ? 'Submitting...' : 'Submit Exercise'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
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
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  typeSelector: {
    flexDirection: 'row',
    marginHorizontal: 20,
    marginTop: 16,
    marginBottom: 16,
    borderRadius: 12,
    padding: 4,
  },
  typeButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    minWidth: 100,
  },
  typeButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
  },
  section: {
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  sectionSubtitle: {
    fontSize: 14,
    marginBottom: 12,
    lineHeight: 20,
  },
  textInput: {
    padding: 16,
    borderRadius: 12,
    fontSize: 16,
    borderWidth: 1,
  },
  textArea: {
    padding: 16,
    borderRadius: 12,
    fontSize: 16,
    borderWidth: 1,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  tagContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tag: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  tagText: {
    fontSize: 14,
    fontWeight: '500',
  },
  difficultyContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  difficultyButton: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  difficultyButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  submitButton: {
    marginTop: 32,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  emptyForm: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyFormText: {
    fontSize: 16,
    marginTop: 16,
    textAlign: 'center',
  },
});

export default SubmitExerciseScreen;
