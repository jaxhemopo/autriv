import { supabase } from '../supabaseClient';
import { convertServingSizeToGrams } from '../utils/mealAnalysisHelpers';

/**
 * Feedback Analysis Engine
 * Analyzes user data (nutrition, training, goals) to provide actionable feedback.
 */
export const FeedbackEngine = {
    /**
     * Analyze user data and generate feedback items
     * @param {Object} data - The data object containing nutrition, training, and user settings
     * @returns {Array} Array of feedback objects { id, type, message, priority, icon, color, action }
     */
    analyze: (data) => {
        const feedback = [];
        const {
            nutrition,
            training,
            userGoals,
            userSettings
        } = data;

        if (!nutrition || !training) return feedback;

        // --- Nutrition Feedback ---

        // 1. Calorie Adherence
        if (nutrition.targetCalories > 0) {
            const calorieDiff = nutrition.totalCalories - nutrition.targetCalories;
            const calorieDiffPercent = (calorieDiff / nutrition.targetCalories) * 100;

            if (calorieDiffPercent > 15) {
                feedback.push({
                    id: 'cal-surplus',
                    type: 'warning',
                    message: `You're ${Math.round(calorieDiff)} calories over your target. Consider a lighter dinner.`,
                    priority: 'high',
                    icon: 'alert-circle',
                    color: '#EF4444', // Red
                    category: 'nutrition'
                });
            } else if (calorieDiffPercent < -15 && new Date().getHours() > 20) {
                feedback.push({
                    id: 'cal-deficit',
                    type: 'suggestion',
                    message: `You're ${Math.abs(Math.round(calorieDiff))} calories under target. A protein snack might help recovery.`,
                    priority: 'medium',
                    icon: 'nutrition',
                    color: '#F59E0B', // Amber
                    category: 'nutrition'
                });
            }
        }

        // 2. Protein Goal
        if (nutrition.targetProtein > 0) {
            const proteinProgress = (nutrition.totalProtein / nutrition.targetProtein) * 100;

            if (proteinProgress < 50 && new Date().getHours() > 14) {
                feedback.push({
                    id: 'protein-low',
                    type: 'suggestion',
                    message: `Protein is low (${Math.round(proteinProgress)}%). Prioritize protein in your next meal.`,
                    priority: 'medium',
                    icon: 'restaurant',
                    color: '#3B82F6', // Blue
                    category: 'nutrition'
                });
            } else if (proteinProgress >= 100) {
                feedback.push({
                    id: 'protein-hit',
                    type: 'success',
                    message: 'Great job hitting your protein goal!',
                    priority: 'low',
                    icon: 'checkmark-circle',
                    color: '#10B981', // Green
                    category: 'nutrition'
                });
            }
        }

        // --- Training Feedback ---

        // 3. Workout Consistency
        if (training.lastWorkoutDate) {
            const daysSinceLastWorkout = (new Date() - new Date(training.lastWorkoutDate)) / (1000 * 60 * 60 * 24);

            if (daysSinceLastWorkout > 3) {
                feedback.push({
                    id: 'workout-inactive',
                    type: 'motivation',
                    message: "It's been a few days since your last workout. Ready to get back to it?",
                    priority: 'high',
                    icon: 'barbell',
                    color: '#8B5CF6', // Purple
                    category: 'training',
                    action: 'start_workout'
                });
            }
        }

        // 4. Recovery Status (Mock logic for now)
        // In a real app, this would analyze volume load, sleep data, etc.
        if (training.recentVolume > 10000) { // Arbitrary high volume threshold
            feedback.push({
                id: 'recovery-needed',
                type: 'warning',
                message: 'High training volume detected recently. Ensure you are getting enough rest.',
                priority: 'medium',
                icon: 'bed',
                color: '#F59E0B',
                category: 'recovery'
            });
        }

        // Sort by priority (high > medium > low)
        const priorityOrder = { high: 0, medium: 1, low: 2 };
        return feedback.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
    }
};
