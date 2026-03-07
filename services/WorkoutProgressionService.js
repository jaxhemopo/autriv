import { supabase } from '../supabaseClient';

export class WorkoutProgressionService {
  
  /**
   * Start a new workout plan for a user
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @param {Object} phaseRequirements - Phase completion requirements
   * @returns {Object} - User progress object
   */
  static async startWorkoutPlan(userId, workoutPlanId, phaseRequirements = null) {
    try {
      // Get workout plan details
      const { data: plan, error: planError } = await supabase
        .from('workout_plans')
        .select('*')
        .eq('id', workoutPlanId)
        .single();

      if (planError) throw planError;

      // Use default phase requirements if not provided
      const requirements = phaseRequirements || this.getDefaultPhaseRequirements(plan);

      // Create user progress record
      const { data: progress, error: progressError } = await supabase
        .from('user_workout_progress')
        .insert([{
          user_id: userId,
          workout_plan_id: workoutPlanId,
          current_phase: 'Pre-Phase',
          current_week: 1,
          current_day: 'Day 1',
          phase_completion_requirements: requirements,
          total_sessions_required: this.calculateTotalSessionsRequired(requirements)
        }])
        .select()
        .single();

      if (progressError) throw progressError;

      return progress;
    } catch (error) {
      console.error('Error starting workout plan:', error);
      throw error;
    }
  }

