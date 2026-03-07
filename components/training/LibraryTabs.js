import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

const LibraryTabs = ({
    isDarkMode,
    colors,
    libraryTab,
    setLibraryTab,
    selectedFolder,
    setSelectedFolder,
    folders,
    loadFolderWorkouts,
    folderWorkouts,
    availablePrograms,
    favoriteWorkouts,
    recentWorkouts,
    navigation,
    setShowFolderModal,
    setShowWorkoutMenu,
    setSelectedWorkout,
    setFolderWorkouts
}) => {
    return (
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
                        <Ionicons name="ellipsis-horizontal" size={24} color="#D4AF37" />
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
                                folderWorkouts.map((workout, index) => (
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
                                                <Text style={[styles.workoutName, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>{workout.name || workout.workout_name}</Text>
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
                                ))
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
                                const durationWeeks = program.duration_weeks || program.duration || 12;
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
                        {recentWorkouts.length > 0 ? (
                            recentWorkouts.map((workout, index) => {
                                const workoutDate = new Date(workout.created_at);
                                const isToday = workoutDate.toDateString() === new Date().toDateString();
                                const isYesterday = workoutDate.toDateString() === new Date(Date.now() - 86400000).toDateString();

                                let dateDisplay = workoutDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                                if (isToday) dateDisplay = 'Today';
                                else if (isYesterday) dateDisplay = 'Yesterday';

                                const duration = workout.estimated_duration
                                    ? `${Math.round(workout.estimated_duration / 60)} min`
                                    : 'N/A';

                                return (
                                    <LinearGradient
                                        key={workout.workout_id || index}
                                        colors={isDarkMode ? ['#333333', '#222222'] : ['#E5E5EA', '#FFFFFF']}
                                        start={{ x: 0, y: 0 }}
                                        end={{ x: 1, y: 1 }}
                                        style={[styles.historyCard, {
                                            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border
                                        }]}
                                    >
                                        <TouchableOpacity
                                            style={styles.historyCardTouchable}
                                            onPress={() => navigation.navigate('WorkoutHistory')}
                                        >
                                            <View style={styles.historyCardHeader}>
                                                <Ionicons name="calendar" size={16} color="#D4AF37" />
                                                <Text style={[styles.historyDate, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>{dateDisplay}</Text>
                                            </View>
                                            <Text style={[styles.historyWorkoutName, { color: isDarkMode ? '#FFFFFF' : '#000000' }]}>{workout.workout_name || 'Unnamed Workout'}</Text>
                                            <View style={styles.historyCardFooter}>
                                                <Text style={[styles.historyVolume, { color: isDarkMode ? '#AAAAAA' : '#6B7280' }]}>
                                                    {workout.totalVolume > 0 ? `${Math.round(workout.totalVolume / 1000)}k kg` : duration}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                    </LinearGradient>
                                );
                            })
                        ) : (
                            <View style={styles.emptyLibraryState}>
                                <Ionicons name="time-outline" size={48} color="#AAAAAA" />
                                <Text style={styles.emptyLibraryText}>
                                    No workout history yet
                                </Text>
                            </View>
                        )}
                    </View>
                ) : null}
            </View>
        </LinearGradient>
    );
};

const styles = StyleSheet.create({
    section: {
        borderRadius: 16,
        overflow: 'hidden',
        marginTop: 8,
        borderWidth: 1,
    },
    sectionContent: {
        padding: 16,
    },
    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    sectionLabel: {
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
    },
    libraryOptionsButton: {
        padding: 8,
        marginRight: -8,
    },
    libraryTabs: {
        flexDirection: 'row',
        gap: 24,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.1)',
        marginBottom: 4,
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
        paddingVertical: 8,
        borderBottomWidth: 1,
        marginBottom: 8,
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
        alignItems: 'flex-start',
        marginBottom: 8,
    },
    workoutName: {
        fontSize: 16,
        fontWeight: '700',
        flex: 1,
        marginRight: 8,
    },
    workoutType: {
        fontSize: 12,
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    workoutDescription: {
        fontSize: 13,
        marginBottom: 12,
    },
    workoutStats: {
        flexDirection: 'row',
        gap: 16,
    },
    statItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    statText: {
        fontSize: 12,
        fontWeight: '500',
    },
    createWorkoutCard: {
        borderRadius: 16,
        marginTop: 4,
        marginBottom: 12,
        borderWidth: 1,
        borderStyle: 'dashed',
    },
    createWorkoutCardTouchable: {
        padding: 24,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
    },
    createWorkoutText: {
        fontSize: 16,
        fontWeight: '600',
        color: '#D4AF37',
    },
    emptyLibraryState: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
        gap: 12,
    },
    emptyLibraryText: {
        fontSize: 14,
        color: '#AAAAAA',
    },
    programNetflixCard: {
        height: 160,
        borderRadius: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
        overflow: 'hidden',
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
});

export default LibraryTabs;
