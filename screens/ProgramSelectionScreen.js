import React, { useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Menu } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';
import { FoundationProgramService } from '../services/FoundationProgramService';
import { useUser } from '../context/UserContext';
import { FOUNDATION_PROGRAM } from '../data/foundationProgram';
import { AESTHETIC_PROGRAM } from '../data/aestheticProgram';
import { PERFORMANCE_PROGRAM } from '../data/performanceProgram';

const ProgramSelectionScreen = ({ navigation, route }) => {
  const { isDarkMode, colors } = useTheme();
  const { isPremium, showPaywall } = useUser();

  // Resolve program data (Hydrate with local data if needed)
  const paramProgram = route.params?.program;
  let program = FOUNDATION_PROGRAM; // Default

  if (paramProgram && paramProgram.name) {
    // Normalize name for comparison
    const name = paramProgram.name.trim().toLowerCase();

    // Debugging
    console.log('Received Program Param:', paramProgram.name);

    // If name matches distinct programs, use their full JS definition (including phases)
    if (name === 'aesthetic') {
      program = AESTHETIC_PROGRAM;
    } else if (name === 'anabolic' || name === 'foundation') {
      program = FOUNDATION_PROGRAM;
    } else if (name === 'performance') {
      program = PERFORMANCE_PROGRAM;
    }
  }



  const [loading, setLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [userProgress, setUserProgress] = useState(null);

  useEffect(() => {
    loadUserProgress();
  }, []);

  const loadUserProgress = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const progress = await FoundationProgramService.getProgress(user.id);
      setUserProgress(progress);
    } catch (error) {
      console.error('Error loading user progress:', error);
    }
  };

  const handleActivateProgram = async () => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    try {
      setActivating(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert('Error', 'Please log in to activate a program');
        return;
      }

      // Check if user already has an active program
      if (userProgress) {
        const currentProgramName = userProgress.progress?.workout_plans?.name;

        // Case 1: Same Program Active -> Continue
        if (currentProgramName === program.name) {
          Alert.alert(
            'Program Already Active',
            `You already have the ${program.name} program active. Would you like to continue where you left off?`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Continue',
                onPress: () => navigation.goBack()
              },
            ]
          );
          return;
        }

        // Case 2: Different Program Active -> Confirm Switch
        // "Are you sure you would like to start a new program while you are in the middle of {current program}."
        Alert.alert(
          'Switch Program?',
          `Are you sure you would like to start a new program while you are in the middle of ${currentProgramName}?`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Start New Program',
              style: 'destructive',
              onPress: async () => {
                await performActivation(user.id);
              }
            },
          ]
        );
        return;
      }

      // No active program -> Activate immediately
      await performActivation(user.id);

    } catch (error) {
      console.error('Error activating program:', error);
      Alert.alert('Error', error.message || 'Failed to activate program');
      setActivating(false);
    }
  };

  const performActivation = async (userId) => {
    try {
      setActivating(true);
      // Activate the program
      console.log(`🚀 Activating ${program.name} program for user:`, userId);
      const activated = await FoundationProgramService.activateProgram(userId, program);
      console.log('✅ Program activated:', activated);

      // Reload progress to verify
      const progress = await FoundationProgramService.getProgress(userId);
      console.log('📊 Progress after activation:', progress);
      setUserProgress(progress); // Update local state immediately

      Alert.alert(
        'Program Activated! 🎉',
        `The ${program.name} program is now active. You can start your first workout from the Training screen.`,
        [
          {
            text: 'Go to Training',
            onPress: () => {
              navigation.navigate('MainTabs', { screen: 'Training' });
            }
          }
        ]
      );
    } catch (error) {
      throw error;
    } finally {
      setActivating(false);
    }
  };

  const handleRestartProgram = async () => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    Alert.alert(
      'Restart Program',
      'Are you sure you want to restart your current program from Phase 1, Day 1? Your total workout count will be reset.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restart',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: { user } } = await supabase.auth.getUser();
              if (!user) return;
              await FoundationProgramService.restartProgram(user.id);
              await loadUserProgress();
              Alert.alert('Success', 'Program restarted successfully');
            } catch (error) {
              Alert.alert('Error', 'Failed to restart program');
            }
          }
        }
      ]
    );
  };

  const handleSkipPhase = async () => {
    Alert.alert(
      'Skip Phase',
      'Are you sure you want to skip the current phase and advance to the next one?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Skip Phase',
          style: 'default',
          onPress: async () => {
            try {
              const { data: { user } } = await supabase.auth.getUser();
              if (!user) return;
              await FoundationProgramService.skipPhase(user.id);
              await loadUserProgress();
              Alert.alert('Success', 'Advanced to next phase');
            } catch (error) {
              Alert.alert('Error', 'Failed to advance phase. You might be on the final phase.');
            }
          }
        }
      ]
    );
  };

  const handleCancelProgram = async () => {
    Alert.alert(
      'Cancel Program',
      'Are you sure you want to cancel this program? All your progress for this program will be permanently deleted.',
      [
        { text: 'No, Keep It', style: 'cancel' },
        {
          text: 'Yes, Cancel Program',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: { user } } = await supabase.auth.getUser();
              if (!user) return;
              await FoundationProgramService.cancelProgram(user.id);
              try {
                await AsyncStorage.removeItem('hide_program_cta');
              } catch (e) {
                console.error('Error clearing CTA flag:', e);
              }
              await loadUserProgress();
              Alert.alert('Program Canceled', 'The program has been deactivated and your progress has been cleared.');
            } catch (error) {
              Alert.alert('Error', 'Failed to cancel program');
            }
          }
        }
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>PROGRAMS</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView style={[styles.content, { backgroundColor: colors.background }]}>
        {/* Foundation Program Card */}
        <View style={[
          styles.programCard,
          {
            backgroundColor: colors.card,
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
            ...(isDarkMode ? {} : {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.05,
              shadowRadius: 8,
              elevation: 3,
            }),
          }
        ]}>
          <View style={styles.programHeader}>
            <View style={styles.programIcon}>
              <Ionicons name="fitness" size={32} color="#D4AF37" />
            </View>
            <View style={styles.programInfo}>
              <Text style={styles.programName}>
                {program.name.toUpperCase()}
              </Text>
              <View style={styles.programBadge}>
                <Text style={styles.programBadgeText}>
                  TARGET: {program.level.toUpperCase()}
                </Text>
              </View>
            </View>
          </View>

          {program.vibe && (
            <Text style={[styles.programVibe, { color: '#D4AF37' }]}>
              {program.vibe.toUpperCase()}
            </Text>
          )}

          <Text style={[styles.programDescription, { color: colors.textSecondary }]}>
            {program.description}
          </Text>

          {/* Program Stats */}
          <View style={[styles.programStats, { borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border }]}>
            <View style={styles.statItem}>
              <Ionicons name="calendar" size={16} color={colors.textSecondary} />
              <Text style={[styles.statText, { color: colors.textSecondary }]}>
                {program.duration_weeks} weeks
              </Text>
            </View>
            <View style={styles.statItem}>
              <Ionicons name="layers" size={16} color={colors.textSecondary} />
              <Text style={[styles.statText, { color: colors.textSecondary }]}>
                {program.phases.length} phases
              </Text>
            </View>
            <View style={styles.statItem}>
              <Ionicons name="barbell" size={16} color="#D4AF37" />
              <Text style={[styles.statText, { color: colors.textSecondary }]}>
                {program.phases.reduce((sum, p) => sum + p.workouts.length, 0)} workouts
              </Text>
            </View>
          </View>

          {/* Phase Breakdown */}
          <View style={styles.phasesContainer}>
            <Text style={styles.phasesTitle}>PROGRAM STRUCTURE</Text>
            {program.phases.map((phase, index) => (
              <View key={index} style={[styles.phaseItem, { backgroundColor: isDarkMode ? '#333333' : colors.card }]}>
                <View style={styles.phaseHeader}>
                  <Text style={[styles.phaseName, { color: colors.text }]}>
                    {phase.phaseName}
                  </Text>
                  <Text style={[styles.phaseWeeks, { color: colors.textSecondary }]}>
                    Weeks {phase.weekRange?.start ?? '-'}-{phase.weekRange?.end ?? '-'}
                  </Text>
                </View>
                <Text style={[styles.phaseDetails, { color: colors.textSecondary }]}>
                  {phase.totalWorkoutsRequired} workouts • {phase.uniqueWorkoutCount} unique templates
                </Text>
              </View>
            ))}
          </View>

          {/* Action Button */}
          {userProgress && userProgress.progress?.workout_plans?.name === program.name ? (
            <View style={styles.activeContainer}>
              <View style={styles.activeBadge}>
                <Ionicons name="checkmark-circle" size={20} color="#D4AF37" />
                <Text style={styles.activeText}>
                  Program Active - {userProgress.phase.phaseName} ({userProgress.workoutsCompleted}/{userProgress.workoutsRequired} workouts)
                </Text>
              </View>

              <View style={styles.managementButtons}>
                <TouchableOpacity
                  onPress={handleSkipPhase}
                  style={[styles.manageButton, { borderColor: '#D4AF37', borderWidth: 1 }]}
                >
                  <Ionicons name="fast-forward" size={16} color="#D4AF37" />
                  <Text style={[styles.manageButtonText, { color: '#D4AF37' }]}>SKIP PHASE</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleRestartProgram}
                  style={[styles.manageButton, { borderColor: '#D4AF37', borderWidth: 1 }]}
                >
                  <Ionicons name="refresh" size={16} color="#D4AF37" />
                  <Text style={[styles.manageButtonText, { color: '#D4AF37' }]}>RESTART</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleCancelProgram}
                  style={[styles.manageButton, { borderColor: '#EF4444', borderWidth: 1 }]}
                >
                  <Ionicons name="close-circle" size={16} color="#EF4444" />
                  <Text style={[styles.manageButtonText, { color: '#EF4444' }]}>CANCEL</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              onPress={handleActivateProgram}
              disabled={activating}
              activeOpacity={0.8}
            >
              <LinearGradient
                colors={['#D4AF37', '#BF953F']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={styles.activateButton}
              >
                {activating ? (
                  <ActivityIndicator color="#1A1A1A" />
                ) : (
                  <>
                    <Ionicons name="play-circle" size={20} color="#1A1A1A" />
                    <Text style={styles.activateButtonText}>ACTIVATE PROGRAM</Text>
                    {!isPremium && <Ionicons name="lock-closed" size={16} color="#1A1A1A" style={{ marginLeft: 6 }} />}
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  premiumOptionGlow: {
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 8,
  },
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
    letterSpacing: 1,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  programCard: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
  },
  programHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  programIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    backgroundColor: 'rgba(212, 175, 55, 0.2)',
  },
  programInfo: {
    flex: 1,
  },
  programName: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 8,
    color: '#D4AF37',
    letterSpacing: 1,
  },
  programBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(212, 175, 55, 0.2)',
  },
  programBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
    color: '#D4AF37',
  },
  programDescription: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 20,
    letterSpacing: 0.3,
  },
  programVibe: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
    fontStyle: 'italic',
  },
  programStats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 24,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderBottomWidth: 1,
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
  phasesContainer: {
    marginBottom: 24,
  },
  phasesTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 12,
    color: '#D4AF37',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  phaseItem: {
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  phaseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  phaseName: {
    fontSize: 14,
    fontWeight: '600',
  },
  phaseWeeks: {
    fontSize: 12,
  },
  phaseDetails: {
    fontSize: 12,
  },
  activateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    gap: 8,
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  activateButtonText: {
    color: '#1A1A1A',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    gap: 8,
    backgroundColor: 'rgba(212, 175, 55, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.3)',
  },
  activeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#D4AF37',
  },
  activeContainer: {
    gap: 12,
  },
  managementButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  manageButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 4,
  },
  manageButtonText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
});

export default ProgramSelectionScreen;
