import { supabase } from '../supabaseClient';

export class UserProgramManagementService {
  
  /**
   * Get all available workout plans for user selection
   * @param {string} userId - User ID
   * @returns {Array} - Available workout plans
   */
  static async getAvailableWorkoutPlans(userId) {
    try {
      const { data: plans, error } = await supabase
        .from('workout_plans')
        .select('*')
        .eq('is_public', true)
        .order('level', { ascending: true })
        .order('name', { ascending: true });

      if (error) throw error;

      // Get user's current active plan
      const { data: currentProgress } = await supabase
        .from('user_workout_progress')
        .select('workout_plan_id')
        .eq('user_id', userId)
        .eq('is_active', true)
        .single();

      // Mark current plan
      return plans.map(plan => ({
        ...plan,
        is_current: currentProgress?.workout_plan_id === plan.id
      }));
    } catch (error) {
      console.error('Error fetching available workout plans:', error);
      throw error;
    }
  }

  /**
   * Switch user to a different workout plan
   * @param {string} userId - User ID
   * @param {string} newWorkoutPlanId - New workout plan ID
   * @param {Object} phaseRequirements - Custom phase requirements (optional)
   * @returns {Object} - New progress object
   */
  static async switchWorkoutPlan(userId, newWorkoutPlanId, phaseRequirements = null) {
    try {
      // Deactivate current active plan
      await supabase
        .from('user_workout_progress')
        .update({ is_active: false })
        .eq('user_id', userId)
        .eq('is_active', true);

      // Start new workout plan
      const { WorkoutProgressionService } = await import('./WorkoutProgressionService');
      const newProgress = await WorkoutProgressionService.startWorkoutPlan(
        userId, 
        newWorkoutPlanId, 
        phaseRequirements
      );

      return newProgress;
    } catch (error) {
      console.error('Error switching workout plan:', error);
      throw error;
    }
  }

  /**
   * Pause current workout plan (keep progress but mark as inactive)
   * @param {string} userId - User ID
   * @returns {Object} - Updated progress
   */
  static async pauseWorkoutPlan(userId) {
    try {
      const { data: progress, error } = await supabase
        .from('user_workout_progress')
        .update({ is_active: false })
        .eq('user_id', userId)
        .eq('is_active', true)
        .select()
        .single();

      if (error) throw error;
      return progress;
    } catch (error) {
      console.error('Error pausing workout plan:', error);
      throw error;
    }
  }

