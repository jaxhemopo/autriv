import { supabase } from '../supabaseClient';

export class WorkoutPlanningService {
  // Default workouts that are automatically added to new users' favorites
  static DEFAULT_WORKOUTS = [
    {
      id: 'default-full-body',
      name: 'Full Body',
      type: 'Strength',
      description: 'Complete full body workout',
      duration: 60,
      exercises: [
        { name: 'Squats', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Bench Press', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Deadlifts', sets: 3, reps: '6-8', rest: '120s' },
        { name: 'Overhead Press', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Rows', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Planks', sets: 3, reps: '30-60s', rest: '60s' },
      ],
      muscleGroups: ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'abs', 'quads', 'hamstrings', 'calves'],
      isDefault: true,
      isFavorite: true,
    },
    {
      id: 'default-upper-body',
      name: 'Upper Body',
      type: 'Strength',
      description: 'Chest, back, shoulders, arms',
      duration: 50,
      exercises: [
        { name: 'Bench Press', sets: 4, reps: '8-12', rest: '90s' },
        { name: 'Pull-ups', sets: 3, reps: '6-10', rest: '90s' },
        { name: 'Overhead Press', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Rows', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Bicep Curls', sets: 3, reps: '10-15', rest: '60s' },
        { name: 'Tricep Dips', sets: 3, reps: '8-12', rest: '60s' },
      ],
      muscleGroups: ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
      isDefault: true,
      isFavorite: true,
    },
    {
      id: 'default-lower-body',
      name: 'Lower Body',
      type: 'Strength',
      description: 'Legs and core focus',
      duration: 45,
      exercises: [
        { name: 'Squats', sets: 4, reps: '8-12', rest: '90s' },
        { name: 'Romanian Deadlifts', sets: 3, reps: '8-12', rest: '90s' },
        { name: 'Lunges', sets: 3, reps: '10-12 each', rest: '60s' },
        { name: 'Leg Press', sets: 3, reps: '10-15', rest: '90s' },
        { name: 'Calf Raises', sets: 4, reps: '15-20', rest: '60s' },
        { name: 'Planks', sets: 3, reps: '30-60s', rest: '60s' },
      ],
      muscleGroups: ['quads', 'hamstrings', 'glutes', 'calves', 'abs'],
      isDefault: true,
      isFavorite: true,
    },
  ];

  // Get user's favorite workouts
  static async getUserFavoriteWorkouts(userId) {
    try {
      const { data: favorites, error } = await supabase
        .from('user_favorite_workouts')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching favorite workouts:', error);
        return [];
      }

      // Return empty array if no favorites - no automatic default workouts
      if (favorites.length === 0) {
        return [];
      }

      return favorites;
    } catch (error) {
      console.error('Error getting favorite workouts:', error);
      return [];
    }
  }

  // Create default workouts for new users
  static async createDefaultWorkouts(userId) {
    try {
      // Check if default workouts already exist for this user
      const { data: existingDefaults, error: checkError } = await supabase
        .from('user_favorite_workouts')
        .select('workout_id')
        .eq('user_id', userId)
        .in('workout_id', this.DEFAULT_WORKOUTS.map(w => w.id));

      if (checkError) {
        console.error('Error checking existing default workouts:', checkError);
        return;
      }

      // If defaults already exist, don't create duplicates
      if (existingDefaults && existingDefaults.length > 0) {
        console.log('Default workouts already exist for user');
        return;
      }

      const defaultWorkouts = this.DEFAULT_WORKOUTS.map(workout => ({
        user_id: userId,
        workout_id: workout.id,
        name: workout.name,
        type: workout.type,
        description: workout.description,
        duration: workout.duration,
        exercises: workout.exercises,
        muscle_groups: workout.muscleGroups,
        is_default: true,
        is_favorite: true,
        created_at: new Date().toISOString(),
      }));

      const { error } = await supabase
        .from('user_favorite_workouts')
        .insert(defaultWorkouts);

      if (error) {
        console.error('Error creating default workouts:', error);
      } else {
        console.log('Default workouts created successfully');
      }
    } catch (error) {
      console.error('Error creating default workouts:', error);
    }
  }

  // Save a workout to user's favorites
  static async saveFavoriteWorkout(userId, workout) {
    try {
      const workoutId = `custom-${Date.now()}`;
      const workoutData = {
        user_id: userId,
        workout_id: workoutId,
        name: workout.name,
        type: workout.type,
        description: workout.description,
        duration: workout.duration,
        exercises: workout.exercises,
        muscle_groups: workout.muscleGroups || [],
        is_default: false,
        is_favorite: true,
        created_at: new Date().toISOString(),
      };

      console.log('💾 Saving favorite workout:', { userId, workoutId, workoutName: workout.name });

      const { data, error } = await supabase
        .from('user_favorite_workouts')
        .insert([workoutData])
        .select()
        .single();

      if (error) {
        console.error('❌ Error saving favorite workout:', error);
        return null;
      }

      console.log('✅ Favorite workout saved successfully:', data);
      return workoutId;
    } catch (error) {
      console.error('❌ Error saving favorite workout:', error);
      return null;
    }
  }

  // Update favorite status of a workout
  static async updateFavoriteStatus(userId, workoutId, isFavorite) {
    try {
      console.log(`⭐ Updating favorite status for ${workoutId}: ${isFavorite}`);
      const { data, error } = await supabase
        .from('user_favorite_workouts')
        .update({ is_favorite: isFavorite })
        .eq('user_id', userId)
        .eq('workout_id', workoutId)
        .select();

      if (error) {
        console.error('Error updating favorite status:', error);
        return { success: false, error };
      }

      // If no rows were updated, return success: false so caller can fallback to save
      if (!data || data.length === 0) {
        console.log('⚠️ No existing favorite record found to update.');
        return { success: false, message: 'No record found' };
      }

      return { success: true };
    } catch (error) {
      console.error('Error updating favorite status:', error);
      return { success: false, error };
    }
  }

  // Remove a favorite workout
  static async removeFavoriteWorkout(userId, workoutId) {
    try {
      const { error } = await supabase
        .from('user_favorite_workouts')
        .delete()
        .eq('user_id', userId)
        .eq('workout_id', workoutId);

      if (error) {
        console.error('Error removing favorite workout:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error removing favorite workout:', error);
      return false;
    }
  }

  // Get planned workouts for calendar view
  static async getPlannedWorkouts(userId, days = 7) {
    try {
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + days);

      // Get planned workouts with completion status
      const { data: planned, error } = await supabase
        .from('user_planned_workouts')
        .select('*')
        .eq('user_id', userId)
        .gte('planned_date', new Date().toISOString().split('T')[0])
        .lte('planned_date', endDate.toISOString().split('T')[0])
        .order('planned_date', { ascending: true });

      if (error) {
        console.error('Error fetching planned workouts:', error);
        return [];
      }

      // Get workout details for each planned workout
      const plannedWithDetails = await Promise.all(
        planned.map(async (plannedWorkout) => {
          try {
            // Get workout details from favorites table
            const { data: workoutDetails } = await supabase
              .from('user_favorite_workouts')
              .select('*')
              .eq('user_id', userId)
              .eq('workout_id', plannedWorkout.workout_id)
              .single();

            return {
              ...plannedWorkout,
              workout_name: workoutDetails?.name || 'Unknown Workout',
              workout_type: workoutDetails?.type || 'Custom',
              exercises: workoutDetails?.exercises || [],
              duration: workoutDetails?.duration || 0,
              description: workoutDetails?.description || ''
            };
          } catch (error) {
            console.error('Error fetching workout details:', error);
            return {
              ...plannedWorkout,
              workout_name: 'Unknown Workout',
              workout_type: 'Custom',
              exercises: [],
              duration: 0,
              description: ''
            };
          }
        })
      );

      return plannedWithDetails;
    } catch (error) {
      console.error('Error getting planned workouts:', error);
      return [];
    }
  }

  // Plan a workout for a specific date
  static async planWorkout(userId, workoutId, plannedDate) {
    try {
      const { error } = await supabase
        .from('user_planned_workouts')
        .insert([{
          user_id: userId,
          workout_id: workoutId,
          planned_date: plannedDate,
          created_at: new Date().toISOString(),
        }]);

      if (error) {
        console.error('Error planning workout:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error planning workout:', error);
      return false;
    }
  }

  // Remove a planned workout
  static async removePlannedWorkout(userId, workoutId, plannedDate) {
    try {
      const { error } = await supabase
        .from('user_planned_workouts')
        .delete()
        .eq('user_id', userId)
        .eq('workout_id', workoutId)
        .eq('planned_date', plannedDate);

      if (error) {
        console.error('Error removing planned workout:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error removing planned workout:', error);
      return false;
    }
  }

  // Get workout details by ID
  static async getWorkoutById(userId, workoutId) {
    try {
      const { data: workout, error } = await supabase
        .from('user_favorite_workouts')
        .select('*')
        .eq('user_id', userId)
        .eq('workout_id', workoutId)
        .single();

      if (error) {
        console.error('Error fetching workout:', error);
        return null;
      }

      return workout;
    } catch (error) {
      console.error('Error getting workout:', error);
      return null;
    }
  }
}
