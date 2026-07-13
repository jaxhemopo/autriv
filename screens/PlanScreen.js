// screens/PlanScreen.js
//
// "Your plan" — the plan's permanent home. Read-only, structured surface:
// the goal, the phase timeline, this week's split, the coach's reasoning,
// and what's coming up. Conversation is where the plan CHANGES — the footer
// row routes to Coach with a seeded review prompt.
//
// Design foundation (mirrors TrainingScreen.js exactly):
//   - Colors from useTheme() (colors + isDarkMode) + the shared GOLD constant;
//     hairline / skeletonTone / cardSurface derived the same way.
//   - Sections are CARDS: card bg, 1px border, radius.card, space.lg padding,
//     small gold uppercase kickers, hairline row dividers inside cards.
//   - Gold is TEXT/accent only (kickers, rings, NOW/TODAY tags, countdowns)
//     plus the PlanReveal-style thin gold left rule on the reasoning card.
//   - Motion: FadeSlideIn per section (staggered), SkeletonPulse while loading,
//     PressableScale + light haptic on every tappable.
//   - Null-safe everywhere: a missing table / RLS deny / network failure
//     renders a quiet empty state for that section — the screen never crashes.

import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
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

// ── Motion primitives (mirrors TrainingScreen.js / StatsScreen.js) ──────────

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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

// Content entrance once data arrives; optional delay so sections stagger in.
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

const STAGGER_MS = 40;

