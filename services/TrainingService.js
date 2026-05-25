import { supabase } from '../supabaseClient';
import { BodyPartTrackingService } from './BodyPartTrackingService';

export class TrainingService {
  // ===== WORKOUT PLANS =====

  static async getWorkoutPlans(level = null, focus = null, limit = 10) {
    try {
      let query = supabase
        .from('workout_plans')
        .select('*')
        .eq('is_public', true)
        .limit(limit);

      if (level) {
        query = query.eq('level', level);
      }

      if (focus) {
        query = query.contains('focus', [focus]);
      }

      const { data, error } = await query;

      if (error) {
        // Handle missing table gracefully (table doesn't exist)
        if (error.code === '42P01') {
          console.log('workout_plans table does not exist, returning empty array');
          return [];
        }
        throw error;
      }
      return data;
    } catch (error) {
      // Handle missing table gracefully (table doesn't exist)
      if (error.code === '42P01') {
        console.log('workout_plans table does not exist, returning empty array');
        return [];
      }
      console.error('Error fetching workout plans:', error);
      throw error;
    }
  }

  // ===== PROGRAM SESSIONS =====

  static async getProgramSessions(workoutPlanId, week = null, phase = null) {
    try {
      let query = supabase
        .from('program_sessions')
        .select('*')
        .eq('workout_plan_id', workoutPlanId)
        .order('program_week', { ascending: true })
        .order('program_day', { ascending: true });

      if (week) {
        query = query.eq('program_week', week);
      }

      if (phase) {
        query = query.eq('program_phase', phase);
      }

      const { data, error } = await query;

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error fetching program sessions:', error);
      throw error;
    }
  }

  static async getProgramSessionById(sessionId) {
    try {
      const { data, error } = await supabase
        .from('program_sessions')
        .select('*')
        .eq('id', sessionId)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error fetching program session:', error);
      throw error;
    }
  }

  static async getWorkoutPlanWithSessions(workoutPlanId) {
    try {
      // Get the workout plan
      const { data: plan, error: planError } = await supabase
        .from('workout_plans')
        .select('*')
        .eq('id', workoutPlanId)
        .single();

      if (planError) throw planError;

      // Get all sessions for this plan
      const { data: sessions, error: sessionsError } = await supabase
        .from('program_sessions')
        .select('*')
        .eq('workout_plan_id', workoutPlanId)
        .order('program_week', { ascending: true })
        .order('program_day', { ascending: true });

      if (sessionsError) throw sessionsError;

      return {
        plan,
        sessions
      };
    } catch (error) {
      console.error('Error fetching workout plan with sessions:', error);
      throw error;
    }
  }

  // Helper method to parse superset structure
  static parseSupersetExercises(exercises) {
    if (!exercises || !Array.isArray(exercises)) {
      return [];
    }

    return exercises.map((item, index) => {
      if (item.superset) {
        // This is a superset
        return {
          type: 'superset',
          exercises: item.superset,
          orderIndex: index
        };
      } else {
        // This is a regular exercise
        return {
          type: 'single',
          exercise: item,
          orderIndex: index
        };
      }
    });
  }

  // Helper method to get exercises for display
  static getExercisesForDisplay(exercises) {
    const parsed = this.parseSupersetExercises(exercises);

    return parsed.map(item => {
      if (item.type === 'superset') {
        return {
          type: 'superset',
          exercises: item.exercises,
          displayText: `Superset: ${item.exercises.map(ex => ex.name).join(' + ')}`,
          orderIndex: item.orderIndex
        };
      } else {
        return {
          type: 'single',
          exercise: item.exercise,
          displayText: item.exercise.name,
          orderIndex: item.orderIndex
        };
      }
    });
  }

  static async createWorkoutPlan(planData) {
    try {
      const { data, error } = await supabase
        .from('workout_plans')
        .insert([planData])
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error creating workout plan:', error);
      throw error;
    }
  }

  // ===== QUICK SESSIONS =====

  static async getQuickSessions(type = null, intensity = null, limit = 10) {
    try {
      let query = supabase
        .from('quick_sessions')
        .select('*')
        .limit(limit);

      if (type) {
        query = query.eq('type', type);
      }

      if (intensity) {
        query = query.eq('intensity', intensity);
      }

      const { data, error } = await query;

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error fetching quick sessions:', error);
      throw error;
    }
  }

