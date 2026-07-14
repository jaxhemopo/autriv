// screens/StatsScreen.js
//
// The coach's dashboard — the read-only progress surface for the agentic-coach
// era. It answers ONE question first ("am I on track?") and everything else
// is secondary detail below:
//
//   1. Hero               — THE one gold display number (sessions done this
//                            week), "/ planned" quiet beside it, streak quiet,
//                            week dots, quiet program band (agent_program_state),
//                            goal banner from the nearest active goal
//   2. Progression        — per-exercise "up from last time" (agent_exercise_state),
//                            grouped Push/Pull/Legs/Hinge when a split exists
//   2b. Big lifts         — up to 4 estimated-1RM PBs (Epley, reps capped at 15)
//                            derived from best_logged on the SAME
//                            agent_exercise_state read — no extra round-trip
//   3. Readiness trend    — last 14 check-ins (readiness_check), plain Views
//   4. Weekly reviews     — the latest weekly_reviews analysis rendered inline,
//                            agent_episodes week summaries (+ month rollup) below,
//                            and the "Run weekly review" button gated by a 7-day
//                            countdown (client mirror of the weekly-review edge
//                            function's eligibility clock — the server re-checks)
//   5. Goals              — active agent_goals with the countdown treatment
//   6. Nutrition          — ONE quiet line (meal_history days logged in last 14)
//
// Coach insights: sections derive at most ONE conditional one-liner from the
// already-loaded data (stalled lift / low adherence / low energy). Tapping an
// insight opens the Coach screen with the composer pre-seeded — the athlete
// reviews the message and sends it themselves; nothing is auto-sent.
//
// Design foundation (mirrors TrainingScreen.js exactly):
//   - Colors come from useTheme() (colors + isDarkMode) plus the shared GOLD
//     constant; hairline / skeletonTone / cardSurface are derived the same way
//     TrainingScreen derives them. No fixed palette.
//   - Sections are CARDS: card bg, 1px border, radius.card, space.lg padding,
//     space.lg gaps — with a small gold uppercase kicker as the section header.
//     Rows inside a card separate with hairline top borders.
//   - Gold is TEXT/accent only (hero number, ▲ deltas, urgent countdowns,
//     kickers, dot rings) plus the spec-mandated thin gold insight rule.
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { useTheme } from '../context/ThemeContext';
import { space, radius, type, motion, screenPadding } from '../theme/tokens';
import { supabase } from '../supabaseClient';

const GOLD = '#D4AF37';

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

// ── Weekly-review eligibility (client mirror of weekly-review/pure.ts) ───────
// Same date-only day math as the edge function's computeEligibility: a review
// unlocks when ≥ 7 full days have elapsed since the anchor (latest review's
// created_at, else the active program's created_at). Computed locally so the
// gate costs zero extra latency — the server re-checks the same clock anyway.

const REVIEW_INTERVAL_DAYS = 7;

function reviewEligibility(anchorIso, todayStr) {
  if (typeof anchorIso !== 'string' || !anchorIso) return { state: 'none' };
  const a = Date.parse(anchorIso.slice(0, 10));
  const t = Date.parse(todayStr);
  if (isNaN(a) || isNaN(t)) return { state: 'none' };
  const elapsed = Math.floor((t - a) / 86400000);
  if (elapsed >= REVIEW_INTERVAL_DAYS) return { state: 'unlocked' };
  return {
    state: 'locked',
    // Clamp like the server: a future-dated anchor reads 7, never 0/negative.
    remaining: Math.min(REVIEW_INTERVAL_DAYS, Math.max(1, REVIEW_INTERVAL_DAYS - elapsed)),
    elapsed: Math.min(REVIEW_INTERVAL_DAYS, Math.max(0, elapsed)),
  };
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

// ── Big lifts: estimated-1RM helpers (pure, module-level, testable) ─────────
// Mirrors the backend fold (_shared/exercise_state.ts): the canonical logged
// entry is `{top_weight, reps, felt, date}` in kg-flavoured numbers, but the
// fold passes 2-set sessions through as a [first, last] array and `best_logged`
// only gains its `date` annotation when it's a plain object. `best` is chosen
// weight-first over there (strictly-heavier wins), so the PB set here is
// "heaviest set ever", and the e1RM is computed FROM that set.

// From a logged blob, pick the single set to score: arrays → the heaviest
// entry (same pick as the fold's summaryFromLogged); everything else as-is.
function bestSetOf(logged) {
  if (!Array.isArray(logged)) return logged;
  let pick = null;
  let pickW = null;
  for (const e of logged) {
    const w = weightOf(e);
    if (w != null && (pickW == null || w > pickW)) {
      pickW = w;
      pick = e;
    }
  }
  return pick;
}

// Reps out of a set entry: `reps` (canonical) or `rep`, number or numeric
// string. Null when missing or < 1 — a 0-rep set can't estimate anything.
function repsOf(entry) {
  if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const raw = entry.reps != null ? entry.reps : entry.rep;
  const n =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw
        ? parseFloat(raw.replace(/[^\d.]/g, ''))
        : NaN;
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}

// Epley estimated 1RM: weight × (1 + reps/30), rounded to nearest 0.5 kg.
// Reps clamp at 15 — sets beyond ~15 reps are poor 1RM predictors, so the
// estimate stops inflating there (the set still shows, the math just caps).
// reps === 1 is the lift itself: the weight as-is.
const E1RM_REPS_CAP = 15;

function epley1RM(weight, reps) {
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) return null;
  if (typeof reps !== 'number' || !Number.isFinite(reps) || reps < 1) return null;
  const r = Math.min(Math.floor(reps), E1RM_REPS_CAP);
  if (r === 1) return Math.round(weight * 2) / 2;
  return Math.round(weight * (1 + r / 30) * 2) / 2;
}

