// screens/TrainingScreen.js
//
// The agentic "Today" home for training. Structured surfaces for DOING,
// conversation for CHANGING: this screen shows the plan, today's session,
// this week's intent, and recent sessions; the Coach route is where the
// plan changes. All legacy library/generator/program surfaces are gone.
//
// Null-safe everywhere (CoachScreen/StatsScreen convention): missing tables /
// RLS deny / network degrade silently to empty sections, never a crash.
//
// Design Foundation:
// - INSTANT: skeleton placeholders while agent data loads; haptics on taps.
// - MOTION: PressableScale on tappables; fade + translateY entrance on load.
// - ONE GOLD: exactly one gold-filled element — the hero CTA gradient.
//   Everything else uses gold only as thin borders, icons, or text.
// - Spacing/radius/type come from theme/tokens.js.

import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withRepeat,
  cancelAnimation,
} from 'react-native-reanimated';
import { useTheme } from '../context/ThemeContext';
import { space, radius, type, motion, screenPadding } from '../theme/tokens';
import { supabase } from '../supabaseClient';
import { retireStaleCards } from '../services/AgentCardHygiene';

const GOLD = '#D4AF37';

// ---- Haptics (installed; wrapped so a simulator/device quirk never throws) ----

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

// ---- Motion primitives ---------------------------------------------------------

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

