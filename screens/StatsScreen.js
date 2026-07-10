// screens/StatsScreen.js
//
// The coach's dashboard — the read-only progress surface for the agentic-coach
// era. It answers ONE question first ("am I on track?") and everything else
// is secondary detail below:
//
//   1. Hero               — THE one gold display number (sessions done this
//                            week), "/ planned" quiet beside it, streak quiet,
//                            week dots, quiet program band (agent_program_state),
//                            goal chip from the nearest active goal
//   2. Progression        — per-exercise "up from last time" (agent_exercise_state),
//                            grouped Push/Pull/Legs/Hinge when a split exists
//   3. Readiness trend    — last 14 check-ins (readiness_check), plain Views
//   4. Weekly reviews     — agent_episodes week summaries (+ month rollup),
//                            with the manual "Run weekly review" button kept
//                            (Sunday Strategist force path — intentionally manual)
//   5. Goals              — active agent_goals with the hero countdown treatment
//   6. Nutrition          — ONE quiet line (meal_history days logged in last 14)
//
// Coach insights: sections derive at most ONE conditional one-liner from the
// already-loaded data (stalled lift / low adherence / low energy). Tapping an
// insight opens the Coach screen with the composer pre-seeded — the athlete
// reviews the message and sends it themselves; nothing is auto-sent.
//
// Design foundation (mirrors TrainingScreen.js):
//   - Palette is fixed dark: bg #1A1A1A, card #2A2A2A, cardHi #333333.
//   - Spacing / type / radius / motion come from theme/tokens.js.
//   - Gold is TEXT only (hero number, ▲ deltas, urgent countdowns, month label)
//     plus the spec-mandated thin gold insight rule. No other gold fills.
//   - Motion: FadeSlideIn per section (staggered), SkeletonPulse while loading
//     (no spinner on the loading path), PressableScale + light haptic on every
//     tappable, pull-to-refresh preserved.
//   - Every read is RLS-scoped via the supabase client; no user_id filters needed.
//   - Null-safe everywhere: a missing table / RLS deny / network failure renders
//     a quiet empty state for that section — the screen never crashes.

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withDelay,
  withRepeat,
  cancelAnimation,
} from 'react-native-reanimated';
import { useUser } from '../context/UserContext';
import { space, radius, type, motion, screenPadding } from '../theme/tokens';
import { supabase } from '../supabaseClient';
import { SundayStrategistService } from '../services/SundayStrategistService';

// ── Palette (fixed dark — design foundation) ─────────────────────────────────

const palette = {
  bg: '#1A1A1A',
  card: '#2A2A2A',
  cardHi: '#333333',
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
  hairline: 'rgba(255,255,255,0.08)',
  barFill: 'rgba(255,255,255,0.28)', // readiness value bars (derived tone)
};

const GOLD = palette.gold;

const TABULAR = { fontVariant: ['tabular-nums'] };

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']; // weeks run Mon → Sun

// ── Haptics (installed; wrapped so a simulator/device quirk never throws) ────

const triggerHaptic = (strength) => {
  try {
    const style =
      strength === 'medium'
        ? Haptics.ImpactFeedbackStyle.Medium
        : Haptics.ImpactFeedbackStyle.Light;
    Haptics.impactAsync(style).catch(() => {});
  } catch (err) {
    // Haptics unavailable — never let feedback break a tap.
  }
};

// ── Motion primitives (mirrors TrainingScreen.js) ────────────────────────────

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Reusable press affordance: scale to 0.97 on press-in with the tokens.motion
// press spring, back to 1 on release. Fires a haptic on press.
const PressableScale = ({ style, onPress, hapticStyle = 'light', children, ...rest }) => {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  return (
    <AnimatedPressable
      style={[style, animatedStyle]}
      onPressIn={() => {
        scale.value = withSpring(0.97, motion.press);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, motion.press);
      }}
      onPress={(e) => {
        triggerHaptic(hapticStyle);
        if (onPress) onPress(e);
      }}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
};

// Content entrance once data arrives: fade in + translateY 8→0 over
// motion.fadeInMs, optionally delayed so sections stagger in.
const FadeSlideIn = ({ children, style, delay = 0 }) => {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withDelay(delay, withTiming(1, { duration: motion.fadeInMs }));
    return () => cancelAnimation(progress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 8 }],
  }));
  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
};

// Subtle pulsing wrapper for skeleton placeholders (no spinners on empty layout).
const SkeletonPulse = ({ children, style }) => {
  const pulse = useSharedValue(0.45);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 800 }), -1, true);
    return () => cancelAnimation(pulse);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
};

// Per-section stagger step (~40ms) for the entrance cascade.
const STAGGER_MS = 40;

// ── Date helpers (local, never UTC — matches CoachScreen's localToday) ───────

