import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  RefreshControl,
  Platform,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BarChart, PieChart } from 'react-native-chart-kit';
import { LineChart } from 'react-native-gifted-charts';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';
import { BodyPartTrackingService } from '../services/BodyPartTrackingService';
import { useFocusEffect } from '@react-navigation/native';
import { useStatsData } from '../hooks/useStatsData';
// SundayStrategistCard removed in favor of StrategyReview substitution
import AppCard from '../components/shared/AppCard';
import StrategyReview from '../components/AiCoach/StrategyReview';
import { SundayStrategistService } from '../services/SundayStrategistService';
import { AchievementService, ACHIEVEMENTS } from '../services/AchievementService';
import { useUser } from '../context/UserContext';
import CachedImage from '../components/shared/CachedImage';

const { width } = Dimensions.get('window');
const screenWidth = width;

export default function StatsScreen() {
  const { isDarkMode, colors } = useTheme();

  const insets = useSafeAreaInsets();
  const { stats, achievements: userAchievements, badgesProgress, refreshData, loading, devPremiumOverride } = useUser();
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('nutrition');

  // Weekly Review State
  const [weeklyReview, setWeeklyReview] = useState(null);
  const [selectedBadge, setSelectedBadge] = useState(null);

  // Refresh data on focus
  useFocusEffect(
    useCallback(() => {
      checkWeeklyStrategy();
      // Optional: Refresh local data if stale
      refreshData({ silent: true });
    }, [])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      refreshData({ silent: false }), // Pull to refresh should show its own spinner (handled by RefreshControl here)
      checkWeeklyStrategy()
    ]);
    setRefreshing(false);
  };

  const checkWeeklyStrategy = async (force = false) => {
    try {
      if (force) {
        Alert.alert("Generating Strategy", "Analyzing your week... this may take a moment.");
      }
      const { review } = await SundayStrategistService.checkAndRunSundayAnalysis(force, devPremiumOverride);
      if (review) {
        setWeeklyReview(review);
        if (force) Alert.alert("Done", "New strategy generated.");
      }
    } catch (e) {
      console.error("Failed to check weekly strategy:", e);
      if (force) Alert.alert("Error", "Failed to generate strategy.");
    }
  };

  // Weight input modal state
  const [showWeightModal, setShowWeightModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [editingWeight, setEditingWeight] = useState(null); // Track which entry is being edited


  const handleAddWeight = async () => {
    const weight = parseFloat(weightInput);
    if (isNaN(weight) || weight <= 0) {
      Alert.alert('Invalid Input', 'Weight must be a positive number.');
      return;
    }
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      if (editingWeight) {
        // UPDATE EXISTING
        const { error: updateError } = await supabase
          .from('bodyweights')
          .update({ weight: weight })
          .eq('weight_id', editingWeight.weight_id);

        if (updateError) throw updateError;
        Alert.alert("Success", "Weight updated.");
      } else {
        // INSERT NEW
        const { error: insertError } = await supabase
          .from('bodyweights')
          .insert({ user_id: user.id, weight: weight, timestamp: new Date().toISOString() });

        if (insertError) throw insertError;

        // Update profile current weight if it's the latest
        const { error: profileError } = await supabase.from('user_profiles').update({ weight: weight }).eq('user_id', user.id);
        if (profileError) console.error("Profile update error", profileError);
      }

      setShowWeightModal(false);
      setWeightInput('');
      setEditingWeight(null);

      // Refresh
      onRefresh();
    } catch (e) {
      console.error("Save weight error:", e);
      Alert.alert("Error", "Could not save weight: " + (e.message || "Unknown error"));
    }
  };

  const deleteWeight = async (id) => {
    Alert.alert(
      "Delete Entry",
      "Are you sure you want to delete this weight log?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const { error } = await supabase.from('bodyweights').delete().eq('weight_id', id);
              if (error) throw error;
              onRefresh();
            } catch (e) {
              Alert.alert("Error", "Failed to delete entry.");
            }
          }
        }
      ]
    );
  };

  const openEditModal = (entry) => {
    setEditingWeight(entry);
    setWeightInput(entry.weight.toString());
    setShowHistoryModal(false);
    setTimeout(() => setShowWeightModal(true), 500); // Small delay to allow modal transition
  };

  // --- RENDERERS ---

  const renderTabs = () => (
    <View style={[
      styles.tabPillContainer,
      {
        backgroundColor: isDarkMode ? colors.card : '#E5E5EA',
        borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
      }
    ]}>
      <TouchableOpacity
        style={[styles.tabPill, activeTab === 'nutrition' && styles.tabPillActive]}
        onPress={() => setActiveTab('nutrition')}
      >
        <Text style={[styles.tabText, activeTab === 'nutrition' && styles.tabTextActive]}>NUTRITION</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.tabPill, activeTab === 'gym' && styles.tabPillActive]}
        onPress={() => setActiveTab('gym')}
      >
        <Text style={[styles.tabText, activeTab === 'gym' && styles.tabTextActive]}>GYM</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.tabPill, activeTab === 'milestones' && styles.tabPillActive]}
        onPress={() => setActiveTab('milestones')}
      >
        <Text style={[styles.tabText, activeTab === 'milestones' && styles.tabTextActive]}>MILESTONES</Text>
      </TouchableOpacity>
    </View>
  );

  const renderNutritionView = () => {
    // FILTER: Last 3 Months
    const threeMonthsAgo = new Date();
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);

    const filteredWeights = stats.bodyWeights.filter(w => new Date(w.timestamp) >= threeMonthsAgo);

    // Prepare data for Gifted Charts
    // Prepare data for Gifted Charts
    let lastMonth = '';
    const chartData = filteredWeights.map(w => {
      const date = new Date(w.timestamp);
      const month = date.toLocaleDateString('en-US', { month: 'short' });
      const label = month !== lastMonth ? month : '';
      if (month !== lastMonth) lastMonth = month;

      return {
        value: w.weight,
        label: label,
        dataPointText: w.weight.toString(),
      };
    });

    // Fallback if no data
    if (chartData.length === 0) {
      chartData.push({ value: 0, label: 'Now' });
    }

    // Y-AXIS SCALING: Min - 5, Max + 5 based on visible data
    let minWeight = Infinity;
    let maxWeight = -Infinity;

    if (filteredWeights.length > 0) {
      filteredWeights.forEach(w => {
        const val = parseFloat(w.weight);
        if (!isNaN(val)) {
          if (val < minWeight) minWeight = val;
          if (val > maxWeight) maxWeight = val;
        }
      });
    } else {
      minWeight = 0;
      maxWeight = 100;
    }

    const yAxisOffset = Math.max(0, Math.floor(minWeight - 1));
    const targetMax = Math.ceil(maxWeight + 1);
    const range = targetMax - yAxisOffset;
    const stepValue = range / 4;

    // Calculate statistics from ONLY the data shown in the graph
    const calculateStats = () => {
      const validWeights = stats.bodyWeights.filter(w => w && w.weight && w.weight > 0).map(w => w.weight);

      if (validWeights.length === 0) {
        return { lowest: 0, highest: 0, median: 0 };
      }

      const sorted = [...validWeights].sort((a, b) => a - b);
      const lowest = sorted[0];
      const highest = sorted[sorted.length - 1];
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid];
      return { lowest, highest, median };
    };

    const weightStats = calculateStats();

    return (
      <View>
        {/* HERO CHART - "THE PULSE" */}
        <LinearGradient
          colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.heroChartContainer,
            {
              borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
            }
          ]}
        >
          <View style={styles.heroChartHeader}>
            <View>
              <Text style={[styles.heroChartLabel, { color: colors.textSecondary }]}>CURRENT WEIGHT</Text>
              <Text style={[styles.heroChartValue, { color: colors.text }]}>
                {stats.bodyWeights[stats.bodyWeights.length - 1]?.weight || 0}<Text style={[styles.unitBig, { color: colors.textSecondary }]}>kg</Text>
              </Text>
              <Text style={[styles.heroChartSubLabel, { color: colors.textSecondary }]}>Last 3 Months</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {/* HISTORY BUTTON */}
              <TouchableOpacity
                style={styles.addWeightButtonWrapper}
                onPress={() => setShowHistoryModal(true)}
              >
                <View style={[styles.addWeightButtonGradient, { backgroundColor: isDarkMode ? '#333' : '#E5E5EA' }]}>
                  <Ionicons name="list" size={20} color={isDarkMode ? '#FFF' : '#000'} />
                </View>
              </TouchableOpacity>

              {/* ADD BUTTON */}
              <TouchableOpacity
                style={styles.addWeightButtonWrapper}
                onPress={() => setShowWeightModal(true)}
              >
                <LinearGradient
                  colors={['#D4AF37', '#BF953F']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.addWeightButtonGradient}
                >
                  <Ionicons name="add" size={24} color="#1A1A1A" />
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ marginTop: 10, marginLeft: 0 }}>
            <LineChart
              areaChart
              curved
              data={chartData}
              height={180}
              width={screenWidth - 20}
              hideDataPoints
              spacing={16}
              initialSpacing={10}
              yAxisOffset={yAxisOffset}
              stepValue={stepValue}
              yAxisTextStyle={{ color: colors.textSecondary, fontSize: 9, marginLeft: -2 }}
              xAxisLabelTextStyle={{ color: colors.textSecondary, fontSize: 10, width: 80, marginLeft: -30 }}
              color="#D4AF37"
              thickness={2}
              startFillColor="#D4AF37"
              endFillColor="#D4AF37"
              startOpacity={0.3}
              endOpacity={0.05}
              noOfSections={4}
              yAxisColor="transparent"
              xAxisColor="transparent"
              rulesColor={isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'}
              rulesType="solid"
              hideRules={false}
              yAxisLabelSuffix="kg"
              pointerConfig={{
                pointerStripHeight: 160,
                pointerStripColor: '#D4AF37',
                pointerStripWidth: 2,
                pointerColor: '#D4AF37',
                radius: 6,
                pointerLabelWidth: 100,
                pointerLabelHeight: 90,
                activatePointersOnLongPress: false,
                autoAdjustPointerLabelPosition: false,
                pointerLabelComponent: items => {
                  const item = items[0];
                  return (
                    <View
                      style={{
                        height: 90,
                        width: 100,
                        justifyContent: 'center',
                        marginTop: -30,
                        marginLeft: -40,
                      }}>
                      <View style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: '#D4AF37' }}>
                        <Text style={{ fontWeight: 'bold', textAlign: 'center', color: '#FFF', fontSize: 16 }}>
                          {item.value}kg
                        </Text>
                        <Text style={{ textAlign: 'center', color: '#FFF', fontSize: 10, marginTop: 2 }}>
                          {item.label}
                        </Text>
                      </View>
                    </View>
                  );
                },
              }}
            />
          </View>

          {/* Weight Statistics */}
          {
            weightStats.lowest > 0 && (
              <View style={styles.weightStatsContainer}>
                <View style={styles.weightStatItem}>
                  <Text style={[styles.weightStatLabel, { color: colors.textSecondary }]}>Lowest</Text>
                  <Text style={[styles.weightStatValue, { color: colors.text }]}>
                    {weightStats.lowest.toFixed(1)}<Text style={[styles.weightStatUnit, { color: colors.textSecondary }]}>kg</Text>
                  </Text>
                </View>
                <View style={styles.weightStatItem}>
                  <Text style={[styles.weightStatLabel, { color: colors.textSecondary }]}>Median</Text>
                  <Text style={[styles.weightStatValue, { color: colors.text }]}>
                    {weightStats.median.toFixed(1)}<Text style={[styles.weightStatUnit, { color: colors.textSecondary }]}>kg</Text>
                  </Text>
                </View>
                <View style={styles.weightStatItem}>
                  <Text style={[styles.weightStatLabel, { color: colors.textSecondary }]}>Highest</Text>
                  <Text style={[styles.weightStatValue, { color: colors.text }]}>
                    {weightStats.highest.toFixed(1)}<Text style={[styles.weightStatUnit, { color: colors.textSecondary }]}>kg</Text>
                  </Text>
                </View>
              </View>
            )
          }
        </LinearGradient >

        {/* NEW STATS */}
        < View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 }
        }>
          <AppCard title="Consistency" icon="calendar" style={{ flex: 1, marginRight: 8 }}>
            <View style={{ alignItems: 'center' }}>
              <Text style={{ fontSize: 24, fontWeight: 'bold', color: colors.text }}>{stats.consistencyScore}%</Text>
              <Text style={{ fontSize: 12, color: colors.textSecondary }}>Last 30 Days</Text>
            </View>
          </AppCard>
          <AppCard title="Weekly Avg" icon="restaurant" style={{ flex: 1, marginLeft: 8 }}>
            <View style={{ alignItems: 'center' }}>
              <Text style={{ fontSize: 24, fontWeight: 'bold', color: colors.text }}>{stats.weeklyAverages?.calories || 0}</Text>
              <Text style={{ fontSize: 12, color: colors.textSecondary }}>kcal/day</Text>
              <View style={{ flexDirection: 'row', marginTop: 8, gap: 8 }}>
                <Text style={{ fontSize: 10, color: '#4ECDC4' }}>P: {stats.weeklyAverages?.protein || 0}</Text>
                <Text style={{ fontSize: 10, color: '#FF6B6B' }}>C: {stats.weeklyAverages?.carbs || 0}</Text>
                <Text style={{ fontSize: 10, color: '#FFD93D' }}>F: {stats.weeklyAverages?.fat || 0}</Text>
              </View>
            </View>
          </AppCard>
        </View >

        <AppCard title="Top Meals" icon="restaurant" style={{ marginTop: 0 }}>
          {stats.topMeals.map((meal, index) => (
            <View key={index} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: index < stats.topMeals.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
              <Text style={{ color: colors.text, flex: 1 }}>{meal.name}</Text>
              <Text style={{ color: colors.textSecondary }}>{meal.count}x</Text>
            </View>
          ))}
        </AppCard>
      </View >
    );
  };

  const renderGymView = () => (
    <View>
      {/* HERO METRIC: BODY PART SPLIT */}
      <LinearGradient
        colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.goldHeroCard,
          {
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
            ...(isDarkMode ? {} : {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.08,
              shadowRadius: 12,
              elevation: 3,
            }),
          }
        ]}
      >
        <View style={styles.goldHeroContent}>
          <Text style={[styles.goldHeroLabel, { color: colors.textSecondary }]}>BODY PART SPLIT (Last 30 Days)</Text>
          {stats?.bodyPartSplit?.length > 0 ? (
            <PieChart
              data={stats.bodyPartSplit}
              width={screenWidth - 48}
              height={200}
              chartConfig={{
                color: (opacity = 1) => `rgba(255, 255, 255, ${opacity})`,
              }}
              accessor={"population"}
              backgroundColor={"transparent"}
              paddingLeft={"15"}
              center={[10, 0]}
              absolute
            />
          ) : (
            <Text style={{ color: colors.textSecondary, marginTop: 20, textAlign: 'center' }}>No recent workout data</Text>
          )}
        </View>
      </LinearGradient>

      {/* WEEKLY FREQUENCY */}
      <AppCard title="Weekly Frequency" icon="fitness" style={{ marginTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: 32, fontWeight: 'bold', color: colors.text }}>
              {stats.restDayBalance.weeklyWorkoutCount || 0}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary }}>Workouts / Week</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 14, color: colors.text, fontWeight: '600' }}>
              {stats.restDayBalance.totalWorkouts || 0} Total
            </Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary }}>Last 30 Days</Text>
          </View>
        </View>
      </AppCard>

      {/* PR LEADERBOARD */}
      <Text style={[styles.sectionHeader, { color: '#D4AF37' }]}>RECORDS</Text>
      <LinearGradient
        colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.leaderboard,
          {
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
            ...(isDarkMode ? {} : {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.05,
              shadowRadius: 8,
              elevation: 3,
            }),
          }
        ]}
      >
        {['squat', 'bench', 'deadlift'].map((lift, i) => {
          const record = stats.personalRecords && stats.personalRecords[lift];
          const oneRepMax = record ? Math.round(record.oneRepMax) : 0;
          const bestSet = record ? record.bestSet : null;

          return (
            <View key={lift} style={styles.leaderboardRow}>
              <View style={[styles.rankBadge, { backgroundColor: isDarkMode ? '#222' : colors.border }]}>
                <Text style={[styles.rankText, { color: isDarkMode ? '#666' : colors.textSecondary }]}>{i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.leaderboardName, { color: colors.text }]}>{lift.toUpperCase()}</Text>
                {bestSet && (
                  <Text style={{ fontSize: 10, color: colors.textSecondary }}>
                    Best: {bestSet.weight}kg × {bestSet.reps}
                  </Text>
                )}
              </View>

              <View style={{ width: 1, height: '80%', backgroundColor: isDarkMode ? '#444' : '#E0E0E0', marginHorizontal: 12 }} />

              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.leaderboardValue, { color: colors.text }]}>
                  {oneRepMax > 0 ? oneRepMax : '-'} <Text style={styles.unit}>kg</Text>
                </Text>
                <Text style={{ fontSize: 10, color: '#D4AF37' }}>Est. 1RM</Text>
              </View>
            </View>
          );
        })}
      </LinearGradient>
    </View>
  );

  // Achievement loading effect
  // Refresh achievements when switching to Milestones tab
  useEffect(() => {
    if (activeTab === 'milestones') {
      refreshData();
    }
  }, [activeTab]);

  const renderMilestonesView = () => {
    if (!badgesProgress) return <ActivityIndicator color="#D4AF37" />;

    // Find next milestone
    let nextBadge = null;
    let nextProgress = null;
    let maxPercent = -1;

    // Create sorted list for display: Earned First
    const allBadges = Object.values(ACHIEVEMENTS);
    const sortedBadges = [...allBadges].sort((a, b) => {
      const aEarned = userAchievements.some(ua => ua.achievement_key === a.key);
      const bEarned = userAchievements.some(ua => ua.achievement_key === b.key);
      // Sort Earned to Top
      if (aEarned && !bEarned) return -1;
      if (!aEarned && bEarned) return 1;
      return 0; // Maintain order within groups
    });

    Object.values(ACHIEVEMENTS).forEach(ach => {
      const isEarned = userAchievements.some(ua => ua.achievement_key === ach.key);
      if (!isEarned) {
        const prog = badgesProgress[ach.key] || { percent: 0, current: 0, target: ach.target };
        if (prog.percent > maxPercent) {
          maxPercent = prog.percent;
          nextBadge = ach;
          nextProgress = prog;
        }
      }
    });

    return (
      <View style={{ paddingBottom: 100 }}>
        {/* Next Milestone Card */}
        {nextBadge ? (
          <View style={{ marginBottom: 24 }}>
            <Text style={[styles.sectionHeader, { color: '#D4AF37', marginBottom: 12 }]}>NEXT MILESTONE</Text>
            <LinearGradient
              colors={isDarkMode ? ['#1A1A1A', '#222'] : ['#FFFFFF', '#F5F5F5']}
              style={{
                borderRadius: 16,
                padding: 16,
                flexDirection: 'row',
                alignItems: 'center',
                borderWidth: 1,
                borderColor: isDarkMode ? '#333' : '#E0E0E0',
                // Add shadow for light mode
                ...(isDarkMode ? {} : {
                  shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3
                })
              }}
            >
              <View style={{
                width: 60, height: 60, borderRadius: 30, marginRight: 16,
                justifyContent: 'center', alignItems: 'center',
                shadowColor: '#D4AF37', shadowOpacity: 0.2, shadowRadius: 8
              }}>
                <CachedImage
                  source={nextBadge.image}
                  style={{ width: '100%', height: '100%', opacity: 0.8 }}
                  contentFit="contain"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text, marginBottom: 4 }}>{nextBadge.title}</Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 12 }}>{nextBadge.description}</Text>

                {/* Progress Bar */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#D4AF37' }}>{nextProgress.percent}%</Text>
                  <Text style={{ fontSize: 12, color: colors.textSecondary }}>{Math.round(nextProgress.current)} / {nextProgress.target}</Text>
                </View>
                <View style={{ height: 6, backgroundColor: isDarkMode ? '#111' : '#E5E5EA', borderRadius: 3, overflow: 'hidden' }}>
                  <View style={{ width: `${nextProgress.percent}%`, height: '100%', backgroundColor: '#D4AF37' }} />
                </View>
              </View>
            </LinearGradient>
          </View>
        ) : (
          userAchievements.length > 0 && (
            <View style={{ marginBottom: 24, alignItems: 'center', padding: 20 }}>
              <Ionicons name="trophy" size={48} color="#D4AF37" />
              <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text, marginTop: 12 }}>All Milestones Complete!</Text>
              <Text style={{ color: colors.textSecondary, textAlign: 'center', marginTop: 4 }}>You are unstoppable.</Text>
            </View>
          )
        )}

        <Text style={[styles.sectionHeader, { color: '#D4AF37' }]}>BADGES I'VE EARNED</Text>

        <View style={[styles.achievementsGrid, { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }]}>
          {sortedBadges.map((achievement) => {
            const earnedRecord = userAchievements.find(ua => ua.achievement_key === achievement.key);
            const isEarned = !!earnedRecord;
            const itemSize = (Dimensions.get('window').width - 60) / 3; // 3 per row considering padding

            return (
              <TouchableOpacity
                key={achievement.key}
                style={{ alignItems: 'center', width: itemSize }}
                onPress={() => setSelectedBadge({ ...achievement, isEarned })}
              >
                <View style={[styles.achievementIcon, {
                  backgroundColor: 'transparent',
                  height: itemSize,
                  width: itemSize,
                  // Add subtle glow if earned?
                  shadowColor: isEarned ? achievement.color : 'transparent',
                  shadowOpacity: isEarned ? 0.3 : 0,
                  shadowRadius: 8,
                }]}>
                  <CachedImage
                    source={achievement.image}
                    style={{ width: '100%', height: '100%', opacity: isEarned ? 1 : 0.4 }}
                    contentFit="contain"
                  />
                </View>
                {/* No Text, No Tick - Brightness Only */}
              </TouchableOpacity>
            );
          })}
        </View>

        <AppCard title="About Milestones" icon="information-circle" style={{ marginTop: 40 }}>
          <Text style={{ color: colors.textSecondary, lineHeight: 20 }}>
            Tap on any badge to see details. Unlock badges by staying consistent.
          </Text>
        </AppCard>

        {/* Badge Detail Modal */}
        <Modal
          visible={!!selectedBadge}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setSelectedBadge(null)}
        >
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setSelectedBadge(null)}
          >
            <View style={[styles.modalContent, { backgroundColor: colors.card, alignItems: 'center', padding: 30 }]}>
              {selectedBadge && (
                <>
                  <View style={{ width: 120, height: 120, marginBottom: 20 }}>
                    <CachedImage
                      source={selectedBadge.image}
                      style={{ width: '100%', height: '100%', opacity: selectedBadge.isEarned ? 1 : 0.5 }}
                      contentFit="contain"
                    />
                  </View>
                  <Text style={{ fontSize: 24, fontWeight: 'bold', color: colors.text, marginBottom: 8, textAlign: 'center' }}>
                    {selectedBadge.title}
                  </Text>
                  <Text style={{ fontSize: 16, color: colors.textSecondary, textAlign: 'center', marginBottom: 20 }}>
                    {selectedBadge.description}
                  </Text>

                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: selectedBadge.isEarned ? 'rgba(21, 128, 61, 0.1)' : 'rgba(100, 100, 100, 0.1)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 }}>
                    <Ionicons name={selectedBadge.isEarned ? "checkmark-circle" : "lock-closed"} size={20} color={selectedBadge.isEarned ? "#15803d" : colors.textSecondary} style={{ marginRight: 8 }} />
                    <Text style={{ color: selectedBadge.isEarned ? "#15803d" : colors.textSecondary, fontWeight: '600' }}>
                      {selectedBadge.isEarned ? "EARNED" : "LOCKED"}
                    </Text>
                  </View>
                </>
              )}
            </View>
          </TouchableOpacity>
        </Modal>
      </View>
    );
  };



  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        {renderTabs()}
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { await onRefresh(); await checkWeeklyStrategy(); }} tintColor="#D4AF37" />}
      >
        {/* SUNDAY STRATEGIST */}
        {/* SUNDAY STRATEGIST - Hide on Milestones */}
        {activeTab !== 'milestones' && (
          weeklyReview ? (
            <StrategyReview
              overview={weeklyReview.analysis_payload?.overview}
              focusAreas={weeklyReview.analysis_payload?.focus_areas || []}
            />
          ) : (
            <StrategyReview
              title="Weekly Review"
              overview="Complete 7 consistent days of hard work and good nutrition so we can analyze your performance and see what needs to improve."
              focusAreas={[
                "Log meals consistently",
                "Track your workouts",
                "Hit your calorie targets"
              ]}
              onRefresh={() => checkWeeklyStrategy(true)}
            />
          )
        )}

        {activeTab === 'nutrition' && renderNutritionView()}
        {activeTab === 'gym' && renderGymView()}
        {activeTab === 'milestones' && renderMilestonesView()}
      </ScrollView>

      {/* Weight Input Modal */}
      <Modal
        visible={showWeightModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowWeightModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalOverlay, { backgroundColor: isDarkMode ? 'rgba(0, 0, 0, 0.9)' : 'rgba(0, 0, 0, 0.5)' }]}
        >
          <View style={[styles.modalContent, { backgroundColor: colors.background, borderTopColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{editingWeight ? 'Edit Weight' : 'Log Weight'}</Text>
              <TouchableOpacity onPress={() => { setShowWeightModal(false); setEditingWeight(null); setWeightInput(''); }}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <TextInput
                style={[styles.weightInput, { color: colors.text }]}
                value={weightInput}
                onChangeText={setWeightInput}
                placeholder="0.0"
                placeholderTextColor={colors.inputPlaceholder}
                keyboardType="decimal-pad"
                autoFocus={true}
              />
              <Text style={[styles.modalUnit, { color: colors.textSecondary }]}>KG</Text>
            </View>

            <TouchableOpacity style={styles.saveButton} onPress={handleAddWeight}>
              <Text style={styles.saveButtonText}>SAVE ENTRY</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* History Modal */}
      <Modal
        visible={showHistoryModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowHistoryModal(false)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: isDarkMode ? 'rgba(0, 0, 0, 0.9)' : 'rgba(0, 0, 0, 0.5)' }]}>
          <View style={[styles.modalContent, { backgroundColor: colors.background, height: '70%', borderTopColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Weight History</Text>
              <TouchableOpacity onPress={() => setShowHistoryModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.historyList}>
              {stats.bodyWeights && [...stats.bodyWeights].reverse().map((entry, index) => (
                <View key={index} style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'
                }}>
                  <View>
                    <Text style={{ color: colors.text, fontSize: 16, fontWeight: 'bold' }}>
                      {entry.weight} kg
                    </Text>
                    <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                      {new Date(entry.timestamp).toLocaleDateString()}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 16 }}>
                    <TouchableOpacity onPress={() => openEditModal(entry)}>
                      <Ionicons name="pencil" size={20} color={colors.textSecondary} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => deleteWeight(entry.weight_id)}>
                      <Ionicons name="trash-outline" size={20} color="#FF6B6B" />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // BASE
  container: { flex: 1 },
  centered: { justifyContent: 'center', alignItems: 'center' },
  content: { paddingHorizontal: 10, paddingTop: 10 },

  // HEADER
  header: {
    alignItems: 'center',
    paddingBottom: 20,
    zIndex: 10
  },
  screenTitle: {
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 16,
    letterSpacing: 2,
    textAlign: 'center',
  },

  // SLEEK TABS
  tabPillContainer: {
    flexDirection: 'row',
    borderRadius: 30,
    padding: 4,
    borderWidth: 1,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 20,
  },
  tabPillActive: {
    backgroundColor: '#D4AF37',
  },
  tabText: {
    fontWeight: 'bold',
    color: '#AAAAAA',
    fontSize: 12,
    letterSpacing: 1,
  },
  tabTextActive: {
    color: '#1A1A1A',
  },

  // SECTIONS
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: '#D4AF37',
    marginTop: 16,
    marginBottom: 8,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },

  // NUTRITION: HERO CHART
  heroChartContainer: {
    marginBottom: 0,
    paddingTop: 20,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  heroChartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
  },
  heroChartLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 4,
  },
  heroChartValue: {
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: -1,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  heroChartSubLabel: {
    fontSize: 10,
    fontWeight: '500',
    marginTop: 2,
    opacity: 0.7,
  },
  unitBig: { fontSize: 16, fontWeight: 'normal', marginLeft: 4 },
  addWeightButtonWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
  },
  addWeightButtonGradient: {
    width: '100%',
    height: '100%',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addWeightButtonInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 4,
  },
  weightStatsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.05)',
    marginTop: 10,
  },
  weightStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  weightStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  weightStatValue: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  weightStatUnit: {
    fontSize: 12,
    fontWeight: 'normal',
    marginLeft: 2,
  },
  chartStatsOverlay: {
    position: 'absolute',
    right: 20,
    top: 10,
    bottom: 10,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  chartStatMarker: {
    alignItems: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    minWidth: 50,
  },
  chartStatValue: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  chartStatLabel: {
    fontSize: 9,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 2,
  },

  // NUTRITION: CLUSTER
  clusterContainer: {
    flexDirection: 'row',
    gap: 12,
    height: 120,
    marginBottom: 16,
  },
  clusterBigCard: {
    flex: 1,
    borderRadius: 16,
    padding: 12,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  clusterIconCtx: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,215,0,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  clusterValueBig: {
    fontSize: 32,
    fontWeight: '900',
    marginTop: 4,
  },
  clusterLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 1,
  },
  clusterStack: {
    width: 120,
    justifyContent: 'space-between',
  },
  clusterSmallCard: {
    flex: 1,
    borderRadius: 12,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  clusterLabelSmall: {
    fontSize: 12,
    fontWeight: '600',
  },
  clusterValueSmall: {
    fontSize: 14,
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },

  // GYM: GOLD HERO CARD
  goldHeroCard: {
    borderRadius: 16,
    padding: 16,
    paddingBottom: 12,
    marginTop: 0,
    marginBottom: 0,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  goldHeroLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
    letterSpacing: 1,
  },
  goldHeroSubLabel: {
    fontSize: 10,
    fontWeight: '500',
    marginTop: 2,
  },
  goldHeroValue: {
    fontSize: 42,
    fontWeight: '900',
    letterSpacing: -1,
  },
  goldHeroUnit: {
    fontSize: 16,
    fontWeight: '700',
  },
  goldHeroContent: {
    position: 'relative',
    zIndex: 1,
  },

  // Activity Dots
  activityContainer: {
    alignItems: 'flex-end',
  },
  activityLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#AAAAAA',
    marginBottom: 2,
  },
  activitySubLabel: {
    fontSize: 10,
    fontWeight: '500',
    marginBottom: 6,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 4,
  },
  activityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#222',
  },
  activityDotActive: {
    backgroundColor: '#D4AF37',
    shadowColor: '#D4AF37',
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },

  // MODAL STYLES
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '85%',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  modalBody: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginBottom: 32,
  },
  historyList: {
    marginBottom: 32,
    marginTop: 10,
  },
  weightInput: {
    fontSize: 48,
    fontWeight: '900',
    borderBottomWidth: 2,
    borderBottomColor: '#D4AF37',
    paddingBottom: 8,
    textAlign: 'center',
    minWidth: 120,
  },
  modalUnit: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 14,
    marginLeft: 8,
  },
  saveButton: {
    backgroundColor: '#D4AF37',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    shadowColor: "#D4AF37",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  saveButtonText: {
    color: '#1A1A1A',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1,
  },

  // LEADERBOARD STYLES
  leaderboard: {
    borderRadius: 16,
    padding: 16,
    paddingVertical: 8,
    borderWidth: 1,
    marginTop: 8,
  },
  leaderboardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  rankBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  rankText: {
    fontSize: 12,
    fontWeight: '800',
  },
  leaderboardName: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1,
  },
  leaderboardLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginHorizontal: 16,
    borderStyle: 'dashed',
    borderRadius: 1,
  },
  leaderboardValue: {
    fontSize: 18,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  unit: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
  },
});