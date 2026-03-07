import { supabase } from '../supabaseClient';
import { UsageService } from './UsageService';

export class WorkoutFolderService {
  // Get all folders for a user
  static async getUserFolders(userId) {
    try {
      const { data: folders, error } = await supabase
        .from('workout_folders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching user folders:', error);
        return [];
      }

      return folders;
    } catch (error) {
      console.error('Error getting user folders:', error);
      return [];
    }
  }

  // Create a new folder
  static async createFolder(userId, folderData) {
    try {
      // Enforce 4-folder limit
      const folders = await this.getUserFolders(userId);
      if (folders && folders.length >= 4) {
        console.error('Folder limit reached (4/4)');
        return null;
      }

      const { data: folder, error } = await supabase
        .from('workout_folders')
        .insert([{
          user_id: userId,
          name: folderData.name,
          description: folderData.description || '',
          color: folderData.color || '#3B82F6'
        }])
        .select()
        .single();

      if (error) {
        console.error('Error creating folder:', error);
        return null;
      }

      // Sync folder count in usage_limits
      await UsageService.syncFolderCount(userId);

      return folder;
    } catch (error) {
      console.error('Error creating folder:', error);
      return null;
    }
  }

  // Update a folder
  static async updateFolder(folderId, updates) {
    try {
      const { data: folder, error } = await supabase
        .from('workout_folders')
        .update(updates)
        .eq('id', folderId)
        .select()
        .single();

      if (error) {
        console.error('Error updating folder:', error);
        return null;
      }

      return folder;
    } catch (error) {
      console.error('Error updating folder:', error);
      return null;
    }
  }

  // Delete a folder
  static async deleteFolder(folderId) {
    try {
      const { error } = await supabase
        .from('workout_folders')
        .delete()
        .eq('id', folderId);

      if (error) {
        console.error('Error deleting folder:', error);
        return false;
      }

      // Sync folder count in usage_limits
      // We need userId to sync, so we might need to fetch it first if not provided
      // But usually deletion happens for the current user
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await UsageService.syncFolderCount(user.id);
      }

      return true;
    } catch (error) {
      console.error('Error deleting folder:', error);
      return false;
    }
  }

  // Get workouts in a folder
  static async getFolderWorkouts(folderId) {
    try {
      const { data: folderItems, error } = await supabase
        .from('workout_folder_items')
        .select(`
          *,
          workout_folders!inner(name, color)
        `)
        .eq('folder_id', folderId)
        .order('added_at', { ascending: false });

      if (error) {
        console.error('Error fetching folder workouts:', error);
        return [];
      }

      // Get workout details for each item
      const workouts = await Promise.all(
        folderItems.map(async (item) => {
          try {
            let workoutData;

            if (item.workout_source === 'favorite') {
              const { data } = await supabase
                .from('user_favorite_workouts')
                .select('*')
                .eq('workout_id', item.workout_id)
                .single();
              workoutData = data;
            } else {
              const { data } = await supabase
                .from('user_created_workouts')
                .select('*')
                .eq('id', item.workout_id)
                .single();
              workoutData = data;
            }

            if (!workoutData) {
              console.log(`⚠️ Workout details missing for item ${item.id} (source: ${item.workout_source})`);
              return null;
            }

            return {
              ...workoutData,
              folder_item_id: item.id,
              workout_source: item.workout_source
            };
          } catch (error) {
            console.error('Error fetching workout details:', error);
            return null;
          }
        })
      );

      return workouts.filter(workout => workout !== null);
    } catch (error) {
      console.error('Error getting folder workouts:', error);
      return [];
    }
  }

  // Add workout to folder
  static async addWorkoutToFolder(folderId, workoutId, workoutSource) {
    try {
      const { data: folderItem, error } = await supabase
        .from('workout_folder_items')
        .insert([{
          folder_id: folderId,
          workout_id: workoutId,
          workout_source: workoutSource
        }])
        .select()
        .single();

      if (error) {
        console.error('Error adding workout to folder:', error);
        return null;
      }

      return folderItem;
    } catch (error) {
      console.error('Error adding workout to folder:', error);
      return null;
    }
  }

  // Remove workout from folder
  static async removeWorkoutFromFolder(folderItemId) {
    try {
      const { error } = await supabase
        .from('workout_folder_items')
        .delete()
        .eq('id', folderItemId);

      if (error) {
        console.error('Error removing workout from folder:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error removing workout from folder:', error);
      return false;
    }
  }

  // Check if workout is in folder
  static async isWorkoutInFolder(folderId, workoutId, workoutSource) {
    try {
      const { data: folderItem, error } = await supabase
        .from('workout_folder_items')
        .select('id')
        .eq('folder_id', folderId)
        .eq('workout_id', workoutId)
        .eq('workout_source', workoutSource)
        .single();

      if (error && error.code !== 'PGRST116') { // PGRST116 is "not found"
        console.error('Error checking if workout is in folder:', error);
        return false;
      }

      return !!folderItem;
    } catch (error) {
      console.error('Error checking if workout is in folder:', error);
      return false;
    }
  }

  // Get all folders containing a specific workout
  static async getFoldersContainingWorkout(userId, workoutId, workoutSource) {
    try {
      const { data: folderItems, error } = await supabase
        .from('workout_folder_items')
        .select(`
          workout_folders!inner(id, name, color, user_id)
        `)
        .eq('workout_id', workoutId)
        .eq('workout_source', workoutSource)
        .eq('workout_folders.user_id', userId);

      if (error) {
        console.error('Error fetching folders containing workout:', error);
        return [];
      }

      return folderItems.map(item => item.workout_folders);
    } catch (error) {
      console.error('Error getting folders containing workout:', error);
      return [];
    }
  }
}