function localDateStr(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

// Training weeks run Monday → Sunday.
function startOfWeek(d) {
  const x = startOfDay(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

// "2026-06-15" → "15 Jun". Tolerates garbage → null.
function fmtShortDate(s) {
  if (typeof s !== 'string' || !s) return null;
  const d = new Date(`${s.slice(0, 10)}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  return `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}`;
}

// Days elapsed since a YYYY-MM-DD date string. Null on garbage.
function daysSince(s) {
  if (typeof s !== 'string' || !s) return null;
  const d = new Date(`${s.slice(0, 10)}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  return Math.floor((startOfDay(new Date()).getTime() - d.getTime()) / 86400000);
}

// ── Logged-set helpers (client mirror of _shared/exercise_state.ts) ─────────
// last_logged / prev_logged / best_logged are shape-tolerant jsonb; scan the
// same weight keys in the same priority order as the backend fold helper.

const WEIGHT_KEYS = ['top_weight', 'weight', 'load_kg', 'weight_kg', 'kg'];

function weightOf(entry) {
  if (entry == null) return null;
  if (typeof entry === 'number') return Number.isFinite(entry) ? entry : null;
  if (typeof entry === 'string') {
    const n = parseFloat(entry.replace(/[^\d.\-]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  if (typeof entry !== 'object') return null;
  for (const k of WEIGHT_KEYS) {
    if (!(k in entry)) continue;
    const v = weightOf(entry[k]);
    if (v != null) return v;
  }
  return null;
}

function trimNum(n) {
  return String(Math.round(n * 10) / 10);
}

// Compact render: {"top_weight":18,"reps":8} → "18kg × 8". Null when nothing usable.
function formatLogged(entry) {
  if (entry == null) return null;
  if (typeof entry === 'string') return entry.length > 0 ? entry : null;
  if (typeof entry === 'number') return `${trimNum(entry)}kg`;
  if (typeof entry !== 'object') return null;
  const w = weightOf(entry);
  const reps = entry.reps != null ? entry.reps : entry.rep;
  const repsStr = typeof reps === 'number' || (typeof reps === 'string' && reps) ? String(reps) : null;
  if (w != null && repsStr) return `${trimNum(w)}kg × ${repsStr}`;
  if (w != null) return `${trimNum(w)}kg`;
  if (repsStr) return `× ${repsStr}`;
  return null;
}

// Deadline countdown: "6w to go" (≥14d out), "12d left" (<14d), "due" (≤0).
// Gold inside the final two weeks. Null-safe on garbage deadlines.
function goalCountdown(deadline) {
  if (typeof deadline !== 'string' || !deadline) return null;
  const d = new Date(`${deadline.slice(0, 10)}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  const days = Math.round((d.getTime() - startOfDay(new Date()).getTime()) / 86400000);
  if (days <= 0) return { label: 'due', gold: true };
  if (days < 14) return { label: `${days}d left`, gold: true };
  return { label: `${Math.floor(days / 7)}w to go`, gold: false };
}

// Simple name-based movement bucket — only used for visual grouping when the
// program has a split. Deliberately dumb: press/push before pull so "leg press"
// lands in Push, and that's fine for a reading aid.
function bucketOf(name) {
  const n = String(name || '').toLowerCase();
  if (/press|push/.test(n)) return 'Push';
  if (/row|pull/.test(n)) return 'Pull';
  if (/squat|lunge|leg/.test(n)) return 'Legs';
  if (/hinge|deadlift/.test(n)) return 'Hinge';
  return 'Other';
}

const BUCKET_ORDER = ['Push', 'Pull', 'Legs', 'Hinge', 'Other'];

// ── Quiet fetch: any error → null, never a throw ─────────────────────────────

async function quietSelect(label, run) {
  try {
    const { data, error } = await run();
    if (error) {
      console.warn(`[StatsScreen] ${label} fetch error:`, error.message);
      return null;
    }
    return data;
  } catch (err) {
    console.warn(`[StatsScreen] ${label} fetch threw:`, err?.message || err);
    return null;
  }
}

export default function StatsScreen({ navigation }) {
  const { devPremiumOverride } = useUser();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reviewRunning, setReviewRunning] = useState(false);

  // Section data — null means "read failed / nothing yet"; each renders quietly.
  const [weekStats, setWeekStats] = useState({ done: 0, planned: 0, streak: 0 });
  const [weekDays, setWeekDays] = useState([]); // Mon → Sun dot data
  const [program, setProgram] = useState(null);
  const [exercises, setExercises] = useState([]);
  const [readiness, setReadiness] = useState([]); // oldest → newest
  const [weekEpisodes, setWeekEpisodes] = useState([]);
  const [monthEpisode, setMonthEpisode] = useState(null);
  const [goals, setGoals] = useState([]);
  const [nutritionDays, setNutritionDays] = useState(null);

  const aliveRef = useRef(true);

  const loadAll = useCallback(async () => {
    const today = new Date();
    const weekStart = startOfWeek(today);
    const weekEnd = addDays(weekStart, 6);
    const streakFloor = addDays(startOfDay(today), -60);
    const nutritionFloor = addDays(startOfDay(today), -13); // today + 13 back = 14 days

    const [cards, prog, exState, ready, episodes, goalRows, meals] = await Promise.all([
      // 1. Hero: one 60-day card window covers week counts, dots and streak.
      quietSelect('cards', () =>
        supabase
          .from('agent_workout_cards')
          .select('card_date, status')
          .gte('card_date', localDateStr(streakFloor))
          .lte('card_date', localDateStr(weekEnd)),
      ),
      quietSelect('program state', () =>
        supabase
          .from('agent_program_state')
          .select('split, week_anchor_date, current_week, program_length_weeks, phase_name, plan_exists')
          .eq('status', 'active')
          .maybeSingle(),
      ),
      // 2. Progression — most recently trained first.
      quietSelect('exercise state', () =>
        supabase
          .from('agent_exercise_state')
          .select('canonical_id, display_name, last_logged, prev_logged, best_logged, last_seen_date')
          .order('last_seen_date', { ascending: false })
          .limit(12),
      ),
      // 3. Readiness — last 14 check-ins.
      quietSelect('readiness', () =>
        supabase
          .from('readiness_check')
          .select('check_date, soreness, joint_stiffness, sleep_energy')
          .order('check_date', { ascending: false })
          .limit(14),
      ),
      // 4. Episodes — enough rows to split into 4 weeks + latest month.
      quietSelect('episodes', () =>
        supabase
          .from('agent_episodes')
          .select('id, period_type, period_start, period_end, summary')
          .order('period_start', { ascending: false })
          .limit(10),
      ),
      // 5. Goals — active only, oldest first (primary goal first), max 4.
      quietSelect('goals', () =>
        supabase
          .from('agent_goals')
          .select('goal_text, deadline')
          .eq('status', 'active')
          .order('created_at', { ascending: true })
          .limit(4),
      ),
      // 6. Nutrition, one line: distinct local dates logged in the last 14 days.
      quietSelect('meals', () =>
        supabase
          .from('meal_history')
          .select('created_at')
          .gte('created_at', nutritionFloor.toISOString())
          .limit(500),
      ),
    ]);

    if (!aliveRef.current) return;

    // ── Fold: week counts + per-day dots + streak ──
    const safeCards = Array.isArray(cards) ? cards.filter((c) => c && typeof c.card_date === 'string') : [];
    const weekStartStr = localDateStr(weekStart);
    const weekEndStr = localDateStr(weekEnd);
    const todayStr = localDateStr(today);
    const thisWeek = safeCards.filter(
      (c) => c.card_date >= weekStartStr && c.card_date <= weekEndStr && c.status !== 'skipped',
    );
    const doneDates = new Set(safeCards.filter((c) => c.status === 'done').map((c) => c.card_date));
    let streak = 0;
    let cursor = startOfDay(today);
    if (!doneDates.has(localDateStr(cursor))) cursor = addDays(cursor, -1); // today not done ≠ broken
    while (doneDates.has(localDateStr(cursor))) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    setWeekStats({
      done: thisWeek.filter((c) => c.status === 'done').length,
      planned: thisWeek.length,
      streak,
    });
    setWeekDays(
      DAY_LETTERS.map((letter, i) => {
        const dateStr = localDateStr(addDays(weekStart, i));
        const dayCards = thisWeek.filter((c) => c.card_date === dateStr);
        return {
          date: dateStr,
          letter,
          done: dayCards.some((c) => c.status === 'done'),
          planned: dayCards.length > 0,
          isToday: dateStr === todayStr,
          isFuture: dateStr > todayStr,
        };
      }),
    );

    setProgram(prog || null);
    setExercises(Array.isArray(exState) ? exState.filter((e) => e && e.display_name) : []);
    setReadiness(Array.isArray(ready) ? [...ready].reverse() : []); // oldest → newest for the trend

    const eps = Array.isArray(episodes) ? episodes.filter((e) => e && e.summary) : [];
    setWeekEpisodes(eps.filter((e) => e.period_type === 'week').slice(0, 4));
    setMonthEpisode(eps.find((e) => e.period_type === 'month') || null);

    setGoals(Array.isArray(goalRows) ? goalRows.filter((g) => g && g.goal_text) : []);

    if (Array.isArray(meals)) {
      const days = new Set();
      meals.forEach((m) => {
        if (!m?.created_at) return;
        const d = new Date(m.created_at);
        if (!isNaN(d.getTime())) days.add(localDateStr(d));
      });
      setNutritionDays(days.size);
    } else {
      setNutritionDays(null); // read failed → render the "not tracked" line
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      aliveRef.current = true;
      (async () => {
        await loadAll();
        if (aliveRef.current) setLoading(false);
      })();
      return () => {
        aliveRef.current = false;
      };
    }, [loadAll]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAll();
    if (aliveRef.current) setRefreshing(false);
  };

  // ── Manual weekly review (kept from the old screen — intentionally manual).
  // The Sunday Strategist force path is unchanged; we just restyle its button.
  const runWeeklyReview = async () => {
    if (reviewRunning) return;
    setReviewRunning(true);
    try {
      Alert.alert('Weekly review', 'Analyzing your week — this may take a moment.');
      await SundayStrategistService.checkAndRunSundayAnalysis(true, devPremiumOverride);
      await loadAll();
    } catch (e) {
      console.warn('[StatsScreen] weekly review failed:', e?.message || e);
      Alert.alert('Weekly review', 'Could not generate a review right now.');
    } finally {
      if (aliveRef.current) setReviewRunning(false);
    }
  };

  // ── Coach insights: at most one per section, all derived from loaded state.
  // Each is { text, seed } or null; tapping pre-seeds the Coach composer
  // (nothing auto-sends — the athlete reviews the message first).

  // (a) Progression: a lift whose weight hasn't moved AND hasn't been touched
  //     in over 14 days. First match wins (list is most-recent-first).
  const stallInsight = (() => {
    for (const ex of exercises) {
      const lastW = weightOf(ex?.last_logged);
      const prevW = weightOf(ex?.prev_logged);
      if (lastW == null || prevW == null || lastW !== prevW) continue;
      const age = daysSince(ex?.last_seen_date);
      if (age == null || age <= 14) continue;
      const name = ex.display_name;
      const weeks = Math.max(1, Math.floor(age / 7));
      return {
        text: `${name} hasn't moved in ${weeks} weeks — ask coach to adjust`,
        seed: `${name} hasn't moved in ${weeks} weeks — should we adjust it?`,
      };
    }
    return null;
  })();

  // (b) Adherence: under half the planned week done (only meaningful with ≥ 2 planned).
  const adherenceInsight =
    weekStats.planned >= 2 && weekStats.done / weekStats.planned < 0.5
      ? {
          text: `${weekStats.done} of ${weekStats.planned} sessions this week — replan?`,
          seed: `I've only done ${weekStats.done} of ${weekStats.planned} sessions this week — should we replan?`,
        }
      : null;

  // (c) Readiness: mean sleep_energy over the last 5 check-ins ≤ 2.4
  //     (need ≥ 3 numeric entries so one rough morning doesn't trigger it).
  const readinessInsight = (() => {
    const vals = readiness
      .slice(-5)
      .map((r) => r?.sleep_energy)
      .filter((v) => typeof v === 'number');
    if (vals.length < 3) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (mean > 2.4) return null;
    return {
      text: "Energy's been trending low — deload?",
      seed: "My energy's been trending low — worth a deload?",
    };
  })();

  const openCoach = (seed) => {
    if (typeof navigation?.navigate !== 'function') return;
    navigation.navigate('Coach', { seed });
  };

  // Nearest active goal for the hero chip: soonest deadline wins; if nothing
  // has a deadline, fall back to the first (oldest = primary) open-ended goal.
  const nearestGoal = (() => {
    if (goals.length === 0) return null;
    const dated = goals
      .filter((g) => goalCountdown(g?.deadline) != null)
      .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)));
    return dated[0] || goals[0];
  })();

  // ── Shared bits ──

  const SectionHeader = ({ label }) => (
    <View style={styles.sectionHeaderWrap}>
      <Text style={styles.sectionHeaderText}>{label}</Text>
    </View>
  );

  const EmptyLine = ({ text }) => <Text style={styles.emptyLine}>{text}</Text>;

  // One-line coach insight row: thin gold left rule, muted text, chevron.
  // Rendered as the last row of a section; tap → Coach with a seed.
  const InsightRow = ({ insight }) => {
    if (!insight) return null;
    const canNavigate = typeof navigation?.navigate === 'function';
    return (
      <PressableScale
        onPress={canNavigate ? () => openCoach(insight.seed) : undefined}
        disabled={!canNavigate}
        style={styles.insightRow}
      >
        <View style={styles.insightRule} />
        <Text style={styles.insightText} numberOfLines={2}>
          {insight.text}
        </Text>
        {canNavigate ? (
          <Ionicons name="chevron-forward" size={type.caption.fontSize} color={palette.textDim} />
        ) : null}
      </PressableScale>
    );
  };

  // ── 1. Hero: "am I on track?" ──

  const dotStyleFor = (d) => {
    if (d.done) return styles.dotDone;
    if (d.planned && d.isFuture) return styles.dotPlannedFuture;
    if (d.planned) return styles.dotPlannedOpen; // today or missed — hollow, muted
    return styles.dotRest;
  };

  // Quiet program band: "Week 3/12 · Hypertrophy" — hidden without a program.
  const programBand =
    program?.plan_exists && program?.current_week != null && program?.program_length_weeks != null
      ? `Week ${program.current_week}/${program.program_length_weeks}${
          program?.phase_name ? ` · ${program.phase_name}` : ''
        }`
      : null;

  const renderGoalChip = () => {
    if (!nearestGoal) return null;
    const cd = goalCountdown(nearestGoal.deadline);
    return (
      <PressableScale
        onPress={() =>
          openCoach(`Let's talk about my goal: "${nearestGoal.goal_text}" — how am I tracking?`)
        }
        style={styles.goalChip}
      >
        <Text style={styles.goalChipText} numberOfLines={1}>
          {nearestGoal.goal_text}
        </Text>
        {cd ? (
          <Text style={[styles.goalChipCountdown, cd.gold && { color: GOLD }]}>{cd.label}</Text>
        ) : null}
        <Ionicons name="chevron-forward" size={type.caption.fontSize} color={palette.textDim} />
      </PressableScale>
    );
  };

  const renderHero = () => (
    <View style={styles.heroCard}>
      <Text style={styles.heroKicker}>Sessions this week</Text>
      <View style={styles.heroTopRow}>
        <Text style={styles.heroValue}>{weekStats.done}</Text>
        <Text style={styles.heroPlanned}>{`/ ${weekStats.planned} planned`}</Text>
        <View style={styles.heroSpacer} />
        <Text style={styles.heroStreak}>{`${weekStats.streak}d streak`}</Text>
      </View>

      <View style={styles.heroDotsRow}>
        {weekDays.map((d) => (
          <View key={d.date} style={styles.heroDotCol}>
            <Text style={[styles.heroDotDay, d.isToday && styles.heroDotDayToday]}>{d.letter}</Text>
            <View style={[styles.heroDot, dotStyleFor(d)]} />
          </View>
        ))}
      </View>

      {programBand ? (
        <Text style={styles.programBand} numberOfLines={1}>
          {programBand}
        </Text>
      ) : null}

      {renderGoalChip()}

      <InsightRow insight={adherenceInsight} />
    </View>
  );

  // ── 2. Progression ──

  const renderDelta = (ex) => {
    const lastW = weightOf(ex?.last_logged);
    const prevW = weightOf(ex?.prev_logged);
    if (lastW != null && prevW != null && lastW > prevW) {
      return <Text style={[styles.deltaText, { color: GOLD }]}>{`▲ +${trimNum(lastW - prevW)}`}</Text>;
    }
    if (lastW != null && prevW != null && lastW < prevW) {
      return <Text style={styles.deltaText}>{`▼ ${trimNum(prevW - lastW)}`}</Text>;
    }
    return <Text style={styles.deltaText}>{'▬'}</Text>;
  };

  const renderProgressionRow = (ex, i) => {
    const last = formatLogged(ex?.last_logged);
    const best = formatLogged(ex?.best_logged);
    const bestDate = fmtShortDate(ex?.best_logged?.date);
    return (
      <View
        key={ex?.canonical_id || `${ex?.display_name}-${i}`}
        style={[styles.progRow, i > 0 && styles.rowDivider]}
      >
        <View style={styles.progLeft}>
          <Text style={styles.progName} numberOfLines={1}>
            {ex?.display_name || 'Exercise'}
          </Text>
          {best ? (
            <Text style={styles.progBest} numberOfLines={1}>
              best {best}
              {bestDate ? ` · ${bestDate}` : ''}
            </Text>
          ) : null}
        </View>
        <View style={styles.progRight}>
          <Text style={styles.progLast}>{last || '—'}</Text>
          {renderDelta(ex)}
        </View>
      </View>
    );
  };

  const renderProgressionBody = () => {
    // Group under movement sub-headers only when the program actually has a
    // split — and skip grouping entirely if every name falls in "Other".
    const hasSplit = Array.isArray(program?.split) && program.split.length > 0;
    if (!hasSplit) return exercises.map(renderProgressionRow);

    const groups = new Map();
    exercises.forEach((ex) => {
      const b = bucketOf(ex?.display_name);
      if (!groups.has(b)) groups.set(b, []);
      groups.get(b).push(ex);
    });
    const buckets = BUCKET_ORDER.filter((b) => groups.has(b));
    if (buckets.every((b) => b === 'Other')) return exercises.map(renderProgressionRow);

    return buckets.map((b, gi) => (
      <View key={b}>
        <Text style={[styles.progGroupHeader, gi > 0 && { marginTop: space.md }]}>{b}</Text>
        {groups.get(b).map(renderProgressionRow)}
      </View>
    ));
  };

  const renderProgression = () =>
    exercises.length === 0 ? (
      <EmptyLine text="No logged lifts yet — finish a session card with weights and this fills in." />
    ) : (
      <View>
        {renderProgressionBody()}
        <InsightRow insight={stallInsight} />
      </View>
    );

  // ── 3. Readiness trend ──

  const renderReadinessMetric = (label, key) => {
    const todayStr = localDateStr(new Date());
    return (
      <View style={styles.readyRow} key={key}>
        <Text style={styles.readyLabel}>{label}</Text>
        <View style={styles.readyBars}>
          {readiness.map((r, i) => {
            const v = typeof r?.[key] === 'number' ? Math.min(5, Math.max(1, r[key])) : null;
            const isToday = r?.check_date === todayStr;
            return (
              <View
                key={r?.check_date || i}
                style={[
                  styles.readyBar,
                  {
                    height: v != null ? space.xs + v * 3 : 3,
                    backgroundColor: isToday
                      ? palette.text
                      : v != null
                        ? palette.barFill
                        : palette.hairline,
                  },
                ]}
              />
            );
          })}
        </View>
      </View>
    );
  };

  const renderReadiness = () =>
    readiness.length === 0 ? (
      <EmptyLine text="No readiness check-ins yet — the coach asks each morning." />
    ) : (
      <View>
        {renderReadinessMetric('Soreness', 'soreness')}
        {renderReadinessMetric('Stiffness', 'joint_stiffness')}
        {renderReadinessMetric('Energy', 'sleep_energy')}
        <View style={styles.readyAxis}>
          <Text style={styles.readyAxisText}>{fmtShortDate(readiness[0]?.check_date) || ''}</Text>
          <Text style={styles.readyAxisText}>
            {fmtShortDate(readiness[readiness.length - 1]?.check_date) || ''}
          </Text>
        </View>
        <InsightRow insight={readinessInsight} />
      </View>
    );

  // ── 4. Weekly reviews ──

  const renderEpisode = (ep, distinct, i) => {
    const range = [fmtShortDate(ep?.period_start), fmtShortDate(ep?.period_end)].filter(Boolean).join(' – ');
    return (
      <View key={ep?.id || ep?.period_start} style={[styles.episodeBlock, i > 0 && styles.rowDivider]}>
        <Text style={[styles.episodeRange, distinct && { color: GOLD }]}>
          {distinct ? `MONTH · ${range}` : range}
        </Text>
        <Text style={styles.episodeSummary}>{ep?.summary || ''}</Text>
      </View>
    );
  };

  const renderReviews = () => (
    <View>
      {monthEpisode ? renderEpisode(monthEpisode, true, 0) : null}
      {weekEpisodes.length === 0 && !monthEpisode ? (
        <EmptyLine text="No weekly reviews yet — they appear after your first full week." />
      ) : (
        weekEpisodes.map((ep, i) => renderEpisode(ep, false, monthEpisode ? i + 1 : i))
      )}
      <PressableScale
        onPress={runWeeklyReview}
        disabled={reviewRunning}
        style={[styles.reviewButton, reviewRunning && styles.reviewButtonRunning]}
      >
        {reviewRunning ? (
          <ActivityIndicator size="small" color={palette.textDim} style={styles.reviewButtonIcon} />
        ) : (
          <Ionicons
            name="refresh-outline"
            size={type.label.fontSize}
            color={palette.textDim}
            style={styles.reviewButtonIcon}
          />
        )}
        <Text style={styles.reviewButtonText}>Run weekly review</Text>
      </PressableScale>
    </View>
  );

  // ── 5. Goals (each row reuses the hero countdown treatment) ──

  const renderGoals = () =>
    goals.length === 0 ? (
      <EmptyLine text="No active goals — set one with the coach." />
    ) : (
      goals.map((g, i) => {
        const cd = goalCountdown(g?.deadline);
        const deadline = fmtShortDate(g?.deadline);
        return (
          <View key={`${g?.goal_text}-${i}`} style={[styles.goalRow, i > 0 && styles.rowDivider]}>
            <View style={styles.goalLeft}>
              <Text style={styles.goalText} numberOfLines={2}>
                {g.goal_text}
              </Text>
              {deadline ? <Text style={styles.goalDeadline}>{deadline}</Text> : null}
            </View>
            {cd ? (
              <Text style={[styles.goalCountdown, cd.gold && { color: GOLD }]}>{cd.label}</Text>
            ) : null}
          </View>
        );
      })
    );

  // ── 6. Nutrition, one quiet line ──

  const renderNutritionLine = () => {
    const tracked = typeof nutritionDays === 'number' && nutritionDays > 0;
    const line = tracked
      ? `Nutrition: logged ${nutritionDays} of last 14 days.`
      : "Nutrition: not tracked — coach assumes it's dialed in.";
    const canNavigate = tracked && typeof navigation?.navigate === 'function';
    if (!canNavigate) {
      return (
        <View style={styles.nutritionRow}>
          <Text style={styles.nutritionText}>{line}</Text>
        </View>
      );
    }
    return (
      <PressableScale onPress={() => navigation.navigate('Nutrition')} style={styles.nutritionRow}>
        <Text style={styles.nutritionText}>{line}</Text>
        <Ionicons name="chevron-forward" size={type.caption.fontSize} color={palette.textDim} />
      </PressableScale>
    );
  };

  // ── Loading skeleton: hero + two section stubs, pulsing (never a spinner) ──

  const renderSkeleton = () => (
    <SkeletonPulse style={styles.skeletonWrap}>
      <View style={styles.heroCard}>
        <View style={[styles.skelBar, styles.skelKicker]} />
        <View style={[styles.skelBar, styles.skelHero]} />
        <View style={[styles.skelBar, styles.skelBand]} />
      </View>
      {[0, 1].map((s) => (
        <View key={s} style={styles.skelSection}>
          <View style={[styles.skelBar, styles.skelHeading]} />
          <View style={[styles.skelBar, styles.skelRowWide]} />
          <View style={[styles.skelBar, styles.skelRowNarrow]} />
        </View>
      ))}
    </SkeletonPulse>
  );

  // ── Screen ──

  const sections = [
    { key: 'progression', label: 'Progression', body: renderProgression },
    { key: 'readiness', label: 'Readiness', body: renderReadiness },
    { key: 'reviews', label: 'Weekly reviews', body: renderReviews },
    { key: 'goals', label: 'Goals', body: renderGoals },
  ];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.topBar}>
        <Text style={styles.topBarTitle}>Progress</Text>
      </View>

      {loading ? (
        renderSkeleton()
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={GOLD} />}
        >
          <FadeSlideIn>{renderHero()}</FadeSlideIn>

          {sections.map((s, i) => (
            <FadeSlideIn key={s.key} delay={(i + 1) * STAGGER_MS}>
              <SectionHeader label={s.label} />
              {s.body()}
            </FadeSlideIn>
          ))}

          <FadeSlideIn delay={(sections.length + 1) * STAGGER_MS}>{renderNutritionLine()}</FadeSlideIn>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  topBar: {
    paddingHorizontal: screenPadding,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.hairline,
  },
  topBarTitle: {
    ...type.heading,
    color: palette.text,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: screenPadding,
    paddingTop: space.lg,
    paddingBottom: space.xl * 5, // clears the floating tab bar
  },

  // Flat sections: heading + hairline underline instead of nested boxes.
  sectionHeaderWrap: {
    marginTop: space.xl,
    marginBottom: space.md,
    paddingBottom: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.hairline,
  },
  sectionHeaderText: {
    ...type.heading,
    color: palette.text,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.hairline,
  },
  emptyLine: {
    ...type.caption,
    color: palette.textDim,
  },

  // Coach insight row (shared): thin gold left rule, muted line, chevron.
  insightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: space.md,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.hairline,
    gap: space.sm,
  },
  insightRule: {
    width: 2, // spec-mandated thin gold rule (the one gold fill on screen)
    alignSelf: 'stretch',
    borderRadius: 1,
    backgroundColor: GOLD,
  },
  insightText: {
    flex: 1,
    ...type.caption,
    color: palette.textDim,
  },

  // 1. Hero — the only card surface; its number is the only glow.
  heroCard: {
    backgroundColor: palette.card,
    borderRadius: radius.hero,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.hairline,
    padding: space.lg,
  },
  heroKicker: {
    ...type.caption,
    color: palette.textDim,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: space.xs,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  heroValue: {
    ...type.display,
    ...TABULAR,
    color: GOLD,
  },
  heroPlanned: {
    ...type.body,
    ...TABULAR,
    color: palette.textDim,
    marginLeft: space.sm,
  },
  heroSpacer: {
    flex: 1,
  },
  heroStreak: {
    ...type.caption,
    ...TABULAR,
    color: palette.textDim,
  },
  heroDotsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: space.lg,
    paddingHorizontal: space.xs,
  },
  heroDotCol: {
    alignItems: 'center',
    gap: space.xs,
  },
  heroDotDay: {
    ...type.caption,
    color: palette.textDim,
  },
  heroDotDayToday: {
    color: palette.text,
    fontWeight: type.label.fontWeight,
  },
  heroDot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
  },
  dotDone: {
    backgroundColor: palette.text,
  },
  dotPlannedFuture: {
    borderWidth: 1,
    borderColor: palette.textDim,
    backgroundColor: 'transparent',
  },
  dotPlannedOpen: {
    borderWidth: 1,
    borderColor: palette.barFill,
    backgroundColor: 'transparent',
  },
  dotRest: {
    backgroundColor: palette.hairline,
  },
  programBand: {
    ...type.caption,
    ...TABULAR,
    color: palette.textDim,
    marginTop: space.md,
  },
  goalChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: palette.cardHi,
    borderRadius: radius.pill,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    gap: space.sm,
    marginTop: space.md,
  },
  goalChipText: {
    ...type.caption,
    color: palette.textDim,
    flexShrink: 1,
  },
  goalChipCountdown: {
    ...type.caption,
    ...TABULAR,
    fontWeight: type.label.fontWeight,
    color: palette.text,
  },

  // 2. Progression
  progGroupHeader: {
    ...type.heading,
    color: palette.textDim,
    marginBottom: space.xs,
  },
  progRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.sm,
  },
  progLeft: {
    flex: 1,
    paddingRight: space.sm,
  },
  progName: {
    ...type.label,
    color: palette.text,
  },
  progBest: {
    ...type.caption,
    color: palette.textDim,
    marginTop: space.xs / 2,
  },
  progRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  progLast: {
    ...type.label,
    ...TABULAR,
    color: palette.text,
  },
  deltaText: {
    ...type.caption,
    ...TABULAR,
    fontWeight: type.label.fontWeight,
    color: palette.textDim,
    minWidth: space.xxl,
    textAlign: 'right',
  },

  // 3. Readiness
  readyRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: space.sm,
  },
  readyLabel: {
    width: space.xxxl + space.lg,
    ...type.caption,
    color: palette.textDim,
  },
  readyBars: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    gap: space.xs,
    height: space.lg + space.xs,
  },
  readyBar: {
    width: space.sm,
    borderRadius: 2,
  },
  readyAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: space.xxxl + space.lg,
    marginTop: space.xs / 2,
  },
  readyAxisText: {
    ...type.caption,
    ...TABULAR,
    color: palette.textDim,
  },

  // 4. Weekly reviews — flat blocks with hairline dividers.
  episodeBlock: {
    paddingVertical: space.md,
  },
  episodeRange: {
    ...type.caption,
    color: palette.textDim,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: space.xs,
  },
  episodeSummary: {
    ...type.caption,
    color: palette.text,
  },
  reviewButton: {
    // Ghost / quiet — deliberately NOT gold; the hero number is the only glow.
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.hairline,
    backgroundColor: 'transparent',
    paddingVertical: space.md,
    marginTop: space.md,
  },
  reviewButtonRunning: {
    opacity: 0.5,
  },
  reviewButtonIcon: {
    marginRight: space.sm,
  },
  reviewButtonText: {
    ...type.label,
    color: palette.textDim,
  },

  // 5. Goals — hero countdown treatment per row.
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.sm,
  },
  goalLeft: {
    flex: 1,
    paddingRight: space.sm,
  },
  goalText: {
    ...type.label,
    color: palette.text,
  },
  goalDeadline: {
    ...type.caption,
    color: palette.textDim,
    marginTop: space.xs / 2,
  },
  goalCountdown: {
    ...type.caption,
    ...TABULAR,
    fontWeight: type.label.fontWeight,
    color: palette.textDim,
  },

  // 6. Nutrition line
  nutritionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    marginTop: space.xl,
    paddingVertical: space.sm,
  },
  nutritionText: {
    ...type.caption,
    color: palette.textDim,
  },

  // Skeleton (loading) — hero + two section stubs.
  skeletonWrap: {
    flex: 1,
    paddingHorizontal: screenPadding,
    paddingTop: space.lg,
  },
  skelBar: {
    backgroundColor: palette.cardHi,
    borderRadius: space.xs,
    height: space.md,
  },
  skelKicker: {
    width: '35%',
  },
  skelHero: {
    width: '55%',
    height: space.xxl,
    marginTop: space.md,
  },
  skelBand: {
    width: '70%',
    marginTop: space.md,
  },
  skelSection: {
    marginTop: space.xl,
  },
  skelHeading: {
    width: '40%',
    height: space.lg,
    marginBottom: space.md,
  },
  skelRowWide: {
    width: '100%',
    marginBottom: space.sm,
  },
  skelRowNarrow: {
    width: '80%',
  },
});
