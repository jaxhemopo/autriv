// screens/TrainingScreen.js
//
// The agentic "Today" home for training. Structured surfaces for DOING,
// conversation for CHANGING: this screen shows the plan, today's session,
// this week's intent, and recent sessions; the Coach route is where the
// plan changes. All legacy library/generator/program surfaces are gone.
//
// Null-safe everywhere (CoachScreen/StatsScreen convention): missing tables /
// RLS deny / network degrade silently to empty sections, never a crash.

import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../supabaseClient';

const GOLD = '#D4AF37';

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

// ---- Quick-ask chips -----------------------------------------------------------
// Each seeds the Coach composer (CoachScreen consumes route.params.seed as a
// prefill — the athlete reviews and sends it themselves, never auto-sent).

const QUICK_ASKS = [
  {
    label: 'Short on time',
    seed: "I'm short on time today — can you compress today's session to 30 minutes?",
  },
  {
    label: 'Traveling',
    seed: "I'm traveling — hotel gym only, can you adapt today?",
  },
  {
    label: 'Feeling beat up',
    seed: "I'm feeling beat up today — should we go lighter?",
  },
  {
    label: 'Swap focus',
    seed: "Can we swap today's focus? Here's what I'd rather do: ",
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
            .select('goal_text, deadline')
            .eq('status', 'active')
            .order('deadline', { ascending: true })
            .limit(6);
          if (error) {
            console.warn('[TrainingScreen] agent_goals fetch error:', error.message);
          } else {
            const rows = Array.isArray(data) ? data : [];
            setNearestGoal(
              rows.find((g) => g && g.goal_text && weeksLeft(g.deadline) != null) || null,
            );
          }
        } catch (err) {
          console.warn('[TrainingScreen] agent_goals fetch threw:', err?.message || err);
        }
      })(),
    ]);

    setAgentLoaded(true);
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
  const cardSurface = {
    backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
    borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border,
  };

  const askCoach = (seed) => navigation.navigate('Coach', { seed });

  const toggleExpanded = (key) =>
    setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }));

  // ── Renderers ──

  const renderStatusPill = (card) => {
    if (card?.status === 'done') {
      return (
        <View style={[styles.statusPill, { backgroundColor: 'rgba(212,175,55,0.12)' }]}>
          <Ionicons name="checkmark-circle" size={12} color={GOLD} style={{ marginRight: 4 }} />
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
    const type = typeof card?.workout_type === 'string' ? card.workout_type : null;
    const exercises = Array.isArray(card?.exercises) ? card.exercises : [];
    return (
      <TouchableOpacity
        key={key}
        activeOpacity={0.7}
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
          {type ? (
            <View style={styles.recentTypeChip}>
              <Ionicons
                name={AGENT_TYPE_ICONS[type] || 'clipboard-outline'}
                size={10}
                color={GOLD}
                style={{ marginRight: 3 }}
              />
              <Text style={styles.recentTypeChipText}>{type}</Text>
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
      </TouchableOpacity>
    );
  };

  const intentText = weekEpisode?.outlook || weekEpisode?.summary || null;
  const goalWeeks = nearestGoal ? weeksLeft(nearestGoal.deadline) : null;
  const showIntentCard = !!intentText || !!nearestGoal;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 96, paddingTop: (insets?.top || 0) + 10 }}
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
        {/* HERO — Today's session. Structured surface for DOING; the card dock
            and logging live in Coach, so every CTA routes there. */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
              borderColor: agentToday.card
                ? GOLD
                : (isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border),
            },
          ]}
        >
          <Text style={styles.heroKicker}>Today's session</Text>
          {!agentLoaded ? (
            <Text style={[styles.heroSub, { color: colors.textSecondary }]}>Loading today…</Text>
          ) : agentToday.card ? (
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
                      style={{ marginRight: 4 }}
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
                  </>
                );
              })()}
              {agentToday.card.status === 'done' ? (
                <View style={styles.heroDoneRow}>
                  <Ionicons name="checkmark-circle" size={18} color={GOLD} style={{ marginRight: 6 }} />
                  <Text style={styles.heroDoneText}>Done — nice work</Text>
                </View>
              ) : (
                <TouchableOpacity onPress={() => navigation.navigate('Coach')} activeOpacity={0.85}>
                  <LinearGradient
                    colors={[GOLD, '#BF953F']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0, y: 1 }}
                    style={styles.heroCta}
                  >
                    <Ionicons name="play" size={18} color="#1A1A1A" />
                    <Text style={styles.heroCtaText}>Start today's session</Text>
                  </LinearGradient>
                </TouchableOpacity>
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
              <TouchableOpacity onPress={() => navigation.navigate('Coach')} activeOpacity={0.85}>
                <LinearGradient
                  colors={[GOLD, '#BF953F']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                  style={styles.heroCta}
                >
                  <Ionicons name="construct-outline" size={18} color="#1A1A1A" />
                  <Text style={styles.heroCtaText}>Build today's session</Text>
                </LinearGradient>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* WEEK STRIP — done ✓ (gold fill), today (gold ring), upcoming (muted), rest (dimmer) */}
        <View style={styles.weekStrip}>
          {agentToday.hasProgram && (programState?.current_week || programState?.phase_name) ? (
            <Text style={styles.weekLabel}>
              {programState?.current_week ? `Week ${programState.current_week}` : 'This week'}
              {programState?.phase_name ? ` · ${programState.phase_name}` : ''}
            </Text>
          ) : null}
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
                      ? { backgroundColor: GOLD, borderColor: GOLD }
                      : day.isToday
                        ? { borderColor: GOLD, borderWidth: 2, backgroundColor: 'transparent' }
                        : {
                            borderColor: isDarkMode ? 'rgba(255,255,255,0.15)' : colors.border,
                            backgroundColor: 'transparent',
                          },
                  ]}
                >
                  {day.done ? (
                    <Ionicons name="checkmark" size={14} color="#1A1A1A" />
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

        {/* QUICK-ASK CHIPS — one tap pre-seeds the Coach composer; nothing auto-sends. */}
        <View style={styles.chipWrap}>
          {QUICK_ASKS.map((qa) => (
            <TouchableOpacity
              key={qa.label}
              onPress={() => askCoach(qa.seed)}
              activeOpacity={0.75}
              style={[
                styles.chip,
                {
                  backgroundColor: isDarkMode ? 'rgba(212,175,55,0.08)' : 'rgba(212,175,55,0.1)',
                  borderColor: 'rgba(212,175,55,0.35)',
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.text }]}>{qa.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* THIS WEEK'S INTENT — the coach's weekly outlook + the nearest goal.
            Hidden entirely when neither exists. */}
        {showIntentCard && (
          <View style={[styles.intentCard, cardSurface]}>
            <Text style={styles.sectionKicker}>This week's intent</Text>
            {intentText ? (
              <Text style={[styles.intentText, { color: colors.text }]}>{intentText}</Text>
            ) : null}
            {nearestGoal && goalWeeks != null ? (
              <View
                style={[
                  styles.goalRow,
                  intentText
                    ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }
                    : null,
                ]}
              >
                <Text
                  style={[styles.goalText, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {nearestGoal.goal_text}
                </Text>
                <Text style={[styles.goalWeeks, { color: goalWeeks <= 2 ? GOLD : colors.textSecondary }]}>
                  {goalWeeks} weeks
                </Text>
              </View>
            ) : null}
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
      </ScrollView>

      {/* COACH DOCK — pinned pill; conversation is where the plan CHANGES */}
      <TouchableOpacity
        style={[
          styles.coachDock,
          { backgroundColor: isDarkMode ? '#222222' : '#FFFFFF', borderColor: GOLD },
        ]}
        onPress={() => navigation.navigate('Coach')}
        activeOpacity={0.85}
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
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 20,
  },
  // ---- Hero ----
  heroCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    marginBottom: 16,
  },
  heroKicker: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: GOLD,
    marginBottom: 8,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  heroTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: GOLD,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  heroTypeChipText: {
    color: GOLD,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  heroMeta: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  heroPreview: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  heroSub: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 14,
    shadowColor: GOLD,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  heroCtaText: {
    color: '#1A1A1A',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  heroDoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
  },
  heroDoneText: {
    color: GOLD,
    fontSize: 14,
    fontWeight: '700',
  },
  // ---- Week strip ----
  weekStrip: {
    marginBottom: 16,
  },
  weekLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: GOLD,
    marginBottom: 10,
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
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  weekDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekDotText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // ---- Quick-ask chips ----
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  // ---- Section shells ----
  sectionKicker: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: GOLD,
    marginBottom: 8,
  },
  // ---- This week's intent ----
  intentCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  intentText: {
    fontSize: 14,
    lineHeight: 21,
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    paddingTop: 10,
  },
  goalText: {
    flex: 1,
    fontSize: 13,
  },
  goalWeeks: {
    fontSize: 13,
    fontWeight: '700',
  },
  // ---- Recent sessions ----
  recentCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  recentGroupHeader: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    opacity: 0.7,
    marginTop: 10,
    marginBottom: 2,
  },
  recentRow: {
    paddingVertical: 10,
  },
  recentRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recentDate: {
    fontSize: 12,
    fontWeight: '600',
    width: 74,
  },
  recentTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  recentTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.5)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  recentTypeChipText: {
    color: GOLD,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  recentExercises: {
    marginTop: 8,
    marginLeft: 82,
  },
  recentExerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 3,
  },
  recentExerciseName: {
    flex: 1,
    fontSize: 13,
  },
  recentExerciseLogged: {
    fontSize: 12,
    fontWeight: '600',
  },
  recentEmptyDetail: {
    marginTop: 8,
    marginLeft: 82,
    fontSize: 12,
    fontStyle: 'italic',
  },
  recentEmpty: {
    fontSize: 13,
    lineHeight: 19,
  },
  // ---- Coach dock ----
  coachDock: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  coachDockIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(212, 175, 55, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachDockTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  coachDockSub: {
    fontSize: 11,
    marginTop: 1,
  },
});

export default TrainingScreen;
