import { supabase } from '../supabaseClient';

export class UsageService {
    static AI_LIMIT = 35;
    static WORKOUT_LIMIT = 8;
    static FOLDER_LIMIT = 4;

    /**
     * Get or create usage limits for a user
     */
    static async getUsageLimits(userId) {
        try {
            const { data, error } = await supabase
                .from('usage_limits')
                .select('*')
                .eq('user_id', userId)
                .single();

            if (error && error.code === 'PGRST116') {
                // Not found, create it
                const { data: newData, error: insertError } = await supabase
                    .from('usage_limits')
                    .insert({ user_id: userId, folder_count: 0 })
                    .select()
                    .single();

                if (insertError) throw insertError;
                return newData;
            }

            if (error) throw error;

            // Check if reset is needed
            const today = new Date().toLocaleDateString('en-CA');
            if (data.last_reset_date !== today) {
                const { data: resetData, error: resetError } = await supabase
                    .from('usage_limits')
                    .update({
                        ai_calls_today: 0,
                        workouts_today: 0,
                        last_reset_date: today
                    })
                    .eq('user_id', userId)
                    .select()
                    .single();

                if (resetError) throw resetError;
                return resetData;
            }

            return data;
        } catch (error) {
            console.error('Error in getUsageLimits:', error);
            throw error;
        }
    }

    /**
     * Check if user can make an AI call
     */
    static async canMakeAICall(userId) {
        const limits = await this.getUsageLimits(userId);
        return limits.ai_calls_today < this.AI_LIMIT;
    }

    /**
     * Increment AI call count
     */
    static async recordAICall(userId) {
        try {
            const { data, error } = await supabase.rpc('increment_ai_calls', { user_id_param: userId });
            if (error) {
                // Fallback if RPC doesn't exist yet
                const limits = await this.getUsageLimits(userId);
                const { error: updateError } = await supabase
                    .from('usage_limits')
                    .update({ ai_calls_today: limits.ai_calls_today + 1 })
                    .eq('user_id', userId);
                if (updateError) throw updateError;
            }
            return true;
        } catch (error) {
            console.error('Error recording AI call:', error);
            return false;
        }
    }

    /**
     * Check if user can log another workout
     */
    static async canLogWorkout(userId) {
        const limits = await this.getUsageLimits(userId);
        return limits.workouts_today < this.WORKOUT_LIMIT;
    }

    /**
     * Increment workout count
     */
    static async recordWorkout(userId) {
        try {
            const limits = await this.getUsageLimits(userId);
            const { error: updateError } = await supabase
                .from('usage_limits')
                .update({ workouts_today: limits.workouts_today + 1 })
                .eq('user_id', userId);
            if (updateError) throw updateError;
            return true;
        } catch (error) {
            console.error('Error recording workout:', error);
            return false;
        }
    }

    /**
     * Update folder count (absolute)
     */
    static async updateFolderCount(userId, count) {
        try {
            const { error } = await supabase
                .from('usage_limits')
                .update({ folder_count: count })
                .eq('user_id', userId);
            if (error) throw error;
            return true;
        } catch (error) {
            console.error('Error updating folder count:', error);
            return false;
        }
    }

    /**
     * Sync folder count from actual table
     */
    static async syncFolderCount(userId) {
        try {
            const { count, error } = await supabase
                .from('workout_folders')
                .select('*', { count: 'exact', head: true })
                .eq('user_id', userId);

            if (error) throw error;
            await this.updateFolderCount(userId, count || 0);
            return count || 0;
        } catch (error) {
            console.error('Error syncing folder count:', error);
            return 0;
        }
    }
}