  static async getRecommendedQuickSession(userId, nutritionContext = null) {
    try {
      // Get user's recent training data
      const recentSessions = await this.getRecentSessions(userId, 7);
      const bodyBalance = await this.getBodyBalance(userId);

      // Simple recommendation logic (can be enhanced with AI)
      let recommendedType = 'recovery';
      let recommendedIntensity = 'low';

      // If user has been training hard, recommend recovery
      const highIntensitySessions = recentSessions.filter(s => s.intensity === 'high');
      if (highIntensitySessions.length >= 3) {
        recommendedType = 'recovery';
        recommendedIntensity = 'low';
      } else if (recentSessions.length === 0) {
        // New user - recommend a sweat session
        recommendedType = 'sweat';
        recommendedIntensity = 'medium';
      } else {
        // Mix it up
        const types = ['sweat', 'strength', 'flexibility'];
        recommendedType = types[Math.floor(Math.random() * types.length)];
        recommendedIntensity = 'medium';
      }

      const sessions = await this.getQuickSessions(recommendedType, recommendedIntensity);
      return sessions[0] || null;
    } catch (error) {
      console.error('Error getting recommended quick session:', error);
      return null;
    }
  }

  // ===== TRAINING SESSIONS =====

  static async createTrainingSession(sessionData) {
    try {
      const { data, error } = await supabase
        .from('training_sessions')
        .insert([sessionData])
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error creating training session:', error);
      throw error;
    }
  }

