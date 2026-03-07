import { supabase } from '../supabaseClient';
import { FOUNDATION_PROGRAM, getPhaseByNumber, getWorkoutByPhaseAndNumber } from '../data/foundationProgram';
import { AESTHETIC_PROGRAM } from '../data/aestheticProgram';
import { PERFORMANCE_PROGRAM } from '../data/performanceProgram';
import { AchievementService } from './AchievementService';

// Cooldown configuration
const IS_TESTING = false; // Set to false for production
const COOLDOWN_HOURS = IS_TESTING ? (5 / 60) : 30; // 5 minutes for testing, 30 hours for production

export class FoundationProgramService {

  /**
   * Start/Activate a program for a user
   * @param {string} userId - User ID
   * @param {Object} program - Program data object (defaults to Anabolic/Foundation)
   * @returns {Object} - User progress object
   */
  static async activateProgram(userId, program = FOUNDATION_PROGRAM) {
    try {
      // Check if user already has an active program
      const { data: existingProgress } = await supabase
        .from('user_workout_progress')
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();

      if (existingProgress) {
        // If they already have THIS program active, return it
        if (existingProgress.current_phase?.startsWith('Phase')) {
          // TO DO: Better check if it's the SAME program. For now, we rely on the UI check.
        }

        // Deactivate the current program
        await supabase
          .from('user_workout_progress')
          .update({ is_active: false })
          .eq('id', existingProgress.id);
      }

      // Check if user has a paused version of THIS program
      // We need to know if the paused program allows us to distinguish between Anabolic vs Aesthetic
      // Currently the table links to workout_plan_id.

      // Get the correct plan ID from the database
      const { data: planData } = await supabase
        .from('workout_plans')
        .select('id')
        .eq('name', program.name)
        .maybeSingle();

      const planId = planData?.id || null;

      // Check for paused progress with this planId
      if (planId) {
        const { data: pausedProgress } = await supabase
          .from('user_workout_progress')
          .select('*')
          .eq('user_id', userId)
          .eq('is_active', false)
          .eq('workout_plan_id', planId)
          .order('started_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (pausedProgress) {
          // Resume the paused program
          const { data: resumed, error: resumeError } = await supabase
            .from('user_workout_progress')
            .update({ is_active: true })
            .eq('id', pausedProgress.id)
            .select()
            .single();

          if (resumeError) throw resumeError;
          return resumed;
        }
      }

      // Create new progress record - start at Phase 1
      const phase1 = program.phases[0];
      const { data: newProgress, error: progressError } = await supabase
        .from('user_workout_progress')
        .insert({
          user_id: userId,
          workout_plan_id: planId,
          current_phase: 'Phase 1',
          current_week: phase1.weekRange.start,
          current_day: 1,
          workouts_completed_in_phase: 0,
          total_workouts_completed: 0,
          is_active: true,
          started_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (progressError) throw progressError;
      return newProgress;
    } catch (error) {
      console.error('Error activating Foundation program:', error);
      throw error;
    }
  }

  /**
   * Get user's current Foundation program progress
   * @param {string} userId - User ID
   * @returns {Object|null} - Progress with phase info and available workouts
   */
  static async getProgress(userId) {
    try {
      // Fetch progress with join to get plan details
      const { data: progress, error } = await supabase
        .from('user_workout_progress')
        .select('*, updated_at, last_workout_timestamp, workout_plans(name, description, level)')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle();

      if (error && error.code !== 'PGRST116') {
        console.error('Error fetching progress:', error);
        throw error;
      }

      if (!progress) {
        return null;
      }

      // Check if it's a valid Phase-based program
      const isPhaseProgram = progress.current_phase?.startsWith('Phase');

      if (!isPhaseProgram) {
        return null;
      }

      // Determine which program definition to use
      const planName = progress.workout_plans?.name || 'Anabolic'; // Default to Anabolic/Foundation if missing
      let programDef = FOUNDATION_PROGRAM;

      if (planName === 'Aesthetic') {
        programDef = AESTHETIC_PROGRAM;
      } else if (planName === 'Performance') {
        programDef = PERFORMANCE_PROGRAM;
      }
      // Add other programs here 

      // Attach workout plan info
      progress.workout_plans = {
        id: progress.workout_plan_id || null,
        name: programDef.name,
        description: programDef.description,
        level: programDef.level,
      };

      // Get current phase info
      const phaseNumber = this.parsePhaseNumber(progress.current_phase);
      // Determine phase index: Foundation uses 0-based array but calls them "Phase 1"
      // Verify program structure: phases array.
      // Assuming generic structure matches: phases[0] is Phase 1.
      const phaseIndex = phaseNumber - 1;
      const phase = programDef.phases[phaseIndex];

      if (!phase) {
        console.error('Invalid phase:', progress.current_phase);
        return null;
      }

      // Get workouts completed in current phase
      const workoutsCompleted = progress.workouts_completed_in_phase || 0;
      const workoutsRequired = phase.totalWorkoutsRequired;
      const phaseComplete = workoutsCompleted >= workoutsRequired;

      // Get available workouts for current phase
      const availableWorkouts = phase.workouts.map(workout => ({
        ...workout,
        phaseNumber: phase.phaseNumber,
      }));

      // Get next phase if current is complete
      let nextPhase = null;
      if (phaseComplete && phaseNumber < programDef.phases.length) {
        nextPhase = programDef.phases[phaseNumber]; // Next phase (index matches number, logic: index + 1 = next phase)
        // Wait: phaseNumber is 1. phases[1] is Phase 2. Correct.
      }

      return {
        progress,
        phase,
        phaseNumber,
        workoutsCompleted,
        workoutsRequired,
        phaseComplete,
        phaseProgress: {
          completed: workoutsCompleted,
          required: workoutsRequired,
          percentage: Math.round((workoutsCompleted / workoutsRequired) * 100)
        },
        availableWorkouts,
        nextPhase,
        isProgramComplete: phaseComplete && phaseNumber === programDef.phases.length,
      };
    } catch (error) {
      console.error('Error getting Foundation program progress:', error);
      throw error;
    }
  }

  /**
   * Complete a workout and update progress
   * @param {string} userId - User ID
   * @param {number} phaseNumber - Phase number (1-4)
   * @param {number} workoutNumber - Workout number within phase
   * @returns {Object} - Updated progress
   */
  static async completeWorkout(userId, phaseNumber, workoutNumber) {
    try {
      console.log('🔥 [COOLDOWN] completeWorkout called:', { userId, phaseNumber, workoutNumber });

      // Get current progress
      const progressData = await this.getProgress(userId);
      if (!progressData) {
        throw new Error('No active Foundation program found');
      }

      const { progress } = progressData;
      console.log('🔥 [COOLDOWN] Current progress before update:', {
        last_workout_date: progress.last_workout_date,
        updated_at: progress.updated_at
      });

      // Verify this is the correct phase
      if (progressData.phaseNumber !== phaseNumber) {
        throw new Error(`Workout is for Phase ${phaseNumber}, but you're on ${progress.current_phase}`);
      }

      // Resolve Program Def
      const planName = progress.workout_plans?.name || 'Anabolic';
      let programDef = FOUNDATION_PROGRAM;
      if (planName === 'Aesthetic') programDef = AESTHETIC_PROGRAM;
      if (planName === 'Performance') programDef = PERFORMANCE_PROGRAM;

      // Update progress
      const newWorkoutsCompleted = (progress.workouts_completed_in_phase || 0) + 1;
      const newTotalWorkouts = (progress.total_workouts_completed || 0) + 1;

      // Check if phase is complete
      // const phase = getPhaseByNumber(phaseNumber); // OLD
      const phase = programDef.phases[phaseNumber - 1]; // NEW
      const phaseComplete = newWorkoutsCompleted >= phase.totalWorkoutsRequired;

      // Determine next phase
      let nextPhase = progress.current_phase;
      let nextWeek = progress.current_week;
      let nextDay = progress.current_day;
      let workoutsInPhase = newWorkoutsCompleted;

      if (phaseComplete && phaseNumber < programDef.phases.length) {
        // Move to next phase - reset counter to 0
        const nextPhaseData = programDef.phases[phaseNumber]; // Next phase (0-indexed)
        nextPhase = nextPhaseData.phaseName;
        nextWeek = nextPhaseData.weekRange.start;
        nextDay = 1;
        workoutsInPhase = 0; // Reset for new phase
      }

      // Update progress
      // Store both date and full timestamp for accurate cooldown calculation
      const now = new Date();
      const workoutDate = now.toISOString().split('T')[0];
      const workoutTimestamp = now.toISOString();
      console.log('🔥 [COOLDOWN] Setting last_workout_date to:', workoutDate);
      console.log('🔥 [COOLDOWN] Setting last_workout_timestamp to:', workoutTimestamp);
      console.log('🔥 [COOLDOWN] Current time:', now.toISOString());

      const updateData = {
        workouts_completed_in_phase: workoutsInPhase, // Will be 0 if phase advanced, otherwise newWorkoutsCompleted
        total_workouts_completed: newTotalWorkouts,
        current_phase: phaseComplete ? nextPhase : progress.current_phase,
        current_week: phaseComplete ? nextWeek : progress.current_week,
        current_day: phaseComplete ? nextDay : progress.current_day,
        last_workout_date: workoutDate, // Keep date for compatibility
      };

      // Add timestamp column - will work whether column exists or not
      // If column doesn't exist, Supabase will ignore it gracefully
      updateData.last_workout_timestamp = workoutTimestamp;

      const { data: updatedProgress, error: updateError } = await supabase
        .from('user_workout_progress')
        .update(updateData)
        .eq('id', progress.id)
        .select()
        .single();

      if (updateError) {
        console.error('🔥 [COOLDOWN] Error updating progress:', updateError);
        throw updateError;
      }

      console.log('🔥 [COOLDOWN] Progress updated successfully:', {
        last_workout_date: updatedProgress.last_workout_date,
        updated_at: updatedProgress.updated_at
      });

      // --- NEW LOGIC: Profile Stats & Badges ---
      try {
        // 1. Increment Profile Stats
        // We use a raw RPC or just read-modify-write for simplicity if no RPC exists
        // Using a simple RPC is safer for concurrency, but for now we'll do direct update
        const { data: profile } = await supabase.from('user_profiles').select('total_workouts, experience_points').eq('user_id', userId).single();
        const currentTotal = profile?.total_workouts || 0;
        const currentXP = profile?.experience_points || 0;

        await supabase.from('user_profiles').update({
          total_workouts: currentTotal + 1,
          experience_points: currentXP + 25 // Arbitrary +25 XP per workout
        }).eq('user_id', userId);

        // 2. Badge #41 (Initiate) - First Phase Completion
        if (phaseComplete && phaseNumber === 1) {
          await AchievementService.awardAchievement(userId, 'initiate');
        }

        // 3. Badge #42 (The Architect) - Anabolic 12 Weeks Complete
        // "The Architect": Earned for completing all 12 weeks of MAPS Anabolic.
        // Check if this workout completed the program AND it was Anabolic (Foundation)
        if (phaseComplete && phaseNumber === programDef.phases.length) {
          // Foundation/Anabolic is the default "Foundation" program
          // Or check programDef.name === 'Anabolic' (mapped from Foundation)
          if (programDef.name === 'Anabolic' || programDef.name === 'Foundation') {
            await AchievementService.awardAchievement(userId, 'the_architect');
          } else if (programDef.name === 'Aesthetic') {
            await AchievementService.awardAchievement(userId, 'sculptor_of_stone');
          } else if (programDef.name === 'Performance') {
            await AchievementService.awardAchievement(userId, 'kinetic_elite');
          }
        }

      } catch (statsError) {
        console.error('Error updating profile stats/badges:', statsError);
        // Don't block the workout completion flow
      }
      // -----------------------------------------

      return {
        progress: updatedProgress,
        phaseComplete,
        nextPhase: phaseComplete && phaseNumber < programDef.phases.length
          ? programDef.phases[phaseNumber]
          : null,
      };
    } catch (error) {
      console.error('Error completing workout:', error);
      throw error;
    }
  }

  /**
   * Advance to next phase (manual advance if phase is complete)
   * @param {string} userId - User ID
   * @returns {Object} - Updated progress
   */
  static async advanceToNextPhase(userId) {
    try {
      const progressData = await this.getProgress(userId);
      if (!progressData) {
        throw new Error('No active Foundation program found');
      }

      const { progress, phaseNumber } = progressData;

      // Resolve Program Def
      const planName = progress.workout_plans?.name || 'Anabolic';
      let programDef = FOUNDATION_PROGRAM;
      if (planName === 'Aesthetic') programDef = AESTHETIC_PROGRAM;
      if (planName === 'Performance') programDef = PERFORMANCE_PROGRAM;

      if (phaseNumber >= programDef.phases.length) {
        throw new Error('Program is already complete!');
      }

      // Move to next phase
      const nextPhase = programDef.phases[phaseNumber]; // Next phase (0-indexed)

      const { data: updatedProgress, error: updateError } = await supabase
        .from('user_workout_progress')
        .update({
          current_phase: nextPhase.phaseName,
          current_week: nextPhase.weekRange.start,
          current_day: 1,
          workouts_completed_in_phase: 0, // Reset for new phase
        })
        .eq('id', progress.id)
        .select()
        .single();

      if (updateError) throw updateError;

      return updatedProgress;
    } catch (error) {
      console.error('Error advancing to next phase:', error);
      throw error;
    }
  }

  /**
   * Skip current phase manually
   * @param {string} userId - User ID
   * @returns {Object} - Updated progress
   */
  static async skipPhase(userId) {
    // Current logic of advanceToNextPhase actually skips/advances.
    // We can use it directly or rename it, but I'll add skipPhase for clarity in naming.
    return this.advanceToNextPhase(userId);
  }

  /**
   * Restart the current active program
   * @param {string} userId - User ID
   * @returns {Object} - Updated progress
   */
  static async restartProgram(userId) {
    try {
      const progressData = await this.getProgress(userId);
      if (!progressData) {
        throw new Error('No active program found');
      }

      const { progress } = progressData;

      // Reset to Phase 1, Day 1
      const { data: updatedProgress, error: updateError } = await supabase
        .from('user_workout_progress')
        .update({
          current_phase: 'Phase 1',
          current_week: 1, // Assumption: Phase 1 usually starts at week 1
          current_day: 1,
          workouts_completed_in_phase: 0,
          total_workouts_completed: 0, // Should we reset total? Maybe not? 
          // User said "restart program", usually means start from scratch.
          last_workout_date: null,
          last_workout_timestamp: null,
          started_at: new Date().toISOString(),
        })
        .eq('id', progress.id)
        .select()
        .single();

      if (updateError) throw updateError;

      return updatedProgress;
    } catch (error) {
      console.error('Error restarting program:', error);
      throw error;
    }
  }

  /**
   * Cancel the current active program (delete the record)
   * @param {string} userId - User ID
   */
  static async cancelProgram(userId) {
    try {
      const { error } = await supabase
        .from('user_workout_progress')
        .delete()
        .eq('user_id', userId)
        .eq('is_active', true);

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Error canceling program:', error);
      throw error;
    }
  }

  /**
   * Check if user has ever completed or substantially participated in a program
   * @param {string} userId - User ID
   * @returns {Promise<boolean>}
   */
  static async hasCompletedProgram(userId) {
    try {
      const { data, error } = await supabase
        .from('user_workout_progress')
        .select('id, total_workouts_completed')
        .eq('user_id', userId)
        .gt('total_workouts_completed', 10) // 10 workouts as a threshold for "meaningful progress" or completion
        .limit(1);

      if (error) throw error;
      return (data && data.length > 0);
    } catch (error) {
      console.error('Error checking completed programs:', error);
      return false;
    }
  }

  /**
   * Get workout details for a specific phase/workout
   * @param {number} phaseNumber - Phase number (1-4)
   * @param {number} workoutNumber - Workout number
   * @returns {Object|null} - Workout with exercises
   */
  static getWorkoutDetails(phaseNumber, workoutNumber) {
    return getWorkoutByPhaseAndNumber(phaseNumber, workoutNumber);
  }


  /**
   * Parse phase number from phase name (e.g., "Phase 1" -> 1)
   * @param {string} phaseName - Phase name
   * @returns {number} - Phase number
   */
  static parsePhaseNumber(phaseName) {
    const match = phaseName.match(/Phase (\d+)/i);
    return match ? parseInt(match[1]) : 1;
  }

  /**
   * Check if user is in cooldown period after last workout
   * @param {string} userId - User ID
   * @returns {Object} - Cooldown status with hours remaining
   */
  static async isInCooldown(userId) {
    try {
      console.log('⏱️ [COOLDOWN] isInCooldown called for user:', userId);
      console.log('⏱️ [COOLDOWN] COOLDOWN_HOURS:', COOLDOWN_HOURS);
      console.log('⏱️ [COOLDOWN] IS_TESTING:', IS_TESTING);

      // Get user's Foundation program progress
      const progressData = await this.getProgress(userId);
      if (!progressData) {
        console.log('⏱️ [COOLDOWN] No progress data found, allowing start');
        return { inCooldown: false, hoursRemaining: 0, canStart: true };
      }

      const { progress } = progressData;
      console.log('⏱️ [COOLDOWN] Progress data:', {
        last_workout_date: progress.last_workout_date,
        updated_at: progress.updated_at,
        has_updated_at: !!progress.updated_at
      });

      // If no last_workout_date, user can start immediately
      if (!progress.last_workout_date) {
        console.log('⏱️ [COOLDOWN] No last_workout_date, allowing start');
        return { inCooldown: false, hoursRemaining: 0, canStart: true };
      }

      // Calculate time since last workout
      // Priority: last_workout_timestamp > updated_at > last_workout_date (midnight)
      const now = new Date();
      let lastWorkoutTime;

      console.log('⏱️ [COOLDOWN] Available timestamp fields:', {
        last_workout_timestamp: progress.last_workout_timestamp,
        updated_at: progress.updated_at,
        last_workout_date: progress.last_workout_date,
        has_timestamp: !!progress.last_workout_timestamp,
        has_updated_at: !!progress.updated_at
      });

      // Priority 1: Use last_workout_timestamp if it exists (most accurate)
      if (progress.last_workout_timestamp) {
        lastWorkoutTime = new Date(progress.last_workout_timestamp);
        console.log('⏱️ [COOLDOWN] Using last_workout_timestamp:', lastWorkoutTime.toISOString());
      }
      // Priority 2: Use updated_at if workout was completed today
      else {
        const today = new Date().toISOString().split('T')[0];
        const isToday = progress.last_workout_date === today;

        if (isToday && progress.updated_at) {
          lastWorkoutTime = new Date(progress.updated_at);
          console.log('⏱️ [COOLDOWN] Using updated_at timestamp:', lastWorkoutTime.toISOString());
        } else {
          // Priority 3: Fall back to midnight of the workout date
          lastWorkoutTime = new Date(progress.last_workout_date + 'T00:00:00');
          console.log('⏱️ [COOLDOWN] Using midnight of workout date:', lastWorkoutTime.toISOString());
        }
      }

      // Calculate difference in milliseconds, then convert to hours
      const diffInMs = now - lastWorkoutTime;
      const hoursSinceLastWorkout = diffInMs / (1000 * 60 * 60);

      console.log('⏱️ [COOLDOWN] Time calculation:', {
        now: now.toISOString(),
        lastWorkoutTime: lastWorkoutTime.toISOString(),
        diffInMs: diffInMs,
        hoursSinceLastWorkout: hoursSinceLastWorkout.toFixed(4),
        COOLDOWN_HOURS
      });

      const inCooldown = hoursSinceLastWorkout < COOLDOWN_HOURS;
      const hoursRemaining = inCooldown ? Math.max(0, COOLDOWN_HOURS - hoursSinceLastWorkout) : 0;

      console.log('⏱️ [COOLDOWN] Calculation result:', {
        now: now.toISOString(),
        lastWorkoutTime: lastWorkoutTime.toISOString(),
        hoursSinceLastWorkout: hoursSinceLastWorkout.toFixed(4),
        COOLDOWN_HOURS,
        inCooldown,
        hoursRemaining: hoursRemaining.toFixed(4),
        canStart: !inCooldown
      });

      return {
        inCooldown,
        hoursRemaining,
        canStart: !inCooldown,
        lastWorkoutDate: progress.last_workout_date
      };
    } catch (error) {
      console.error('Error checking cooldown:', error);
      // On error, allow user to start (fail open)
      return { inCooldown: false, hoursRemaining: 0, canStart: true };
    }
  }
}

