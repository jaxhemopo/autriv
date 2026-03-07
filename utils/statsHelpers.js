/**
 * Stats Helper Functions
 * Utilities for calculating nutrition and training statistics.
 */

/**
 * Calculate Consistency Score
 * Definition: Successfully logging at least 3 meals OR completing 1 logged workout on a given day.
 * @param {Object} dailyStats - Object mapping dates to { mealCount: number, workoutCount: number }
 * @param {number} totalDays - Number of days to consider (default 30)
 * @returns {number} Score from 0-100
 */
export const calculateConsistencyScore = (dailyStats, totalDays = 30) => {
    if (!dailyStats || Object.keys(dailyStats).length === 0) return 0;

    let consistentDays = 0;
    const dates = Object.keys(dailyStats);

    dates.forEach(date => {
        const { mealCount, workoutCount } = dailyStats[date];
        if ((mealCount >= 3) || (workoutCount >= 1)) {
            consistentDays++;
        }
    });

    // Calculate score based on the total window (e.g., last 30 days)
    // If we only have data for 5 days, should we divide by 5 or 30?
    // Usually consistency is over a fixed period.
    return Math.round((consistentDays / totalDays) * 100);
};

/**
 * Calculate Maintenance Calories (Simple Average)
 * @param {Array} dailySums - Array of daily nutrition summaries
 * @returns {number} Average calories
 */
export const calculateMaintenanceCalories = (dailySums) => {
    if (!dailySums || dailySums.length === 0) return 2000; // Default

    const totalCalories = dailySums.reduce((sum, day) => sum + (day.calories || 0), 0);
    const daysWithLogs = dailySums.filter(day => day.calories > 0).length;

    if (daysWithLogs === 0) return 2000;

    return Math.round(totalCalories / daysWithLogs);
};

/**
 * Calculate Volume Trend
 * @param {Array} workouts - Array of recent workouts
 * @returns {Array} Array of { date, volume } objects
 */
export const calculateVolumeTrend = (workouts) => {
    if (!workouts || workouts.length === 0) return [];

    // Group by week or day? Let's do last 7 workouts for now
    return workouts.slice(0, 7).map(workout => ({
        date: new Date(workout.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        volume: workout.volume || 0 // Assuming volume is pre-calculated or needs calculation
    })).reverse();
};

/**
 * Calculate Rest Day Balance
 * @param {Array} workouts - Array of workouts in the last 30 days
 * @returns {Object} { trainingDays, restDays, ratio }
 */
export const calculateRestDayBalance = (workouts) => {
    if (!workouts) return { trainingDays: 0, restDays: 30, ratio: 0, totalWorkouts: 0 };

    // Count unique days with workouts
    const uniqueDays = new Set(workouts.map(w => {
        const dateStr = w.session_date || w.created_at;
        return new Date(dateStr).toDateString();
    }));
    const trainingDays = uniqueDays.size;
    const restDays = 30 - trainingDays; // Assuming 30 day window
    const totalWorkouts = workouts.length;

    // Calculate workouts in the last 7 days
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const weeklyWorkoutCount = workouts.filter(w => {
        const dateStr = w.session_date || w.created_at;
        return new Date(dateStr) >= oneWeekAgo;
    }).length;

    return {
        trainingDays,
        restDays,
        ratio: Math.round((restDays / 30) * 100),
        totalWorkouts,
        weeklyWorkoutCount
    };
};

/**
 * Identify Top Meals
 * @param {Array} meals - Array of meal history
 * @returns {Array} Top 5 most frequent meals
 */
export const getTopMeals = (meals) => {
    if (!meals || meals.length === 0) return [];

    const mealCounts = {};

    meals.forEach(meal => {
        const name = meal.meal_name;
        if (name) {
            mealCounts[name] = (mealCounts[name] || 0) + 1;
        }
    });

    return Object.entries(mealCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, count]) => ({ name, count }));
};

/**
 * Calculate 1RM using Epley Formula
 * 1RM = Weight * (1 + Reps/30)
 */
const calculate1RM = (weight, reps) => {
    if (!weight || !reps) return 0;
    if (reps === 1) return weight;
    return weight * (1 + reps / 30);
};

/**
 * Calculate Personal Records (Estimated 1RM)
 * @param {Array} workouts - Array of all user workouts with exercises
 * @returns {Object} { squat: { oneRepMax, bestSet }, bench: { oneRepMax, bestSet }, deadlift: { oneRepMax, bestSet } }
 */
export const calculatePersonalRecords = (workouts) => {
    const prs = {
        squat: { oneRepMax: 0, bestSet: null },
        bench: { oneRepMax: 0, bestSet: null },
        deadlift: { oneRepMax: 0, bestSet: null }
    };

    if (!workouts) return prs;

    workouts.forEach(w => {
        if (w.exercises && Array.isArray(w.exercises)) {
            w.exercises.forEach(ex => {
                const name = (ex.exercise_name || '').toLowerCase();
                let liftType = null;

                if (name.includes('squat')) liftType = 'squat';
                else if (name.includes('bench')) liftType = 'bench';
                else if (name.includes('deadlift')) liftType = 'deadlift';

                if (liftType && ex.sets && Array.isArray(ex.sets)) {
                    ex.sets.forEach(set => {
                        const weight = parseFloat(set.weight) || 0;
                        const reps = parseFloat(set.reps) || 0;

                        if (weight > 0 && reps > 0) {
                            const estimated1RM = calculate1RM(weight, reps);

                            if (estimated1RM > prs[liftType].oneRepMax) {
                                prs[liftType].oneRepMax = estimated1RM;
                                prs[liftType].bestSet = {
                                    weight,
                                    reps,
                                    date: w.session_date || w.created_at
                                };
                            }
                        }
                    });
                }
            });
        }
    });

    return prs;
};

