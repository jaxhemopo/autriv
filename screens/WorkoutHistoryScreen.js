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
  FlatList,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';
import { WorkoutFolderService } from '../services/WorkoutFolderService';
import { WorkoutPlanningService } from '../services/WorkoutPlanningService';


const formatDuration = (seconds) => {
  if (!seconds) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
};

const WorkoutHistoryScreen = ({ navigation }) => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const [workouts, setWorkouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all'); // all, created, favorite, folders
  const [folders, setFolders] = useState([]);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderDescription, setNewFolderDescription] = useState('');
  const [showWorkoutMenu, setShowWorkoutMenu] = useState(false);
  const [selectedWorkout, setSelectedWorkout] = useState(null);
  const [showFolderSelectionModal, setShowFolderSelectionModal] = useState(false);

  useEffect(() => {
    loadWorkoutHistory();
    loadFolders();
  }, []);

  const loadWorkoutHistory = async () => {
    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Load from user_created_workouts, user_favorite_workouts, and training_sessions
      const [createdWorkouts, favoriteWorkouts, trainingSessions] = await Promise.all([
        supabase
          .from('user_created_workouts')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('user_favorite_workouts')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('training_sessions')
          .select('*')
          .eq('user_id', user.id)
          .not('session_date', 'is', null)
          .order('session_date', { ascending: false })
      ]);

      let allWorkouts = [];

      // Add created workouts
      if (createdWorkouts.data) {
        allWorkouts.push(...createdWorkouts.data.map(workout => ({
          ...workout,
          id: workout.id,
          workout_id: workout.id, // Business ID for created is the UUID
          source: 'created',
          displayName: workout.workout_name || 'Custom Workout',
          is_favorite: !!workout.is_favorited
        })));
      }

      // Add favorite workouts (avoid duplicates)
      if (favoriteWorkouts.data) {
        const existingWorkoutIds = new Set(allWorkouts.map(w => w.workout_id));
        favoriteWorkouts.data.forEach(workout => {
          if (!existingWorkoutIds.has(workout.workout_id)) {
            allWorkouts.push({
              ...workout,
              id: workout.id,
              workout_id: workout.workout_id,
              source: 'favorite',
              displayName: workout.name || 'Favorite Workout',
              is_favorite: !!workout.is_favorite
            });
          }
        });
      }

      // Add training sessions
      if (trainingSessions.data) {
        trainingSessions.data.forEach(session => {
          allWorkouts.push({
            ...session,
            id: session.id,
            workout_id: `session-${session.id}`, // Unify with useTrainingScreenData
            source: 'session',
            displayName: session.session_name || 'Completed Workout',
            is_favorite: false
          });
        });
      }

      // Sort by date
      allWorkouts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      setWorkouts(allWorkouts);
    } catch (error) {
      console.error('Error loading workout history:', error);
      Alert.alert('Error', 'Failed to load workout history');
    } finally {
      setLoading(false);
    }
  };

  const loadFolders = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const userFolders = await WorkoutFolderService.getUserFolders(user.id);
      setFolders(userFolders);
    } catch (error) {
      console.error('Error loading folders:', error);
    }
  };

  const loadFolderWorkouts = async (folderId) => {
    try {
      setLoading(true);
      const workoutsFromFolder = await WorkoutFolderService.getFolderWorkouts(folderId);

      // Standardize the workouts using the same unified logic
      const standardized = workoutsFromFolder.map(w => {
        const source = w.workout_source || (w.session_date ? 'session' : 'favorite');
        let workout_id = w.workout_id || w.id;
        if (source === 'session' && !workout_id?.toString().startsWith('session-')) {
          workout_id = `session-${w.id}`;
        }

        return {
          ...w,
          id: w.id,
          workout_id: workout_id,
          source: source,
          displayName: w.displayName || w.workout_name || w.name || 'Workout',
          is_favorite: !!(w.is_favorite || w.is_favorited)
        };
      });

      setWorkouts(standardized);
    } catch (error) {
      console.error('Error loading folder workouts:', error);
      Alert.alert('Error', 'Failed to load folder workouts');
    } finally {
      setLoading(false);
    }
  };

  const createFolder = async () => {
    if (folders.length >= 4) {
      Alert.alert('Limit Reached', 'You can sort your workouts into a maximum of 4 folders.');
      return;
    }

    if (!newFolderName.trim()) {
      Alert.alert('Error', 'Please enter a folder name');
      return;
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const folder = await WorkoutFolderService.createFolder(user.id, {
        name: newFolderName.trim(),
        description: newFolderDescription.trim()
      });

      if (folder) {
        setFolders([folder, ...folders]);
        setShowFolderModal(false);
        setNewFolderName('');
        setNewFolderDescription('');
        Alert.alert('Success', 'Folder created successfully!');
      } else {
        Alert.alert('Error', 'Failed to create folder');
      }
    } catch (error) {
      console.error('Error creating folder:', error);
      Alert.alert('Error', 'Failed to create folder');
    }
  };

  const handleWorkoutAction = (action, workout) => {
    setSelectedWorkout(workout);

    switch (action) {
      case 'start':
        startWorkout(workout);
        break;
      case 'favorite':
        toggleFavorite(workout);
        break;
      case 'folder':
        setShowFolderSelectionModal(true);
        break;
      case 'removeFromFolder':
        removeFromFolder(workout);
        break;
      case 'delete':
        deleteWorkout(workout);
        break;
    }

    setShowWorkoutMenu(false);
  };

  const startWorkout = (workout) => {
    const type = (workout.type || workout.workout_type || '').toLowerCase();
    const name = (workout.workout_name || workout.displayName || '').toLowerCase();
    const exercises = workout.exercises || [];
    const firstEx = exercises[0] || {};

    // Robust Trigger Session Detection
    const isSingleItem = firstEx.execution_style === 'Single Item' || workout.execution_style === 'Single Item';
    const isTriggerSession =
      type === 'trigger_session' ||
      name.includes('trigger session') ||
      (type === 'conditioning' && isSingleItem);

    if (isTriggerSession) {
      const triggerWorkout = {
        workout_name: workout.displayName || workout.workout_name,
        workout_type: 'trigger_session',
        estimated_duration: null,
        exercises: workout.exercises || [],
        equipment_needed: ['None'],
        execution_style: 'Single Item',
        triggerSession: true
      };
      navigation.navigate('ConditioningWorkout', {
        mode: 'conditioning',
        executionStyle: 'Single Item',
        triggerWorkout: triggerWorkout
      });
      return;
    }

    if (type === 'mobility') {
      navigation.navigate('EmptyWorkout', {
        generatedWorkout: workout,
        workoutType: 'mobility'
      });
      return;
    }

    const convertedWorkout = {
      workout_name: workout.displayName || workout.workout_name,
      workout_type: workout.workout_type || workout.type,
      exercises: workout.exercises || [],
      estimated_duration: workout.estimated_duration || (workout.duration ? workout.duration * 60 : 0),
      is_favorited: workout.is_favorite || false
    };

    navigation.navigate('EmptyWorkout', { generatedWorkout: convertedWorkout });
  };

  const toggleFavorite = async (workout) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const isCurrentFavorite = !!(workout.is_favorite || workout.is_favorited);
      const newStatus = !isCurrentFavorite;

      console.log(`⭐ Toggling favorite in History for "${workout.displayName}" from ${isCurrentFavorite} to ${newStatus}`);

      // 1. Sync with source table if needed
      if (workout.source === 'created') {
        const { error } = await supabase
          .from('user_created_workouts')
          .update({ is_favorited: newStatus })
          .eq('id', workout.id);
        if (error) console.error('Error updating source favorite:', error);
      }

      // 2. Database Action in user_favorite_workouts
      if (newStatus) {
        // ADDING
        let success = false;

        // Try update if it might exist
        const res = await WorkoutPlanningService.updateFavoriteStatus(user.id, workout.workout_id, true);
        if (res.success) {
          success = true;
        }

        // If not exists, create it
        if (!success) {
          await WorkoutPlanningService.saveFavoriteWorkout(user.id, {
            name: workout.displayName,
            type: workout.type || workout.workout_type || 'Strength',
            description: workout.description || '',
            duration: workout.duration || (workout.estimated_duration ? Math.round(workout.estimated_duration / 60) : 0),
            exercises: workout.exercises || []
          });
        }
      } else {
        // REMOVING
        await WorkoutPlanningService.removeFavoriteWorkout(user.id, workout.workout_id);
      }

      // Optimistic Local update
      setWorkouts(prev => prev.map(w =>
        (w.workout_id === workout.workout_id || w.id === workout.id)
          ? { ...w, is_favorite: newStatus, is_favorited: newStatus }
          : w
      ));

      Alert.alert('Success', newStatus ? 'Added to favorites' : 'Removed from favorites');
      loadWorkoutHistory(); // Refresh to ensure sync
    } catch (error) {
      console.error('Error toggling favorite:', error);
      Alert.alert('Error', 'Failed to update favorite status');
    }
  };

  const addToFolder = async (folderId) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Determine the correct workout ID and source
      let workoutId, workoutSource;

      if (selectedWorkout.source === 'created') {
        workoutId = selectedWorkout.id;
        workoutSource = 'created';
      } else {
        workoutId = selectedWorkout.workout_id;
        workoutSource = 'favorite';
      }

      console.log('Adding workout to folder:', { workoutId, workoutSource, folderId });

      const folderItem = await WorkoutFolderService.addWorkoutToFolder(folderId, workoutId, workoutSource);

      if (folderItem) {
        Alert.alert('Success', 'Workout added to folder!');
        setShowFolderSelectionModal(false);

        // Refresh the current view if we're in folders mode
        if (filterType === 'folders' && selectedFolder) {
          loadFolderWorkouts(selectedFolder.id);
        }
      } else {
        Alert.alert('Error', 'Failed to add workout to folder');
      }
    } catch (error) {
      console.error('Error adding to folder:', error);
      Alert.alert('Error', 'Failed to add workout to folder');
    }
  };

  const deleteWorkout = (workout) => {
    Alert.alert(
      'Delete Workout',
      `Are you sure you want to delete "${workout.displayName || workout.workout_name || workout.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: { user } } = await supabase.auth.getUser();
              if (!user) return;

              console.log('Deleting workout full object:', JSON.stringify(workout, null, 2));

              // 1. Handle Folder Item Removal First (if applicable)
              if (workout.folder_item_id) {
                console.log('Removing from folder first:', workout.folder_item_id);
                const removed = await WorkoutFolderService.removeWorkoutFromFolder(workout.folder_item_id);
                if (removed) {
                  // Update local state by filtering out this specific folder item
                  if (selectedFolder) {
                    setWorkouts(prev => prev.filter(w => w.folder_item_id !== workout.folder_item_id));
                  }
                  Alert.alert('Success', 'Workout removed from folder');
                  return; // Stop here if we just wanted to remove from folder
                }
              }

              // 2. Handle Global Deletion (only if NOT in a folder view, or if explicitly requested)
              // If we are in a folder, the action above should have handled it. 
              // If we are in 'all' or 'favorites', we delete globally.
              if (filterType === 'folders' && selectedFolder) {
                // Fallback if folder_item_id was missing but we are in folder view
                Alert.alert('Error', 'Could not remove from folder (missing ID)');
                return;
              }

              const source = workout.source || workout.workout_source;
              const isCreated = source === 'created';

              if (isCreated && workout.id) {
                const { error } = await supabase
                  .from('user_created_workouts')
                  .delete()
                  .eq('id', workout.id);
                if (error) throw error;
              } else if (workout.workout_id) {
                const { error } = await supabase
                  .from('user_favorite_workouts')
                  .delete()
                  .eq('workout_id', workout.workout_id);
                if (error) throw error;
              } else {
                console.warn('No valid ID found for global deletion');
                Alert.alert('Error', 'Could not find workout ID to delete');
                return;
              }

              // Update local state
              setWorkouts(prev => prev.filter(w =>
                isCreated ? w.id !== workout.id : w.workout_id !== workout.workout_id
              ));

              Alert.alert('Success', 'Workout deleted');

              loadWorkoutHistory();
            } catch (error) {
              console.error('Error deleting workout:', error);
              Alert.alert('Error', 'Failed to delete workout');
            }
          }
        }
      ]
    );
  };

  const deleteFolder = (folder) => {
    Alert.alert(
      'Delete Folder',
      `Are you sure you want to delete "${folder.name}"? This will remove the folder but keep the workouts.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const success = await WorkoutFolderService.deleteFolder(folder.id);

              if (success) {
                // Remove from folders list
                setFolders(folders.filter(f => f.id !== folder.id));

                // If this folder was selected, clear selection
                if (selectedFolder?.id === folder.id) {
                  setSelectedFolder(null);
                  loadWorkoutHistory(); // Load all workouts instead
                }

                Alert.alert('Success', 'Folder deleted successfully');
              } else {
                Alert.alert('Error', 'Failed to delete folder');
              }
            } catch (error) {
              console.error('Error deleting folder:', error);
              Alert.alert('Error', 'Failed to delete folder');
            }
          }
        }
      ]
    );
  };

  const removeFromFolder = async (workout) => {
    if (!selectedFolder) return;

    Alert.alert(
      'Remove from Folder',
      `Remove "${workout.displayName}" from "${selectedFolder.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const success = await WorkoutFolderService.removeWorkoutFromFolder(workout.folder_item_id);

              if (success) {
                // Remove from current list
                setWorkouts(workouts.filter(w => w.folder_item_id !== workout.folder_item_id));
                Alert.alert('Success', 'Workout removed from folder');
              } else {
                Alert.alert('Error', 'Failed to remove workout from folder');
              }
            } catch (error) {
              console.error('Error removing workout from folder:', error);
              Alert.alert('Error', 'Failed to remove workout from folder');
            }
          }
        }
      ]
    );
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const formatDuration = (seconds) => {
    if (!seconds) return 'Unknown';
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) {
      return `${hours}h ${minutes % 60}m`;
    }
    return `${minutes}m`;
  };

  const getFilteredWorkouts = () => {
    let filtered = workouts;

    // Apply type filter
    if (filterType !== 'all' && filterType !== 'folders') {
      if (filterType === 'favorite') {
        filtered = filtered.filter(workout => workout.is_favorite || workout.is_favorited);
      } else {
        filtered = filtered.filter(workout => workout.source === filterType);
      }
    }

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(workout =>
        workout.displayName?.toLowerCase().includes(query) ||
        workout.workout_type?.toLowerCase().includes(query) ||
        workout.type?.toLowerCase().includes(query)
      );
    }

    return filtered;
  };

  const filteredWorkouts = getFilteredWorkouts();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}
    >
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.background }]}>
        <TouchableOpacity
          style={[styles.backButton, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.02)' }]}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Library & History</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[0]}
      >
        <View style={{ backgroundColor: colors.background }}>
          {/* Search Bar */}
          <View style={[styles.content, { paddingBottom: 0 }]}>
            <View style={styles.searchContainer}>
              <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}>
                <Ionicons name="search" size={20} color={colors.textSecondary} />
                <TextInput
                  style={[styles.searchInput, { color: colors.text }]}
                  placeholder="Search workouts or types..."
                  placeholderTextColor={colors.textSecondary}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                {searchQuery !== '' && (
                  <TouchableOpacity onPress={() => setSearchQuery('')}>
                    <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Filter Buttons */}
            <View style={styles.filterContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterScroll}
              >
                {[
                  { key: 'all', label: 'All', icon: 'list' },
                  { key: 'favorite', label: 'Favorites', icon: 'heart' },
                  { key: 'folders', label: 'Folders', icon: 'folder' },
                  { key: 'created', label: 'Custom', icon: 'create' },
                  { key: 'session', label: 'History', icon: 'time' }
                ].map(filter => (
                  <TouchableOpacity
                    key={filter.key}
                    style={[
                      styles.filterButton,
                      { backgroundColor: colors.card },
                      filterType === filter.key && styles.filterButtonActive,
                    ]}
                    onPress={() => {
                      setFilterType(filter.key);
                      if (filter.key === 'folders') {
                        setSelectedFolder(null);
                      } else {
                        loadWorkoutHistory();
                      }
                    }}
                  >
                    <Ionicons
                      name={filterType === filter.key ? filter.icon : `${filter.icon}-outline`}
                      size={16}
                      color={filterType === filter.key ? '#D4AF37' : colors.textSecondary}
                      style={styles.filterIcon}
                    />
                    <Text style={[
                      styles.filterButtonText,
                      { color: filterType === filter.key ? '#D4AF37' : colors.textSecondary }
                    ]}>
                      {filter.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </View>

        <View style={styles.content}>
          {/* Folders Section */}
          {filterType === 'folders' && (
            <View style={{ marginBottom: 24 }}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Folders</Text>
                <TouchableOpacity
                  style={[styles.addFolderButton, { backgroundColor: isDarkMode ? 'rgba(212, 175, 55, 0.1)' : 'rgba(212, 175, 55, 0.05)' }]}
                  onPress={() => setShowFolderModal(true)}
                >
                  <Ionicons name="add" size={24} color="#D4AF37" />
                </TouchableOpacity>
              </View>

              {folders.length > 0 ? (
                <View style={styles.folderGrid}>
                  {folders.map(folder => (
                    <TouchableOpacity
                      key={folder.id}
                      style={[
                        styles.folderCard,
                        { borderColor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)', backgroundColor: colors.card },
                        selectedFolder?.id === folder.id && { borderColor: folder.color, borderWidth: 2 }
                      ]}
                      onPress={() => {
                        setSelectedFolder(folder);
                        loadFolderWorkouts(folder.id);
                      }}
                      onLongPress={() => deleteFolder(folder)}
                    >
                      <View style={[styles.folderIcon, { backgroundColor: folder.color + '20' }]}>
                        <Ionicons name="folder" size={20} color={folder.color} />
                      </View>
                      <Text style={[styles.folderName, { color: colors.text }]} numberOfLines={1}>
                        {folder.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : (
                <View style={styles.emptyLibraryState}>
                  <Ionicons name="folder-outline" size={48} color={colors.textSecondary} />
                  <Text style={[styles.emptyLibraryText, { color: colors.textSecondary }]}>
                    No folders yet. Create folders to organize your routines.
                  </Text>
                </View>
              )}
              {selectedFolder && (
                <View style={[styles.sectionHeader, { marginTop: 12, marginBottom: 8 }]}>
                  <Text style={[styles.sectionTitle, { color: colors.text, fontSize: 16 }]}>
                    Workouts in {selectedFolder.name}
                  </Text>
                </View>
              )}
            </View>
          )}

          {/* Workouts List */}
          {loading ? (
            <View style={styles.loadingContainer}>
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
                Loading workout history...
              </Text>
            </View>
          ) : (
            filterType === 'folders' && selectedFolder ? (
              // GRID VIEW FOR FOLDERS
              <FlatList
                data={filteredWorkouts}
                keyExtractor={(item, index) => `${item.folder_item_id || item.id || index}`}
                numColumns={2}
                columnWrapperStyle={styles.gridRow}
                contentContainerStyle={[styles.gridContainer, { paddingBottom: 100 }]}
                scrollEnabled={false} // Parent ScrollView handles scrolling
                ListEmptyComponent={
                  <View style={styles.emptyContainer}>
                    <Ionicons name="folder-open-outline" size={64} color={colors.textSecondary} />
                    <Text style={[styles.emptyTitle, { color: colors.text }]}>Folder is empty</Text>
                    <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                      Add workouts from your library or history
                    </Text>
                  </View>
                }
                renderItem={({ item: workout }) => {
                  // Ensure IDs are preserved
                  const actionableWorkout = {
                    ...workout,
                    // Fallbacks for critical IDs
                    id: workout.id,
                    workout_id: workout.workout_id,
                    folder_item_id: workout.folder_item_id,
                    source: workout.source || workout.workout_source // Ensure source is carried
                  };

                  const isMobility = workout.workout_type === 'mobility' || workout.type === 'mobility';
                  const isConditioning = workout.workout_type === 'conditioning' || workout.type === 'conditioning';
                  const isTrigger = workout.workout_type === 'trigger_session' || workout.type === 'trigger_session';

                  return (
                    <TouchableOpacity
                      style={[styles.gridCard, { backgroundColor: colors.card, borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}
                      onPress={() => navigation.navigate('WorkoutDetail', { workout: actionableWorkout })}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.gridCardHeader, { backgroundColor: isMobility ? '#8B5CF615' : isConditioning ? '#F59E0B15' : isTrigger ? '#10B98115' : selectedFolder.color + '15' }]}>
                        <Ionicons
                          name={isMobility ? "body" : isConditioning ? "footsteps" : isTrigger ? "flash" : "barbell"}
                          size={24}
                          color={isMobility ? "#A78BFA" : isConditioning ? "#F59E0B" : isTrigger ? "#10B981" : selectedFolder.color}
                        />
                        <TouchableOpacity
                          style={styles.gridCardMenu}
                          onPress={() => {
                            setSelectedWorkout(actionableWorkout);
                            setShowWorkoutMenu(true);
                          }}
                        >
                          <Ionicons name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.gridCardContent}>
                        <Text style={[styles.gridCardTitle, { color: colors.text }]} numberOfLines={2}>
                          {workout.displayName || workout.workout_name || workout.name || 'Untitled'}
                        </Text>
                        <Text style={[styles.gridCardSubtitle, { color: colors.textSecondary }]}>
                          {workout.exercises?.length || 0} Exercises • {formatDuration(workout.estimated_duration || workout.duration * 60)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                }}
              />
            ) : (
              // LIST VIEW FOR HISTORY / FAVORITES (Standard)
              filteredWorkouts.length > 0 ? (
                <View style={styles.listContainer}>
                  {filteredWorkouts.map((workout, index) => {
                    const actionableWorkout = {
                      ...workout,
                      id: workout.id,
                      workout_id: workout.workout_id,
                      folder_item_id: workout.folder_item_id
                    };

                    const isMobility = workout.workout_type === 'mobility' || workout.type === 'mobility';
                    const isConditioning = workout.workout_type === 'conditioning' || workout.type === 'conditioning';
                    const isTrigger = workout.workout_type === 'trigger_session' || workout.type === 'trigger_session';

                    return (
                      <TouchableOpacity
                        key={`${workout.source}-${workout.id || workout.workout_id}-${index}`}
                        style={[styles.workoutCard, { backgroundColor: colors.card, borderColor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' }]}
                        activeOpacity={0.7}
                        onPress={() => navigation.navigate('WorkoutDetail', { workout })}
                      >
                        <View style={styles.workoutHeader}>
                          <View style={styles.workoutTopRow}>
                            <View style={[styles.typeBadge, { backgroundColor: isMobility ? '#8B5CF620' : isConditioning ? '#F59E0B20' : isTrigger ? '#10B98120' : '#D4AF3720' }]}>
                              <Ionicons
                                name={isMobility ? "body" : isConditioning ? "footsteps" : isTrigger ? "flash" : "barbell"}
                                size={12}
                                color={isMobility ? "#A78BFA" : isConditioning ? "#F59E0B" : isTrigger ? "#10B981" : "#D4AF37"}
                              />
                              <Text style={[styles.typeBadgeText, { color: isMobility ? "#A78BFA" : isConditioning ? "#F59E0B" : isTrigger ? "#10B981" : "#D4AF37" }]}>
                                {workout.workout_type || workout.type || 'Strength'}
                              </Text>
                            </View>
                            <View style={styles.workoutActions}>
                              <TouchableOpacity
                                style={[styles.actionButton, { backgroundColor: isDarkMode ? 'rgba(212, 175, 55, 0.1)' : 'rgba(212, 175, 55, 0.05)' }]}
                                onPress={() => startWorkout(workout)}
                              >
                                <Ionicons name="play" size={18} color="#D4AF37" />
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.actionButton, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.02)' }]}
                                onPress={() => {
                                  setSelectedWorkout(actionableWorkout);
                                  setShowWorkoutMenu(true);
                                }}
                              >
                                <Ionicons name="ellipsis-horizontal" size={18} color={colors.textSecondary} />
                              </TouchableOpacity>
                            </View>
                          </View>

                          <Text style={[styles.workoutName, { color: colors.text }]}>
                            {workout.displayName || workout.workout_name || workout.name}
                          </Text>
                        </View>

                        <View style={styles.workoutDetails}>
                          <View style={styles.detailItem}>
                            <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
                            <Text style={[styles.detailText, { color: colors.textSecondary }]}>
                              {formatDuration(workout.estimated_duration || workout.duration * 60)}
                            </Text>
                          </View>
                          <View style={styles.detailItem}>
                            <Ionicons name="fitness-outline" size={14} color={colors.textSecondary} />
                            <Text style={[styles.detailText, { color: colors.textSecondary }]}>
                              {workout.exercises?.length || 0} Exercises
                            </Text>
                          </View>
                          <View style={styles.detailItem}>
                            <Ionicons name="calendar-outline" size={14} color={colors.textSecondary} />
                            <Text style={[styles.detailText, { color: colors.textSecondary }]}>
                              {formatDate(workout.created_at)}
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.emptyContainer}>
                  <View style={[styles.folderIcon, { width: 80, height: 80, borderRadius: 40, backgroundColor: isDarkMode ? 'rgba(212, 175, 55, 0.1)' : 'rgba(212, 175, 55, 0.05)' }]}>
                    <Ionicons name="fitness" size={40} color="#D4AF37" />
                  </View>
                  <Text style={[styles.emptyTitle, { color: colors.text }]}>
                    No workouts found
                  </Text>
                  <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                    {searchQuery ? 'Try adjusting your search' : 'Complete your first workout to see it here'}
                  </Text>
                </View>
              )
            )
          )}
        </View>
      </ScrollView>

      {/* Create Folder Modal */}
      <Modal
        visible={showFolderModal}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Create Folder</Text>
              <TouchableOpacity onPress={() => setShowFolderModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.background, color: colors.text }]}
              placeholder="Folder name"
              placeholderTextColor={colors.textSecondary}
              value={newFolderName}
              onChangeText={setNewFolderName}
            />

            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.background, color: colors.text }]}
              placeholder="Description (optional)"
              placeholderTextColor={colors.textSecondary}
              value={newFolderDescription}
              onChangeText={setNewFolderDescription}
              multiline
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.background }]}
                onPress={() => setShowFolderModal(false)}
              >
                <Text style={[styles.modalButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: colors.primary }]}
                onPress={createFolder}
              >
                <Text style={[styles.modalButtonText, { color: '#fff' }]}>Create</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Workout Menu Modal */}
      <Modal
        visible={showWorkoutMenu}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Workout Options</Text>
              <TouchableOpacity onPress={() => setShowWorkoutMenu(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('start', selectedWorkout)}
            >
              <Ionicons name="play" size={20} color={colors.primary} />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Start Workout</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('favorite', selectedWorkout)}
            >
              <Ionicons
                name={selectedWorkout?.is_favorite || selectedWorkout?.is_favorited ? "heart" : "heart-outline"}
                size={20}
                color="#EF4444"
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                {selectedWorkout?.is_favorite || selectedWorkout?.is_favorited ? 'Remove from Favorites' : 'Add to Favorites'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('folder', selectedWorkout)}
            >
              <Ionicons name="folder" size={20} color={colors.primary} />
              <Text style={[styles.menuItemText, { color: colors.text }]}>Add to Folder</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => handleWorkoutAction('delete', selectedWorkout)}
            >
              <Ionicons
                name={selectedFolder ? "remove-circle-outline" : "trash-outline"}
                size={20}
                color="#EF4444"
              />
              <Text style={[styles.menuItemText, { color: '#EF4444' }]}>
                {selectedFolder ? 'Remove from Folder' : 'Delete Workout'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Folder Selection Modal */}
      <Modal
        visible={showFolderSelectionModal}
        animationType="slide"
        transparent={true}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Select Folder</Text>
              <TouchableOpacity onPress={() => setShowFolderSelectionModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            {folders.length > 0 ? (
              folders.map(folder => (
                <TouchableOpacity
                  key={folder.id}
                  style={styles.folderMenuItem}
                  onPress={() => addToFolder(folder.id)}
                >
                  <View style={[styles.folderMenuIcon, { backgroundColor: folder.color + '20' }]}>
                    <Ionicons name="folder" size={20} color={folder.color} />
                  </View>
                  <Text style={[styles.folderMenuText, { color: colors.text }]}>{folder.name}</Text>
                </TouchableOpacity>
              ))
            ) : (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No folders available. Create a folder first.
              </Text>
            )}

            <TouchableOpacity
              style={[styles.folderMenuItem, { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 10, paddingTop: 15 }]}
              onPress={() => {
                setShowFolderSelectionModal(false);
                setShowFolderModal(true);
              }}
            >
              <View style={[styles.folderMenuIcon, { backgroundColor: colors.primary + '20' }]}>
                <Ionicons name="add" size={20} color={colors.primary} />
              </View>
              <Text style={[styles.folderMenuText, { color: colors.primary }]}>Create New Folder</Text>
            </TouchableOpacity>
          </View>
        </View>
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
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backButton: {
    padding: 8,
    borderRadius: 12,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  headerSpacer: {
    width: 40,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  content: {
    padding: 16,
  },
  searchContainer: {
    marginBottom: 20,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    marginLeft: 12,
    fontSize: 16,
    fontWeight: '500',
  },
  filterContainer: {
    marginBottom: 24,
  },
  filterScroll: {
    flexDirection: 'row',
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    marginRight: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  filterButtonActive: {
    borderColor: '#D4AF37',
  },
  filterIcon: {
    marginRight: 6,
  },
  filterButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  addFolderButton: {
    padding: 4,
  },
  folderGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 24,
  },
  folderCard: {
    width: '30.5%',
    aspectRatio: 1,
    borderRadius: 16,
    padding: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  folderIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  folderName: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  workoutCard: {
    borderRadius: 20,
    marginBottom: 16,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  workoutCardSelected: {
    borderColor: '#D4AF37',
    borderWidth: 2,
  },
  workoutHeader: {
    padding: 16,
    paddingBottom: 12,
  },
  workoutTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    gap: 4,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  workoutName: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
    letterSpacing: -0.4,
  },
  workoutDetails: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailText: {
    fontSize: 13,
    fontWeight: '500',
  },
  workoutActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    padding: 8,
    borderRadius: 10,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
  },
  loadingText: {
    fontSize: 16,
    marginTop: 12,
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
    paddingHorizontal: 40,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginTop: 20,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  modalContent: {
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    padding: 24,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  modalInput: {
    width: '100%',
    padding: 16,
    borderRadius: 16,
    marginBottom: 16,
    fontSize: 16,
    fontWeight: '500',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 16,
    marginBottom: 8,
  },
  menuItemText: {
    marginLeft: 16,
    fontSize: 16,
    fontWeight: '600',
  },
  folderMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 8,
  },
  folderMenuIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  folderMenuText: {
    marginLeft: 16,
    fontSize: 16,
    fontWeight: '600',
  },
  emptyLibraryState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyLibraryText: {
    marginTop: 16,
    fontSize: 16,
    fontWeight: '500',
    textAlign: 'center',
    opacity: 0.6,
  },
});

export default WorkoutHistoryScreen;
