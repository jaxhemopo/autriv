import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  SafeAreaView,
  Dimensions,
  Alert,
  ActivityIndicator,
  Modal
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { WorkoutGenerationService } from '../services/WorkoutGenerationService';
import { supabase } from '../supabaseClient';
import { useUser } from '../context/UserContext';
// B-003 step 3: pull equipment list from user_profiles.equipment_access (additive —
// falls back to the legacy hardcoded default when the column is missing or null,
// so legacy users / pre-migration deploys see zero behavior change).
import { resolveEquipmentForUser } from '../services/equipmentProfile';

const { width } = Dimensions.get('window');

const workoutTypes = [
  {
    id: 'full_body',
    title: 'Full Body Workout',
    subtitle: 'Complete body training',
    icon: 'body-outline',
    color: '#D4AF37',
    duration: '45-60 min',
    configured: true
  },
  {
    id: 'upper_body',
    title: 'Upper Body Workout',
    subtitle: 'Chest, back, shoulders, arms',
    icon: 'fitness-outline',
    color: '#D4AF37',
    duration: '40-50 min',
    configured: true
  },
  {
    id: 'lower_body',
    title: 'Lower Body Workout',
    subtitle: 'Legs, glutes, core',
    icon: 'footsteps-outline',
    color: '#D4AF37',
    duration: '40-50 min',
    configured: true
  },

  {
    id: 'mobility',
    title: 'Mobility',
    subtitle: 'Flexibility & movement',
    icon: 'body-outline',
    color: '#D4AF37',
    duration: '15-30 min',
    configured: true
  }
];

export default function WorkoutGeneratorScreen({ navigation }) {
  const { isDarkMode, colors } = useTheme();
  const { isPremium, showPaywall } = useUser();
  const [loading, setLoading] = useState(false);

  const handleWorkoutTypeSelect = async (workoutType) => {
    try {
      await generateWorkout(workoutType);
    } catch (error) {
      console.error('Error in handleWorkoutTypeSelect:', error);
      setLoading(false);
    }
  };

  const generateWorkout = async (workoutType) => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    try {
      setLoading(true);

      // Get current user
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert('Error', 'User not authenticated');
        setLoading(false);
        return;
      }

      let generatedWorkout = null;

      // B-003 step 3: read the athlete's equipment_access from user_profiles and
      // resolve it into the equipment list workout-gen expects. Falls back to
      // the legacy hardcoded default ['barbell','dumbbells','bodyweight'] when the
      // column is missing, null, or unreadable — zero behavior change for legacy
      // users / pre-migration deploys. See services/equipmentProfile.js + design
      // doc §6.2 for the lookup table.
      const equipment = await resolveEquipmentForUser(supabase, user.id);

      // Generate workout based on type
      switch (workoutType.id) {
        case 'full_body':
          generatedWorkout = await WorkoutGenerationService.generateFullBodyWorkout(
            user.id,
            'intermediate', // Default difficulty
            equipment
          );
          break;

        case 'upper_body':
          generatedWorkout = await WorkoutGenerationService.generateUpperBodyWorkout(
            user.id,
            'intermediate', // Default difficulty
            equipment
          );
          break;

        case 'lower_body':
          generatedWorkout = await WorkoutGenerationService.generateLowerBodyWorkout(
            user.id,
            'intermediate', // Default difficulty
            equipment,
            false, // allowPower
            false  // includeFinisher
          );
          break;



        case 'mobility':
          generatedWorkout = await WorkoutGenerationService.generateMobilityWorkout(
            user.id,
            null, // focusAreas (optional)
            20   // duration in minutes
          );
          break;

        // TODO: Add other workout types
        default:
          Alert.alert('Coming Soon', `${workoutType.title} generation will be available soon!`);
          setLoading(false);
          return;
      }

      if (generatedWorkout) {
        // Navigate to EmptyWorkoutScreen with generated workout
        navigation.navigate('EmptyWorkout', {
          generatedWorkout: generatedWorkout,
          workoutType: workoutType.id
        });
      }

    } catch (error) {
      console.error('Error generating workout:', error);
      Alert.alert('Error', `Failed to generate workout: ${error.message || 'Please try again.'}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>GENERATE WORKOUT</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView
        style={[styles.content, { backgroundColor: colors.background }]}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Choose your workout type
        </Text>

        <View style={styles.workoutGrid}>
          {workoutTypes.map((workoutType) => (
            <TouchableOpacity
              key={workoutType.id}
              style={[
                styles.workoutCard,
                {
                  backgroundColor: colors.card,
                  borderColor: isDarkMode ? '#333333' : colors.border,
                  ...(isDarkMode ? {} : {
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.05,
                    shadowRadius: 8,
                    elevation: 3,
                  }),
                },
                loading && styles.disabledCard,
                !workoutType.configured && styles.unconfiguredCard
              ]}
              onPress={() => handleWorkoutTypeSelect(workoutType)}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <View style={styles.cardContent}>
                  <ActivityIndicator size="small" color="#D4AF37" />
                </View>
              ) : (
                <View style={styles.cardContent}>
                  <Ionicons
                    name={workoutType.icon}
                    size={40}
                    color={!workoutType.configured ? "#666666" : "#D4AF37"}
                    style={styles.cardIcon}
                  />
                  {!isPremium && (
                    <View style={styles.premiumLockContainer}>
                      <Ionicons name="lock-closed" size={16} color="#D4AF37" />
                    </View>
                  )}
                  <Text style={[
                    styles.workoutTitle,
                    { color: colors.text },
                    !workoutType.configured && styles.unconfiguredText
                  ]}>
                    {workoutType.title}
                  </Text>
                  {!workoutType.configured && (
                    <Text style={styles.comingSoonText}>
                      Coming Soon
                    </Text>
                  )}
                  {workoutType.configured && (
                    <View style={styles.durationBadge}>
                      <Text style={styles.durationBadgeText}>{workoutType.duration}</Text>
                    </View>
                  )}
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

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
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 1,
  },
  placeholder: {
    width: 40,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  subtitle: {
    fontSize: 14,
    marginBottom: 24,
    textAlign: 'center',
  },
  workoutGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  workoutCard: {
    width: '48%',
    height: 160,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  cardIcon: {
    marginBottom: 12,
  },
  workoutTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    color: '#FFFFFF',
    marginBottom: 8,
  },
  durationBadge: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    backgroundColor: '#333333',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  durationBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#D4AF37',
  },
  disabledCard: {
    opacity: 0.6,
  },
  unconfiguredCard: {
    opacity: 0.5,
  },
  unconfiguredText: {
    opacity: 0.6,
    color: '#666666',
  },
  comingSoonText: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
    color: '#666666',
    textAlign: 'center',
  },
  premiumLockContainer: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: 'rgba(212, 175, 55, 0.1)',
    padding: 4,
    borderRadius: 8,
  },
});