// ── Date helpers (local, never UTC — matches TrainingScreen) ─────────────────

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

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "17 Aug" from a YYYY-MM-DD-ish string; null when unparseable.
const fmtShortDate = (s) => {
  const d = parseLocalDate(s);
  if (!d) return null;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

// Days until a YYYY-MM-DD deadline (negative when past). Null on garbage.
const goalDaysLeft = (deadline) => {
  const d = parseLocalDate(deadline);
  if (!d) return null;
  return daysBetween(startOfDay(new Date()), d);
};

// ── Small value helpers ───────────────────────────────────────────────────────

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const titleCase = (s) => {
  const str = String(s || '').trim();
  return str.length > 0 ? str.charAt(0).toUpperCase() + str.slice(1) : str;
};

// split slots may be strings ("Push", "rest") or objects ({ focus: 'Push' }).
const slotLabel = (slot) => {
  if (slot == null) return null;
  if (typeof slot === 'string') return slot;
  if (typeof slot === 'object') {
    return slot.focus || slot.name || slot.title || slot.label || slot.type || null;
  }
  return String(slot);
};

// Card-type chip icons — kept in sync with TrainingScreen / CoachScreen.
const AGENT_TYPE_ICONS = {
  strength: 'barbell-outline',
  mobility: 'body-outline',
  'rehab-prehab': 'bandage-outline',
  conditioning: 'walk-outline',
};

// ── Phase-range derivation ────────────────────────────────────────────────────
// phases jsonb rows may carry explicit ranges (start_week/end_week or a weeks
// count) — honor those first, walking a cursor for count-only phases. When a
// phase says nothing, fall back to an equal division of program_length_weeks.
// Rows without any derivable range keep null bounds (rendered without a
// "Weeks a–b" caption, and skipped by range-based current-phase matching).

const derivePhaseRanges = (phases, totalWeeks) => {
  let cursor = 1;
  return phases.map((p, i) => {
    const explicitStart = toNum(p?.start_week ?? p?.week_start ?? p?.from_week);
    const explicitEnd = toNum(p?.end_week ?? p?.week_end ?? p?.to_week);
    const weeksCount = toNum(p?.weeks ?? p?.length_weeks ?? p?.duration_weeks);
    let start = null;
    let end = null;
    if (explicitStart != null && explicitEnd != null) {
      start = explicitStart;
      end = explicitEnd;
    } else if (explicitStart != null && weeksCount != null) {
      start = explicitStart;
      end = explicitStart + weeksCount - 1;
    } else if (weeksCount != null && weeksCount > 0) {
      start = cursor;
      end = cursor + weeksCount - 1;
    } else if (totalWeeks != null) {
      // Equal division: phase i of n covers weeks (i·n/total .. (i+1)·n/total].
      const per = totalWeeks / phases.length;
      start = Math.floor(i * per) + 1;
      end = Math.max(start, Math.floor((i + 1) * per));
    }
    if (end != null) cursor = end + 1;
    return { ...p, rangeStart: start, rangeEnd: end };
  });
};

const rangeLabel = (p) => {
  if (p.rangeStart == null || p.rangeEnd == null) return null;
  return p.rangeStart === p.rangeEnd
    ? `Week ${p.rangeStart}`
    : `Weeks ${p.rangeStart}–${p.rangeEnd}`;
};

const PlanScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets() || { top: 0, bottom: 0, left: 0, right: 0 };
  const { colors, isDarkMode } = useTheme();

  const [programState, setProgramState] = useState(null); // active agent_program_state row
  const [nearestGoal, setNearestGoal] = useState(null); // nearest-deadline active goal
  const [upcomingCards, setUpcomingCards] = useState([]); // today .. today+6
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const todayYmd = localToday();
    const todayD = parseLocalDate(todayYmd);

    await Promise.all([
      // Active program state — same active-row pick as TrainingScreen.
      (async () => {
        try {
          const { data, error } = await supabase.from('agent_program_state').select('*');
          if (error) {
            console.warn('[PlanScreen] agent_program_state fetch error:', error.message);
          } else {
            const rows = Array.isArray(data) ? data : [];
            setProgramState(
              rows.find(
                (r) => r && (r.active === true || r.is_active === true || r.status === 'active'),
              ) ||
                rows[0] ||
                null,
            );
          }
        } catch (err) {
          console.warn('[PlanScreen] agent_program_state fetch threw:', err?.message || err);
        }
      })(),
      // Active goals — nearest dated deadline first, open-ended as fallback.
      (async () => {
        try {
          const { data, error } = await supabase
            .from('agent_goals')
            .select('goal_text, deadline, metric, target_value')
            .eq('status', 'active')
            .order('deadline', { ascending: true })
            .limit(6);
          if (error) {
            console.warn('[PlanScreen] agent_goals fetch error:', error.message);
          } else {
            const rows = Array.isArray(data) ? data : [];
            setNearestGoal(
              rows.find((g) => g && g.goal_text && goalDaysLeft(g.deadline) != null) ||
                rows.find((g) => g && g.goal_text) ||
                null,
            );
          }
        } catch (err) {
          console.warn('[PlanScreen] agent_goals fetch threw:', err?.message || err);
        }
      })(),
      // Upcoming — this week's remaining cards, today through today+6.
      (async () => {
        try {
          const { data, error } = await supabase
            .from('agent_workout_cards')
            .select('*')
            .gte('card_date', todayYmd)
            .lte('card_date', toLocalYMD(addDays(todayD, 6)))
            .order('card_date', { ascending: true });
          if (error) {
            console.warn('[PlanScreen] agent_workout_cards fetch error:', error.message);
          } else {
            setUpcomingCards(Array.isArray(data) ? data : []);
          }
        } catch (err) {
          console.warn('[PlanScreen] agent_workout_cards fetch threw:', err?.message || err);
        }
      })(),
    ]);

    setLoaded(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // ── Derived plan view-model ──
  const plan = useMemo(() => {
    const totalWeeks = toNum(programState?.program_length_weeks);
    const currentWeek = toNum(programState?.current_week);

    // Phases: filter to objects, sort by 1-based phase_index when present.
    const rawPhases = Array.isArray(programState?.phases)
      ? programState.phases.filter((p) => p && typeof p === 'object')
      : [];
    const sorted = [...rawPhases].sort(
      (a, b) => (toNum(a?.phase_index) ?? 0) - (toNum(b?.phase_index) ?? 0),
    );
    const phases = derivePhaseRanges(sorted, totalWeeks != null && totalWeeks > 0 ? totalWeeks : null);

    // Current phase: match current_week against derived ranges first; if no
    // range contains it, fall back to equal division of the program length.
    let currentPhaseIdx = null;
    if (currentWeek != null && phases.length > 0) {
      const hit = phases.findIndex(
        (p) => p.rangeStart != null && p.rangeEnd != null && currentWeek >= p.rangeStart && currentWeek <= p.rangeEnd,
      );
      if (hit >= 0) {
        currentPhaseIdx = hit;
      } else if (totalWeeks != null && totalWeeks > 0) {
        currentPhaseIdx = Math.max(
          0,
          Math.min(phases.length - 1, Math.floor(((currentWeek - 1) / totalWeeks) * phases.length)),
        );
      }
    }

    // This week: split as Day 1..N, today's index from the week anchor.
    const split = Array.isArray(programState?.split)
      ? programState.split.filter((s) => slotLabel(s))
      : [];
    const anchor = parseLocalDate(programState?.week_anchor_date);
    let todaySplitIdx = null;
    if (anchor && split.length > 0) {
      const diff = daysBetween(anchor, parseLocalDate(localToday()));
      todaySplitIdx = ((diff % split.length) + split.length) % split.length;
    }

    return { totalWeeks, currentWeek, phases, currentPhaseIdx, split, todaySplitIdx };
  }, [programState]);

  // Upcoming = still-actionable cards in the window (done/skipped drop out).
  const remainingCards = useMemo(
    () => upcomingCards.filter((c) => c && c.status !== 'done' && c.status !== 'skipped'),
    [upcomingCards],
  );

  const hairline = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const skeletonTone = isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const cardSurface = {
    backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
    borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : colors.border,
  };
  const rowDivider = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline };

  const goBack = () => {
    if (typeof navigation?.goBack === 'function') navigation.goBack();
  };

  const openCoach = (seed) => {
    if (typeof navigation?.navigate !== 'function') return;
    navigation.navigate('Coach', { seed });
  };

  // ── (a) GOAL hero — Training's goal-banner treatment + metric/target chip
  //        + deadline date + countdown stack. Hidden when no active goal. ──

  const renderGoalHero = () => {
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
    const deadlineDate = fmtShortDate(nearestGoal.deadline);
    const targetLabel =
      nearestGoal.target_value != null
        ? `${nearestGoal.metric != null ? `${nearestGoal.metric} ` : ''}${nearestGoal.target_value}`
        : null;
    return (
      <PressableScale
        style={[styles.goalCard, cardSurface]}
        onPress={() =>
          openCoach(
            `Let's talk about my goal: "${nearestGoal.goal_text}" — how does the plan get me there?`,
          )
        }
      >
        <View style={{ flex: 1 }}>
          <View style={styles.goalKickerRow}>
            <Text style={styles.goalKicker}>The goal</Text>
            {targetLabel ? (
              <View style={[styles.goalTargetChip, { borderColor: hairline }]}>
                <Text
                  style={[styles.goalTargetChipText, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {targetLabel}
                </Text>
              </View>
            ) : null}
            {countdown == null ? (
              <Text style={[styles.goalOpenTag, { color: colors.textSecondary }]}>open-ended</Text>
            ) : null}
          </View>
          <Text style={[styles.goalText, { color: colors.text }]} numberOfLines={3}>
            {nearestGoal.goal_text}
          </Text>
          {deadlineDate ? (
            <Text style={[styles.goalDeadline, { color: colors.textSecondary }]}>
              {`Deadline ${deadlineDate}`}
            </Text>
          ) : null}
        </View>
        {countdown != null ? (
          <View style={styles.goalCountdown}>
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

  // ── (b) PHASE TIMELINE — vertical rows: 32px gold index rings (filled-check
  //        for past, gold ring + NOW tag for current, faint for future). ──

  const renderPhaseRow = (p, i) => {
    const isPast = plan.currentPhaseIdx != null && i < plan.currentPhaseIdx;
    const isNow = plan.currentPhaseIdx != null && i === plan.currentPhaseIdx;
    const weeks = rangeLabel(p);
    const name = typeof p.phase_name === 'string' && p.phase_name ? titleCase(p.phase_name) : `Phase ${i + 1}`;
    const intent = typeof p.block_intent === 'string' && p.block_intent ? p.block_intent : null;
    return (
      <View
        key={`${name}-${i}`}
        style={[styles.phaseRow, i > 0 && rowDivider, !isPast && !isNow && plan.currentPhaseIdx != null && { opacity: 0.45 }]}
      >
        <View
          style={[
            styles.phaseDot,
            isPast || isNow
              ? { borderColor: GOLD, borderWidth: 2, backgroundColor: 'transparent' }
              : { borderColor: hairline, backgroundColor: 'transparent' },
          ]}
        >
          {isPast ? (
            <Ionicons name="checkmark" size={14} color={GOLD} />
          ) : (
            <Text
              style={[styles.phaseDotText, { color: isNow ? GOLD : colors.textSecondary }]}
            >
              {toNum(p.phase_index) ?? i + 1}
            </Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.phaseNameRow}>
            <Text style={[styles.phaseName, { color: colors.text }]} numberOfLines={1}>
              {name}
            </Text>
            {isNow ? (
              <View style={styles.nowTag}>
                <Text style={styles.nowTagText}>NOW</Text>
              </View>
            ) : null}
          </View>
          {intent ? (
            <Text style={[styles.phaseIntent, { color: colors.textSecondary }]} numberOfLines={2}>
              {intent}
            </Text>
          ) : null}
          {weeks ? (
            <Text style={[styles.phaseWeeks, { color: colors.textSecondary }]}>{weeks}</Text>
          ) : null}
        </View>
      </View>
    );
  };

  const renderPhaseTimeline = () => (
    <View style={[styles.sectionCard, cardSurface]}>
      <Text style={styles.sectionKicker}>Phase timeline</Text>
      {plan.phases.length === 0 ? (
        <Text style={[styles.emptyLine, { color: colors.textSecondary }]}>
          No phases mapped yet — the coach lays these out as the plan takes shape.
        </Text>
      ) : (
        plan.phases.map(renderPhaseRow)
      )}
    </View>
  );

  // ── (c) THIS WEEK — split as Day 1..N chips, today bolded with a gold ring
  //        (Training's week-strip vocabulary), "Week X of Y" beside the kicker. ──

  const renderThisWeek = () => {
    const weekBadge =
      plan.currentWeek != null && plan.totalWeeks != null
        ? `Week ${plan.currentWeek} of ${plan.totalWeeks}`
        : null;
    return (
      <View style={[styles.sectionCard, cardSurface]}>
        <View style={styles.sectionKickerRow}>
          <Text style={[styles.sectionKicker, { marginBottom: 0 }]}>This week</Text>
          {weekBadge ? (
            <Text style={[styles.weekBadge, { color: colors.textSecondary }]}>{weekBadge}</Text>
          ) : null}
        </View>
        {plan.split.length === 0 ? (
          <Text style={[styles.emptyLine, { color: colors.textSecondary }]}>
            No weekly split on file yet — ask the coach to set one.
          </Text>
        ) : (
          <View style={styles.splitRow}>
            {plan.split.map((slot, i) => {
              const isToday = plan.todaySplitIdx === i;
              return (
                <View
                  key={`${slotLabel(slot)}-${i}`}
                  style={[
                    styles.splitChip,
                    { borderColor: isToday ? GOLD : hairline },
                    isToday && { borderWidth: 2 },
                  ]}
                >
                  <Text style={[styles.splitChipDay, { color: colors.textSecondary }]}>
                    {`Day ${i + 1}`}
                  </Text>
                  <View style={styles.splitChipFocusRow}>
                    <Text
                      style={[
                        styles.splitChipText,
                        { color: colors.text },
                        isToday && { fontWeight: '700', color: GOLD },
                      ]}
                      numberOfLines={1}
                    >
                      {titleCase(slotLabel(slot))}
                    </Text>
                    {isToday ? (
                      <View style={styles.todayTag}>
                        <Text style={styles.todayTagText}>TODAY</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  // ── (d) COACH'S REASONING — coach_rationale in the italic quoted card with
  //        the PlanReveal thin gold left rule. Hidden when empty. ──

  const renderReasoning = () => {
    const rationale =
      typeof programState?.coach_rationale === 'string' && programState.coach_rationale.trim()
        ? programState.coach_rationale.trim()
        : null;
    if (!rationale) return null;
    return (
      <View style={[styles.sectionCard, styles.reasoningCard, cardSurface]}>
        <Text style={styles.sectionKicker}>Coach's reasoning</Text>
        <Text style={[styles.reasoningText, { color: colors.text }]}>{`“${rationale}”`}</Text>
      </View>
    );
  };

  // ── (e) UPCOMING — this week's remaining cards as compact rows. ──

  const renderUpcomingRow = (card, i) => {
    const d = parseLocalDate(card?.card_date);
    const isToday = card?.card_date === localToday();
    const dayLabel = isToday ? 'Today' : d ? WEEKDAYS[d.getDay()] : '';
    const type_ = typeof card?.workout_type === 'string' ? card.workout_type : null;
    const exercises = Array.isArray(card?.exercises) ? card.exercises : [];
    return (
      <View key={card?.id || `${card?.card_date}-${i}`} style={[styles.upcomingRow, i > 0 && rowDivider]}>
        <Text
          style={[styles.upcomingDay, { color: isToday ? GOLD : colors.textSecondary }]}
        >
          {dayLabel}
        </Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.upcomingTitle, { color: colors.text }]} numberOfLines={1}>
            {card?.title || 'Session'}
          </Text>
          {exercises.length > 0 ? (
            <Text style={[styles.upcomingMeta, { color: colors.textSecondary }]}>
              {`${exercises.length} exercise${exercises.length === 1 ? '' : 's'}`}
            </Text>
          ) : null}
        </View>
        {type_ ? (
          <View style={styles.upcomingTypeChip}>
            <Ionicons
              name={AGENT_TYPE_ICONS[type_] || 'clipboard-outline'}
              size={10}
              color={GOLD}
              style={{ marginRight: 3 }}
            />
            <Text style={styles.upcomingTypeChipText}>{type_}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  const renderUpcoming = () => (
    <View style={[styles.sectionCard, cardSurface]}>
      <Text style={styles.sectionKicker}>Upcoming</Text>
      {remainingCards.length === 0 ? (
        <Text style={[styles.emptyLine, { color: colors.textSecondary }]}>
          Nothing else scheduled this week — the coach builds each day as it comes.
        </Text>
      ) : (
        remainingCards.map(renderUpcomingRow)
      )}
    </View>
  );

  // ── (f) Footer ghost row — conversation is where the plan changes. ──

  const renderFooter = () => (
    <PressableScale
      style={styles.footerRow}
      onPress={() =>
        openCoach('Can we review my plan? I want to talk through the structure.')
      }
    >
      <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.textSecondary} />
      <Text style={[styles.footerRowText, { color: colors.textSecondary }]}>
        Want to change something? Talk it through with your coach
      </Text>
      <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
    </PressableScale>
  );

  // ── Loading skeleton: goal-banner stub + two section-card stubs, pulsing ──

  const renderSkeleton = () => (
    <SkeletonPulse>
      <View style={[styles.goalCard, cardSurface]}>
        <View style={{ flex: 1 }}>
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 90 }]} />
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: '80%', marginBottom: 0 }]} />
        </View>
      </View>
      {[0, 1].map((s) => (
        <View key={s} style={[styles.sectionCard, cardSurface]}>
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: 110 }]} />
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: '100%' }]} />
          <View style={[styles.skelBar, { backgroundColor: skeletonTone, width: '70%', marginBottom: 0 }]} />
        </View>
      ))}
    </SkeletonPulse>
  );

  const hasAnything = !!programState || !!nearestGoal || remainingCards.length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={{
          paddingTop: (insets?.top || 0) + space.md,
          paddingBottom: space.xl * 2,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header — back chevron + title. */}
        <View style={styles.headerRow}>
          <PressableScale style={[styles.backButton, { borderColor: hairline }]} onPress={goBack}>
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </PressableScale>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Your plan</Text>
        </View>

        {!loaded ? (
          renderSkeleton()
        ) : !hasAnything ? (
          <FadeSlideIn>
            <View style={[styles.sectionCard, cardSurface]}>
              <Text style={styles.sectionKicker}>Your plan</Text>
              <Text style={[styles.emptyLine, { color: colors.textSecondary }]}>
                No plan on file yet — your coach can build one in a short conversation.
              </Text>
            </View>
            {renderFooter()}
          </FadeSlideIn>
        ) : (
          <>
            <FadeSlideIn>{renderGoalHero()}</FadeSlideIn>
            <FadeSlideIn delay={STAGGER_MS}>{renderPhaseTimeline()}</FadeSlideIn>
            <FadeSlideIn delay={STAGGER_MS * 2}>{renderThisWeek()}</FadeSlideIn>
            <FadeSlideIn delay={STAGGER_MS * 3}>{renderReasoning()}</FadeSlideIn>
            <FadeSlideIn delay={STAGGER_MS * 4}>{renderUpcoming()}</FadeSlideIn>
            <FadeSlideIn delay={STAGGER_MS * 5}>{renderFooter()}</FadeSlideIn>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: screenPadding,
  },

  // ---- Header ----
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginBottom: space.lg,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...type.title,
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
  sectionKickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.sm,
  },
  weekBadge: {
    ...type.caption,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  emptyLine: {
    fontSize: 13, // small meta — between caption (12) and label (14)
    lineHeight: 19,
  },

  // ---- (a) Goal hero (TrainingScreen goal-banner recipe) ----
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    padding: space.lg,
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
  goalDeadline: {
    ...type.caption,
    marginTop: space.xs,
    fontVariant: ['tabular-nums'],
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

  // ---- (b) Phase timeline ----
  phaseRow: {
    flexDirection: 'row',
    gap: space.md,
    paddingVertical: space.md,
  },
  phaseDot: {
    width: 32, // Training's week-dot recipe
    height: 32,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseDotText: {
    ...type.caption,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  phaseNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  phaseName: {
    ...type.label,
    letterSpacing: 0,
    fontWeight: '700',
    flexShrink: 1,
  },
  nowTag: {
    borderWidth: 1,
    borderColor: GOLD,
    borderRadius: radius.pill,
    paddingHorizontal: space.xs + 2,
    paddingVertical: 1,
  },
  nowTagText: {
    fontSize: 9, // micro tag type — below token scale
    fontWeight: '700',
    color: GOLD,
    letterSpacing: 0.8,
  },
  phaseIntent: {
    ...type.caption,
    lineHeight: 17,
    marginTop: 2,
  },
  phaseWeeks: {
    fontSize: 11, // micro caption — below token scale
    fontWeight: '600',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
    marginTop: space.xs,
    opacity: 0.8,
  },

  // ---- (c) This week (PlanReveal split-chip vocabulary, theme-aware) ----
  splitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  splitChip: {
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  splitChipDay: {
    fontSize: 10, // micro chip label — below token scale
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  splitChipFocusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  splitChipText: {
    fontSize: 13, // small meta — between caption (12) and label (14)
    letterSpacing: 0.3,
  },
  todayTag: {
    borderWidth: 1,
    borderColor: GOLD,
    borderRadius: radius.pill,
    paddingHorizontal: space.xs + 2,
    paddingVertical: 1,
  },
  todayTagText: {
    fontSize: 9, // micro tag type — below token scale
    fontWeight: '700',
    color: GOLD,
    letterSpacing: 0.8,
  },

  // ---- (d) Coach's reasoning (PlanReveal rationale treatment) ----
  reasoningCard: {
    borderLeftWidth: 3,
    borderLeftColor: GOLD,
  },
  reasoningText: {
    ...type.label,
    fontWeight: '400',
    fontStyle: 'italic',
    letterSpacing: 0,
    lineHeight: 21,
  },

  // ---- (e) Upcoming ----
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.md,
  },
  upcomingDay: {
    ...type.caption,
    fontWeight: '600',
    width: 52,
  },
  upcomingTitle: {
    ...type.label,
    letterSpacing: 0,
  },
  upcomingMeta: {
    ...type.caption,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  upcomingTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.5)',
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  upcomingTypeChipText: {
    color: GOLD,
    fontSize: 9, // micro chip type — below token scale
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },

  // ---- (f) Footer ghost row ----
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: space.md,
  },
  footerRowText: {
    ...type.caption,
    fontWeight: '500',
  },

  // ---- Skeleton ----
  skelBar: {
    height: 12,
    borderRadius: radius.card / 2,
    marginBottom: space.md,
  },
});

export default PlanScreen;
