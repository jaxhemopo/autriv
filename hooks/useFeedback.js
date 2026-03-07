import { useState, useEffect, useMemo, useCallback } from 'react';
import { FeedbackEngine } from '../services/FeedbackEngine';

/**
 * Custom hook to manage feedback analysis
 * @param {Object} data - The data object containing nutrition, training, etc.
 * @returns {Object} { feedbackItems, refreshFeedback, dismissFeedback }
 */
export const useFeedback = (data) => {
    const [feedbackItems, setFeedbackItems] = useState([]);
    const [dismissedIds, setDismissedIds] = useState(new Set());

    // Memoize the data object to prevent infinite re-renders if the parent passes a new object every time
    // We only want to re-analyze if the actual values change
    const memoizedData = useMemo(() => {
        return data;
    }, [
        // Deep dependency check for nutrition properties
        data?.nutrition?.totalCalories,
        data?.nutrition?.targetCalories,
        data?.nutrition?.totalProtein,
        data?.nutrition?.targetProtein,
        // Deep dependency check for training properties
        data?.training?.lastWorkoutDate,
        data?.training?.recentVolume,
        // Check for user settings/goals changes
        data?.userGoals,
        data?.userSettings
    ]);

    const analyze = useCallback(() => {
        if (!memoizedData) return;

        const items = FeedbackEngine.analyze(memoizedData);

        // Filter out dismissed items
        const activeItems = items.filter(item => !dismissedIds.has(item.id));

        setFeedbackItems(activeItems);
    }, [memoizedData, dismissedIds]);

    // Run analysis when data changes
    useEffect(() => {
        analyze();
    }, [analyze]);

    const dismissFeedback = useCallback((id) => {
        setDismissedIds(prev => {
            const newSet = new Set(prev);
            newSet.add(id);
            return newSet;
        });
    }, []);

    const refreshFeedback = useCallback(() => {
        // Clear dismissed IDs to show all feedback again? 
        // Or just re-run analysis? Let's just re-run analysis for now.
        // If we want to "reset" dismissed items, we'd clear the set.
        // For now, let's keep dismissed items dismissed until app reload or explicit reset.
        analyze();
    }, [analyze]);

    return {
        feedbackItems,
        refreshFeedback,
        dismissFeedback
    };
};
