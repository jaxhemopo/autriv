import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

const ThemeContext = createContext();

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

export const ThemeProvider = ({ children }) => {
  // Dark is the app's default (2026-07-06). A saved 'light' preference is
  // still honored in loadThemePreference; no saved value = stay dark.
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [isAIAnalysisInProgress, setIsAIAnalysisInProgress] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [pendingMealId, setPendingMealId] = useState(null);
  const [pendingUserId, setPendingUserId] = useState(null);

  // Load saved theme preference on app start
  useEffect(() => {
    loadThemePreference();
  }, []);

  // Handle app state changes
  useEffect(() => {
    const handleAppStateChange = (nextAppState) => {
      setAppState(nextAppState);
      
      // If app comes back to foreground and AI analysis was in progress
      if (nextAppState === 'active' && isAIAnalysisInProgress && pendingMealId && pendingUserId) {
        console.log('App returned to foreground during AI analysis, checking for pending analysis...');
        // You could add logic here to retry or check status
        // For now, we'll just log it - the user can retry manually
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription?.remove();
  }, [isAIAnalysisInProgress]);

  const loadThemePreference = async () => {
    try {
      const savedTheme = await AsyncStorage.getItem('theme');
      if (savedTheme !== null) {
        setIsDarkMode(savedTheme === 'dark');
      }
    } catch (error) {
      console.log('Error loading theme preference:', error);
    }
  };

  const toggleTheme = async () => {
    try {
      const newTheme = !isDarkMode;
      setIsDarkMode(newTheme);
      await AsyncStorage.setItem('theme', newTheme ? 'dark' : 'light');
    } catch (error) {
      console.log('Error saving theme preference:', error);
    }
  };

  const setAIAnalysisProgress = (inProgress, mealId = null, userId = null) => {
    setIsAIAnalysisInProgress(inProgress);
    if (inProgress) {
      setPendingMealId(mealId);
      setPendingUserId(userId);
    } else {
      setPendingMealId(null);
      setPendingUserId(null);
    }
  };

  const colors = isDarkMode ? {
      // Autriv Dark Theme - Premium Black & Gold
      // Performance Black background
      background: '#1A1A1A',
      surface: '#1A1A1A',
      card: '#2A2A2A',
      surfaceVariant: '#2A2A2A',
      
      // Clean White text
      text: '#F5F5F5',
      textSecondary: '#AAAAAA',
      textTertiary: '#808080',
      
      // Premium Metallic Gold accent
      primary: '#D4AF37',
      accent: '#D4AF37',
      
      // Borders - subtle dark
      border: '#404040',
      borderLight: '#505050',
      
      // Input fields (dark mode)
      input: '#222222',
      inputPlaceholder: '#666666',
      
      // Pill Tab background (dark mode)
      pillTabBackground: '#2A2A2A',
      
      // Shadows
      shadow: '#000000',
      
      // Status colors
      success: '#4ade80',
      warning: '#fbbf24',
      error: '#D93025',
      info: '#60a5fa',
      
      // Overlays and effects
      overlay: 'rgba(0, 0, 0, 0.8)',
      chartBackground: '#1A1A1A',
      chartGrid: '#404040',
      
      // Macro colors
      protein: '#D4AF37',
      carbs: '#fbbf24',
      fat: '#f87171',
      
      // Special Autriv accent colors
      autrivAccent: '#D4AF37',
      autrivHighlight: '#E5C100',
      autrivMuted: '#808080',
      
      // Gradient colors for the dark theme
      gradientStart: '#1A1A1A',
      gradientEnd: '#2A2A2A',
      gradientAccent: '#D4AF37',
    } : {
      // Autriv Light Theme - "White Gold & Platinum" (Daytime Precision)
      // Platinum gradient background (subtle off-white to let cards pop)
      background: '#F5F7FA',
      surface: '#F5F7FA',
      // Pure White cards
      card: '#FFFFFF',
      surfaceVariant: '#FFFFFF',
      
      // Deep Navy/Black text for high contrast
      text: '#1A1E24',
      textSecondary: '#64748B', // Slate Grey
      textTertiary: '#8E8E93',
      
      // Premium Metallic Gold accent (remains the same - pops beautifully against white)
      primary: '#D4AF37',
      accent: '#D4AF37',
      
      // Subtle borders (use soft shadows instead of heavy borders)
      border: '#E2E8F0', // Very subtle grey
      borderLight: '#F0F0F0',
      
      // Shadows for "Soft Lift" effect
      shadow: '#000000',
      
      // Status colors
      success: '#D4AF37', // Use Gold for success (not green - reminds of old app)
      warning: '#f59e0b',
      error: '#D93025',
      info: '#3b82f6',
      
      // Overlays and effects
      overlay: 'rgba(0, 0, 0, 0.1)',
      chartBackground: '#FFFFFF',
      chartGrid: '#E5E5EA',
      
      // Macro colors (darkened for visibility on white)
      protein: '#6E7A85', // Slate/Silver
      carbs: '#B06A28', // Bronze
      fat: '#4A4A4A', // Iron Grey
      
      // Special Autriv accent colors
      autrivAccent: '#D4AF37',
      autrivHighlight: '#E5C100',
      autrivMuted: '#8E8E93',
      
      // Gradient colors for light theme (Pearl gradients: White -> Very Light Grey)
      gradientStart: '#FFFFFF',
      gradientEnd: '#F5F7FA',
      gradientAccent: '#D4AF37',
    };

  return (
    <ThemeContext.Provider value={{
      isDarkMode,
      colors,
      toggleTheme,
      isAIAnalysisInProgress,
      setAIAnalysisProgress,
      appState,
      pendingMealId,
      pendingUserId
    }}>
      {children}
    </ThemeContext.Provider>
  );
}; 