import { supabase } from '../supabaseClient';

export class BodyPartTrackingService {
  // Fallback mapping for exercises that don't have muscle_groups in the database
  static EXERCISE_TO_MUSCLE_GROUPS = {
    'squats': ['quads', 'glutes'],
    'bench press': ['chest', 'triceps'],
    'deadlifts': ['back', 'hamstrings', 'glutes'],
    'overhead press': ['shoulders', 'triceps'],
    'rows': ['back', 'biceps'],
    'pull-ups': ['back', 'biceps'],
    'push-ups': ['chest', 'triceps'],
    'lunges': ['quads', 'glutes'],
    'leg press': ['quads', 'glutes'],
    'bicep curls': ['biceps'],
    'tricep dips': ['triceps'],
    'planks': ['abs', 'core'],
    'crunches': ['abs'],
    'calf raises': ['calves'],
    'leg extensions': ['quads'],
    'leg curls': ['hamstrings'],
    'hip thrusts': ['glutes'],
    'romanian deadlifts': ['hamstrings', 'glutes'],
    'lateral raises': ['shoulders'],
    'front raises': ['shoulders'],
    'rear delt flyes': ['shoulders'],
    'face pulls': ['shoulders'],
    'reverse flyes': ['shoulders'],
    'hammer curls': ['biceps'],
    'preacher curls': ['biceps'],
    'concentration curls': ['biceps'],
    'tricep pushdowns': ['triceps'],
    'skull crushers': ['triceps'],
    'overhead extensions': ['triceps'],
    'step-ups': ['quads', 'glutes'],
    'split squats': ['quads', 'glutes'],
    'bulgarian split squats': ['quads', 'glutes'],
    'walking lunge': ['quads', 'glutes'],
    'reverse lunge': ['quads', 'glutes'],
    'single-leg rdl': ['hamstrings', 'glutes'],
    'hip airplane': ['glutes'],
    'cable pull-through': ['glutes'],
    'copenhagen plank': ['adductors'],
    'machine adductor': ['adductors'],
    'standing calf raises': ['calves'],
    'seated calf raises': ['calves'],
    'leg press calf raise': ['calves'],
    'dead bug': ['abs', 'core'],
    'pallof press': ['abs', 'core'],
    'side plank': ['abs', 'core'],
    'hanging knee raise': ['abs'],
    'russian twists': ['abs', 'obliques'],
    'sit-ups': ['abs'],
    'leg raises': ['abs'],
    'arnold press': ['shoulders'],
    'lat pulldown': ['back'],
    'good morning': ['hamstrings', 'glutes'],
    'trap bar deadlift': ['back', 'hamstrings', 'glutes'],
    'hip thrust': ['glutes'],
    'goblet squat': ['quads', 'glutes'],
    'safety-bar squat': ['quads', 'glutes'],
    'front squat': ['quads', 'glutes'],
    'hack squat': ['quads', 'glutes'],
    'smith squat': ['quads', 'glutes'],
    'leg press': ['quads', 'glutes'],
  };

  static async trackWorkoutBodyParts(workoutData) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('User not authenticated');

      console.log('Tracking workout body parts for:', workoutData.exercises);

      // Extract muscle groups from workout exercises
      const muscleGroups = this.extractMuscleGroupsFromWorkout(workoutData.exercises);
      
      console.log('Extracted muscle groups:', muscleGroups);
      
      // Create tracking records for each muscle group
      const trackingRecords = muscleGroups.map(muscleGroup => {
        const setsCount = BodyPartTrackingService.countSetsForMuscleGroup(workoutData.exercises, muscleGroup);
        const totalVolume = BodyPartTrackingService.calculateVolumeForMuscleGroup(workoutData.exercises, muscleGroup);
        const intensityScore = BodyPartTrackingService.calculateIntensityScore(workoutData.exercises, muscleGroup);
        
        return {
          user_id: user.id,
          muscle_group: muscleGroup,
          session_id: workoutData.id,
          tracking_date: new Date().toISOString().split('T')[0],
          workout_date: new Date().toISOString().split('T')[0],
          sets_count: setsCount,
          total_volume: totalVolume,
          duration_minutes: Math.floor(workoutData.estimated_duration / 60),
          intensity_score: intensityScore
        };
      });

      console.log('Tracking records to insert:', trackingRecords);