  static async getRecentSessions(userId, days = 7) {
    try {
      const { data, error } = await supabase
        .from('training_sessions')
        .select('*')
        .eq('user_id', userId)
        .gte('session_date', new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0])
        .order('session_date', { ascending: false });

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error fetching recent sessions:', error);
      throw error;
    }
  }

  static async logSession(userId, sessionDate, duration, intensity, notes, exercises, volume, sessionName, workoutType = 'strength') {
    try {
      // Calculate volume if not provided or 0
      let calculatedVolume = volume;
      if (!calculatedVolume && exercises && Array.isArray(exercises)) {
        calculatedVolume = exercises.reduce((total, ex) => {
          if (!ex.sets || !Array.isArray(ex.sets)) return total;
          return total + ex.sets.reduce((setTotal, set) => {
            // Logic for completed sets (matches EmptyWorkoutScreen calculation)
            if (set.completed && set.weight && set.reps) {
              const weight = parseFloat(set.weight) || 0;
              const reps = parseFloat(set.reps) || 0;
              // Only count volume if weight is a valid number > 0 (filter out BW if treated as 0 volume)
              // Note: If you want to track BW reps volume, you'd need a different logic, 
              // but standard volume is usually load * reps.
              return setTotal + (weight * reps);
            }
            return setTotal;
          }, 0);
        }, 0);
        calculatedVolume = Math.round(calculatedVolume);
      }

      const sessionData = {
        user_id: userId,
        session_date: sessionDate,
        duration_minutes: duration,
        intensity: intensity,
        // notes: notes, // Column might not exist, skipping for now
        exercises: exercises,
        volume: calculatedVolume,
        session_name: sessionName,
        workout_type: workoutType,
        created_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('training_sessions')
        .insert([sessionData])
        .select()
        .single();

      if (error) throw error;

      if (error) throw error;

      // Track body parts automatically
      try {
        if (data.exercises && Array.isArray(data.exercises)) {
          await BodyPartTrackingService.trackWorkoutBodyParts(data);
        }
      } catch (trackError) {
        // Don't fail the whole log operation if tracking fails, but log it
        console.error('Error tracking body parts in logSession:', trackError);
      }

      return data;
    } catch (error) {
      console.error('Error logging session:', error);
      throw error;
    }
  }

  static async completeSession(sessionId, completionData) {
    try {
      // Remove completed_at if it exists in completionData (column doesn't exist in table)
      const { completed_at, ...dataToUpdate } = completionData;

      // Ensure session_date is set to today if not already set
      // Calculate volume if not provided or 0
      let calculatedVolume = completionData.volume || 0;
      if (!calculatedVolume && completionData.exercises && Array.isArray(completionData.exercises)) {
        calculatedVolume = completionData.exercises.reduce((total, ex) => {
          if (!ex.sets || !Array.isArray(ex.sets)) return total;
          return total + ex.sets.reduce((setTotal, set) => {
            // Logic for completed sets
            if (set.completed && set.weight && set.reps) {
              const weight = parseFloat(set.weight) || 0;
              const reps = parseFloat(set.reps) || 0;
              return setTotal + (weight * reps);
            }
            return setTotal;
          }, 0);
        }, 0);
        calculatedVolume = Math.round(calculatedVolume);
      }

      const updateData = {
        ...dataToUpdate,
        session_date: new Date().toISOString().split('T')[0], // Format as YYYY-MM-DD
        duration_minutes: completionData.duration_minutes || completionData.duration || null,
        // Map new fields from consolidation
        exercises: completionData.exercises || [],
        volume: calculatedVolume,
        session_name: completionData.workout_name || completionData.session_name || 'Workout Session'
      };

      const { data, error } = await supabase
        .from('training_sessions')
        .update(updateData)
        .eq('id', sessionId)
        .select()
        .single();

      if (error) throw error;

      if (error) throw error;

      // Note: Body part tracking on update is currently pending implementation of an update/upsert mechanism in BodyPartTrackingService.
      // For now, tracking is only done on initial creation in logSession.

      return data;
    } catch (error) {
      console.error('Error completing session:', error);
      throw error;
    }
  }

  // ===== BODY PART TRACKING =====

  static async trackBodyPart(bodyPartData) {
    try {
      const { data, error } = await supabase
        .from('body_part_tracking')
        .upsert([bodyPartData], {
          onConflict: 'user_id,body_part_id,tracking_date'
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error tracking body part:', error);
      throw error;
    }
  }

  static async getBodyBalance(userId, days = 7) {
    try {
      const { data, error } = await supabase
        .from('body_part_tracking')
        .select('*')
        .eq('user_id', userId)
        .gte('tracking_date', new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);

      if (error) throw error;

      // Group by muscle group and calculate balance
      const balanceMap = {};
      data.forEach(tracking => {
        const muscleGroup = tracking.muscle_group;
        if (!balanceMap[muscleGroup]) {
          balanceMap[muscleGroup] = {
            name: muscleGroup,
            category: this.getMuscleGroupCategory(muscleGroup),
            totalVolume: 0,
            sessionsCount: 0,
            intensityScore: 0
          };
        }
        balanceMap[muscleGroup].totalVolume += tracking.total_volume || 0;
        balanceMap[muscleGroup].sessionsCount += tracking.sets_count || 0;
        balanceMap[muscleGroup].intensityScore += tracking.intensity_score || 0;
      });

      return Object.values(balanceMap);
    } catch (error) {
      console.error('Error getting body balance:', error);
      throw error;
    }
  }

  static getMuscleGroupCategory(muscleGroup) {
    const categories = {
      'chest': 'push',
      'shoulders': 'push',
      'triceps': 'push',
      'back': 'pull',
      'biceps': 'pull',
      'lats': 'pull',
      'traps': 'pull',
      'quads': 'legs',
      'hamstrings': 'legs',
      'glutes': 'legs',
      'calves': 'legs',
      'core': 'core',
      'abs': 'core',
      'obliques': 'core',
      'forearms': 'accessory'
    };
    return categories[muscleGroup] || 'other';
  }

  // ===== AI RECOMMENDATIONS =====

  static async generateAIRecommendation(userId, recommendationType) {
    try {
      // Get user context
      const recentSessions = await this.getRecentSessions(userId, 14);
      const bodyBalance = await this.getBodyBalance(userId, 14);
      const nutritionData = await this.getRecentNutritionData(userId, 7);

      let recommendation = {
        user_id: userId,
        recommendation_type: recommendationType,
        title: '',
        description: '',
        reasoning: '',
        nutrition_context: nutritionData,
        body_balance_context: bodyBalance,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
      };

      switch (recommendationType) {
        case 'workout_plan':
          recommendation.title = 'Personalized Workout Plan';
          recommendation.description = 'Based on your recent activity and nutrition, here\'s a plan to optimize your results.';
          recommendation.reasoning = this.generateWorkoutPlanReasoning(recentSessions, bodyBalance, nutritionData);
          break;

        case 'quick_session':
          recommendation.title = 'Smart Quick Session';
          recommendation.description = 'Perfect for today based on your recovery needs and energy levels.';
          recommendation.reasoning = this.generateQuickSessionReasoning(recentSessions, bodyBalance, nutritionData);
          break;

        case 'recovery':
          recommendation.title = 'Recovery Recommendation';
          recommendation.description = 'Your body needs this to prevent overtraining and maximize gains.';
          recommendation.reasoning = this.generateRecoveryReasoning(recentSessions, bodyBalance, nutritionData);
          break;

        case 'balance_alert':
          recommendation.title = 'Body Balance Alert';
          recommendation.description = 'We noticed some muscle imbalances that could affect your progress.';
          recommendation.reasoning = this.generateBalanceAlertReasoning(bodyBalance);
          break;
      }

      const { data, error } = await supabase
        .from('ai_training_recommendations')
        .insert([recommendation])
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error generating AI recommendation:', error);
      throw error;
    }
  }

  // ===== EXTERNAL APP INTEGRATION =====

  static async syncExternalAppData(userId, appName, activityData) {
    try {
      const syncData = {
        user_id: userId,
        app_name: appName,
        activity_type: activityData.type,
        duration_minutes: activityData.duration,
        calories_burned: activityData.calories,
        distance_meters: activityData.distance,
        heart_rate_avg: activityData.heartRateAvg,
        heart_rate_max: activityData.heartRateMax,
        activity_date: activityData.date,
        raw_data: activityData.raw
      };

      const { data, error } = await supabase
        .from('external_app_logs')
        .insert([syncData])
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error syncing external app data:', error);
      throw error;
    }
  }

  // ===== UTILITY METHODS =====

  static async getRecentNutritionData(userId, days = 7) {
    try {
      // Note: meal_history uses created_at (timestamp) instead of meal_date
      const daysAgo = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const daysAgoStr = daysAgo.toISOString().split('T')[0];

      const { data, error } = await supabase
        .from('meal_history')
        .select('total_calories, total_protein, total_carbs, total_fat, created_at')
        .eq('user_id', userId)
        .gte('created_at', daysAgoStr + 'T00:00:00.000Z')
        .lte('created_at', new Date().toISOString())
        .order('created_at', { ascending: false });

      if (error) throw error;

      // Map to expected format for backward compatibility
      return data ? data.map(meal => ({
        calories: meal.total_calories,
        protein: meal.total_protein,
        carbs: meal.total_carbs,
        fat: meal.total_fat,
        meal_date: meal.created_at ? new Date(meal.created_at).toISOString().split('T')[0] : null
      })) : [];
    } catch (error) {
      console.error('Error fetching nutrition data:', error);
      return [];
    }
  }

  // AI Reasoning Generators
  static generateWorkoutPlanReasoning(sessions, bodyBalance, nutritionData) {
    const totalCalories = nutritionData.reduce((sum, meal) => sum + (meal.calories || 0), 0);
    const avgCalories = totalCalories / Math.max(nutritionData.length, 1);

    if (avgCalories < 1500) {
      return 'Your calorie intake is low. Consider a maintenance-focused plan to avoid overtraining.';
    } else if (avgCalories > 2500) {
      return 'High energy availability detected. Perfect for an intensive strength or hypertrophy program.';
    } else {
      return 'Balanced nutrition detected. This plan will optimize your current energy levels for consistent progress.';
    }
  }

  static generateQuickSessionReasoning(sessions, bodyBalance, nutritionData) {
    const recentIntensity = sessions.slice(0, 3).reduce((sum, s) => {
      const intensityScore = s.intensity === 'high' ? 3 : s.intensity === 'medium' ? 2 : 1;
      return sum + intensityScore;
    }, 0) / Math.max(sessions.slice(0, 3).length, 1);

    if (recentIntensity > 2.5) {
      return 'Recent high-intensity sessions detected. This recovery-focused session will prevent overtraining.';
    } else if (recentIntensity < 1.5) {
      return 'Low recent activity. This session will boost your energy and motivation.';
    } else {
      return 'Balanced recent activity. This session maintains momentum while supporting recovery.';
    }
  }

  static generateRecoveryReasoning(sessions, bodyBalance, nutritionData) {
    const highIntensityCount = sessions.filter(s => s.intensity === 'high').length;

    if (highIntensityCount >= 3) {
      return 'Multiple high-intensity sessions this week. Recovery is crucial to prevent overtraining and maximize gains.';
    } else {
      return 'Moderate training load detected. Light recovery will support your progress without interfering with your routine.';
    }
  }

  static generateBalanceAlertReasoning(bodyBalance) {
    const imbalances = bodyBalance.filter(part => {
      const avgVolume = bodyBalance.reduce((sum, p) => sum + p.totalVolume, 0) / bodyBalance.length;
      return part.totalVolume < avgVolume * 0.5; // Less than 50% of average
    });

    if (imbalances.length > 0) {
      return `Detected underworked areas: ${imbalances.map(p => p.name).join(', ')}. Consider adding exercises targeting these muscle groups.`;
    } else {
      return 'Good muscle balance detected. Continue with your current routine while monitoring for any developing imbalances.';
    }
  }

  // ===== STATISTICS =====

  static async getTrainingStats(userId, days = 30) {
    try {
      const sessions = await this.getRecentSessions(userId, days);
      const bodyBalance = await this.getBodyBalance(userId, days);

      const stats = {
        totalSessions: sessions.length,
        totalDuration: sessions.reduce((sum, s) => sum + (s.duration_minutes || 0), 0),
        totalCalories: sessions.reduce((sum, s) => sum + (s.calories_burned || 0), 0),
        averageIntensity: sessions.length > 0 ?
          sessions.reduce((sum, s) => {
            const score = s.intensity === 'high' ? 3 : s.intensity === 'medium' ? 2 : 1;
            return sum + score;
          }, 0) / sessions.length : 0,
        bodyBalanceScore: this.calculateBalanceScore(bodyBalance),
        mostWorkedMuscle: bodyBalance.length > 0 ?
          bodyBalance.reduce((max, part) => part.totalVolume > max.totalVolume ? part : max).name : null,
        leastWorkedMuscle: bodyBalance.length > 0 ?
          bodyBalance.reduce((min, part) => part.totalVolume < min.totalVolume ? part : min).name : null
      };

      return stats;
    } catch (error) {
      console.error('Error getting training stats:', error);
      throw error;
    }
  }

  static calculateBalanceScore(bodyBalance) {
    if (bodyBalance.length === 0) return 100;

    const volumes = bodyBalance.map(part => part.totalVolume);
    const avgVolume = volumes.reduce((sum, vol) => sum + vol, 0) / volumes.length;
    const variance = volumes.reduce((sum, vol) => sum + Math.pow(vol - avgVolume, 2), 0) / volumes.length;
    const standardDeviation = Math.sqrt(variance);
    const coefficientOfVariation = standardDeviation / avgVolume;

    // Convert to 0-100 score (lower variance = higher score)
    return Math.max(0, Math.min(100, 100 - (coefficientOfVariation * 100)));
  }

  // ===== ADVANCED ANALYTICS =====

  static async getAdvancedAnalytics(userId, period = 'week') {
    try {
      const days = period === 'week' ? 7 : period === 'month' ? 30 : 365;
      const { data, error } = await supabase
        .from('training_sessions')
        .select('*')
        .eq('user_id', userId)
        .gte('created_at', new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString())
        .order('created_at', { ascending: true });

      if (error) throw error;

      // Calculate advanced metrics
      const totalSessions = data.length;
      const totalHours = Math.round(data.reduce((sum, session) => sum + (session.duration_minutes || 0), 0) / 60);
      const totalCalories = data.reduce((sum, session) => sum + (session.calories_burned || 0), 0);

      // Calculate consistency score
      const consistencyScore = this.calculateConsistencyScore(data, days);

      // Generate weekly progress data
      const weeklyProgress = this.generateWeeklyProgress(data, period);

      // Get body balance data
      const bodyBalance = await this.getBodyBalance(userId, days);

      return {
        totalSessions,
        totalHours,
        totalCalories,
        consistencyScore,
        weeklyProgress,
        bodyBalance
      };

    } catch (error) {
      console.error('Error getting advanced analytics:', error);
      throw error;
    }
  }

  static calculateConsistencyScore(sessions, days) {
    if (sessions.length === 0) return 0;

    // Calculate how many days had at least one session
    const sessionDates = [...new Set(sessions.map(s => s.created_at.split('T')[0]))];
    const consistencyPercentage = (sessionDates.length / days) * 100;

    return Math.min(100, Math.round(consistencyPercentage));
  }

  static generateWeeklyProgress(sessions, period) {
    const weeks = period === 'week' ? 1 : period === 'month' ? 4 : 52;
    const progress = [];

    for (let i = 0; i < weeks; i++) {
      const weekStart = new Date(Date.now() - (weeks - i) * 7 * 24 * 60 * 60 * 1000);
      const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);

      const weekSessions = sessions.filter(session => {
        const sessionDate = new Date(session.created_at);
        return sessionDate >= weekStart && sessionDate < weekEnd;
      });

      const volume = weekSessions.reduce((sum, session) => {
        // Calculate volume based on exercises if available
        return sum + (session.duration_minutes || 0);
      }, 0);

      progress.push({
        week: i + 1,
        volume: Math.min(100, (volume / 300) * 100) // Normalize to 0-100
      });
    }

    return progress;
  }

  static async getTrainingGoals(userId) {
    try {
      const { data, error } = await supabase
        .from('training_goals')
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true);

      if (error) throw error;

      return data || [];

    } catch (error) {
      console.error('Error getting training goals:', error);
      return [];
    }
  }

  static async getTrainingInsights(userId, period = 'week') {
    try {
      const days = period === 'week' ? 7 : period === 'month' ? 30 : 365;
      const { data, error } = await supabase
        .from('training_sessions')
        .select('*')
        .eq('user_id', userId)
        .gte('created_at', new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString());

      if (error) throw error;

      const insights = [];

      // Analyze consistency
      const sessionDates = [...new Set(data.map(s => s.created_at.split('T')[0]))];
      const consistencyPercentage = (sessionDates.length / days) * 100;

      if (consistencyPercentage >= 80) {
        insights.push({
          type: 'positive',
          message: 'Excellent consistency! You\'re maintaining a great training routine.'
        });
      } else if (consistencyPercentage >= 60) {
        insights.push({
          type: 'positive',
          message: 'Good consistency! Consider adding 1-2 more sessions per week.'
        });
      } else {
        insights.push({
          type: 'warning',
          message: 'Try to increase your training frequency for better results.'
        });
      }

      // Analyze intensity
      const avgIntensity = data.length > 0 ?
        data.reduce((sum, session) => {
          const score = session.intensity === 'high' ? 3 : session.intensity === 'medium' ? 2 : 1;
          return sum + score;
        }, 0) / data.length : 0;

      if (avgIntensity >= 2.5) {
        insights.push({
          type: 'positive',
          message: 'Great intensity levels! You\'re pushing yourself appropriately.'
        });
      } else {
        insights.push({
          type: 'warning',
          message: 'Consider increasing workout intensity for better progress.'
        });
      }

      // Analyze body balance
      const bodyBalance = await this.getBodyBalance(userId, days);
      if (bodyBalance.length > 0) {
        const maxVolume = Math.max(...bodyBalance.map(p => p.totalVolume));
        const minVolume = Math.min(...bodyBalance.map(p => p.totalVolume));
        const balanceRatio = minVolume / maxVolume;

        if (balanceRatio >= 0.7) {
          insights.push({
            type: 'positive',
            message: 'Well-balanced training! All muscle groups are getting attention.'
          });
        } else {
          insights.push({
            type: 'warning',
            message: 'Consider balancing your training across all muscle groups.'
          });
        }
      }

      return insights;

    } catch (error) {
      console.error('Error getting training insights:', error);
      return [];
    }
  }
} 