/**
 * Calculate Weekly Averages
 * @param {Array} meals - Array of meal history
 * @returns {Object} { calories, protein, carbs, fat }
 */
export const calculateWeeklyAverages = (meals) => {
    if (!meals || meals.length === 0) return { calories: 0, protein: 0, carbs: 0, fat: 0 };

    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

    const recentMeals = meals.filter(m => new Date(m.created_at) >= oneWeekAgo);

    if (recentMeals.length === 0) return { calories: 0, protein: 0, carbs: 0, fat: 0 };

    // Group by day to get daily totals first
    const dailyTotals = {};
    recentMeals.forEach(meal => {
        const date = meal.created_at.split('T')[0];
        if (!dailyTotals[date]) {
            dailyTotals[date] = { calories: 0, protein: 0, carbs: 0, fat: 0 };
        }
        dailyTotals[date].calories += meal.total_calories || 0;
        dailyTotals[date].protein += meal.total_protein || 0;
        dailyTotals[date].carbs += meal.total_carbs || 0;
        dailyTotals[date].fat += meal.total_fat || 0;
    });

    const days = Object.keys(dailyTotals).length;
    if (days === 0) return { calories: 0, protein: 0, carbs: 0, fat: 0 };

    const totalStats = Object.values(dailyTotals).reduce((acc, day) => ({
        calories: acc.calories + day.calories,
        protein: acc.protein + day.protein,
        carbs: acc.carbs + day.carbs,
        fat: acc.fat + day.fat
    }), { calories: 0, protein: 0, carbs: 0, fat: 0 });

    return {
        calories: Math.round(totalStats.calories / days),
        protein: Math.round(totalStats.protein / days),
        carbs: Math.round(totalStats.carbs / days),
        fat: Math.round(totalStats.fat / days)
    };
};

/**
 * Calculate Body Part Split
 * @param {Array} workouts - Array of workouts with exercises
 * @returns {Array} Array of { name, population, color, legendFontColor, legendFontSize } for PieChart
 */
export const calculateBodyPartSplit = (workouts) => {
    if (!workouts || workouts.length === 0) return [];

    const bodyPartCounts = {};
    let totalSets = 0;

    workouts.forEach(workout => {
        if (workout.exercises && Array.isArray(workout.exercises)) {
            workout.exercises.forEach(ex => {
                // Try to determine body part from exercise data or name
                // This is a heuristic since we don't have a strict map yet
                let bodyPart = 'Other';
                const name = (ex.exercise_name || ex.name || '').toLowerCase();
                const target = (ex.target || ex.bodyPart || '').toLowerCase();

                if (target) {
                    bodyPart = target.charAt(0).toUpperCase() + target.slice(1);
                } else if (name.includes('squat') || name.includes('leg') || name.includes('calf') || name.includes('lunge')) {
                    bodyPart = 'Legs';
                } else if (name.includes('bench') || name.includes('chest') || name.includes('push up') || name.includes('fly')) {
                    bodyPart = 'Chest';
                } else if (name.includes('row') || name.includes('pull') || name.includes('deadlift') || name.includes('back')) {
                    bodyPart = 'Back';
                } else if (name.includes('press') || name.includes('shoulder') || name.includes('raise')) {
                    bodyPart = 'Shoulders';
                } else if (name.includes('curl') || name.includes('bicep')) {
                    bodyPart = 'Arms';
                } else if (name.includes('extension') || name.includes('tricep')) {
                    bodyPart = 'Arms';
                } else if (name.includes('crunch') || name.includes('plank') || name.includes('abs')) {
                    bodyPart = 'Core';
                }

                // Count sets
                const sets = ex.sets ? (Array.isArray(ex.sets) ? ex.sets.length : ex.sets) : 1;

                if (!bodyPartCounts[bodyPart]) bodyPartCounts[bodyPart] = 0;
                bodyPartCounts[bodyPart] += sets;
                totalSets += sets;
            });
        }
    });

    if (totalSets === 0) return [];

    // Define colors for body parts
    const colors = {
        'Legs': '#FF6B6B',
        'Chest': '#4ECDC4',
        'Back': '#FFD93D',
        'Shoulders': '#95A5A6',
        'Arms': '#D4AF37',
        'Core': '#A8DADC',
        'Other': '#555555'
    };

    return Object.entries(bodyPartCounts)
        .sort((a, b) => b[1] - a[1]) // Sort by count descending
        .map(([name, count]) => ({
            name,
            population: count,
            color: colors[name] || '#CCCCCC',
            legendFontColor: '#7F7F7F',
            legendFontSize: 12
        }));
};