// e1RM straight from a logged blob (best/prev/last). Null unless a weight > 0
// AND reps ≥ 1 both parse — weight without reps is not a 1RM estimate.
function e1rmOfLogged(logged) {
  const set = bestSetOf(logged);
  const w = weightOf(set);
  const r = repsOf(set);
  if (w == null || w <= 0 || r == null) return null;
  return epley1RM(w, r);
}

// Main-lift buckets in display priority order. `plain` boosts the barbell
// staple above accessory variants inside the same bucket — a Back Squat PB
// outranks a heavier-e1RM Bulgarian Split Squat, because the PB card is about
// the big four, not whichever accessory happens to score highest.
const BIG_LIFT_BUCKETS = [
  { key: 'squat', match: /squat/i, plain: /\b(?:back|front)\s+squat\b|^(?:barbell\s+)?squat$/i },
  { key: 'bench', match: /bench/i, plain: /\b(?:barbell\s+)?bench\s+press\b|^bench$/i },
  { key: 'deadlift', match: /deadlift|rdl|romanian/i, plain: /^(?:barbell\s+)?deadlift$|\bconventional\b/i },
  { key: 'press', match: /overhead\s+press|\bohp\b|shoulder\s+press|military/i, plain: /overhead\s+press|\bohp\b/i },
];

// First matching bucket wins (priority order), with a 0/1 staple boost.
function classifyBigLift(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  for (const b of BIG_LIFT_BUCKETS) {
    if (!b.match.test(n)) continue;
    return { bucket: b.key, plain: b.plain.test(n) ? 1 : 0 };
  }
  return null;
}

// Pick ≤ max rows for the Big lifts card from agent_exercise_state rows:
//   1. candidates = rows whose best_logged parses to weight > 0 AND reps ≥ 1
//   2. one row per main-lift bucket — staples first, then highest e1RM
//   3. pad with the highest-e1RM leftovers (any name) up to max
// Returns [{ex, weight, reps, e1rm, date}] — date is the fold's best_logged
// annotation when present (arrays carry none).
function pickBigLifts(exercises, max = 4) {
  const cands = [];
  (Array.isArray(exercises) ? exercises : []).forEach((ex) => {
    const set = bestSetOf(ex?.best_logged);
    const weight = weightOf(set);
    const reps = repsOf(set);
    if (weight == null || weight <= 0 || reps == null) return;
    const e1rm = epley1RM(weight, reps);
    if (e1rm == null) return;
    const cls = classifyBigLift(ex?.display_name);
    const date =
      ex?.best_logged && typeof ex.best_logged === 'object' && !Array.isArray(ex.best_logged)
        ? ex.best_logged.date
        : null;
    cands.push({
      ex,
      weight,
      reps,
      e1rm,
      date,
      bucket: cls ? cls.bucket : null,
      plain: cls ? cls.plain : 0,
    });
  });

  const picked = [];
  BIG_LIFT_BUCKETS.forEach((b) => {
    if (picked.length >= max) return;
    const inBucket = cands
      .filter((c) => c.bucket === b.key)
      .sort((x, y) => y.plain - x.plain || y.e1rm - x.e1rm);
    if (inBucket.length > 0) picked.push(inBucket[0]);
  });
  if (picked.length < max) {
    cands
      .filter((c) => !picked.includes(c))
      .sort((x, y) => y.e1rm - x.e1rm)
      .slice(0, max - picked.length)
      .forEach((c) => picked.push(c));
  }
  return picked.slice(0, max);
}

