import { supabase } from '../supabaseClient';

class DataRefreshManager {
  constructor() {
    this.refreshCallbacks = new Map();
    this.isRefreshing = false;
    this.lastRefreshTime = null;
  }

  // Register a refresh callback for a specific screen
  registerRefreshCallback(screenName, callback) {
    this.refreshCallbacks.set(screenName, callback);
  }

  // Unregister a refresh callback
  unregisterRefreshCallback(screenName) {
    this.refreshCallbacks.delete(screenName);
  }

  // Trigger refresh for all registered screens
  async refreshAllScreens() {
    if (this.isRefreshing) {
      console.log('DataRefreshManager: Refresh already in progress, skipping...');
      return;
    }

    this.isRefreshing = true;
    this.lastRefreshTime = new Date();

    try {
      console.log('DataRefreshManager: Starting global refresh...');
      
      // Execute all registered callbacks
      const refreshPromises = Array.from(this.refreshCallbacks.values()).map(callback => {
        try {
          return callback();
        } catch (error) {
          console.error('DataRefreshManager: Error in refresh callback:', error);
          return Promise.resolve();
        }
      });

      await Promise.all(refreshPromises);
      console.log('DataRefreshManager: Global refresh completed successfully');
    } catch (error) {
      console.error('DataRefreshManager: Error during global refresh:', error);
    } finally {
      this.isRefreshing = false;
    }
  }

  // Trigger refresh for a specific screen
  async refreshScreen(screenName) {
    const callback = this.refreshCallbacks.get(screenName);
    if (callback) {
      try {
        await callback();
        console.log(`DataRefreshManager: Refreshed ${screenName}`);
      } catch (error) {
        console.error(`DataRefreshManager: Error refreshing ${screenName}:`, error);
      }
    }
  }

  // Check if data is stale (older than 5 minutes)
  isDataStale() {
    if (!this.lastRefreshTime) return true;
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    return this.lastRefreshTime < fiveMinutesAgo;
  }

  // Get last refresh time
  getLastRefreshTime() {
    return this.lastRefreshTime;
  }

  // Force refresh if data is stale
  async refreshIfStale() {
    if (this.isDataStale()) {
      console.log('DataRefreshManager: Data is stale, triggering refresh...');
      await this.refreshAllScreens();
    }
  }

  // Clear all callbacks (useful for cleanup)
  clearAllCallbacks() {
    this.refreshCallbacks.clear();
  }
}

// Create a singleton instance
const dataRefreshManager = new DataRefreshManager();

export default dataRefreshManager;
