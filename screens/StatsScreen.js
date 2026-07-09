// screens/StatsScreen.js
//
// The coach's dashboard — the read-only progress surface for the agentic-coach
// era. It answers ONE question first ("am I on track?") and everything else
// is secondary detail below:
//
//   1. Hero               — big done/planned adherence, week dots, streak
//                            (agent_workout_cards), today's focus
//                            (agent_program_state)
//   2. Progression        — per-exercise "up from last time" (agent_exercise_state),
//                            grouped Push/Pull/Legs/Hinge when a split exists
//   3. Readiness trend    — last 14 check-ins (readiness_check), plain Views
//   4. Weekly reviews     — agent_episodes week summaries (+ month rollup),
//                            with the manual "Run weekly review" button kept
//                            (Sunday Strategist force path — intentionally manual)
//   5. Goals              — active agent_goals with client-side runway
//   6. Nutrition          — ONE line (meal_history days logged in last 14)
//
// Coach insights: sections derive at most ONE conditional one-liner from the
// already-loaded data (stalled lift / low adherence / low energy). Tapping an
// insight opens the Coach screen with the composer pre-seeded — the athlete
// reviews the message and sends it themselves; nothing is auto-sent.
//
// Design rules (mirrors CoachScreen.js):
//   - Every read is RLS-scoped via the supabase client; no user_id filters needed.
//   - Null-safe everywhere: a missing table / RLS deny / network failure renders
//     a quiet empty state for that section — the screen never crashes.
//   - Gold (#D4AF37) sparingly: deltas, today, insight rules, accents. No emoji.

import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import { supabase } from '../supabaseClient';
import { SundayStrategistService } from '../services/SundayStrategistService';

const GOLD = '#D4AF37';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']; // weeks run Mon → Sun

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

// Weeks until a deadline, 1 decimal (mirrors the backend's weeksTo). Null-safe.
function weeksLeft(deadline) {
  if (typeof deadline !== 'string' || !deadline) return null;
  const ms = Date.parse(`${deadline.slice(0, 10)}T00:00:00`) - startOfDay(new Date()).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.round((ms / 604800000) * 10) / 10;
}