// Content entrance once data arrives: fade in + translateY 8→0 over motion.fadeInMs.
const FadeSlideIn = ({ children, style }) => {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(1, { duration: motion.fadeInMs });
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

// ---- Date helpers ------------------------------------------------------------

// Local (not UTC) YYYY-MM-DD — mirrors CoachScreen's localToday().
const localToday = () => {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
};

const parseLocalDate = (s) => {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

const toLocalYMD = (d) => {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
};

const addDays = (date, n) => {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
};

const daysBetween = (a, b) => Math.round((b.getTime() - a.getTime()) / 86400000);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Tue 2 Jul" — hand-rolled to avoid locale/Intl variance across devices.
const fmtDayLabel = (ymd) => {
  const d = parseLocalDate(ymd);
  if (!d) return ymd || '';
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

// Weeks until a deadline, 1 decimal — mirrors StatsScreen's weeksLeft. Null-safe.
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const weeksLeft = (deadline) => {
  if (typeof deadline !== 'string' || !deadline) return null;
  const ms = Date.parse(`${deadline.slice(0, 10)}T00:00:00`) - startOfDay(new Date()).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.round((ms / 604800000) * 10) / 10;
};

// ---- Split / program-state helpers --------------------------------------------

// split slots may be strings ("Push", "rest") or objects ({ focus: 'Push', ... }).
const slotLabel = (slot) => {
  if (slot == null) return null;
  if (typeof slot === 'string') return slot;
  if (typeof slot === 'object') {
    return slot.focus || slot.name || slot.title || slot.label || slot.type || null;
  }
  return String(slot);
};

const isRestSlot = (slot) => {
  const label = slotLabel(slot);
  if (label == null) return true;
  const l = String(label).toLowerCase();
  return l.includes('rest') || l === 'off';
};

// Start of the current 7-day window: week_anchor_date walked forward to this week.
// No program state → fall back to a Monday-start calendar week.
const deriveWeekStart = (programState, todayD) => {
  const anchor = parseLocalDate(programState?.week_anchor_date);
  if (anchor) {
    const diff = daysBetween(anchor, todayD);
    return addDays(anchor, Math.floor(diff / 7) * 7);
  }
  const dow = (todayD.getDay() + 6) % 7;
  return addDays(todayD, -dow);
};

// Card-type chip icons — kept in sync with CoachScreen's TYPE_ICONS.
const AGENT_TYPE_ICONS = {
  strength: 'barbell-outline',
  mobility: 'body-outline',
  'rehab-prehab': 'bandage-outline',
  conditioning: 'walk-outline',
};

// Estimated time only if derivable from the card; minutes, tolerant of seconds.
const estimateCardMinutes = (card) => {
  if (!card) return null;
  const direct = card.duration_minutes ?? card.estimated_minutes ?? card.est_minutes ?? card.estimated_duration;
  if (typeof direct === 'number' && direct > 0) {
    return direct > 240 ? Math.round(direct / 60) : Math.round(direct);
  }
  return null;
};

// ---- Logged-set helpers (client mirror of StatsScreen / _shared/exercise_state) ----
// `logged` is shape-tolerant jsonb; scan the same weight keys in the same
// priority order as the backend fold helper.

const WEIGHT_KEYS = ['top_weight', 'weight', 'load_kg', 'weight_kg', 'kg'];

const weightOf = (entry) => {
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
};

const trimNum = (n) => String(Math.round(n * 10) / 10);

// Compact render: { weight: 18, reps: 8 } → "18kg × 8". Null when nothing usable.
const formatLogged = (entry) => {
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
};

// ---- Hero quick-asks -----------------------------------------------------------
// Tiny ghost chips in the hero footer (only when a session exists). Each seeds
// the Coach composer (CoachScreen consumes route.params.seed as a prefill —
// the athlete reviews and sends it themselves, never auto-sent).

const HERO_ASKS = [
  {
    label: 'Short on time',
    seed: "I'm short on time today — can you compress today's session to 30 minutes?",
  },
  {
    label: 'Traveling',
    seed: "I'm traveling — hotel gym only, can you adapt today?",
  },
  {
    label: 'Beat up',
    seed: "I'm feeling beat up today — should we go lighter?",
  },
];

const TrainingScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets() || { top: 0, bottom: 0, left: 0, right: 0 };
  const { colors, isDarkMode } = useTheme();

  // ── Agent state (all RLS-scoped reads with quiet error handling) ──
  const [agentCards, setAgentCards] = useState([]); // this week's cards
  const [programState, setProgramState] = useState(null); // active agent_program_state row
  const [agentLoaded, setAgentLoaded] = useState(false);
  const [recentCards, setRecentCards] = useState([]); // last 14 days, before today
  const [weekEpisode, setWeekEpisode] = useState(null); // latest week agent_episodes row
  const [nearestGoal, setNearestGoal] = useState(null); // nearest-deadline active goal
  const [expandedIds, setExpandedIds] = useState({}); // recent-session row expansion
  const [refreshing, setRefreshing] = useState(false);

  const loadAgentToday = useCallback(async () => {
    const todayYmd = localToday();
    const todayD = parseLocalDate(todayYmd);

    // Stale-card guardrail — fire-and-forget (never blocks render); if any
    // yesterday-or-older 'planned' cards got retired, refetch quietly.
    supabase.auth
      .getUser()
      .then(({ data }) => {
        const uid = data?.user?.id;
        if (!uid) return null;
        return retireStaleCards(supabase, uid, todayYmd);
      })
      .then((res) => {
        if (res && res.retired > 0) loadAgentToday();
      })
      .catch(() => {});

    // Daily continuity (D3, docs/plan-alive-system.md): memory-maintenance
    // ensures today's card exists server-side (no-ops cheaply when the card
    // already exists, on rest days, or with no plan). Fired now, awaited AFTER
    // the normal fetches with a 4s cap — the screen renders immediately from
    // current data, then refetches this week's cards once so a freshly
    // generated card appears on THIS load, not the next focus.
    const maintenancePromise = supabase.auth
      .getUser()
      .then(({ data }) => {
        const uid = data?.user?.id;
        if (!uid) return null;
        return supabase.functions.invoke('memory-maintenance', {
          body: { user_id: uid, date: todayYmd },
        });
      })
      .catch(() => null);

    let state = null;
    try {
      const { data, error } = await supabase.from('agent_program_state').select('*');
      if (error) {
        console.warn('[TrainingScreen] agent_program_state fetch error:', error.message);
      } else {
        const rows = Array.isArray(data) ? data : [];
        state =
          rows.find((r) => r && (r.active === true || r.is_active === true || r.status === 'active')) ||
          rows[0] ||
          null;
      }
    } catch (err) {
      console.warn('[TrainingScreen] agent_program_state fetch threw:', err?.message || err);
    }
    setProgramState(state);

    const weekStart = deriveWeekStart(state, todayD);

    await Promise.all([
      // This week's cards — feeds the hero + week strip.
      (async () => {
        try {
          const { data, error } = await supabase
            .from('agent_workout_cards')
            .select('*')
            .gte('card_date', toLocalYMD(weekStart))
            .lte('card_date', toLocalYMD(addDays(weekStart, 6)))
            .order('created_at', { ascending: true });
          if (error) {
            console.warn('[TrainingScreen] agent_workout_cards fetch error:', error.message);
          } else {
            setAgentCards(Array.isArray(data) ? data : []);
          }
        } catch (err) {
          console.warn('[TrainingScreen] agent_workout_cards fetch threw:', err?.message || err);
        }
      })(),
      // Recent sessions — last 14 days strictly before today, newest first.
      (async () => {
        try {
          const { data, error } = await supabase
            .from('agent_workout_cards')
            .select('*')
            .gte('card_date', toLocalYMD(addDays(todayD, -14)))
            .lt('card_date', todayYmd)
            .order('card_date', { ascending: false });
          if (error) {
            console.warn('[TrainingScreen] recent cards fetch error:', error.message);
          } else {
            setRecentCards(Array.isArray(data) ? data : []);
          }
        } catch (err) {
          console.warn('[TrainingScreen] recent cards fetch threw:', err?.message || err);
        }
      })(),
      // Latest weekly episode — outlook (fallback: summary) is this week's intent.
      (async () => {
        try {
          const { data, error } = await supabase
            .from('agent_episodes')
            .select('period_start, summary, outlook')
            .eq('period_type', 'week')
            .order('period_start', { ascending: false })
            .limit(1);
          if (error) {
            console.warn('[TrainingScreen] agent_episodes fetch error:', error.message);
          } else {
            setWeekEpisode(Array.isArray(data) && data.length > 0 ? data[0] : null);
          }
        } catch (err) {
          console.warn('[TrainingScreen] agent_episodes fetch threw:', err?.message || err);
        }
      })(),
      // Active goals — nearest deadline first; picked client-side, null-safe.
      (async () => {
        try {
          const { data, error } = await supabase
            .from('agent_goals')
            .select('goal_text, deadline, metric, target_value')
            .eq('status', 'active')
            .order('deadline', { ascending: true })
            .limit(6);
          if (error) {
            console.warn('[TrainingScreen] agent_goals fetch error:', error.message);
          } else {
            const rows = Array.isArray(data) ? data : [];
            // Prefer the nearest dated goal; fall back to an open-ended one.
            setNearestGoal(
              rows.find((g) => g && g.goal_text && weeksLeft(g.deadline) != null) ||
                rows.find((g) => g && g.goal_text) ||
                null,
            );
          }
        } catch (err) {
          console.warn('[TrainingScreen] agent_goals fetch threw:', err?.message || err);
        }
      })(),
    ]);

    setAgentLoaded(true);

    // D3 continuity, part 2: wait for memory-maintenance (max 4s — a timeout
    // just means the card shows on the next load), then refetch this week's
    // cards once. Quietly tolerant: any failure leaves the rendered state as-is.
    await Promise.race([
      maintenancePromise,
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    try {
      const { data, error } = await supabase
        .from('agent_workout_cards')
        .select('*')
        .gte('card_date', toLocalYMD(weekStart))
        .lte('card_date', toLocalYMD(addDays(weekStart, 6)))
        .order('created_at', { ascending: true });
      if (error) {
        console.warn('[TrainingScreen] post-maintenance refetch error:', error.message);
      } else {
        setAgentCards(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.warn('[TrainingScreen] post-maintenance refetch threw:', err?.message || err);
    }
  }, []);

  // Refetch on focus so "Mark done" in Coach reflects here immediately.
  useFocusEffect(
    useCallback(() => {
      loadAgentToday();
    }, [loadAgentToday]),
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadAgentToday();
    } finally {
      setRefreshing(false);
    }
  }, [loadAgentToday]);

  // Derived "Today" view-model: today's card, today's split focus, week strip days.
  const agentToday = useMemo(() => {
    const todayYmd = localToday();
    const todayD = parseLocalDate(todayYmd);
    const split =
      Array.isArray(programState?.split) && programState.split.length > 0 ? programState.split : null;
    const anchor = parseLocalDate(programState?.week_anchor_date);

    // today_focus = split[(today − week_anchor_date) mod split.length]
    const focusFor = (dateD) => {
      if (!split || !anchor) return null;
      const idx = ((daysBetween(anchor, dateD) % split.length) + split.length) % split.length;
      return split[idx];
    };

    const cardsFor = (ymd) => agentCards.filter((c) => c && c.card_date === ymd);
    const todayCards = cardsFor(todayYmd);
    const card = todayCards.find((c) => c.status !== 'skipped') || null;
    const todaySlot = focusFor(todayD);
    const todayIsRest = split && anchor ? isRestSlot(todaySlot) : false;

    const weekStart = deriveWeekStart(programState, todayD);
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(weekStart, i);
      const ymd = toLocalYMD(d);
      const dayCards = cardsFor(ymd);
      days.push({
        ymd,
        date: d,
        isToday: ymd === todayYmd,
        done: dayCards.some((c) => c.status === 'done'),
        rest: split && anchor ? isRestSlot(focusFor(d)) : false,
      });
    }

    return {
      card,
      todayFocusLabel: slotLabel(todaySlot),
      todayIsRest,
      hasProgram: !!programState,
      days,
    };
  }, [agentCards, programState]);

  // Recent sessions grouped by the same week windows as the strip.
  const recentGroups = useMemo(() => {
    const todayD = parseLocalDate(localToday());
    const weekStart = deriveWeekStart(programState, todayD);
    const lastWeekStart = addDays(weekStart, -7);
    const groups = [
      { label: 'This week', rows: [] },
      { label: 'Last week', rows: [] },
      { label: 'Earlier', rows: [] },
    ];
    recentCards.forEach((c) => {
      const d = parseLocalDate(c?.card_date);
      if (!d) return;
      if (d >= weekStart) groups[0].rows.push(c);
      else if (d >= lastWeekStart) groups[1].rows.push(c);
      else groups[2].rows.push(c);
    });
    return groups.filter((g) => g.rows.length > 0);
  }, [recentCards, programState]);

  const hairline = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const skeletonTone = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const cardSurface = {
    backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
    borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : colors.border,
  };

  const askCoach = (seed) => navigation.navigate('Coach', { seed });

  const toggleExpanded = (key) =>
    setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }));

  // ── Renderers ──

  const renderStatusPill = (card) => {
    if (card?.status === 'done') {
      // Gold as accent only (border + text) — no gold fill outside the hero CTA.
      return (
        <View style={[styles.statusPill, { borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(212,175,55,0.5)' }]}>
          <Ionicons name="checkmark-circle" size={12} color={GOLD} style={{ marginRight: space.xs }} />
          <Text style={[styles.statusPillText, { color: GOLD }]}>Done</Text>
        </View>
      );
    }
    if (card?.status === 'skipped') {
      return (
        <View style={[styles.statusPill, { borderWidth: StyleSheet.hairlineWidth, borderColor: hairline, opacity: 0.6 }]}>
          <Text style={[styles.statusPillText, { color: colors.textSecondary }]}>Skipped</Text>
        </View>
      );
    }
    // Planned but the day has passed — quietly missed, never scolding.
    return (
      <View style={[styles.statusPill, { borderWidth: StyleSheet.hairlineWidth, borderColor: hairline }]}>
        <Text style={[styles.statusPillText, { color: colors.textSecondary }]}>Missed</Text>
      </View>
    );
  };

  const renderRecentRow = (card, i, rows) => {
    const key = card?.id || `${card?.card_date}-${i}`;
    const expanded = !!expandedIds[key];
    const type_ = typeof card?.workout_type === 'string' ? card.workout_type : null;
    const exercises = Array.isArray(card?.exercises) ? card.exercises : [];
    return (
      <PressableScale
        key={key}
        onPress={() => toggleExpanded(key)}
        style={[styles.recentRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }]}
      >
        <View style={styles.recentRowTop}>
          <Text style={[styles.recentDate, { color: colors.textSecondary }]}>
            {fmtDayLabel(card?.card_date)}
          </Text>
          <Text style={[styles.recentTitle, { color: colors.text }]} numberOfLines={1}>
            {card?.title || 'Session'}
          </Text>
          {type_ ? (
            <View style={styles.recentTypeChip}>
              <Ionicons
                name={AGENT_TYPE_ICONS[type_] || 'clipboard-outline'}
                size={10}
                color={GOLD}
                style={{ marginRight: 3 }}
              />
              <Text style={styles.recentTypeChipText}>{type_}</Text>
            </View>
          ) : null}
          {renderStatusPill(card)}
        </View>
        {expanded && exercises.length > 0 && (
          <View style={styles.recentExercises}>
            {exercises.map((ex, j) => {
              if (!ex || typeof ex !== 'object') return null;
              const name = typeof ex.name === 'string' ? ex.name : 'Exercise';
              const logged = formatLogged(ex.logged);
              return (
                <View key={`${name}-${j}`} style={styles.recentExerciseRow}>
                  <Text style={[styles.recentExerciseName, { color: colors.text }]} numberOfLines={1}>
                    {name}
                  </Text>
                  {logged ? (
                    <Text style={[styles.recentExerciseLogged, { color: GOLD }]}>{logged}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
        {expanded && exercises.length === 0 && (
          <Text style={[styles.recentEmptyDetail, { color: colors.textSecondary }]}>
            No exercise detail on this one.
          </Text>
        )}
      </PressableScale>
    );
  };

  // Hero-shaped skeleton + strip placeholder while agent data loads. Subtle
  // pulsing opacity — never an ActivityIndicator on an empty layout.
  const renderSkeleton = () => (
    <SkeletonPulse>
      <View style={[styles.heroCard, cardSurface]}>
        <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 110 }]} />
        <View style={[styles.skelBar, styles.skelBarTitle, { backgroundColor: skeletonTone }]} />
        <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 160 }]} />
        <View style={[styles.skelCta, { backgroundColor: skeletonTone }]} />
      </View>
      <View style={styles.weekStrip}>
        <View style={styles.weekRow}>
          {WEEKDAYS.map((w) => (
            <View key={w} style={styles.weekDay}>
              <View style={[styles.skelDot, { backgroundColor: skeletonTone }]} />
            </View>
          ))}
        </View>
      </View>
    </SkeletonPulse>
  );

  const intentText = weekEpisode?.outlook || weekEpisode?.summary || null;
  // The nearest goal renders in its own card above the hero; the intent card
  // shows only the episode outlook (goal line removed to avoid saying it twice).
  const showIntentCard = !!intentText;

  // Goal countdown: weeks when ≥14 days out, days when closer, "due" at 0.
  // Renders as a big right-side figure; gold when inside the final 2 weeks.
  const goalDaysLeft = (() => {
    const d = parseLocalDate(nearestGoal?.deadline);
    if (!d) return null;
    return daysBetween(startOfDay(new Date()), d);
  })();
  const goalCountdown =
    goalDaysLeft == null
      ? null
      : goalDaysLeft >= 14
        ? `${Math.floor(goalDaysLeft / 7)}w`
        : goalDaysLeft > 0
          ? `${goalDaysLeft}d`
          : 'due';
  const goalCountdownGold = goalDaysLeft != null && goalDaysLeft < 14; // <2 weeks
  // Tiny mono target chip next to the kicker — only when a target exists.
  const goalTargetLabel =
    nearestGoal?.target_value != null
      ? `${nearestGoal.metric != null ? `${nearestGoal.metric} ` : ''}${nearestGoal.target_value}`
      : null;

  // Quiet program band — hidden entirely when there's no active program.
  const showProgramBand =
    !!programState &&
    programState.current_week != null &&
    programState.program_length_weeks != null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 96, paddingTop: (insets?.top || 0) + space.md }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[GOLD]}
            tintColor={GOLD}
          />
        }
      >
        {/* PROGRAM BAND — quiet, not a card. Tappable: opens the plan's
            permanent home (PlanScreen). Sits above everything (programState
            is null while loading, so it never tops the skeleton). */}
        {showProgramBand && (
          <PressableScale
            style={styles.programBand}
            onPress={() => navigation.navigate('Plan')}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.programBandLine} numberOfLines={1}>
                <Text style={{ color: GOLD }}>
                  {`Week ${programState.current_week}/${programState.program_length_weeks}`}
                </Text>
                {programState.phase_name ? (
                  <Text style={{ color: colors.textSecondary }}>{` · ${programState.phase_name}`}</Text>
                ) : null}
              </Text>
              {programState.block_intent ? (
                <Text
                  style={[styles.programBandIntent, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {programState.block_intent}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
          </PressableScale>
        )}

        {!agentLoaded ? (
          renderSkeleton()
        ) : (
          <FadeSlideIn>
            {/* THE GOAL — slim banner: gold kicker + confident one-liner, with a
                big right-side countdown (or an "open-ended" tag when no deadline).
                Gold as text/accent only — no fill. Tap opens the Coach pre-seeded
                with a check-in about it. Hidden when no active goal. */}
            {nearestGoal && (
              <PressableScale
                style={[styles.goalCard, cardSurface]}
                onPress={() =>
                  navigation.navigate('Coach', {
                    seed: `Let's talk about my goal: "${nearestGoal.goal_text}" — how am I tracking and what should this week look like?`,
                  })
                }
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.goalKickerRow}>
                    <Text style={styles.goalKicker}>The goal</Text>
                    {goalTargetLabel ? (
                      <View style={[styles.goalTargetChip, { borderColor: hairline }]}>
                        <Text
                          style={[styles.goalTargetChipText, { color: colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {goalTargetLabel}
                        </Text>
                      </View>
                    ) : null}
                    {goalCountdown == null ? (
                      <Text style={[styles.goalOpenTag, { color: colors.textSecondary }]}>
                        open-ended
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[styles.goalText, { color: colors.text }]} numberOfLines={2}>
                    {nearestGoal.goal_text}
                  </Text>
                </View>
                {goalCountdown != null ? (
                  <View style={styles.goalCountdown}>
                    <Text
                      style={[
                        styles.goalCountdownValue,
                        { color: goalCountdownGold ? GOLD : colors.text },
                      ]}
                    >
                      {goalCountdown}
                    </Text>
                    <Text style={[styles.goalCountdownCaption, { color: colors.textSecondary }]}>
                      {goalDaysLeft > 0 ? 'to go' : 'now'}
                    </Text>
                  </View>
                ) : null}
              </PressableScale>
            )}

            {/* HERO — Today's session. Structured surface for DOING; the card dock
                and logging live in Coach, so every CTA routes there. */}
            <View
              style={[
                styles.heroCard,
                cardSurface,
                agentToday.card ? { borderColor: GOLD } : null,
              ]}
            >
              <Text style={styles.heroKicker}>Today's session</Text>
              {agentToday.card ? (
                <>
                  <View style={styles.heroTitleRow}>
                    <Text style={[styles.heroTitle, { flex: 1, color: colors.text }]} numberOfLines={2}>
                      {agentToday.card.title || 'Session'}
                    </Text>
                    {typeof agentToday.card.workout_type === 'string' ? (
                      <View style={styles.heroTypeChip}>
                        <Ionicons
                          name={AGENT_TYPE_ICONS[agentToday.card.workout_type] || 'clipboard-outline'}
                          size={11}
                          color={GOLD}
                          style={{ marginRight: space.xs }}
                        />
                        <Text style={styles.heroTypeChipText}>{agentToday.card.workout_type}</Text>
                      </View>
                    ) : null}
                  </View>
                  {(() => {
                    const exercises = Array.isArray(agentToday.card.exercises) ? agentToday.card.exercises : [];
                    const names = exercises
                      .map((ex) => (ex && typeof ex.name === 'string' ? ex.name : null))
                      .filter(Boolean);
                    const preview = names.slice(0, 4);
                    const est = estimateCardMinutes(agentToday.card);
                    // The WHY behind today — phase · week X/Y · Nw to goal.
                    // All caption/dim, one line; each bit only when derivable.
                    const whyBits = [];
                    if (typeof programState?.phase_name === 'string' && programState.phase_name) {
                      whyBits.push(programState.phase_name);
                    }
                    if (
                      programState?.current_week != null &&
                      programState?.program_length_weeks != null
                    ) {
                      whyBits.push(
                        `Week ${programState.current_week}/${programState.program_length_weeks}`,
                      );
                    }
                    const goalWeeks = weeksLeft(nearestGoal?.deadline);
                    if (goalWeeks != null && goalWeeks > 0) {
                      whyBits.push(`${Math.max(1, Math.round(goalWeeks))}w to goal`);
                    }
                    return (
                      <>
                        <Text style={[styles.heroMeta, { color: colors.textSecondary }]}>
                          {exercises.length} exercise{exercises.length === 1 ? '' : 's'}
                          {est ? ` · ~${est} min` : ''}
                        </Text>
                        {preview.length > 0 && (
                          <Text style={[styles.heroPreview, { color: colors.textSecondary }]} numberOfLines={2}>
                            {preview.join(' · ')}
                            {names.length > preview.length ? `  +${names.length - preview.length} more` : ''}
                          </Text>
                        )}
                        {whyBits.length > 0 && (
                          <Text
                            style={[styles.heroWhyLine, { color: colors.textSecondary }]}
                            numberOfLines={1}
                          >
                            {whyBits.join(' · ')}
                          </Text>
                        )}
                      </>
                    );
                  })()}
                  {agentToday.card.status === 'done' ? (
                    <View style={styles.heroDoneRow}>
                      <Ionicons name="checkmark-circle" size={18} color={GOLD} style={{ marginRight: 6 }} />
                      <Text style={styles.heroDoneText}>Done — nice work</Text>
                    </View>
                  ) : (
                    <>
                      <PressableScale
                        onPress={() => navigation.navigate('Coach', { openTodayCard: true })}
                        hapticStyle="medium"
                      >
                        {/* THE one gold-filled element on this screen. */}
                        <LinearGradient
                          colors={[GOLD, '#BF953F']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 0, y: 1 }}
                          style={styles.heroCta}
                        >
                          <Ionicons name="play" size={18} color="#1A1A1A" />
                          <Text style={styles.heroCtaText}>Start today's session</Text>
                        </LinearGradient>
                      </PressableScale>
                      {/* Quiet hero footer — tiny ghost asks that pre-seed the
                          Coach composer; nothing auto-sends. */}
                      <View style={styles.heroAskRow}>
                        {HERO_ASKS.map((qa) => (
                          <PressableScale
                            key={qa.label}
                            onPress={() => askCoach(qa.seed)}
                            style={[styles.heroAskChip, { borderColor: hairline }]}
                          >
                            <Text style={[styles.heroAskChipText, { color: colors.textSecondary }]}>
                              {qa.label}
                            </Text>
                          </PressableScale>
                        ))}
                      </View>
                    </>
                  )}
                </>
              ) : agentToday.todayIsRest ? (
                <>
                  <Text style={[styles.heroTitle, { color: colors.text }]}>Rest day</Text>
                  <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
                    Recovery is part of the plan. Nothing to do here — walk, stretch, eat well.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={[styles.heroTitle, { color: colors.text }]}>
                    {agentToday.todayFocusLabel ? `${agentToday.todayFocusLabel} day` : 'No session yet'}
                  </Text>
                  <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
                    {agentToday.todayFocusLabel
                      ? 'Your plan calls for training today — the coach can build it in seconds.'
                      : 'Ask the coach to put together a session that fits today.'}
                  </Text>
                  <PressableScale
                    onPress={() => navigation.navigate('Coach')}
                    hapticStyle="medium"
                  >
                    {/* THE one gold-filled element on this screen. */}
                    <LinearGradient
                      colors={[GOLD, '#BF953F']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 0, y: 1 }}
                      style={styles.heroCta}
                    >
                      <Ionicons name="construct-outline" size={18} color="#1A1A1A" />
                      <Text style={styles.heroCtaText}>Build today's session</Text>
                    </LinearGradient>
                  </PressableScale>
                </>
              )}
            </View>

            {/* WEEK STRIP — done (gold ring + gold check), today (gold ring),
                upcoming (muted), rest (dimmer). Gold as accent, never a fill. */}
            {/* (The "Week X · phase" caption moved to the program band up top.) */}
            <View style={styles.weekStrip}>
              <View style={styles.weekRow}>
                {agentToday.days.map((day) => (
                  <View key={day.ymd} style={[styles.weekDay, day.rest && !day.done && { opacity: 0.35 }]}>
                    <Text style={[styles.weekDayLetter, { color: day.isToday ? GOLD : colors.textSecondary }]}>
                      {WEEKDAYS[day.date.getDay()][0]}
                    </Text>
                    <View
                      style={[
                        styles.weekDot,
                        day.done
                          ? { borderColor: GOLD, borderWidth: 2, backgroundColor: 'transparent' }
                          : day.isToday
                            ? { borderColor: GOLD, borderWidth: 2, backgroundColor: 'transparent' }
                            : {
                                borderColor: hairline,
                                backgroundColor: 'transparent',
                              },
                      ]}
                    >
                      {day.done ? (
                        <Ionicons name="checkmark" size={14} color={GOLD} />
                      ) : (
                        <Text style={[styles.weekDotText, { color: day.isToday ? GOLD : colors.textSecondary }]}>
                          {day.date.getDate()}
                        </Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            </View>

            {/* THIS WEEK'S INTENT — the coach's weekly outlook only (the nearest
                goal now lives in its own card above the hero). Hidden when empty. */}
            {showIntentCard && (
              <View style={[styles.intentCard, cardSurface]}>
                <Text style={styles.sectionKicker}>This week's intent</Text>
                <Text style={[styles.intentText, { color: colors.text }]}>{intentText}</Text>
              </View>
            )}

            {/* RECENT SESSIONS — last 14 days of cards before today; tap to expand. */}
            <View style={[styles.recentCard, cardSurface]}>
              <Text style={styles.sectionKicker}>Recent sessions</Text>
              {recentGroups.length === 0 ? (
                <Text style={[styles.recentEmpty, { color: colors.textSecondary }]}>
                  Finished sessions will show up here.
                </Text>
              ) : (
                recentGroups.map((group) => (
                  <View key={group.label}>
                    <Text style={[styles.recentGroupHeader, { color: colors.textSecondary }]}>
                      {group.label}
                    </Text>
                    {group.rows.map((card, i, rows) => renderRecentRow(card, i, rows))}
                  </View>
                ))
              )}
            </View>
          </FadeSlideIn>
        )}
      </ScrollView>

      {/* COACH DOCK — pinned pill; conversation is where the plan CHANGES.
          Card bg + hairline border; gold lives only in the icon/chevron. */}
      <PressableScale
        style={[styles.coachDock, cardSurface]}
        onPress={() => navigation.navigate('Coach')}
      >
        <View style={styles.coachDockIcon}>
          <Ionicons name="chatbubbles" size={18} color={GOLD} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.coachDockTitle, { color: colors.text }]}>Ask coach</Text>
          <Text style={[styles.coachDockSub, { color: colors.textSecondary }]} numberOfLines={1}>
            Change today · swap an exercise · short on time
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={GOLD} />
      </PressableScale>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: screenPadding,
  },
  // ---- Skeleton ----
  skelBar: {
    height: 12,
    borderRadius: radius.card / 2,
    marginBottom: space.md,
  },
  skelBarTitle: {
    height: 20,
    width: '70%',
  },
  skelCta: {
    height: 48,
    borderRadius: radius.card,
    marginTop: space.sm,
  },
  skelDot: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
  },
  // ---- Hero ----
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
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginBottom: space.xs,
  },
  heroTitle: {
    fontSize: 20, // between type.heading (18) and type.title (24) — intentional
    fontWeight: '700',
  },
  heroTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: GOLD,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
  },
  heroTypeChipText: {
    color: GOLD,
    fontSize: 10, // micro chip type — below token scale
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  heroMeta: {
    fontSize: 13, // small meta — between caption (12) and label (14)
    fontWeight: '600',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  heroPreview: {
    fontSize: 13, // small meta — between caption (12) and label (14)
    lineHeight: 19,
    marginTop: space.xs,
  },
  heroWhyLine: {
    ...type.caption,
    marginTop: space.sm,
    opacity: 0.9,
  },
  heroSub: {
    ...type.label,
    fontWeight: '400',
    letterSpacing: 0,
    lineHeight: 20,
    marginTop: 2,
  },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderRadius: radius.card,
    paddingVertical: space.lg,
    marginTop: space.lg,
    shadowColor: GOLD,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  heroCtaText: {
    color: '#1A1A1A',
    fontSize: 15, // CTA type — between label (14) and body (16)
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  heroDoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: space.lg,
  },
  heroDoneText: {
    ...type.label,
    fontWeight: '700',
    letterSpacing: 0,
    color: GOLD,
  },
  heroAskRow: {
    flexDirection: 'row',
    gap: space.sm,
    marginTop: space.md,
  },
  heroAskChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 5,
    backgroundColor: 'transparent',
  },
  heroAskChipText: {
    fontSize: 11, // micro ghost chip — below token scale
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  // ---- Program band ----
  programBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginBottom: space.lg,
  },
  programBandLine: {
    ...type.label,
  },
  programBandIntent: {
    ...type.caption,
    marginTop: 2,
  },
  // ---- The goal (slim banner) ----
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    marginBottom: space.lg,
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
  goalTargetChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  goalTargetChipText: {
    fontSize: 10, // micro chip type — below token scale
    fontWeight: '600',
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  goalOpenTag: {
    fontSize: 11, // micro tag — below token scale
    fontWeight: '500',
    letterSpacing: 0.4,
  },
  goalText: {
    ...type.heading,
    lineHeight: 24,
  },
  goalCountdown: {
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
  // ---- Week strip ----
  weekStrip: {
    marginBottom: space.lg,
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
  // ---- Section shells ----
  sectionKicker: {
    ...type.caption,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: GOLD,
    marginBottom: space.sm,
  },
  // ---- This week's intent ----
  intentCard: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: space.lg,
    marginBottom: space.lg,
  },
  intentText: {
    ...type.label,
    fontWeight: '400',
    letterSpacing: 0,
    lineHeight: 21,
  },
  // ---- Recent sessions ----
  recentCard: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: space.lg,
    marginBottom: space.lg,
  },
  recentGroupHeader: {
    fontSize: 11, // micro group header — below token scale
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    opacity: 0.7,
    marginTop: space.md,
    marginBottom: 2,
  },
  recentRow: {
    paddingVertical: space.md,
  },
  recentRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  recentDate: {
    ...type.caption,
    fontWeight: '600',
    width: 74,
    fontVariant: ['tabular-nums'],
  },
  recentTitle: {
    flex: 1,
    ...type.label,
    letterSpacing: 0,
  },
  recentTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.5)',
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  recentTypeChipText: {
    color: GOLD,
    fontSize: 9, // micro chip type — below token scale
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10, // micro pill type — below token scale
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  recentExercises: {
    marginTop: space.sm,
    marginLeft: 82, // recentDate width (74) + row gap (8) — alignment constant
  },
  recentExerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingVertical: 3,
  },
  recentExerciseName: {
    flex: 1,
    fontSize: 13, // small meta — between caption (12) and label (14)
  },
  recentExerciseLogged: {
    ...type.caption,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  recentEmptyDetail: {
    marginTop: space.sm,
    marginLeft: 82, // aligns with expanded exercise list
    ...type.caption,
    fontStyle: 'italic',
  },
  recentEmpty: {
    fontSize: 13, // small meta — between caption (12) and label (14)
    lineHeight: 19,
  },
  // ---- Coach dock ----
  coachDock: {
    position: 'absolute',
    left: screenPadding,
    right: screenPadding,
    bottom: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    gap: space.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  coachDockIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachDockTitle: {
    ...type.label,
    fontWeight: '700',
    letterSpacing: 0,
  },
  coachDockSub: {
    fontSize: 11, // micro dock subtitle — below token scale
    marginTop: 1,
  },
});

export default TrainingScreen;
