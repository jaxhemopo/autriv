import React, { useState, useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import { Text, View, TouchableOpacity, StyleSheet, Platform, AppState, StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider as PaperProvider } from 'react-native-paper';
import { supabase } from './supabaseClient';
import * as Linking from 'expo-linking';
import NutritionScreen from './screens/NutritionScreen';
import TrainingScreen from './screens/TrainingScreen';
import StatsScreen from './screens/StatsScreen';
import ProfileScreen from './screens/ProfileScreen';
import UnifiedMealLogScreen from './screens/UnifiedMealLogScreen';
import FoodSearchScreen from './screens/FoodSearchScreen';
import WorkoutGeneratorScreen from './screens/WorkoutGeneratorScreen';
import EmptyWorkoutScreen from './screens/EmptyWorkoutScreen';
import WorkoutPlannerScreen from './screens/WorkoutPlannerScreen';
import WorkoutHistoryScreen from './screens/WorkoutHistoryScreen';
import WorkoutDetailScreen from './screens/WorkoutDetailScreen';
import ProgramSelectionScreen from './screens/ProgramSelectionScreen';
import RefinedMealAnalysisScreen from './screens/RefinedMealAnalysisScreen';
import MealHistoryScreen from './screens/MealHistoryScreen';
import OnboardingScreen from './screens/OnboardingScreen';
import PlanBuildingScreen from './screens/PlanBuildingScreen';
import PlanRevealScreen from './screens/PlanRevealScreen';
import PlanScreen from './screens/PlanScreen';
import NutritionGoalsScreen from './screens/NutritionGoalsScreen';
import UnifiedBarcodeScannerScreen from './screens/UnifiedBarcodeScannerScreen';
import BarcodeInputScreen from './screens/BarcodeInputScreen';
import ManualBarcodeEntryScreen from './screens/ManualBarcodeEntryScreen';
import SubmitExerciseScreen from './screens/SubmitExerciseScreen';
import DescribeWithAIScreen from './screens/DescribeWithAIScreen';
import AnalyzePhotoScreen from './screens/AnalyzePhotoScreen';
import FavoritesAndRecentScreen from './screens/FavoritesAndRecentScreen';
import ConditioningWorkoutScreen from './screens/ConditioningWorkoutScreen';
import MemoriesScreen from './screens/MemoriesScreen';
import CoachScreen from './screens/CoachScreen';
import TrainingProfileScreen from './screens/TrainingProfileScreen';
import LiabilityWaiverScreen from './components/Auth/LiabilityWaiverScreen';
import PrivacyPolicyScreen from './components/Auth/PrivacyPolicyScreen';

import DeleteAccountScreen from './components/Auth/DeleteAccountScreen';
import { Ionicons } from '@expo/vector-icons';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import dataRefreshManager from './utils/DataRefreshManager';
import { NotificationService } from './services/NotificationService';
import { UserProvider } from './context/UserContext';
import SubscriptionService from './services/SubscriptionService';
import { useUser } from './context/UserContext';
import BadgeEarnedModal from './components/shared/BadgeEarnedModal';
import WeeklyReviewModal from './components/shared/WeeklyReviewModal';
import { navigationRef } from './utils/NavigationService';

const Tab = createBottomTabNavigator();
const LogStack = createStackNavigator();
const RootStack = createStackNavigator();

function LogStackScreen() {
  return (
    <LogStack.Navigator screenOptions={{ headerShown: false, presentation: 'modal' }}>
      <LogStack.Screen name="MealLog" component={UnifiedMealLogScreen} />
      <LogStack.Screen name="DescribeWithAI" component={DescribeWithAIScreen} />
      <LogStack.Screen name="AnalyzePhoto" component={AnalyzePhotoScreen} />
      <LogStack.Screen name="UnifiedBarcodeScanner" component={UnifiedBarcodeScannerScreen} />
      <LogStack.Screen name="FoodSearch" component={FoodSearchScreen} />
      <LogStack.Screen name="FavoritesAndRecent" component={FavoritesAndRecentScreen} />
      <LogStack.Screen
        name="RefinedMealAnalysis"
        component={RefinedMealAnalysisScreen}
        options={{
          presentation: 'card',
          animationTypeForReplace: 'push'
        }}
      />
    </LogStack.Navigator>
  );
}

function TabScreen() {
  const { isDarkMode, colors } = useTheme();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ color, size, focused }) => {
          if (route.name === 'Nutrition') {
            return <Ionicons name="restaurant" size={size} color={color} />;
          } else if (route.name === 'Training') {
            return <Ionicons name="barbell" size={size} color={color} />;
          } else if (route.name === 'Stats') {
            return <Ionicons name="stats-chart" size={size} color={color} />;
          } else if (route.name === 'Profile') {
            return <Ionicons name="person" size={size} color={color} />;
          } else if (route.name === 'Log') {
            return (
              <View style={[styles.plusButton, { backgroundColor: '#D4AF37' }]}>
                <Ionicons name="add" size={32} color="#ffffff" />
              </View>
            );
          }
          return null;
        },
        tabBarShowLabel: false,
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          height: Platform.OS === 'ios' ? 88 : 60,
          paddingBottom: Platform.OS === 'ios' ? 20 : 8,
          paddingTop: 8,
          shadowColor: colors.shadow,
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: isDarkMode ? 0.3 : 0.05,
          shadowRadius: 8,
          elevation: 8,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: '#666666',
      })}
    >
      <Tab.Screen name="Nutrition" component={NutritionScreen} />
      <Tab.Screen name="Training" component={TrainingScreen} />
      <Tab.Screen
        name="Log"
        component={LogStackScreen}
        options={{
          tabBarButton: (props) => (
            <TouchableOpacity
              {...props}
              style={[props.style, styles.plusButtonContainer]}
              activeOpacity={0.8}
            >
              <View style={[styles.plusButton, { backgroundColor: '#D4AF37' }]}>
                <Ionicons name="add" size={32} color="#fff" />
              </View>
            </TouchableOpacity>
          ),
        }}
      />
      <Tab.Screen name="Stats" component={StatsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function BadgeNotificationWrapper({ children }) {
  const {
    currentBadgeNotification,
    dismissBadge,
    refreshBadges,
    refreshStrategy,
    currentStrategyNotification,
    dismissStrategy,
    user,
    showPaywall
  } = useUser();

  // Refresh data on mount (background)
  useEffect(() => {
    if (user?.id) {
      refreshBadges().catch(e => console.error('🏅 [Badges] Background refresh failed:', e));
      refreshStrategy().catch(e => console.error('📊 [Strategy] Background refresh failed:', e));

      // Check if paywall is needed on launch/login
      // Set to non-closable to enforce "pay to continue" once trial ends
      showPaywall(false).catch(e => console.error('💳 [Paywall] Trigger failed:', e));
    }
  }, [user?.id]);

  const handleViewAnalysis = () => {
    dismissStrategy();
    if (navigationRef.isReady()) {
      navigationRef.navigate('Stats');
    }
  };

  return (
    <>
      {children}
      <BadgeEarnedModal
        visible={!!currentBadgeNotification}
        badge={currentBadgeNotification}
        onDismiss={dismissBadge}
      />
      <WeeklyReviewModal
        visible={!!currentStrategyNotification}
        onDismiss={dismissStrategy}
        onViewAnalysis={handleViewAnalysis}
      />
    </>
  );
}

function AppContent() {
  const [session, setSession] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const { isDarkMode } = useTheme();

  // Check for existing session on app launch
  const checkSession = async () => {
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error) {
        console.error('Error checking session:', error);
        // Don't sign out immediately on error as it might be a temporary network issue
        // Just log the error and let the user remain in their current state if possible
      } else if (session) {
        // Only update if token changed to prevent unnecessary re-renders
        setSession(prev => (prev?.access_token === session.access_token ? prev : session));
        setWaiverAccepted(session.user?.user_metadata?.has_accepted_waiver === true);
      } else {
        // Only set to null if we explicitly found 'no session' (not an error)
        // and we don't assume we are already logged in from onAuthStateChange
        // But to be safe for "staying signed in", we rely on onAuthStateChange mostly.
      }
    } catch (error) {
      console.error('Error in checkSession:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // Set up auth state change listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      if (session) {
        setWaiverAccepted(session.user?.user_metadata?.has_accepted_waiver === true);
        // Initialize RevenueCat
        SubscriptionService.initialize(session.user.id);
      }
      setIsLoading(false);
    });

    // Removed redundant checkSession() call on mount as onAuthStateChange handles it.
    // checkSession();

    // Initialize notifications
    NotificationService.initialize();

    // Listen for app state changes (when app comes back to foreground)
    const handleAppStateChange = async (nextAppState) => {
      if (nextAppState === 'active') {
        await checkSession();
        // Refresh data when app becomes active
        dataRefreshManager.refreshIfStale();
      }
    };

    // Listen for deep links (OAuth callback)
    const handleDeepLink = (url) => {
      if (url && url.includes('auth/callback')) {
        setTimeout(() => {
          checkSession();
        }, 1000);
      }
    };

    // Get the initial URL if the app was opened via deep link
    Linking.getInitialURL().then((url) => {
      if (url) {
        handleDeepLink(url);
      }
    });

    // Listen for incoming deep links
    const linkingSubscription = Linking.addEventListener('url', (event) => {
      handleDeepLink(event.url);
    });

    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.unsubscribe();
      appStateSubscription?.remove();
      linkingSubscription?.remove();
    };
  }, []);

  // Show loading screen while checking session
  if (isLoading) {
    return (
      <SafeAreaProvider>
        <StatusBar
          translucent={true}
          backgroundColor="transparent"
          barStyle={isDarkMode ? "light-content" : "dark-content"}
        />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <Text>Loading...</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <UserProvider session={session}>
      <SafeAreaProvider>
        <StatusBar
          translucent={true}
          backgroundColor="transparent"
          barStyle={isDarkMode ? "light-content" : "dark-content"}
        />
        <NavigationContainer ref={navigationRef}>
          <BadgeNotificationWrapper>
            <RootStack.Navigator
              screenOptions={{ headerShown: false }}
              initialRouteName={!session ? "Onboarding" : (!waiverAccepted ? "LiabilityWaiver" : "MainTabs")}
            >
              <RootStack.Screen name="Onboarding" component={OnboardingScreen} />
              <RootStack.Screen
                name="PlanBuilding"
                component={PlanBuildingScreen}
                options={{ headerShown: false, gestureEnabled: false }}
              />
              <RootStack.Screen
                name="PlanReveal"
                component={PlanRevealScreen}
                options={{ headerShown: false, gestureEnabled: false }}
              />
              <RootStack.Screen name="LiabilityWaiver">
                {props => <LiabilityWaiverScreen {...props} onAccept={() => {
                  setWaiverAccepted(true);
                  props.navigation.replace('MainTabs');
                }} />}
              </RootStack.Screen>
              <RootStack.Screen name="MainTabs" component={TabScreen} />
              <RootStack.Screen name="MealHistory" component={MealHistoryScreen} />
              <RootStack.Screen name="NutritionGoals" component={NutritionGoalsScreen} />
              <RootStack.Screen
                name="WorkoutGenerator"
                component={WorkoutGeneratorScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="EmptyWorkout"
                component={EmptyWorkoutScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="ProgramSelection"
                component={ProgramSelectionScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="WorkoutPlanner"
                component={WorkoutPlannerScreen}
                options={{ headerShown: false }}
              />

              <RootStack.Screen
                name="PrivacyPolicy"
                component={PrivacyPolicyScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="DeleteAccount"
                component={DeleteAccountScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="SubmitExercise"
                component={SubmitExerciseScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="WorkoutDetail"
                component={WorkoutDetailScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="WorkoutHistory"
                component={WorkoutHistoryScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="BarcodeScanner"
                component={UnifiedBarcodeScannerScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="FavoritesAndRecent"
                component={FavoritesAndRecentScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="BarcodeInput"
                component={BarcodeInputScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="ManualBarcodeEntry"
                component={ManualBarcodeEntryScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="RefinedMealAnalysis"
                component={RefinedMealAnalysisScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="ConditioningWorkout"
                component={ConditioningWorkoutScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="AnalyzePhoto"
                component={AnalyzePhotoScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="DescribeWithAI"
                component={DescribeWithAIScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="Memories"
                component={MemoriesScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="Plan"
                component={PlanScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="Coach"
                component={CoachScreen}
                options={{ headerShown: false }}
              />
              <RootStack.Screen
                name="TrainingProfile"
                component={TrainingProfileScreen}
                options={{ headerShown: false }}
              />
            </RootStack.Navigator>
          </BadgeNotificationWrapper>
        </NavigationContainer>
      </SafeAreaProvider>
    </UserProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <PaperProvider>
        <AppContent />
      </PaperProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  plusButtonContainer: {
    top: Platform.OS === 'ios' ? -18 : -10,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  plusButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
});