// Positional split lookup: today's focus = split[(today − week_anchor_date) mod len]
// (formula from the agent_program_state migration comment).
function computeTodayFocus(program) {
  try {
    const split = Array.isArray(program?.split) ? program.split : [];
    if (split.length === 0) return null;
    const anchorStr = typeof program?.week_anchor_date === 'string' ? program.week_anchor_date : null;
    const anchor = anchorStr ? new Date(`${anchorStr.slice(0, 10)}T00:00:00`) : null;
    if (!anchor || isNaN(anchor.getTime())) {
      return typeof split[0] === 'string' ? split[0] : null;
    }
    const days = Math.floor((startOfDay(new Date()).getTime() - anchor.getTime()) / 86400000);
    const idx = ((days % split.length) + split.length) % split.length;
    return typeof split[idx] === 'string' ? split[idx] : null;
  } catch (e) {
    return null;
  }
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
  const { colors, isDarkMode } = useTheme();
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
  // The Sunday Strategist force path is unchanged; we just relocate its button.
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
      const since = fmtShortDate(ex.last_seen_date) || ex.last_seen_date.slice(0, 10);
      return {
        text: `${name} hasn't moved since ${since} — ask coach to adjust`,
        seed: `My ${name} has stalled — can we adjust the plan?`,
      };
    }
    return null;
  })();

  // (b) Adherence: under half the planned week done (only meaningful with ≥ 2 planned).
  const adherenceInsight =
    weekStats.planned >= 2 && weekStats.done / weekStats.planned < 0.5
      ? {
          text: `${weekStats.done} of ${weekStats.planned} sessions this week — replan?`,
          seed: `I've only done ${weekStats.done} of ${weekStats.planned} sessions this week — help me replan the rest of the week.`,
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
      text: "Energy's been low — deload?",
      seed: "My energy's been low all week — should we deload?",
    };
  })();

  const openCoach = (seed) => {
    if (typeof navigation?.navigate !== 'function') return;
    navigation.navigate('Coach', { seed });
  };

  // ── Shared bits ──

  const cardStyle = {
    backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
    borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border,
  };
  const hairline = isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';

  const SectionHeader = ({ label }) => (
    <Text style={[styles.sectionHeader, { color: colors.textSecondary }]}>{label}</Text>
  );

  const EmptyLine = ({ text }) => (
    <Text style={[styles.emptyLine, { color: colors.textSecondary }]}>{text}</Text>
  );

  // One-line coach insight row: thin gold left rule, muted text, chevron.
  // Rendered as the last row of a section card; tap → Coach with a seed.
  const InsightRow = ({ insight }) => {
    if (!insight) return null;
    const canNavigate = typeof navigation?.navigate === 'function';
    return (
      <TouchableOpacity
        onPress={canNavigate ? () => openCoach(insight.seed) : undefined}
        disabled={!canNavigate}
        activeOpacity={0.6}
        style={[styles.insightRow, { borderTopColor: hairline }]}
      >
        <View style={styles.insightRule} />
        <Text style={[styles.insightText, { color: colors.textSecondary }]} numberOfLines={2}>
          {insight.text}
        </Text>
        {canNavigate ? (
          <Ionicons name="chevron-forward" size={13} color={colors.textSecondary} />
        ) : null}
      </TouchableOpacity>
    );
  };

  // ── 1. Hero: "am I on track?" ──

  const dotStyleFor = (d) => {
    if (d.done) return { backgroundColor: GOLD };
    if (d.planned && d.isFuture) {
      return { borderWidth: 1.5, borderColor: 'rgba(212,175,55,0.55)', backgroundColor: 'transparent' };
    }
    if (d.planned) {
      // planned but not done (today or missed) — hollow, muted
      return {
        borderWidth: 1.5,
        borderColor: isDarkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.25)',
        backgroundColor: 'transparent',
      };
    }
    // rest day
    return { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' };
  };

  const renderHero = () => {
    const todayFocus = computeTodayFocus(program);
    const weekLine =
      program?.plan_exists && program?.current_week && program?.program_length_weeks
        ? `week ${program.current_week} of ${program.program_length_weeks}`
        : null;
    const subBits = [
      todayFocus ? `Today: ${todayFocus}` : null,
      program?.phase_name || weekLine || (program ? null : 'no plan yet'),
    ].filter(Boolean);
    return (
      <View style={[styles.heroCard, cardStyle]}>
        <View style={styles.heroTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heroKicker, { color: colors.textSecondary }]}>Sessions this week</Text>
            <Text style={[styles.heroValue, { color: colors.text }]}>
              {weekStats.done}
              <Text style={[styles.heroValueDim, { color: colors.textSecondary }]}>
                {` / ${weekStats.planned}`}
              </Text>
            </Text>
          </View>
          <View style={styles.heroStreak}>
            <Text style={[styles.heroStreakValue, { color: weekStats.streak > 0 ? GOLD : colors.textSecondary }]}>
              {weekStats.streak}
              <Text style={styles.heroStreakUnit}>d</Text>
            </Text>
            <Text style={[styles.heroStreakLabel, { color: colors.textSecondary }]}>streak</Text>
          </View>
        </View>

        <View style={styles.heroDotsRow}>
          {weekDays.map((d) => (
            <View key={d.date} style={styles.heroDotCol}>
              <Text
                style={[
                  styles.heroDotDay,
                  { color: d.isToday ? GOLD : colors.textSecondary },
                  d.isToday && { fontWeight: '800' },
                ]}
              >
                {d.letter}
              </Text>
              <View style={[styles.heroDot, dotStyleFor(d)]} />
            </View>
          ))}
        </View>

        {subBits.length > 0 ? (
          <Text style={[styles.heroSub, { color: colors.textSecondary }]} numberOfLines={1}>
            {subBits.join(' · ')}
          </Text>
        ) : null}

        <InsightRow insight={adherenceInsight} />
      </View>
    );
  };

  // ── 2. Progression ──

  const renderDelta = (ex) => {
    const lastW = weightOf(ex?.last_logged);
    const prevW = weightOf(ex?.prev_logged);
    if (lastW != null && prevW != null && lastW > prevW) {
      return <Text style={[styles.deltaText, { color: GOLD }]}>{`▲ +${trimNum(lastW - prevW)}`}</Text>;
    }
    if (lastW != null && prevW != null && lastW < prevW) {
      return <Text style={[styles.deltaText, { color: colors.textSecondary }]}>{`▼ ${trimNum(prevW - lastW)}`}</Text>;
    }
    return <Text style={[styles.deltaText, { color: colors.textSecondary }]}>{'▬'}</Text>;
  };

  const renderProgressionRow = (ex, i) => {
    const last = formatLogged(ex?.last_logged);
    const best = formatLogged(ex?.best_logged);
    const bestDate = fmtShortDate(ex?.best_logged?.date);
    return (
      <View
        key={ex?.canonical_id || `${ex?.display_name}-${i}`}
        style={[styles.progRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }]}
      >
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={[styles.progName, { color: colors.text }]} numberOfLines={1}>
            {ex?.display_name || 'Exercise'}
          </Text>
          {best ? (
            <Text style={[styles.progBest, { color: colors.textSecondary }]} numberOfLines={1}>
              best {best}
              {bestDate ? ` · ${bestDate}` : ''}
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
        <Text style={[styles.progGroupHeader, { color: colors.textSecondary }, gi > 0 && { marginTop: 12 }]}>
          {b}
        </Text>
        {groups.get(b).map(renderProgressionRow)}
      </View>
    ));
  };

  const renderProgression = () => (
    <View style={[styles.card, cardStyle]}>
      {exercises.length === 0 ? (
        <EmptyLine text="No logged lifts yet — finish a session card with weights and this fills in." />
      ) : (
        <View>
          {renderProgressionBody()}
          <InsightRow insight={stallInsight} />
        </View>
      )}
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
                    height: v != null ? 4 + v * 3 : 3,
                    backgroundColor: isToday
                      ? GOLD
                      : v != null
                        ? isDarkMode
                          ? 'rgba(255,255,255,0.3)'
                          : 'rgba(0,0,0,0.25)'
                        : isDarkMode
                          ? 'rgba(255,255,255,0.1)'
                          : 'rgba(0,0,0,0.08)',
                  },
                ]}
              />
            );
          })}
        </View>
      </View>
    );
  };

  const renderReadiness = () => (
    <View style={[styles.card, cardStyle]}>
      {readiness.length === 0 ? (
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
      )}
    </View>
  );

  // ── 4. Weekly reviews ──

  const renderEpisode = (ep, distinct) => {
    const range = [fmtShortDate(ep?.period_start), fmtShortDate(ep?.period_end)].filter(Boolean).join(' – ');
    return (
      <View
        key={ep?.id || ep?.period_start}
        style={[styles.card, cardStyle, distinct && { borderColor: 'rgba(212,175,55,0.45)' }]}
      >
        <View style={styles.episodeHeader}>
          <Text style={[styles.episodeRange, { color: distinct ? GOLD : colors.textSecondary }]}>
            {distinct ? `MONTH · ${range}` : range}
          </Text>
        </View>
        <Text style={[styles.episodeSummary, { color: colors.text }]}>{ep?.summary || ''}</Text>
      </View>
    );
  };

  const renderReviews = () => (
    <View>
      {monthEpisode ? renderEpisode(monthEpisode, true) : null}
      {weekEpisodes.length === 0 && !monthEpisode ? (
        <View style={[styles.card, cardStyle]}>
          <EmptyLine text="No weekly reviews yet — they appear after your first full week." />
        </View>
      ) : (
        weekEpisodes.map((ep) => renderEpisode(ep, false))
      )}
      <TouchableOpacity
        onPress={runWeeklyReview}
        disabled={reviewRunning}
        style={[styles.reviewButton, cardStyle, reviewRunning && { opacity: 0.5 }]}
      >
        {reviewRunning ? (
          <ActivityIndicator size="small" color={GOLD} style={{ marginRight: 8 }} />
        ) : (
          <Ionicons name="refresh-outline" size={15} color={GOLD} style={{ marginRight: 8 }} />
        )}
        <Text style={[styles.reviewButtonText, { color: colors.text }]}>Run weekly review</Text>
      </TouchableOpacity>
    </View>
  );

  // ── 5. Goals ──

  const renderGoals = () => (
    <View style={[styles.card, cardStyle]}>
      {goals.length === 0 ? (
        <EmptyLine text="No active goals — set one with the coach." />
      ) : (
        goals.map((g, i) => {
          const wl = weeksLeft(g?.deadline);
          const deadline = fmtShortDate(g?.deadline);
          return (
            <View
              key={`${g?.goal_text}-${i}`}
              style={[styles.goalRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline }]}
            >
              <Text style={[styles.goalText, { color: colors.text }]} numberOfLines={2}>
                {g.goal_text}
              </Text>
              {deadline ? (
                <View style={styles.goalMeta}>
                  <Text style={[styles.goalDeadline, { color: colors.textSecondary }]}>{deadline}</Text>
                  {wl != null ? (
                    <Text style={[styles.goalWeeks, { color: wl <= 2 ? GOLD : colors.textSecondary }]}>
                      {wl <= 0 ? 'due' : `${trimNum(wl)}w left`}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );

  // ── 6. Nutrition, one line ──

  const renderNutritionLine = () => {
    const tracked = typeof nutritionDays === 'number' && nutritionDays > 0;
    const line = tracked
      ? `Nutrition: logged ${nutritionDays} of last 14 days.`
      : "Nutrition: not tracked — coach assumes it's dialed in.";
    const canNavigate = tracked && typeof navigation?.navigate === 'function';
    const inner = (
      <View style={styles.nutritionRow}>
        <Text style={[styles.nutritionText, { color: colors.textSecondary }]}>{line}</Text>
        {canNavigate ? <Ionicons name="chevron-forward" size={13} color={colors.textSecondary} /> : null}
      </View>
    );
    if (!canNavigate) return inner;
    return (
      <TouchableOpacity onPress={() => navigation.navigate('Nutrition')} activeOpacity={0.6}>
        {inner}
      </TouchableOpacity>
    );
  };

  // ── Screen ──

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.topBar, { borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
        <Text style={[styles.topBarTitle, { color: colors.text }]}>Progress</Text>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={GOLD} />
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={GOLD} />}
        >
          {renderHero()}

          <SectionHeader label="Progression" />
          {renderProgression()}

          <SectionHeader label="Readiness" />
          {renderReadiness()}

          <SectionHeader label="Weekly reviews" />
          {renderReviews()}

          <SectionHeader label="Goals" />
          {renderGoals()}

          {renderNutritionLine()}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 120,
  },

  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 8,
  },
  emptyLine: {
    fontSize: 13,
    lineHeight: 19,
  },

  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    marginBottom: 8,
  },

  // Coach insight row (shared): thin gold left rule, muted line, chevron.
  insightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  insightRule: {
    width: 2,
    alignSelf: 'stretch',
    borderRadius: 1,
    backgroundColor: GOLD,
  },
  insightText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },

  // 1. Hero
  heroCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  heroKicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  heroValue: {
    fontSize: 44,
    fontWeight: '800',
    letterSpacing: -1,
    lineHeight: 48,
  },
  heroValueDim: {
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  heroStreak: {
    alignItems: 'flex-end',
    paddingBottom: 4,
  },
  heroStreakValue: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  heroStreakUnit: {
    fontSize: 13,
    fontWeight: '600',
  },
  heroStreakLabel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 1,
  },
  heroDotsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingHorizontal: 4,
  },
  heroDotCol: {
    alignItems: 'center',
    gap: 6,
  },
  heroDotDay: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  heroDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  heroSub: {
    fontSize: 12,
    marginTop: 12,
  },

  // 2. Progression
  progGroupHeader: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 2,
    opacity: 0.9,
  },
  progRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
  },
  progName: {
    fontSize: 14,
    fontWeight: '700',
  },
  progBest: {
    fontSize: 11,
    marginTop: 2,
  },
  progRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progLast: {
    fontSize: 13,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  deltaText: {
    fontSize: 11,
    fontWeight: '700',
    minWidth: 34,
    textAlign: 'right',
  },

  // 3. Readiness
  readyRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: 10,
  },
  readyLabel: {
    width: 64,
    fontSize: 11,
    marginBottom: 1,
  },
  readyBars: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    gap: 4,
    height: 20,
  },
  readyBar: {
    width: 9,
    borderRadius: 2,
  },
  readyAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: 64,
    marginTop: 2,
  },
  readyAxisText: {
    fontSize: 9,
    opacity: 0.8,
  },

  // 4. Weekly reviews
  episodeHeader: {
    marginBottom: 6,
  },
  episodeRange: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  episodeSummary: {
    fontSize: 13,
    lineHeight: 19,
  },
  reviewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    marginTop: 2,
  },
  reviewButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },

  // 5. Goals
  goalRow: {
    paddingVertical: 9,
  },
  goalText: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  goalMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 3,
  },
  goalDeadline: {
    fontSize: 11,
  },
  goalWeeks: {
    fontSize: 11,
    fontWeight: '700',
  },

  // 6. Nutrition line
  nutritionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 24,
    paddingVertical: 6,
  },
  nutritionText: {
    fontSize: 12,
  },
});