      // Save to body_part_tracking table
      const { data, error } = await supabase
        .from('body_part_tracking')
        .insert(trackingRecords);

      if (error) throw error;
      console.log('Body part tracking saved successfully:', data);
      return data;
    } catch (error) {
      console.error('Error tracking body parts:', error);
      throw error;
    }
  }

  // Extract unique muscle groups from workout exercises
  static extractMuscleGroupsFromWorkout(exercises) {
    const allMuscleGroups = new Set();
    
    if (!exercises || !Array.isArray(exercises)) {
      console.log('No exercises provided or exercises is not an array');
      return [];
    }
    
    exercises.forEach(exercise => {
      console.log('Processing exercise:', exercise.exercise_name, 'with muscle groups:', exercise.muscle_groups);
      
      // Check if this exercise has any completed sets
      let hasCompletedSets = false;
      if (Array.isArray(exercise.sets)) {
        hasCompletedSets = exercise.sets.some(set => {
          // Check if set is marked as completed
          if (set.completed === true) return true;
          
          // Check if set has valid reps and weight data
          const reps = parseInt(set.reps) || 0;
          const weight = set.weight;
          
          // Valid if reps > 0 and weight is either a number > 0 or "BW"
          // Handle null, undefined, empty string, and other falsy values
          return reps > 0 && (
            weight === 'BW' || 
            weight === 'bw' ||
            (weight && weight !== '' && weight !== null && weight !== undefined && (parseFloat(weight) || 0) > 0)
          );
        });
      } else if (typeof exercise.sets === 'number') {
        // For planned workouts, don't count them as completed
        hasCompletedSets = false;
      }
      
      // Only process exercises that have completed sets
      if (hasCompletedSets) {
        // First try to get muscle groups from the exercise data
        if (exercise.muscle_groups && Array.isArray(exercise.muscle_groups)) {
          exercise.muscle_groups.forEach(group => allMuscleGroups.add(group));
        }
        
        // If no muscle groups found, use fallback mapping
        if (!exercise.muscle_groups || exercise.muscle_groups.length === 0) {
          const exerciseName = exercise.exercise_name?.toLowerCase();
          if (exerciseName) {
            const fallbackGroups = this.EXERCISE_TO_MUSCLE_GROUPS[exerciseName];
            if (fallbackGroups) {
              console.log('Using fallback muscle groups for:', exerciseName, ':', fallbackGroups);
              fallbackGroups.forEach(group => allMuscleGroups.add(group));
            } else {
              console.log('No fallback muscle groups found for:', exerciseName);
            }
          } else {
            console.log('No exercise name found for exercise:', exercise);
          }
        }
      } else {
        console.log('Skipping exercise:', exercise.exercise_name, '- no completed sets');
      }
    });
    
    const result = Array.from(allMuscleGroups);
    console.log('Final muscle groups extracted:', result);
    return result;
  }

  // Count exercises for a specific muscle group
  static countExercisesForMuscleGroup(exercises, muscleGroup) {
    return exercises.filter(exercise => 
      exercise.muscle_groups && 
      exercise.muscle_groups.includes(muscleGroup)
    ).length;
  }

  // Count total sets for a specific muscle group
  static countSetsForMuscleGroup(exercises, muscleGroup) {
    return exercises
      .filter(exercise => 
        exercise.muscle_groups && 
        exercise.muscle_groups.includes(muscleGroup)
      )
      .reduce((total, exercise) => {
        // Handle both array format and number format
        if (Array.isArray(exercise.sets)) {
          // Only count completed sets (sets with actual reps and weight data)
          const completedSets = exercise.sets.filter(set => {
            // Check if set is marked as completed
            if (set.completed === true) return true;
            
                      // Check if set has valid reps and weight data
          const reps = parseInt(set.reps) || 0;
          const weight = set.weight;
          
          // Valid if reps > 0 and weight is either a number > 0 or "BW"
          // Handle null, undefined, empty string, and other falsy values
          return reps > 0 && (
            weight === 'BW' || 
            weight === 'bw' ||
            (weight && weight !== '' && weight !== null && weight !== undefined && (parseFloat(weight) || 0) > 0)
          );
          });
          return total + completedSets.length;
        } else if (typeof exercise.sets === 'number') {
          // For planned workouts, don't count them as they haven't been completed yet
          return total + 0;
        }
        return total;
      }, 0);
  }

  // Calculate total volume for a specific muscle group
  static calculateVolumeForMuscleGroup(exercises, muscleGroup) {
    return exercises
      .filter(exercise => 
        exercise.muscle_groups && 
        exercise.muscle_groups.includes(muscleGroup)
      )
      .reduce((total, exercise) => {
        let exerciseVolume = 0;
        
        // Handle both array format and number format
        if (Array.isArray(exercise.sets)) {
          // Only calculate volume for completed sets
          exerciseVolume = exercise.sets.reduce((setTotal, set) => {
            // Check if set is marked as completed
            if (set.completed === true) {
              const weight = parseFloat(set.weight) || 0;
              const reps = parseInt(set.reps) || 0;
              return setTotal + (weight * reps);
            }
            
            // Check if set has valid reps and weight data
            const reps = parseInt(set.reps) || 0;
            const weight = set.weight;
            
            // Valid if reps > 0 and weight is either a number > 0 or "BW"
            // Handle null, undefined, empty string, and other falsy values
            if (reps > 0 && (
              weight === 'BW' || 
              weight === 'bw' ||
              (weight && weight !== '' && weight !== null && weight !== undefined && (parseFloat(weight) || 0) > 0)
            )) {
              const weightValue = (weight === 'BW' || weight === 'bw') ? 0 : parseFloat(weight) || 0;
              return setTotal + (weightValue * reps);
            }
            
            return setTotal;
          }, 0);
        } else if (typeof exercise.sets === 'number') {
          // For planned workouts, don't count volume as they haven't been completed yet
          exerciseVolume = 0;
        }
        
        return total + exerciseVolume;
      }, 0);
  }

  // Calculate intensity score for a specific muscle group
  static calculateIntensityScore(exercises, muscleGroup) {
    const relevantExercises = exercises.filter(exercise => 
      exercise.muscle_groups && 
      exercise.muscle_groups.includes(muscleGroup)
    );
    
    if (relevantExercises.length === 0) return 0;
    
    // Calculate average weight per set for this muscle group
    let totalWeight = 0;
    let totalSets = 0;
    
    relevantExercises.forEach(exercise => {
      if (Array.isArray(exercise.sets)) {
        exercise.sets.forEach(set => {
          // Check if set is marked as completed
          if (set.completed === true) {
            const weight = parseFloat(set.weight) || 0;
            totalWeight += weight;
            totalSets += 1;
            return;
          }
          
          // Check if set has valid reps and weight data
          const reps = parseInt(set.reps) || 0;
          const weight = set.weight;
          
          // Valid if reps > 0 and weight is either a number > 0 or "BW"
          // Handle null, undefined, empty string, and other falsy values
          if (reps > 0 && (
            weight === 'BW' || 
            weight === 'bw' ||
            (weight && weight !== '' && weight !== null && weight !== undefined && (parseFloat(weight) || 0) > 0)
          )) {
            const weightValue = (weight === 'BW' || weight === 'bw') ? 0 : parseFloat(weight) || 0;
            totalWeight += weightValue;
            totalSets += 1;
          }
        });
      } else if (typeof exercise.sets === 'number') {
        // For planned workouts, don't count them as they haven't been completed yet
        // Skip planned workouts for intensity calculation
      }
    });
    
    const avgWeight = totalSets > 0 ? totalWeight / totalSets : 0;
    
    // Simple intensity scoring: 1-10 based on average weight
    // This is a simplified scoring system
    if (avgWeight >= 200) return 10;
    if (avgWeight >= 150) return 8;
    if (avgWeight >= 100) return 6;
    if (avgWeight >= 50) return 4;
    if (avgWeight >= 25) return 2;
    return 1;
  }

  // Get body part usage analytics for a user
  static async getUserBodyPartAnalytics(days = 30) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('User not authenticated');

      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const { data, error } = await supabase
        .from('body_part_tracking')
        .select('*')
        .eq('user_id', user.id)
        .gte('tracking_date', startDate.toISOString().split('T')[0])
        .order('tracking_date', { ascending: false });

      if (error) throw error;

      console.log('Raw body part tracking data:', data);
      console.log('Data count:', data ? data.length : 0);

      // Group by muscle group and calculate totals
      const analytics = this.calculateBodyPartAnalytics(data);
      return analytics;
    } catch (error) {
      console.error('Error getting body part analytics:', error);
      throw error;
    }
  }

  // Calculate analytics from tracking data
  static calculateBodyPartAnalytics(trackingData) {
    const muscleGroupStats = {};

    // Add null check for trackingData
    if (!trackingData || !Array.isArray(trackingData)) {
      return [];
    }

    trackingData.forEach(record => {
      if (!muscleGroupStats[record.muscle_group]) {
        muscleGroupStats[record.muscle_group] = {
          muscle_group: record.muscle_group,
          total_workouts: 0,
          total_exercises: 0,
          total_sets: 0,
          total_volume: 0,
          last_trained: null,
          frequency: 0
        };
      }

      const stats = muscleGroupStats[record.muscle_group];
      stats.total_workouts++;
      stats.total_exercises += 1; // Each record represents one exercise session
      stats.total_sets += record.sets_count || 0;
      stats.total_volume += record.total_volume || 0;
      
      const recordDate = new Date(record.tracking_date);
      if (!stats.last_trained || recordDate > new Date(stats.last_trained)) {
        stats.last_trained = record.tracking_date;
      }
    });

    // Calculate frequency (workouts per week on average)
    const daysSinceFirstWorkout = trackingData.length > 0 ? 
      (new Date() - new Date(trackingData[trackingData.length - 1].tracking_date)) / (1000 * 60 * 60 * 24) : 0;
    
    Object.values(muscleGroupStats).forEach(stats => {
      stats.frequency = daysSinceFirstWorkout > 0 ? 
        (stats.total_workouts / daysSinceFirstWorkout) * 7 : 0;
    });

    return Object.values(muscleGroupStats).sort((a, b) => b.total_volume - a.total_volume);
  }

  // Get muscle groups that haven't been trained recently
  static async getNeglectedMuscleGroups(daysThreshold = 7) {
    try {
      const analytics = await this.getUserBodyPartAnalytics(90); // Last 90 days
      const thresholdDate = new Date();
      thresholdDate.setDate(thresholdDate.getDate() - daysThreshold);

      return analytics.filter(muscleGroup => {
        if (!muscleGroup.last_trained) return true;
        return new Date(muscleGroup.last_trained) < thresholdDate;
      });
    } catch (error) {
      console.error('Error getting neglected muscle groups:', error);
      throw error;
    }
  }

  // Get muscle group training frequency recommendations
  static getMuscleGroupRecommendations() {
    return {
      'chest': { frequency: '2-3x/week', volume: '12-20 sets/week' },
      'back': { frequency: '2-3x/week', volume: '12-20 sets/week' },
      'shoulders': { frequency: '2-3x/week', volume: '9-15 sets/week' },
      'biceps': { frequency: '2-3x/week', volume: '6-12 sets/week' },
      'triceps': { frequency: '2-3x/week', volume: '6-12 sets/week' },
      'quads': { frequency: '2-3x/week', volume: '12-20 sets/week' },
      'hamstrings': { frequency: '2-3x/week', volume: '8-15 sets/week' },
      'glutes': { frequency: '2-3x/week', volume: '8-15 sets/week' },
      'calves': { frequency: '2-4x/week', volume: '8-16 sets/week' },
      'core': { frequency: '3-4x/week', volume: '6-12 sets/week' },
      'abs': { frequency: '2-3x/week', volume: '6-12 sets/week' },
      'traps': { frequency: '1-2x/week', volume: '4-8 sets/week' },
      'forearms': { frequency: '1-2x/week', volume: '4-8 sets/week' }
    };
  }

  // Get body part status for health gauges with sophisticated recovery algorithm
  static async getBodyPartStatus(userId) {
    try {
      // Get user's bodyweight
      const { data: userProfile, error: profileError } = await supabase
        .from('user_profiles')
        .select('weight')
        .eq('user_id', userId)
        .single();

      const userBodyweight = userProfile?.weight || 70; // Default to 70kg if not available
      console.log('User bodyweight:', userBodyweight);

      // Get analytics for the last 30 days
      const analytics = await this.getUserBodyPartAnalytics(30);
      console.log('Body part analytics fetched:', analytics);
      
      // Define body part combinations for the gauges
      const bodyPartCombinations = {
        'chest': ['chest'],
        'back': ['back'],
        'shoulders': ['shoulders'],
        'biceps_triceps': ['biceps', 'triceps'],
        'quads_hamstrings': ['quads', 'hamstrings'],
        'glutes': ['glutes'],
        'calves': ['calves'],
        'core': ['core', 'abs']
      };

      const status = {};

      // Calculate status for each body part combination
      for (const [key, muscleGroups] of Object.entries(bodyPartCombinations)) {
        const relevantAnalytics = analytics.filter(analytics => 
          muscleGroups.includes(analytics.muscle_group)
        );

        if (relevantAnalytics.length === 0) {
          status[key] = {
            status: 'recovered',
            lastWorkout: null,
            daysAgo: null,
            intensity: 0,
            recoveryPercentage: 0
          };
          continue;
        }

        // Find the most recent workout for this body part
        const mostRecent = relevantAnalytics.reduce((latest, current) => {
          if (!latest.last_trained) return current;
          if (!current.last_trained) return latest;
          return new Date(current.last_trained) > new Date(latest.last_trained) ? current : latest;
        });

        const daysSinceLastWorkout = mostRecent.last_trained ? 
          Math.floor((new Date() - new Date(mostRecent.last_trained)) / (1000 * 60 * 60 * 24)) : null;

        // Calculate training load relative to bodyweight
        const totalVolume = relevantAnalytics.reduce((sum, analytics) => 
          sum + (analytics.total_volume || 0), 0
        );
        const totalSets = relevantAnalytics.reduce((sum, analytics) => 
          sum + (analytics.sets_count || 0), 0
        );
        
        // Calculate relative training load (volume per kg of bodyweight)
        const relativeLoad = totalVolume / userBodyweight;
        const setsPerKg = totalSets / userBodyweight;
        
        // Calculate recovery percentage based on days since last workout and training load
        const recoveryPercentage = this.calculateRecoveryPercentage(daysSinceLastWorkout, relativeLoad, setsPerKg);
        
        // Determine status based on recovery percentage
        let statusValue = 'recovered';
        if (recoveryPercentage >= 75) {
          statusValue = 'very_sore';
        } else if (recoveryPercentage >= 50) {
          statusValue = 'sore';
        } else if (recoveryPercentage >= 25) {
          statusValue = 'slightly_sore';
        } else {
          statusValue = 'recovered';
        }

        status[key] = {
          status: statusValue,
          lastWorkout: mostRecent.last_trained,
          daysAgo: daysSinceLastWorkout,
          intensity: relativeLoad,
          recoveryPercentage: recoveryPercentage,
          totalVolume: totalVolume,
          totalSets: totalSets
        };
      }

      return status;
    } catch (error) {
      console.error('Error getting body part status:', error);
      // No fallback - only return real data
      return {};
    }
  }

  // Calculate recovery percentage based on training load and time
  static calculateRecoveryPercentage(daysSinceLastWorkout, relativeLoad, setsPerKg) {
    if (daysSinceLastWorkout === null || daysSinceLastWorkout < 0) {
      return 0; // No recent workout
    }

    // Base recovery curve: 85% -> 60% -> 30% -> 0%
    let baseRecovery = 0;
    if (daysSinceLastWorkout === 0) {
      baseRecovery = 85; // Day of workout - higher threshold
    } else if (daysSinceLastWorkout === 1) {
      baseRecovery = 60; // Day after workout - higher threshold
    } else if (daysSinceLastWorkout === 2) {
      baseRecovery = 30; // Two days after - higher threshold
    } else if (daysSinceLastWorkout >= 3) {
      baseRecovery = 0; // Fully recovered
    }

    // Adjust based on training load intensity - more aggressive scaling
    const loadMultiplier = Math.min(2.0, Math.max(0.8, relativeLoad / 500)); // Normalize around 500 kg/kg bodyweight (lower threshold)
    const setsMultiplier = Math.min(1.5, Math.max(0.8, setsPerKg / 0.3)); // Normalize around 0.3 sets/kg bodyweight (lower threshold)
    
    // Combine multipliers with more weight on load
    const intensityMultiplier = (loadMultiplier * 0.7) + (setsMultiplier * 0.3);
    
    // Apply intensity adjustment
    const adjustedRecovery = baseRecovery * intensityMultiplier;
    
    // Ensure recovery doesn't go below 0 or above 100
    return Math.max(0, Math.min(100, adjustedRecovery));
  }
}