  /**
   * Resume a paused workout plan
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID to resume
   * @returns {Object} - Updated progress
   */
  static async resumeWorkoutPlan(userId, workoutPlanId) {
    try {
      // Deactivate any other active plans
      await supabase
        .from('user_workout_progress')
        .update({ is_active: false })
        .eq('user_id', userId)
        .eq('is_active', true);

      // Activate the specified plan
      const { data: progress, error } = await supabase
        .from('user_workout_progress')
        .update({ is_active: true })
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId)
        .select()
        .single();

      if (error) throw error;
      return progress;
    } catch (error) {
      console.error('Error resuming workout plan:', error);
      throw error;
    }
  }

  /**
   * Get user's workout plan history
   * @param {string} userId - User ID
   * @returns {Array} - Workout plan history
   */
  static async getWorkoutPlanHistory(userId) {
    try {
      const { data: history, error } = await supabase
        .from('user_workout_progress')
        .select(`
          *,
          workout_plans (
            id,
            name,
            description,
            level,
            focus
          )
        `)
        .eq('user_id', userId)
        .order('started_at', { ascending: false });

      if (error) throw error;
      return history;
    } catch (error) {
      console.error('Error fetching workout plan history:', error);
      throw error;
    }
  }

  /**
   * Update user's training goals
   * @param {string} userId - User ID
   * @param {Array} goals - Array of goal objects
   * @returns {Array} - Updated goals
   */
  static async updateTrainingGoals(userId, goals) {
    try {
      // Delete existing goals
      await supabase
        .from('training_goals')
        .delete()
        .eq('user_id', userId);

      // Insert new goals
      const goalsWithUserId = goals.map(goal => ({
        ...goal,
        user_id: userId
      }));

      const { data: newGoals, error } = await supabase
        .from('training_goals')
        .insert(goalsWithUserId)
        .select();

      if (error) throw error;
      return newGoals;
    } catch (error) {
      console.error('Error updating training goals:', error);
      throw error;
    }
  }

  /**
   * Get user's current training goals
   * @param {string} userId - User ID
   * @returns {Array} - User's training goals
   */
  static async getTrainingGoals(userId) {
    try {
      const { data: goals, error } = await supabase
        .from('training_goals')
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('created_at', { ascending: true });

      if (error) throw error;
      return goals;
    } catch (error) {
      console.error('Error fetching training goals:', error);
      throw error;
    }
  }

  /**
   * Update user's training preferences
   * @param {string} userId - User ID
   * @param {Object} preferences - Training preferences
   * @returns {Object} - Updated preferences
   */
  static async updateTrainingPreferences(userId, preferences) {
    try {
      const { data: updatedPreferences, error } = await supabase
        .from('training_preferences')
        .upsert({
          user_id: userId,
          ...preferences
        })
        .select()
        .single();

      if (error) throw error;
      return updatedPreferences;
    } catch (error) {
      console.error('Error updating training preferences:', error);
      throw error;
    }
  }

  /**
   * Get user's training preferences
   * @param {string} userId - User ID
   * @returns {Object} - User's training preferences
   */
  static async getTrainingPreferences(userId) {
    try {
      const { data: preferences, error } = await supabase
        .from('training_preferences')
        .select('*')
        .eq('user_id', userId)
        .single();

      if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows returned
      
      return preferences || {
        user_id: userId,
        preferred_session_duration: 45,
        preferred_intensity: 'medium',
        available_equipment: [],
        injury_restrictions: [],
        fitness_level: 'beginner',
        training_focus: ['general_fitness'],
        notifications_enabled: true,
        external_app_sync_enabled: false
      };
    } catch (error) {
      console.error('Error fetching training preferences:', error);
      throw error;
    }
  }

  /**
   * Get user's complete training profile
   * @param {string} userId - User ID
   * @returns {Object} - Complete user training profile
   */
  static async getUserTrainingProfile(userId) {
    try {
      const [
        currentProgress,
        goals,
        preferences,
        history
      ] = await Promise.all([
        this.getCurrentWorkoutProgress(userId),
        this.getTrainingGoals(userId),
        this.getTrainingPreferences(userId),
        this.getWorkoutPlanHistory(userId)
      ]);

      return {
        currentProgress,
        goals,
        preferences,
        history
      };
    } catch (error) {
      console.error('Error fetching user training profile:', error);
      throw error;
    }
  }

  /**
   * Get user's current workout progress
   * @param {string} userId - User ID
   * @returns {Object|null} - Current workout progress
   */
  static async getCurrentWorkoutProgress(userId) {
    try {
      const { data: progress, error } = await supabase
        .from('user_workout_progress')
        .select(`
          *,
          workout_plans (
            id,
            name,
            description,
            level,
            focus
          )
        `)
        .eq('user_id', userId)
        .eq('is_active', true)
        .single();

      if (error && error.code !== 'PGRST116') {
        // Handle foreign key relationship error gracefully
        if (error.code === 'PGRST200' && error.message?.includes('relationship')) {
          // Try without the join if relationship doesn't exist
          const { data: progressWithoutJoin, error: errorWithoutJoin } = await supabase
            .from('user_workout_progress')
            .select('*')
            .eq('user_id', userId)
            .eq('is_active', true)
            .single();
          
          if (errorWithoutJoin && errorWithoutJoin.code !== 'PGRST116') {
            throw errorWithoutJoin;
          }
          return progressWithoutJoin;
        }
        throw error;
      }
      return progress;
    } catch (error) {
      // Only log non-relationship errors
      if (error.code !== 'PGRST200' || !error.message?.includes('relationship')) {
        console.error('Error fetching current workout progress:', error);
      }
      throw error;
    }
  }

  /**
   * Reset user's workout progress (start over)
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @returns {Object} - New progress object
   */
  static async resetWorkoutProgress(userId, workoutPlanId) {
    try {
      // Delete all session completions for this plan
      await supabase
        .from('user_session_completions')
        .delete()
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId);

      // Delete current progress
      await supabase
        .from('user_workout_progress')
        .delete()
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId);

      // Start fresh
      const { WorkoutProgressionService } = await import('./WorkoutProgressionService');
      const newProgress = await WorkoutProgressionService.startWorkoutPlan(
        userId, 
        workoutPlanId
      );

      return newProgress;
    } catch (error) {
      console.error('Error resetting workout progress:', error);
      throw error;
    }
  }
}
