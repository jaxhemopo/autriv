import React from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { LinearGradient } from 'expo-linear-gradient';

const WorkoutDetailScreen = ({ route, navigation }) => {
    const { workout } = route.params;
    const { colors, isDarkMode } = useTheme();
    const insets = useSafeAreaInsets();

    // Helper functions
    const formatDate = (dateString) => {
        return new Date(dateString).toLocaleDateString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    };

    const formatDuration = (seconds) => {
        if (!seconds) return 'Unknown';
        const mins = Math.ceil(seconds / 60);
        return `${mins} min`;
    };

    // Calculate generic stats
    const totalVolume = workout.exercises?.reduce((acc, ex) => {
        return acc + (ex.sets?.reduce((sAcc, s) => {
            // Only count completed sets with weight and reps
            if (!s.completed && !s.weight) return sAcc;
            return sAcc + ((parseFloat(s.weight) || 0) * (parseFloat(s.reps) || 0));
        }, 0) || 0);
    }, 0) || 0;

    const totalSets = workout.exercises?.reduce((acc, ex) => acc + (ex.sets?.length || 0), 0) || 0;




    return (
        <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['left', 'right']}>
            {/* Header */}
            <View style={[styles.header, { paddingTop: insets.top, borderBottomColor: colors.border }]}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={24} color={colors.text} />
                </TouchableOpacity>
                <Text style={[styles.headerTitle, { color: colors.text }]}>Workout Details</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView contentContainerStyle={styles.content}>

                {/* Title Card */}
                <View style={[styles.card, { backgroundColor: colors.card, marginBottom: 16 }]}>
                    <View style={styles.titleRow}>
                        <Ionicons
                            name={workout.workout_type?.toLowerCase().includes('cardio') ? "footsteps" : "barbell"}
                            size={32}
                            color="#D4AF37"
                        />
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={[styles.workoutName, { color: colors.text }]}>{workout.displayName || workout.workout_name}</Text>
                            <Text style={[styles.workoutDate, { color: colors.textSecondary }]}>{formatDate(workout.created_at)}</Text>
                        </View>
                    </View>

                    {/* Quick Stats Grid */}
                    <View style={styles.statsGrid}>
                        <View style={styles.statItem}>
                            <Ionicons name="time-outline" size={20} color={colors.textSecondary} />
                            <Text style={[styles.statValue, { color: colors.text }]}>{formatDuration(workout.estimated_duration || workout.duration * 60)}</Text>
                            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Duration</Text>
                        </View>
                        <View style={[styles.statItem, styles.statBorder]}>
                            <Ionicons name="layers-outline" size={20} color={colors.textSecondary} />
                            <Text style={[styles.statValue, { color: colors.text }]}>{totalSets}</Text>
                            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Total Sets</Text>
                        </View>
                        <View style={styles.statItem}>
                            <Ionicons name="scale-outline" size={20} color={colors.textSecondary} />
                            <Text style={[styles.statValue, { color: colors.text }]}>{Math.round(totalVolume).toLocaleString()} kg</Text>
                            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Volume</Text>
                        </View>
                    </View>
                </View>



                {/* Exercises List */}
                <Text style={[styles.sectionHeader, { color: '#D4AF37' }]}>EXERCISES</Text>

                {workout.exercises?.map((exercise, index) => (
                    <View key={index} style={[styles.card, { backgroundColor: colors.card, marginBottom: 12 }]}>
                        <View style={styles.exerciseHeader}>
                            <View style={styles.exerciseNumber}>
                                <Text style={{ color: '#000', fontWeight: 'bold' }}>{index + 1}</Text>
                            </View>
                            <Text style={[styles.exerciseName, { color: colors.text }]}>{exercise.exercise_name || exercise.name}</Text>
                        </View>

                        {/* Sets Table */}
                        <View style={styles.setsTable}>
                            <View style={[styles.setRow, { borderBottomColor: colors.border, borderBottomWidth: 1, paddingBottom: 8 }]}>
                                <Text style={[styles.setHeaderText, { color: colors.textSecondary, width: 40 }]}>SET</Text>
                                <Text style={[styles.setHeaderText, { color: colors.textSecondary, flex: 1, textAlign: 'center' }]}>KG</Text>
                                <Text style={[styles.setHeaderText, { color: colors.textSecondary, flex: 1, textAlign: 'center' }]}>REPS</Text>
                            </View>
                            {exercise.sets?.map((set, setIdx) => (
                                <View key={setIdx} style={[styles.setRow, { marginTop: 8 }]}>
                                    <View style={[styles.setBadge, { backgroundColor: isDarkMode ? '#333' : '#eee' }]}>
                                        <Text style={{ fontSize: 10, color: colors.text }}>{setIdx + 1}</Text>
                                    </View>
                                    <Text style={[styles.setValue, { color: colors.text, flex: 1 }]}>{set.weight || '-'}</Text>
                                    <Text style={[styles.setValue, { color: colors.text, flex: 1 }]}>{set.reps || '-'}</Text>
                                </View>
                            ))}
                        </View>
                    </View>
                ))}

            </ScrollView>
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
        paddingHorizontal: 16,
        paddingBottom: 12,
        borderBottomWidth: 1,
    },
    backButton: {
        padding: 8,
        marginLeft: -8,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: 'bold',
    },
    content: {
        padding: 16,
        paddingBottom: 40,
    },
    card: {
        borderRadius: 16,
        padding: 16,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 20,
    },
    workoutName: {
        fontSize: 20,
        fontWeight: '800',
        marginBottom: 4,
    },
    workoutDate: {
        fontSize: 14,
    },
    statsGrid: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        borderTopWidth: 1,
        borderColor: 'rgba(128,128,128, 0.2)',
        paddingTop: 16,
    },
    statItem: {
        alignItems: 'center',
        flex: 1,
    },
    statBorder: {
        borderLeftWidth: 1,
        borderRightWidth: 1,
        borderColor: 'rgba(128,128,128, 0.2)',
    },
    statValue: {
        fontSize: 18,
        fontWeight: 'bold',
        marginVertical: 4,
    },
    statLabel: {
        fontSize: 12,
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        marginBottom: 12,
    },
    volumeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
    },
    volumeLabel: {
        width: 80,
        fontSize: 14,
        fontWeight: '500',
    },
    volumeBarContainer: {
        flex: 1,
        height: 8,
        backgroundColor: 'rgba(128,128,128, 0.2)',
        borderRadius: 4,
        marginHorizontal: 12,
        overflow: 'hidden',
    },
    volumeBar: {
        height: '100%',
        borderRadius: 4,
    },
    volumeValue: {
        fontSize: 12,
        width: 50,
        textAlign: 'right',
    },
    sectionHeader: {
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1,
        marginBottom: 12,
        marginTop: 8,
    },
    exerciseHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
    },
    exerciseNumber: {
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: '#D4AF37',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    exerciseName: {
        fontSize: 16,
        fontWeight: 'bold',
        flex: 1,
    },
    setsTable: {
        paddingHorizontal: 8,
    },
    setRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    setHeaderText: {
        fontSize: 10,
        fontWeight: 'bold',
    },
    setBadge: {
        width: 20,
        height: 20,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 16,
    },
    setValue: {
        fontSize: 16,
        textAlign: 'center',
        fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    },
});

export default WorkoutDetailScreen;