  /**
   * Get user's current workout progress
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @returns {Object} - User progress with available sessions
   */
  static async getUserProgress(userId, workoutPlanId) {
    try {
      // Get user progress
      const { data: progress, error: progressError } = await supabase
        .from('user_workout_progress')
        .select('*')
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId)
        .eq('is_active', true)
        .single();

      if (progressError) throw progressError;

      // Get available sessions for current phase/week
      const availableSessions = await this.getAvailableSessions(
        workoutPlanId, 
        progress.current_phase, 
        progress.current_week
      );

      // Get completed sessions for current phase
      const completedSessions = await this.getCompletedSessionsInPhase(
        userId, 
        workoutPlanId, 
        progress.current_phase
      );

      // Check if phase is complete
      const phaseComplete = this.isPhaseComplete(progress, completedSessions.length);

      // Get next phase info if current phase is complete
      let nextPhase = null;
      if (phaseComplete) {
        nextPhase = this.getNextPhase(progress.current_phase, progress.phase_completion_requirements);
      }

      return {
        progress,
        availableSessions,
        completedSessions,
        phaseComplete,
        nextPhase,
        phaseProgress: {
          completed: completedSessions.length,
          required: this.getPhaseRequirement(progress.current_phase, progress.phase_completion_requirements),
          percentage: Math.round((completedSessions.length / this.getPhaseRequirement(progress.current_phase, progress.phase_completion_requirements)) * 100)
        }
      };
    } catch (error) {
      console.error('Error getting user progress:', error);
      throw error;
    }
  }

  /**
   * Complete a workout session and update progress
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @param {string} programSessionId - Program session ID
   * @param {Object} performanceData - User's performance data
   * @returns {Object} - Updated progress and completion status
   */
  static async completeWorkoutSession(userId, workoutPlanId, programSessionId, performanceData = {}) {
    try {
      // Get program session details
      const { data: programSession, error: sessionError } = await supabase
        .from('program_sessions')
        .select('*')
        .eq('id', programSessionId)
        .single();

      if (sessionError) throw sessionError;

      // Create training session record
      const { data: trainingSession, error: trainingError } = await supabase
        .from('training_sessions')
        .insert([{
          user_id: userId,
          workout_type: programSession.session_type || 'strength',
          duration: programSession.duration_minutes || 0,
          session_date: new Date().toISOString().split('T')[0],
          exercises: [] // Initialize empty exercises array
        }])
        .select()
        .single();

      if (trainingError) throw trainingError;

      // Record session completion
      const { data: completion, error: completionError } = await supabase
        .from('user_session_completions')
        .insert([{
          user_id: userId,
          workout_plan_id: workoutPlanId,
          program_session_id: programSessionId,
          training_session_id: trainingSession.id,
          phase: programSession.program_phase,
          week: programSession.program_week,
          day: programSession.program_day,
          performance_notes: performanceData
        }])
        .select()
        .single();

      if (completionError) throw completionError;

      // Update user progress
      const updatedProgress = await this.updateUserProgress(userId, workoutPlanId);

      return {
        trainingSession,
        completion,
        progress: updatedProgress
      };
    } catch (error) {
      console.error('Error completing workout session:', error);
      throw error;
    }
  }

  /**
   * Advance to next phase if requirements are met
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @returns {Object} - Updated progress
   */
  static async advanceToNextPhase(userId, workoutPlanId) {
    try {
      const { data: progress, error: progressError } = await supabase
        .from('user_workout_progress')
        .select('*')
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId)
        .eq('is_active', true)
        .single();

      if (progressError) throw progressError;

      // Get completed sessions for current phase
      const completedSessions = await this.getCompletedSessionsInPhase(
        userId, 
        workoutPlanId, 
        progress.current_phase
      );

      // Check if phase is complete
      const required = this.getPhaseRequirement(progress.current_phase, progress.phase_completion_requirements);
      if (completedSessions.length < required) {
        throw new Error(`Phase not complete. Need ${required} sessions, completed ${completedSessions.length}`);
      }

      // Get next phase
      const nextPhase = this.getNextPhase(progress.current_phase, progress.phase_completion_requirements);
      if (!nextPhase) {
        throw new Error('No next phase available. Program complete!');
      }

      // Update progress to next phase
      const { data: updatedProgress, error: updateError } = await supabase
        .from('user_workout_progress')
        .update({
          current_phase: nextPhase.phase,
          current_week: nextPhase.week,
          current_day: nextPhase.day,
          completed_sessions_count: 0
        })
        .eq('id', progress.id)
        .select()        .single();

      if (updateError) throw updateError;

      return updatedProgress;
    } catch (error) {
      console.error('Error advancing to next phase:', error);
      throw error;
    }
  }

  /**
   * Get available sessions for current phase/week
   * @param {string} workoutPlanId - Workout plan ID
   * @param {string} phase - Current phase
   * @param {number} week - Current week
   * @returns {Array} - Available program sessions
   */
  static async getAvailableSessions(workoutPlanId, phase, week) {
    try {
      const { data: sessions, error } = await supabase
        .from('program_sessions')
        .select('*')
        .eq('workout_plan_id', workoutPlanId)
        .eq('program_phase', phase)
        .eq('program_week', week)
        .order('program_day', { ascending: true });

      if (error) throw error;
      return sessions;
    } catch (error) {
      console.error('Error getting available sessions:', error);
      throw error;
    }
  }

  /**
   * Get completed sessions for a specific phase
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @param {string} phase - Phase name
   * @returns {Array} - Completed sessions
   */
  static async getCompletedSessionsInPhase(userId, workoutPlanId, phase) {
    try {
      const { data: completions, error } = await supabase
        .from('user_session_completions')
        .select(`
          *,
          program_sessions (*)
        `)
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId)
        .eq('phase', phase);

      if (error) throw error;
      return completions;
    } catch (error) {
      console.error('Error getting completed sessions:', error);
      throw error;
    }
  }

  /**
   * Update user progress after session completion
   * @param {string} userId - User ID
   * @param {string} workoutPlanId - Workout plan ID
   * @returns {Object} - Updated progress
   */
  static async updateUserProgress(userId, workoutPlanId) {
    try {
      const { data: progress, error: progressError } = await supabase
        .from('user_workout_progress')
        .select('*')
        .eq('user_id', userId)
        .eq('workout_plan_id', workoutPlanId)
        .eq('is_active', true)
        .single();

      if (progressError) throw progressError;

      // Get completed sessions for current phase
      const completedSessions = await this.getCompletedSessionsInPhase(
        userId, 
        workoutPlanId, 
        progress.current_phase
      );

      // Update progress
      const { data: updatedProgress, error: updateError } = await supabase
        .from('user_workout_progress')
        .update({
          completed_sessions_count: completedSessions.length,
          last_workout_date: new Date().toISOString().split('T')[0]
        })
        .eq('id', progress.id)
        .select()
        .single();

      if (updateError) throw updateError;

      return updatedProgress;
    } catch (error) {
      console.error('Error updating user progress:', error);
      throw error;
    }
  }

  // Helper methods

  /**
   * Get default phase requirements for a workout plan
   * @param {Object} plan - Workout plan object
   * @returns {Object} - Phase requirements
   */
  static getDefaultPhaseRequirements(plan) {
    // Default requirements based on plan level
    const requirements = {
      'beginner': {
        'Pre-Phase': { sessions_required: 4, weeks: 2, sessions_per_week: 2 },
        'Phase I': { sessions_required: 6, weeks: 3, sessions_per_week: 2 },
        'Phase II': { sessions_required: 6, weeks: 3, sessions_per_week: 2 },
        'Phase III': { sessions_required: 6, weeks: 3, sessions_per_week: 2 }
      },
      'intermediate': {
        'Pre-Phase': { sessions_required: 4, weeks: 2, sessions_per_week: 2 },
        'Phase I': { sessions_required: 6, weeks: 3, sessions_per_week: 2 },
        'Phase II': { sessions_required: 9, weeks: 3, sessions_per_week: 3 },
        'Phase III': { sessions_required: 9, weeks: 3, sessions_per_week: 3 }
      },
      'advanced': {
        'Pre-Phase': { sessions_required: 6, weeks: 2, sessions_per_week: 3 },
        'Phase I': { sessions_required: 9, weeks: 3, sessions_per_week: 3 },
        'Phase II': { sessions_required: 12, weeks: 3, sessions_per_week: 4 },
        'Phase III': { sessions_required: 12, weeks: 3, sessions_per_week: 4 }
      }
    };

    return requirements[plan.level] || requirements['intermediate'];
  }

  /**
   * Calculate total sessions required for the entire program
   * @param {Object} requirements - Phase requirements
   * @returns {number} - Total sessions required
   */
  static calculateTotalSessionsRequired(requirements) {
    return Object.values(requirements).reduce((total, phase) => {
      return total + phase.sessions_required;
    }, 0);
  }

  /**
   * Get sessions required for a specific phase
   * @param {string} phase - Phase name
   * @param {Object} requirements - Phase requirements
   * @returns {number} - Sessions required
   */
  static getPhaseRequirement(phase, requirements) {
    return requirements[phase]?.sessions_required || 0;
  }

  /**
   * Check if current phase is complete
   * @param {Object} progress - User progress
   * @param {number} completedCount - Number of completed sessions
   * @returns {boolean} - True if phase is complete
   */
  static isPhaseComplete(progress, completedCount) {
    const required = this.getPhaseRequirement(progress.current_phase, progress.phase_completion_requirements);
    return completedCount >= required;
  }

  /**
   * Get next phase information
   * @param {string} currentPhase - Current phase
   * @param {Object} requirements - Phase requirements
   * @returns {Object|null} - Next phase info or null if complete
   */
  static getNextPhase(currentPhase, requirements) {
    const phases = Object.keys(requirements);
    const currentIndex = phases.indexOf(currentPhase);
    
    if (currentIndex === -1 || currentIndex === phases.length - 1) {
      return null; // No next phase
    }

    const nextPhase = phases[currentIndex + 1];
    return {
      phase: nextPhase,
      week: 1,
      day: 'Day 1'
    };
  }
}