// Days until a YYYY-MM-DD deadline (negative when past). Null on garbage.
function goalDaysLeft(deadline) {
  if (typeof deadline !== 'string' || !deadline) return null;
  const d = new Date(`${deadline.slice(0, 10)}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  return Math.round((d.getTime() - startOfDay(new Date()).getTime()) / 86400000);
}

// Deadline countdown: "6w to go" (≥14d out), "12d left" (<14d), "due" (≤0).
// Gold inside the final two weeks. Null-safe on garbage deadlines.
function goalCountdown(deadline) {
  const days = goalDaysLeft(deadline);
  if (days == null) return null;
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

// Progression renders only the most recent rows (its pre-Big-lifts size);
// the fetch window is wider (40) purely so the PB scan sees further back.
const PROGRESSION_ROWS = 12;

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
  const insets = useSafeAreaInsets() || { top: 0, bottom: 0, left: 0, right: 0 };
  const { colors, isDarkMode } = useTheme();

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
  const [latestReview, setLatestReview] = useState(null); // newest weekly_reviews row
  const [goals, setGoals] = useState([]);
  const [nutritionDays, setNutritionDays] = useState(null);

  const aliveRef = useRef(true);

  const loadAll = useCallback(async () => {
    const today = new Date();
    const weekStart = startOfWeek(today);
    const weekEnd = addDays(weekStart, 6);
    const streakFloor = addDays(startOfDay(today), -60);
    const nutritionFloor = addDays(startOfDay(today), -13); // today + 13 back = 14 days

    const [cards, prog, exState, ready, episodes, goalRows, meals, review] = await Promise.all([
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
          .select('split, week_anchor_date, current_week, program_length_weeks, phase_name, plan_exists, created_at')
          .eq('status', 'active')
          .maybeSingle(),
      ),
      // 2 + 2b. Progression & Big lifts share ONE read — most recently trained
      // first. Progression renders the top PROGRESSION_ROWS; the wider window
      // exists so the big-lift PB scan can see beyond the last few sessions.
      quietSelect('exercise state', () =>
        supabase
          .from('agent_exercise_state')
          .select('canonical_id, display_name, last_logged, prev_logged, best_logged, sessions_count, last_seen_date')
          .order('last_seen_date', { ascending: false })
          .limit(40),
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
      // 4b. Latest weekly review: the inline analysis + the countdown anchor.
      quietSelect('latest review', () =>
        supabase
          .from('weekly_reviews')
          .select('created_at, week_start_date, week_end_date, analysis_payload')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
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

    setLatestReview(review && review.created_at ? review : null);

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

  // ── Manual weekly review — server-side generation (weekly-review edge fn,
  // gemini-2.5-pro). The button only shows when the 7-day clock has unlocked;
  // the function re-checks the same clock server-side, so a stale client can
  // never force an early review.
  const runWeeklyReview = async () => {
    if (reviewRunning) return;
    setReviewRunning(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData?.user?.id;
      if (!uid) throw new Error('not signed in');
      const { data, error } = await supabase.functions.invoke('weekly-review', {
        body: { user_id: uid, date: localDateStr(new Date()) },
      });
      if (error) throw error;
      if (data?.eligible === false) {
        // Client clock was stale — the server said locked; refresh quietly.
        console.warn('[StatsScreen] weekly review locked server-side:', data?.days_remaining);
      }
      await loadAll();
    } catch (e) {
      console.warn('[StatsScreen] weekly review failed:', e?.message || e);
      Alert.alert('Weekly review', 'Could not generate a review right now.');
    } finally {
      if (aliveRef.current) setReviewRunning(false);
    }
  };

  // Countdown anchor: latest review's created_at, else the active program's
  // created_at (first week after onboarding), else no gate to show at all.
  const reviewLock = reviewEligibility(
    latestReview?.created_at || program?.created_at || null,
    localDateStr(new Date()),
  );

  // ── Coach insights: at most one per section, all derived from loaded state.
  // Each is { text, seed } or null; tapping pre-seeds the Coach composer
  // (nothing auto-sends — the athlete reviews the message first).

  // Progression's visible slice — the 12 most recent, exactly what it showed
  // before the fetch window widened for the PB scan.
  const progressionExercises = exercises.slice(0, PROGRESSION_ROWS);

  // (a) Progression: a lift whose weight hasn't moved AND hasn't been touched
  //     in over 14 days. First match wins (list is most-recent-first).
  const stallInsight = (() => {
    for (const ex of progressionExercises) {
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

  // Nearest active goal for the hero banner: soonest deadline wins; if nothing
  // has a deadline, fall back to the first (oldest = primary) open-ended goal.
  const nearestGoal = (() => {
    if (goals.length === 0) return null;
    const dated = goals
      .filter((g) => goalCountdown(g?.deadline) != null)
      .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)));
    return dated[0] || goals[0];
  })();

  // ── Theme-derived surfaces (identical derivation to TrainingScreen) ──

  const hairline = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const skeletonTone = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const barFill = isDarkMode ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)'; // readiness value bars
  const cardSurface = {
    backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
    borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : colors.border,
  };
  const rowDivider = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline };

  // ── Shared bits ──

  const EmptyLine = ({ text }) => (
    <Text style={[styles.emptyLine, { color: colors.textSecondary }]}>{text}</Text>
  );

  // One-line coach insight row: thin gold left rule, muted text, chevron.
  // Rendered as the last row of a section card; tap → Coach with a seed.
  const InsightRow = ({ insight }) => {
    if (!insight) return null;
    const canNavigate = typeof navigation?.navigate === 'function';
    return (
      <PressableScale
        onPress={canNavigate ? () => openCoach(insight.seed) : undefined}
        disabled={!canNavigate}
        style={[styles.insightRow, rowDivider]}
      >
        <View style={styles.insightRule} />
        <Text style={[styles.insightText, { color: colors.textSecondary }]} numberOfLines={2}>
          {insight.text}
        </Text>
        {canNavigate ? (
          <Ionicons name="chevron-forward" size={type.caption.fontSize} color={colors.textSecondary} />
        ) : null}
      </PressableScale>
    );
  };

  // ── 1. Hero: "am I on track?" ──

  // Quiet program band inside the hero: gold "Week 3/12" + muted phase —
  // the same treatment as TrainingScreen's program band. Hidden without a program.
  const showProgramBand =
    program?.plan_exists && program?.current_week != null && program?.program_length_weeks != null;

  // Goal banner — TrainingScreen's goal-banner treatment: gold kicker + goal
  // text on the left, big countdown stack ("6w" / "12d" / "due" over a tiny
  // caption) on the right; gold inside the final two weeks.
  const renderGoalBanner = () => {
    if (!nearestGoal) return null;
    const daysLeft = goalDaysLeft(nearestGoal.deadline);
    const countdown =
      daysLeft == null
        ? null
        : daysLeft >= 14
          ? `${Math.floor(daysLeft / 7)}w`
          : daysLeft > 0
            ? `${daysLeft}d`
            : 'due';
    const countdownGold = daysLeft != null && daysLeft < 14; // <2 weeks
    return (
      <PressableScale
        onPress={() =>
          openCoach(`Let's talk about my goal: "${nearestGoal.goal_text}" — how am I tracking?`)
        }
        style={[styles.goalBanner, { borderColor: hairline }]}
      >
        <View style={{ flex: 1 }}>
          <View style={styles.goalKickerRow}>
            <Text style={styles.goalKicker}>The goal</Text>
            {countdown == null ? (
              <Text style={[styles.goalOpenTag, { color: colors.textSecondary }]}>open-ended</Text>
            ) : null}
          </View>
          <Text style={[styles.goalBannerText, { color: colors.text }]} numberOfLines={2}>
            {nearestGoal.goal_text}
          </Text>
        </View>
        {countdown != null ? (
          <View style={styles.goalCountdownStack}>
            <Text
              style={[styles.goalCountdownValue, { color: countdownGold ? GOLD : colors.text }]}
            >
              {countdown}
            </Text>
            <Text style={[styles.goalCountdownCaption, { color: colors.textSecondary }]}>
              {daysLeft > 0 ? 'to go' : 'now'}
            </Text>
          </View>
        ) : null}
      </PressableScale>
    );
  };

  // Week dots — TrainingScreen's week-strip recipe: 32px circles, gold ring +
  // gold check when done, gold ring on today, hairline ring otherwise; days
  // with nothing planned dim like Training's rest days. Gold is never a fill.
  const renderWeekStrip = () => (
    <View style={styles.weekStrip}>
      <View style={styles.weekRow}>
        {weekDays.map((d) => (
          <View key={d.date} style={[styles.weekDay, !d.planned && !d.done && { opacity: 0.35 }]}>
            <Text style={[styles.weekDayLetter, { color: d.isToday ? GOLD : colors.textSecondary }]}>
              {d.letter}
            </Text>
            <View
              style={[
                styles.weekDot,
                d.done || d.isToday
                  ? { borderColor: GOLD, borderWidth: 2, backgroundColor: 'transparent' }
                  : { borderColor: hairline, backgroundColor: 'transparent' },
              ]}
            >
              {d.done ? (
                <Ionicons name="checkmark" size={14} color={GOLD} />
              ) : (
                <Text style={[styles.weekDotText, { color: d.isToday ? GOLD : colors.textSecondary }]}>
                  {parseInt(d.date.slice(8), 10)}
                </Text>
              )}
            </View>
          </View>
        ))}
      </View>
    </View>
  );

  const renderHero = () => (
    <View style={[styles.heroCard, cardSurface]}>
      <Text style={styles.heroKicker}>Sessions this week</Text>
      <View style={styles.heroTopRow}>
        <Text style={styles.heroValue}>{weekStats.done}</Text>
        <Text style={[styles.heroPlanned, { color: colors.textSecondary }]}>
          {`/ ${weekStats.planned} planned`}
        </Text>
        <View style={styles.heroSpacer} />
        <Text style={[styles.heroStreak, { color: colors.textSecondary }]}>
          {`${weekStats.streak}d streak`}
        </Text>
      </View>

      {renderWeekStrip()}

      {showProgramBand ? (
        // Tappable: opens the plan's permanent home (PlanScreen).
        <PressableScale
          style={styles.programBandRow}
          onPress={
            typeof navigation?.navigate === 'function'
              ? () => navigation.navigate('Plan')
              : undefined
          }
          disabled={typeof navigation?.navigate !== 'function'}
        >
          <Text style={[styles.programBandLine, { flex: 1 }]} numberOfLines={1}>
            <Text style={{ color: GOLD }}>
              {`Week ${program.current_week}/${program.program_length_weeks}`}
            </Text>
            {program?.phase_name ? (
              <Text style={{ color: colors.textSecondary }}>{` · ${program.phase_name}`}</Text>
            ) : null}
          </Text>
          {typeof navigation?.navigate === 'function' ? (
            <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
          ) : null}
        </PressableScale>
      ) : null}

      {renderGoalBanner()}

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
      return (
        <Text style={[styles.deltaText, { color: colors.textSecondary }]}>
          {`▼ ${trimNum(prevW - lastW)}`}
        </Text>
      );
    }
    return <Text style={[styles.deltaText, { color: colors.textSecondary }]}>{'▬'}</Text>;
  };

  const renderProgressionRow = (ex, i) => {
    const last = formatLogged(ex?.last_logged);
    const best = formatLogged(ex?.best_logged);
    const bestDate = fmtShortDate(ex?.best_logged?.date);
    // Tiny history affordance: "best 60kg × 5 · 12 sessions" when we have it.
    const sessions =
      typeof ex?.sessions_count === 'number' && ex.sessions_count > 0 ? ex.sessions_count : null;
    const historyBits = [
      best ? `best ${best}${bestDate ? ` · ${bestDate}` : ''}` : null,
      sessions != null ? `${sessions} session${sessions === 1 ? '' : 's'}` : null,
    ].filter(Boolean);
    return (
      <View
        key={ex?.canonical_id || `${ex?.display_name}-${i}`}
        style={[styles.progRow, i > 0 && rowDivider]}
      >
        <View style={styles.progLeft}>
          <Text style={[styles.progName, { color: colors.text }]} numberOfLines={1}>
            {ex?.display_name || 'Exercise'}
          </Text>
          {historyBits.length > 0 ? (
            <Text style={[styles.progBest, { color: colors.textSecondary }]} numberOfLines={1}>
              {historyBits.join(' · ')}
            </Text>
          ) : null}
        </View>
        <View style={styles.progRight}>
          <Text style={[styles.progLast, { color: colors.text }]}>{last || '—'}</Text>
          {renderDelta(ex)}
        </View>
      </View>
    );
  };

  const renderProgressionBody = () => {
    // Group under movement sub-headers only when the program actually has a
    // split — and skip grouping entirely if every name falls in "Other".
    const hasSplit = Array.isArray(program?.split) && program.split.length > 0;
    if (!hasSplit) return progressionExercises.map(renderProgressionRow);

    const groups = new Map();
    progressionExercises.forEach((ex) => {
      const b = bucketOf(ex?.display_name);
      if (!groups.has(b)) groups.set(b, []);
      groups.get(b).push(ex);
    });
    const buckets = BUCKET_ORDER.filter((b) => groups.has(b));
    if (buckets.every((b) => b === 'Other')) return progressionExercises.map(renderProgressionRow);

    return buckets.map((b) => (
      <View key={b}>
        <Text style={[styles.groupHeader, { color: colors.textSecondary }]}>{b}</Text>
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

  // ── 2b. Big lifts — estimated-1RM PBs from best_logged ──

  const bigLifts = pickBigLifts(exercises);

  // (d) Big lifts: one estimated-1RM slip (last session's e1RM below the one
  //     before it). Max one — first picked lift wins.
  const pbSlipInsight = (() => {
    for (const row of bigLifts) {
      const lastE = e1rmOfLogged(row.ex?.last_logged);
      const prevE = e1rmOfLogged(row.ex?.prev_logged);
      if (lastE == null || prevE == null || lastE >= prevE) continue;
      const name = row.ex.display_name;
      return {
        text: `${name} est. 1RM slipped — ask the coach why`,
        seed: `My ${name} estimated 1RM slipped last session — why might that be?`,
      };
    }
    return null;
  })();

  // Trend beside the PB number: last vs prev session e1RM (the same pair the
  // Progression deltas compare). Up uses the theme success green — never more
  // gold, the hero number keeps the only glow — down stays muted, no red.
  const renderBigLiftTrend = (ex) => {
    const lastE = e1rmOfLogged(ex?.last_logged);
    const prevE = e1rmOfLogged(ex?.prev_logged);
    if (lastE == null || prevE == null || lastE === prevE) return null;
    const up = lastE > prevE;
    return (
      <Text style={[styles.bigLiftDelta, { color: up ? colors.success : colors.textSecondary }]}>
        {up ? `▲ +${trimNum(lastE - prevE)}` : `▼ ${trimNum(prevE - lastE)}`}
      </Text>
    );
  };

  const renderBigLiftRow = (row, i) => {
    const when = fmtShortDate(row.date);
    return (
      <View
        key={row.ex?.canonical_id || `${row.ex?.display_name}-${i}`}
        style={[styles.progRow, i > 0 && rowDivider]}
      >
        <View style={styles.progLeft}>
          <Text style={[styles.progName, { color: colors.text }]} numberOfLines={1}>
            {row.ex?.display_name || 'Exercise'}
          </Text>
          <Text style={[styles.progBest, { color: colors.textSecondary }]} numberOfLines={1}>
            {`${trimNum(row.weight)}kg × ${row.reps}${when ? ` · ${when}` : ''}`}
          </Text>
        </View>
        <View style={styles.bigLiftRight}>
          <View style={styles.bigLiftValueRow}>
            {renderBigLiftTrend(row.ex)}
            <Text style={[styles.bigLiftValue, { color: colors.text }]}>
              {`${trimNum(row.e1rm)}kg`}
            </Text>
          </View>
          <Text style={[styles.bigLiftCaption, { color: colors.textSecondary }]}>est 1RM</Text>
        </View>
      </View>
    );
  };

  const renderBigLifts = () =>
    bigLifts.length === 0 ? (
      <EmptyLine text="PBs appear once you log weights on your cards." />
    ) : (
      <View>
        {bigLifts.map(renderBigLiftRow)}
        <InsightRow insight={pbSlipInsight} />
      </View>
    );

  // ── 3. Readiness trend ──

  const renderReadinessMetric = (label, key) => {
    const todayStr = localDateStr(new Date());
    return (
      <View style={styles.readyRow} key={key}>
        <Text style={[styles.readyLabel, { color: colors.textSecondary }]}>{label}</Text>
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
                    backgroundColor: isToday ? colors.text : v != null ? barFill : hairline,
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
          <Text style={[styles.readyAxisText, { color: colors.textSecondary }]}>
            {fmtShortDate(readiness[0]?.check_date) || ''}
          </Text>
          <Text style={[styles.readyAxisText, { color: colors.textSecondary }]}>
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
      <View key={ep?.id || ep?.period_start} style={[styles.episodeBlock, i > 0 && rowDivider]}>
        <Text style={[styles.groupHeader, { color: distinct ? GOLD : colors.textSecondary }]}>
          {distinct ? `Month · ${range}` : range}
        </Text>
        <Text style={[styles.episodeSummary, { color: colors.text }]}>{ep?.summary || ''}</Text>
      </View>
    );
  };

  // Latest weekly-review analysis (weekly_reviews.analysis_payload), rendered
  // inline at the top of the card: overview paragraph, one compact stats line,
  // focus rows (≤3, hairline-separated), flags muted. Shape-tolerant — any
  // missing field just doesn't render.
  const renderLatestReview = () => {
    const p = latestReview?.analysis_payload;
    if (!p || typeof p !== 'object') return null;
    const range = [fmtShortDate(latestReview.week_start_date), fmtShortDate(latestReview.week_end_date)]
      .filter(Boolean)
      .join(' – ');
    const a = p.adherence || {};
    const statBits = [
      typeof a.sessions_done === 'number' && typeof a.sessions_planned === 'number'
        ? `Sessions ${a.sessions_done}/${a.sessions_planned}`
        : null,
      typeof p.load_verdict === 'string' && p.load_verdict
        ? `Load: ${p.load_verdict.replace(/_/g, ' ')}`
        : null,
      typeof p.nutrition?.recorded_days === 'number'
        ? `Food logged ${p.nutrition.recorded_days} day${p.nutrition.recorded_days === 1 ? '' : 's'}`
        : null,
    ].filter(Boolean);
    const focus = Array.isArray(p.focus_next_week)
      ? p.focus_next_week.filter((f) => typeof f === 'string' && f).slice(0, 3)
      : [];
    const flags = Array.isArray(p.flags) ? p.flags.filter((f) => typeof f === 'string' && f) : [];
    return (
      <View style={styles.latestReviewBlock}>
        <Text style={[styles.groupHeader, { color: colors.textSecondary }]}>
          {range ? `Latest review · ${range}` : 'Latest review'}
        </Text>
        {typeof p.overview === 'string' && p.overview ? (
          <Text style={[styles.episodeSummary, { color: colors.text }]}>{p.overview}</Text>
        ) : null}
        {statBits.length > 0 ? (
          <Text style={[styles.reviewStatsLine, { color: colors.textSecondary }]}>
            {statBits.join(' · ')}
          </Text>
        ) : null}
        {focus.map((f, i) => (
          <View key={`focus-${i}`} style={[styles.reviewFocusRow, rowDivider]}>
            <Text style={[styles.reviewFocusText, { color: colors.text }]} numberOfLines={2}>
              {f}
            </Text>
          </View>
        ))}
        {flags.length > 0 ? (
          <Text style={[styles.reviewFlagsText, { color: colors.textSecondary }]}>
            {flags.join(' · ')}
          </Text>
        ) : null}
      </View>
    );
  };

  // The gate row: locked → 7 small day-dots filling as days elapse (no gold,
  // not pressable); unlocked → the gold-accent button (this section's single
  // gold moment beyond the kicker). No anchor at all (no program, no reviews)
  // → nothing to gate, so nothing renders.
  const renderReviewGate = () => {
    if (reviewLock.state === 'locked') {
      return (
        <View style={[styles.reviewLockRow, rowDivider]}>
          <View style={styles.reviewLockDots}>
            {Array.from({ length: REVIEW_INTERVAL_DAYS }, (_, i) => (
              <View
                key={i}
                style={[
                  styles.reviewLockDot,
                  i < reviewLock.elapsed
                    ? { backgroundColor: colors.textSecondary, borderColor: 'transparent' }
                    : { backgroundColor: 'transparent', borderColor: hairline },
                ]}
              />
            ))}
          </View>
          <Text style={[styles.reviewLockText, { color: colors.textSecondary }]}>
            {`Weekly review unlocks in ${reviewLock.remaining} day${reviewLock.remaining === 1 ? '' : 's'}`}
          </Text>
        </View>
      );
    }
    if (reviewLock.state !== 'unlocked') return null;
    return (
      <PressableScale
        onPress={runWeeklyReview}
        disabled={reviewRunning}
        style={[
          styles.reviewButton,
          { borderColor: reviewRunning ? hairline : GOLD },
          reviewRunning && styles.reviewButtonRunning,
        ]}
      >
        {reviewRunning ? (
          <ActivityIndicator size="small" color={colors.textSecondary} style={styles.reviewButtonIcon} />
        ) : (
          <Ionicons
            name="sparkles-outline"
            size={type.label.fontSize}
            color={GOLD}
            style={styles.reviewButtonIcon}
          />
        )}
        <Text style={[styles.reviewButtonText, { color: reviewRunning ? colors.textSecondary : GOLD }]}>
          {reviewRunning ? 'Reviewing your week…' : 'Run weekly review'}
        </Text>
      </PressableScale>
    );
  };

  const renderReviews = () => (
    <View>
      {renderLatestReview()}
      {monthEpisode ? renderEpisode(monthEpisode, true, 0) : null}
      {weekEpisodes.length === 0 && !monthEpisode && !latestReview?.analysis_payload ? (
        <EmptyLine text="No weekly reviews yet — they appear after your first full week." />
      ) : (
        weekEpisodes.map((ep, i) => renderEpisode(ep, false, monthEpisode ? i + 1 : i))
      )}
      {renderReviewGate()}
    </View>
  );

  // ── 5. Goals (each row keeps the countdown treatment) ──

  const renderGoals = () =>
    goals.length === 0 ? (
      <EmptyLine text="No active goals — set one with the coach." />
    ) : (
      goals.map((g, i) => {
        const cd = goalCountdown(g?.deadline);
        const deadline = fmtShortDate(g?.deadline);
        return (
          <View key={`${g?.goal_text}-${i}`} style={[styles.goalRow, i > 0 && rowDivider]}>
            <View style={styles.goalLeft}>
              <Text style={[styles.goalText, { color: colors.text }]} numberOfLines={2}>
                {g.goal_text}
              </Text>
              {deadline ? (
                <Text style={[styles.goalDeadline, { color: colors.textSecondary }]}>{deadline}</Text>
              ) : null}
            </View>
            {cd ? (
              <Text style={[styles.goalCountdown, { color: cd.gold ? GOLD : colors.textSecondary }]}>
                {cd.label}
              </Text>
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
          <Text style={[styles.nutritionText, { color: colors.textSecondary }]}>{line}</Text>
        </View>
      );
    }
    return (
      <PressableScale onPress={() => navigation.navigate('Nutrition')} style={styles.nutritionRow}>
        <Text style={[styles.nutritionText, { color: colors.textSecondary }]}>{line}</Text>
        <Ionicons name="chevron-forward" size={type.caption.fontSize} color={colors.textSecondary} />
      </PressableScale>
    );
  };

  // ── Loading skeleton: hero card + two section-card stubs, pulsing ──

  const renderSkeleton = () => (
    <SkeletonPulse>
      <View style={[styles.heroCard, cardSurface]}>
        <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 110 }]} />
        <View style={[styles.skelBar, styles.skelHero, { backgroundColor: skeletonTone }]} />
        <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 160, marginBottom: 0 }]} />
      </View>
      {[0, 1].map((s) => (
        <View key={s} style={[styles.sectionCard, cardSurface]}>
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 110 }]} />
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: '100%' }]} />
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: '80%', marginBottom: 0 }]} />
        </View>
      ))}
    </SkeletonPulse>
  );

  // ── Screen ──

  const sections = [
    { key: 'progression', label: 'Progression', body: renderProgression },
    { key: 'big-lifts', label: 'Big lifts', body: renderBigLifts },
    { key: 'readiness', label: 'Readiness', body: renderReadiness },
    { key: 'reviews', label: 'Weekly reviews', body: renderReviews },
    { key: 'goals', label: 'Goals', body: renderGoals },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={{
          paddingTop: (insets?.top || 0) + space.md,
          paddingBottom: space.xl * 5, // clears the floating tab bar
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[GOLD]}
            tintColor={GOLD}
          />
        }
      >
        {loading ? (
          renderSkeleton()
        ) : (
          <>
            <FadeSlideIn>{renderHero()}</FadeSlideIn>

            {sections.map((s, i) => (
              <FadeSlideIn key={s.key} delay={(i + 1) * STAGGER_MS}>
                <View style={[styles.sectionCard, cardSurface]}>
                  <Text style={styles.sectionKicker}>{s.label}</Text>
                  {s.body()}
                </View>
              </FadeSlideIn>
            ))}

            <FadeSlideIn delay={(sections.length + 1) * STAGGER_MS}>
              {renderNutritionLine()}
            </FadeSlideIn>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: screenPadding,
  },

  // ---- Section shells (TrainingScreen card recipe) ----
  sectionCard: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: space.lg,
    marginBottom: space.lg,
  },
  sectionKicker: {
    ...type.caption,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: GOLD,
    marginBottom: space.sm,
  },
  // Micro group header inside a card — TrainingScreen's recent-group recipe.
  groupHeader: {
    fontSize: 11, // micro group header — below token scale
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    opacity: 0.7,
    marginTop: space.md,
    marginBottom: 2,
  },
  emptyLine: {
    fontSize: 13, // small meta — between caption (12) and label (14)
    lineHeight: 19,
  },

  // Coach insight row (shared): thin gold left rule, muted line, chevron.
  insightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: space.md,
    paddingTop: space.md,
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
  },

  // ---- 1. Hero (TrainingScreen hero recipe; the number is the only glow) ----
  heroCard: {
    borderRadius: radius.hero,
    borderWidth: 1,
    padding: space.lg,
    marginBottom: space.lg,
  },
  heroKicker: {
    ...type.caption,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: GOLD,
    marginBottom: space.sm,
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
    marginLeft: space.sm,
  },
  heroSpacer: {
    flex: 1,
  },
  heroStreak: {
    ...type.caption,
    ...TABULAR,
  },
  // Week strip — TrainingScreen's dot recipe (32px, gold rings, no fills).
  weekStrip: {
    marginTop: space.lg,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  weekDay: {
    flex: 1,
    alignItems: 'center',
  },
  weekDayLetter: {
    fontSize: 11, // micro strip type — below token scale
    fontWeight: '600',
    marginBottom: 6,
  },
  weekDot: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekDotText: {
    ...type.caption,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  // Program band — TrainingScreen's quiet band line, now a tappable row.
  programBandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginTop: space.lg,
  },
  programBandLine: {
    ...type.label,
  },
  // Goal banner — TrainingScreen's goal-card treatment (kicker + countdown stack).
  goalBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    marginTop: space.md,
  },
  goalKickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginBottom: space.xs,
  },
  goalKicker: {
    ...type.caption,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: GOLD,
  },
  goalOpenTag: {
    fontSize: 11, // micro tag — below token scale
    fontWeight: '500',
    letterSpacing: 0.4,
  },
  goalBannerText: {
    ...type.label,
    letterSpacing: 0,
  },
  goalCountdownStack: {
    alignItems: 'center',
  },
  goalCountdownValue: {
    ...type.title,
    fontVariant: ['tabular-nums'],
  },
  goalCountdownCaption: {
    fontSize: 10, // micro caption — below token scale
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 1,
  },

  // ---- 2. Progression ----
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
    letterSpacing: 0,
  },
  progBest: {
    ...type.caption,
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
  },
  deltaText: {
    ...type.caption,
    ...TABULAR,
    fontWeight: type.label.fontWeight,
    minWidth: space.xxl,
    textAlign: 'right',
  },

  // ---- 2b. Big lifts — est-1RM PB rows (share the progRow shell) ----
  bigLiftRight: {
    alignItems: 'flex-end',
  },
  bigLiftValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space.sm,
  },
  bigLiftValue: {
    fontSize: 19, // PB number — between heading (18) and title (24); prominent, never gold
    fontWeight: '600',
    ...TABULAR,
  },
  bigLiftCaption: {
    fontSize: 10, // micro caption — below token scale
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 1,
  },
  bigLiftDelta: {
    ...type.caption,
    ...TABULAR,
  },

  // ---- 3. Readiness ----
  readyRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: space.sm,
  },
  readyLabel: {
    width: space.xxxl + space.lg,
    ...type.caption,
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
  },

  // ---- 4. Weekly reviews — rows inside the card, hairline-separated ----
  episodeBlock: {
    paddingVertical: space.md,
  },
  episodeSummary: {
    ...type.label,
    fontWeight: '400',
    letterSpacing: 0,
    lineHeight: 21,
  },
  // Latest weekly-review analysis block (top of the reviews card).
  latestReviewBlock: {
    paddingBottom: space.sm,
  },
  reviewStatsLine: {
    ...type.caption,
    ...TABULAR,
    marginTop: space.sm,
  },
  reviewFocusRow: {
    marginTop: space.sm,
    paddingTop: space.sm,
  },
  reviewFocusText: {
    ...type.caption,
  },
  reviewFlagsText: {
    ...type.caption,
    marginTop: space.sm,
    fontStyle: 'italic',
  },
  // Locked gate: 7 quiet day-dots + countdown line. No gold, not pressable.
  reviewLockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.md,
    paddingTop: space.md,
  },
  reviewLockDots: {
    flexDirection: 'row',
    gap: space.xs,
  },
  reviewLockDot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  reviewLockText: {
    ...type.caption,
  },
  reviewButton: {
    // Unlocked: the gold-accent moment of this section (border + text only —
    // gold is never a fill; the hero number stays the only glow).
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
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
  },

  // ---- 5. Goals — countdown treatment per row ----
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
    letterSpacing: 0,
  },
  goalDeadline: {
    ...type.caption,
    marginTop: space.xs / 2,
  },
  goalCountdown: {
    ...type.caption,
    ...TABULAR,
    fontWeight: type.label.fontWeight,
  },

  // ---- 6. Nutrition line ----
  nutritionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
  },
  nutritionText: {
    ...type.caption,
  },

  // ---- Skeleton (loading) — hero card + two section-card stubs ----
  skelBar: {
    height: 12,
    borderRadius: radius.card / 2,
    marginBottom: space.md,
  },
  skelHero: {
    height: 32,
    width: '55%',
  },
});
