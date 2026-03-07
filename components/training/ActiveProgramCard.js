import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

const ActiveProgramCard = ({
    activeProgram,
    isDarkMode,
    colors,
    isInCooldown,
    cooldownTimeRemaining,
    handleTriggerSession,
    handleRandomMobilitySession,
    handleFocusSession,
    navigation
}) => {
    if (!activeProgram || !((activeProgram.workout_plan || activeProgram.workout_plan_id))) {
        return null;
    }

    return (
        <LinearGradient
            colors={isDarkMode ? ['#333333', '#222222'] : ['#E5E5EA', '#FFFFFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
                styles.activeProgramCard,
                {
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                    borderWidth: 1,
                    ...(isDarkMode ? {
                        shadowColor: '#D4AF37',
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.4,
                        shadowRadius: 10,
                        elevation: 5,
                    } : {
                        shadowColor: '#000',
                        shadowOffset: { width: 0, height: 2 },
                        shadowOpacity: 0.08,
                        shadowRadius: 12,
                        elevation: 3,
                    }),
                }
            ]}
        >
            <Text style={[styles.sectionLabel, { color: '#D4AF37' }]}>MY ACTIVE PROGRAM</Text>
            <View style={styles.activeProgramContent}>
                <View style={styles.activeProgramInfo}>
                    <Text style={[styles.activeProgramDayText, { color: colors.text }]}>
                        {activeProgram.foundationProgress ? (
                            <>
                                {activeProgram.foundationProgress.phase.phaseName} • {activeProgram.foundationProgress.workoutsCompleted}/{activeProgram.foundationProgress.workoutsRequired} workouts
                            </>
                        ) : (
                            <>
                                DAY {activeProgram.dayNumber || 1}: {activeProgram.todaySession?.session_name?.toUpperCase() || 'WORKOUT'}
                            </>
                        )}
                    </Text>
                    <Text style={[styles.activeProgramName, { color: colors.textSecondary }]}>
                        {activeProgram.workout_plan.name || '12-Week Program'}
                    </Text>
                    {activeProgram.foundationProgress && (
                        <View style={styles.progressBarContainer}>
                            <View style={styles.progressBar}>
                                <View
                                    style={[
                                        styles.progressFill,
                                        {
                                            width: `${activeProgram.foundationProgress.phaseProgress.percentage}%`,
                                            backgroundColor: '#D4AF37'
                                        }
                                    ]}
                                />
                            </View>
                            <Text style={[styles.progressText, { color: colors.textSecondary }]}>
                                {activeProgram.foundationProgress.phaseProgress.percentage}% complete
                            </Text>
                        </View>
                    )}
                </View>
                {isInCooldown && activeProgram.foundationProgress ? (
                    <>
                        <View style={styles.cooldownContainer}>
                            <Text style={[styles.cooldownLabel, { color: colors.textSecondary }]}>Program in Cooldown</Text>
                            <Text style={[styles.cooldownTimer, { color: colors.text }]}>
                                {cooldownTimeRemaining >= 1
                                    ? `${Math.floor(cooldownTimeRemaining)}h ${Math.floor((cooldownTimeRemaining % 1) * 60)}m remaining`
                                    : `${Math.floor(cooldownTimeRemaining * 60)}m remaining`
                                }
                            </Text>
                            <Text style={[styles.cooldownSubtext, { color: colors.textSecondary, marginTop: 8 }]}>
                                Recommended programs during recovery
                            </Text>
                        </View>
                        <View style={styles.cooldownOptionsContainer}>
                            <TouchableOpacity
                                onPress={handleFocusSession || handleTriggerSession}
                                activeOpacity={0.8}
                                style={styles.cooldownOptionButton}
                            >
                                <LinearGradient
                                    colors={['#D4AF37', '#BF953F']}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 0, y: 1 }}
                                    style={styles.cooldownOptionGradient}
                                >
                                    <Ionicons name={handleFocusSession ? "fitness" : "flash"} size={18} color="#1A1A1A" />
                                    <Text style={styles.cooldownOptionText}>
                                        {handleFocusSession ? "FOCUS SESSION" : "TRIGGER SESSION"}
                                    </Text>
                                </LinearGradient>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleRandomMobilitySession}
                                activeOpacity={0.8}
                                style={styles.cooldownOptionButton}
                            >
                                <LinearGradient
                                    colors={['#D4AF37', '#BF953F']}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 0, y: 1 }}
                                    style={styles.cooldownOptionGradient}
                                >
                                    <Ionicons name="body" size={18} color="#1A1A1A" />
                                    <Text style={styles.cooldownOptionText}>MOBILITY</Text>
                                </LinearGradient>
                            </TouchableOpacity>
                        </View>
                    </>
                ) : (
                    <TouchableOpacity
                        onPress={() => {
                            if (activeProgram.todaySession) {
                                // Check for circuit-style workout (Performance Phase 4)
                                if (activeProgram.todaySession.execution_style === 'circuit') {
                                    // Format the circuit-style program workout for ConditioningWorkoutScreen
                                    const exercises = activeProgram.todaySession.exercises || [];
                                    const circuitExercises = exercises.filter(ex => !ex.isFinisher);
                                    const finishers = exercises.filter(ex => ex.isFinisher);

                                    const isPhase4Performance = activeProgram.workout_plan?.name?.includes('Performance') && activeProgram.foundationProgress?.phaseNumber === 4;
                                    const isWorkout2 = activeProgram.todaySession.program_day === 2;

                                    // Special case for Phase 4 Workout 2: Static Trigger Session Setup
                                    if (isPhase4Performance && isWorkout2) {
                                        const triggerWorkout = {
                                            workout_name: activeProgram.todaySession.session_name,
                                            workout_type: 'conditioning',
                                            exercises: (activeProgram.todaySession.exercises || []).map(ex => ({
                                                ...ex,
                                                exercise_name: ex.name,
                                                block_name: ex.block_name || 'Kettlebell Complex',
                                                video_url: ex.video_url || null,
                                                short_url: ex.video_url || null, // For redundancy
                                            })),
                                            execution_style: 'Circuit',
                                            isProgramWorkout: true,
                                            triggerSession: true,
                                            isPerformance: true,
                                            phaseNumber: 4,
                                            workoutNumber: 2
                                        };

                                        navigation.navigate('ConditioningWorkout', {
                                            mode: 'conditioning',
                                            executionStyle: 'Circuit',
                                            triggerWorkout: triggerWorkout
                                        });
                                        return;
                                    }

                                    const timeline = [];
                                    const rounds = circuitExercises[0]?.sets || 3;

                                    for (let r = 1; r <= rounds; r++) {
                                        circuitExercises.forEach((ex, idx) => {
                                            // Add work step
                                            timeline.push({
                                                step_type: 'work',
                                                name: ex.name,
                                                duration: parseInt(ex.reps) || 30, // Fallback to 30s
                                                round: r,
                                                total_rounds: rounds,
                                                video_url: ex.video_url || null,
                                                short_url: ex.video_url || null,
                                                equipment: 'None',
                                            });

                                            // Add rest step (always add rest except after last round + last exercise)
                                            const isLastEx = idx === circuitExercises.length - 1;
                                            const isLastRound = r === rounds;

                                            if (!(isLastEx && isLastRound) || finishers.length > 0) {
                                                // Specific logic for Phase 4 Workout 2: No rest between exercises, 30s between rounds
                                                if (isPhase4Performance && isWorkout2) {
                                                    if (isLastEx) {
                                                        timeline.push({
                                                            step_type: 'rest',
                                                            name: 'Round Rest',
                                                            duration: 30,
                                                            round: r,
                                                            total_rounds: rounds,
                                                            next_up: isLastEx ? circuitExercises[0].name : circuitExercises[idx + 1].name
                                                        });
                                                    }
                                                } else if (isPhase4Performance && activeProgram.todaySession.program_day === 1) {
                                                    // Workout 1 rest: 15s between exercises, 30s between rounds
                                                    timeline.push({
                                                        step_type: 'rest',
                                                        name: isLastEx ? 'Round Rest' : 'Rest',
                                                        duration: isLastEx ? 30 : 15,
                                                        round: r,
                                                        total_rounds: rounds,
                                                        next_up: isLastEx ? (finishers.length > 0 && isLastRound ? finishers[0].name : circuitExercises[0].name) : circuitExercises[idx + 1].name
                                                    });
                                                } else {
                                                    timeline.push({
                                                        step_type: 'rest',
                                                        name: isLastEx ? 'Round Rest' : 'Rest',
                                                        duration: isLastEx ? 60 : 30, // 60s for round rest, 30s for exercise rest
                                                        round: r,
                                                        total_rounds: rounds,
                                                        next_up: isLastEx ? (finishers.length > 0 && isLastRound ? finishers[0].name : circuitExercises[0].name) : circuitExercises[idx + 1].name
                                                    });
                                                }
                                            }
                                        });
                                    }

                                    // Add finishers at the end
                                    finishers.forEach(finisher => {
                                        timeline.push({
                                            step_type: 'work',
                                            name: finisher.name,
                                            duration: (parseInt(finisher.reps) || 10) * 60, // Assume minutes for finishers (e.g. "15 min")
                                            isFinisher: true,
                                            round: 1,
                                            total_rounds: 1,
                                            video_url: finisher.video_url || null,
                                            short_url: finisher.video_url || null,
                                            equipment: 'None',
                                        });
                                    });

                                    const triggerWorkout = {
                                        workout_name: activeProgram.todaySession.session_name,
                                        workout_type: 'conditioning',
                                        exercises: [{
                                            exercise_name: activeProgram.todaySession.session_name,
                                            circuit_timeline: timeline,
                                            execution_style: 'Circuit',
                                            category: 'conditioning_circuit'
                                        }],
                                        execution_style: 'Circuit',
                                        isProgramWorkout: true,
                                        triggerSession: isPhase4Performance && isWorkout2, // Only true for the static Kettlebell complex
                                        isPerformance: activeProgram.workout_plan?.name?.includes('Performance'),
                                        hasFinisher: finishers.length > 0,
                                        phaseNumber: activeProgram.foundationProgress?.phaseNumber,
                                        workoutNumber: activeProgram.todaySession.program_day
                                    };

                                    navigation.navigate('ConditioningWorkout', {
                                        mode: 'conditioning',
                                        executionStyle: 'Circuit',
                                        triggerWorkout: triggerWorkout
                                    });
                                    return;
                                }

                                // For Foundation program, pass workout details
                                if (activeProgram.foundationProgress) {
                                    navigation.navigate('EmptyWorkout', {
                                        foundationWorkout: activeProgram.todaySession,
                                        phaseNumber: activeProgram.foundationProgress.phaseNumber,
                                        workoutNumber: activeProgram.todaySession.program_day,
                                    });
                                } else {
                                    navigation.navigate('EmptyWorkout', {
                                        programSession: activeProgram.todaySession,
                                        workoutPlanId: activeProgram.workout_plan_id
                                    });
                                }
                            }
                        }}
                        activeOpacity={0.8}
                    >
                        <LinearGradient
                            colors={['#D4AF37', '#BF953F']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={styles.beginWorkoutButton}
                        >
                            <Text style={styles.beginWorkoutButtonText}>BEGIN WORKOUT</Text>
                            <Ionicons name="chevron-forward" size={20} color="#1A1A1A" />
                        </LinearGradient>
                    </TouchableOpacity>
                )}
            </View>
        </LinearGradient>
    );
};

const styles = StyleSheet.create({
    activeProgramCard: {
        borderRadius: 16,
        padding: 16,
        marginTop: 12,
        marginBottom: 16,
        overflow: 'hidden',
    },
    sectionLabel: {
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        marginBottom: 0,
    },
    activeProgramContent: {
        marginTop: 12,
    },
    activeProgramInfo: {
        // flex: 1, // caused layout issues if checked?
    },
    activeProgramDayText: {
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 4,
    },
    activeProgramName: {
        fontSize: 14,
        marginBottom: 8, // Added margin for spacing
    },
    progressBarContainer: {
        marginTop: 8,
        marginBottom: 8,
    },
    progressBar: {
        height: 6,
        borderRadius: 3,
        overflow: 'hidden',
        backgroundColor: '#333333',
        marginBottom: 4,
    },
    progressFill: {
        height: '100%',
        borderRadius: 3,
    },
    progressText: {
        fontSize: 12,
        fontWeight: '500',
    },
    cooldownContainer: {
        marginBottom: 12,
        alignItems: 'center',
        marginTop: 12,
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
});

export default ActiveProgramCard;
