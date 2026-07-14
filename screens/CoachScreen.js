// screens/CoachScreen.js
//
// The in-app agentic coach chat (client for the coach-chat edge function).
// Mirrors the working reference client in coach-web-tester/components/ChatCoach.tsx
// + coach-web-tester/lib/coach.ts, translated to React Native — including the
// segmented card switcher, the sliding card dock, structured prescription
// rendering, and per-exercise weight × reps logging.
//
// Design principle (docs/coach-memory-map-design.md): conversation is disposable,
// cards persist. The chat history lives ONLY in component state; the workout
// cards are DB rows (agent_workout_cards, RLS-scoped) and survive the thread.
//
// Null-safe everywhere: missing tables/columns/fields degrade silently —
// a fetch failure renders an empty card dock, never a crash.

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Alert,
  Linking,
  ActivityIndicator,
  Animated,
  Dimensions,
} from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../supabaseClient';
import { useUser } from '../context/UserContext';
import { motion } from '../theme/tokens';
import { retireStaleCards } from '../services/AgentCardHygiene';

const EMPTY_STATE_LINE = 'Tell me how you\'re feeling today, or ask for a session.';

// Weekly review (replaces the retired Sunday Strategist): one ordinary coach
// turn, sent by the Sunday chip. Must stay in sync with the web tester's
// WEEKLY_REVIEW_PROMPT and coach-prompt-additions.md §6.
const WEEKLY_REVIEW_PROMPT =
  "Let's do the weekly review — how did last week actually go, and what's the plan for this week?";

// Quick-chat chips above the composer (mirrors TrainingScreen's HERO_ASKS
// pattern): tap prefills the composer — the athlete reviews and sends it
// themselves, never auto-sent. Shown only while the composer is empty and
// no turn is in flight, so the row never fights the keyboard for space.
const QUICK_ASKS = [
  "Mobility for today's session?",
  '15 min — quick conditioning hit',
  'How should I warm up?',
  "Swap one exercise on today's card",
];

// ---- Palette (mirrors coach-web-tester/app/globals.css :root) ---------------
// The coach surface is intentionally dark regardless of app theme.
const P = {
  bg: '#151517',
  card: '#1c1c1e',
  text: '#ECECEC',
  muted: '#9a9aa0',
  gold: '#d4af37',
  goldInk: '#161309', // near-black text on gold surfaces
  border: 'rgba(255,255,255,0.09)',
  input: '#202022',
  ok: '#58b15f',
};

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace' });

// Dock sizing/motion — the exercise LIST scrolls inside the card (header and
// footer stay fixed); ~46% of window height keeps Finish/Skip always reachable.
// 0.28s cardDock transition (== motion.screenMs).
const LIST_MAX_HEIGHT = Math.round(Dimensions.get('window').height * 0.46);
const DOCK_SLIDE = Dimensions.get('window').width;
const DOCK_MS = motion.screenMs; // ~280ms

// Card-type labels for the segmented switcher + header pill (mirrors ChatCoach.tsx).
const LABELS = {
  strength: 'Strength',
  mobility: 'Mobility',
  'rehab-prehab': 'Rehab / Prehab',
  conditioning: 'Conditioning',
};
const labelFor = (t) =>
  t ? LABELS[t] || t.charAt(0).toUpperCase() + t.slice(1) : 'Session';

// ---- Per-exercise log variant ------------------------------------------------
// New coach-chat cards carry an explicit ex.log_type
// ('weight_reps' | 'distance_time' | 'time' | 'reps' | 'none'); legacy cards
// don't, so we infer from the exercise NAME only, then fall back to the card's
// workout_type. Prescription text is never scanned wholesale — Rest/Tempo lines
// are full of 'min'/'sec' tokens that used to misclassify strength lifts as
// time-based. The single exception: the "Volume:" line, consulted only as a
// tiebreaker for the conditioning fallback.
const LOG_TYPES = ['weight_reps', 'distance_time', 'time', 'reps', 'none'];

// Non-loggable prep/recovery work: stretch, mobility, foam roll, activation,
// breathing, warm-up-only drills, plus classic bodyweight mobility flows.
const NONE_RE =
  /stretch|mobilit|foam roll|activation|breathing|breath work|warm[- ]?up|\bprep\b|cool[- ]?down|cat[- ]?cow|child'?s pose|down(?:ward)?[- ]dog|\bpigeon\b|\bcobra\b|90\/90/i;
// Distance-based conditioning in the NAME: movement keywords or distance units.
const DIST_NAME_RE =
  /\b(?:runs?|jogs?|sprints?|rows?|ergs?|bikes?|cycl(?:e|es|ing)|ski|swims?|sleds?|carr(?:y|ies|ied)|farmer'?s?)\b|\bkm\b|\d\s*km\b|metre|meter|\bmiles?\b|\d+\s*m\b/i;
// Loaded-row guard: an implement in the NAME forces weight × reps over
// 'row'/'carry' — "Dumbbell Row" is a strength pull, not the erg.
const LOADED_IMPLEMENT_RE = /dumbbell|barbell|kettlebell|cable|machine|landmine/i;
// Duration-based work by NAME: holds, density formats, zones.
const TIME_NAME_RE = /\bplanks?\b|\bholds?\b|\bamrap\b|\bemom\b|\bz2\b|zone\s*2|for time/i;
// Volume-line tiebreakers (used ONLY for the conditioning fallback).
const VOL_DIST_RE = /\bkm\b|metre|meter|\bmiles?\b|\d+(?:\.\d+)?\s*m\b/i;
const VOL_REPS_RE = /\breps?\b|\d+\s*[x×]\s*\d+/i;

// The ONLY prescription text the resolver may consult: the "Volume:" line.
// Rest:/Tempo:/Setup:/Execution: lines are never read.
function volumeLineOf(prescription) {
  if (typeof prescription !== 'string') return '';
  return prescription.split('\n').find((l) => /^\s*volume\s*:/i.test(l)) || '';
}

// Explicit log_type → name-only inference → card workout_type default.
function resolveLogType(ex, cardType) {
  const explicit =
    typeof ex?.log_type === 'string' ? ex.log_type.trim().toLowerCase() : '';
  if (LOG_TYPES.includes(explicit)) return explicit;

  const name = typeof ex?.name === 'string' ? ex.name : '';
  if (NONE_RE.test(name)) return 'none';
  if (DIST_NAME_RE.test(name)) {
    return LOADED_IMPLEMENT_RE.test(name) ? 'weight_reps' : 'distance_time';
  }
  if (TIME_NAME_RE.test(name)) return 'time';

  // Name told us nothing — default by the CARD's workout_type.
  const t = typeof cardType === 'string' ? cardType.toLowerCase() : '';
  if (t === 'strength') return 'weight_reps';
  if (t === 'conditioning') {
    const vol = volumeLineOf(ex?.prescription);
    if (VOL_DIST_RE.test(vol)) return 'distance_time';
    if (VOL_REPS_RE.test(vol)) return 'reps';
    return 'distance_time';
  }
  if (t === 'mobility' || t === 'rehab-prehab') return 'none';
  return 'weight_reps';
}

// Prescription lines are "Label: value" (Setup / Volume / Execution / Rest).
const PRESC_LINE_RE = /^\s*([A-Za-z][A-Za-z /-]*?):\s*(.*)$/;

// Haptics — polish, never critical path.
const hapticLight = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
const hapticMedium = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

// Local (not UTC) YYYY-MM-DD — the coach-chat contract's `date` field.
function localToday() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// Mirror of normalizeName in supabase/functions/_shared/coach.ts — the
// exercise_catalog join key. Lowercase, collapse whitespace, trim.
function normalizeExerciseName(s) {
  return String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// ---- Prescription block ------------------------------------------------------
// Split on newlines; labelled lines ("Setup: …") render label semibold + value
// in quiet mono; the Volume line — the number the athlete acts on — gets a
// restrained gold chip so it stands out of the block. Unmatched lines render
// as plain muted mono. Mirrors ExerciseRow's presc rendering in ChatCoach.tsx.
function PrescriptionBlock({ text }) {
  const lines = String(text).split('\n');
  return (
    <View style={styles.presc}>
      {lines.map((line, i) => {
        const m = line.match(PRESC_LINE_RE);
        if (!m) {
          if (!line.trim()) return null;
          return (
            <Text key={i} style={styles.prescLine}>
              {line}
            </Text>
          );
        }
        const label = m[1].trim();
        const value = m[2];
        if (/^volume$/i.test(label)) {
          return (
            <View key={i} style={styles.volChip}>
              <Text style={styles.volChipText}>
                <Text style={styles.volChipLabel}>{label}:</Text> {value}
              </Text>
            </View>
          );
        }
        return (
          <Text key={i} style={styles.prescLine}>
            <Text style={styles.prescLabel}>{label}:</Text> {value}
          </Text>
        );
      })}
    </View>
  );
}

// ---- Exercise row -------------------------------------------------------------
// Numbered, hairline-separated. Name on its own line with a Demo chip when a
// video exists (long-press the row keeps the "Wrong video?" flag). Prescription
// renders structured below; the log row variant comes from resolveLogType —
// weight × reps, distance + time, mm:ss, reps, or a ghost "Mark done" check
// for non-loggable work — and persists into the card's exercises jsonb.
function ExerciseRow({ ex, index, cardType, onLog, onFlagDemo }) {
  const name = typeof ex?.name === 'string' ? ex.name : 'Exercise';
  const hasVideo = typeof ex?.video_link === 'string' && ex.video_link.length > 0;
  const prescription = typeof ex?.prescription === 'string' ? ex.prescription : null;
  const logType = resolveLogType(ex, cardType);

  // Shape-tolerant prefill: the agent now writes typed shapes ({top_weight,
  // reps} | {distance, duration} | {duration} | {reps} | {done}); older rows
  // (and the web tester) may have {weight, reps}. Strings render as-is.
  const logged = ex?.logged && typeof ex.logged === 'object' ? ex.logged : {};
  const str = (v) => (v == null || v === '' ? '' : String(v));

  const [weight, setWeight] = useState(str(logged.top_weight ?? logged.weight));
  const [reps, setReps] = useState(str(logged.reps));
  const [distance, setDistance] = useState(str(logged.distance));
  const [duration, setDuration] = useState(str(logged.duration));
  const [done, setDone] = useState(logged.done === true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef(null);

  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
    },
    [],
  );

  // Number|null for numeric fields — empty stays null, never 0.
  const toNum = (s) => {
    const t = String(s ?? '').trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };

  // Write shape per variant (mirrors the coach-chat contract).
  const buildLogged = () => {
    switch (logType) {
      case 'distance_time':
        return { distance: distance.trim(), duration: duration.trim() };
      case 'time':
        return { duration: duration.trim() };
      case 'reps':
        return { reps: toNum(reps) };
      case 'none':
        return { done: !done };
      default:
        return { top_weight: toNum(weight), reps: toNum(reps) };
    }
  };

  // Log stays disabled until the variant has at least one filled field
  // (none-type is always actionable).
  const canSave = (() => {
    switch (logType) {
      case 'distance_time':
        return distance.trim().length > 0 || duration.trim().length > 0;
      case 'time':
        return duration.trim().length > 0;
      case 'reps':
        return reps.trim().length > 0;
      case 'none':
        return true;
      default:
        return weight.trim().length > 0 || reps.trim().length > 0;
    }
  })();

  const save = async () => {
    if (saving || !canSave) return;
    hapticLight();
    setSaving(true);
    try {
      const body = buildLogged();
      await onLog(body);
      if (logType === 'none') {
        setDone(body.done === true);
      } else {
        setSaved(true);
        if (savedTimer.current) clearTimeout(savedTimer.current);
        savedTimer.current = setTimeout(() => setSaved(false), 1500);
      }
    } catch (err) {
      console.warn('[CoachScreen] log exercise failed:', err?.message || err);
    } finally {
      setSaving(false);
    }
  };

  const openVideo = () => {
    hapticLight();
    Linking.openURL(ex.video_link).catch(() => {});
  };

  return (
    <View style={[styles.exerciseRow, index === 0 && { borderTopWidth: 0 }]}>
      <TouchableOpacity
        activeOpacity={0.7}
        onLongPress={hasVideo ? () => onFlagDemo(name) : undefined}
        delayLongPress={550}
        style={styles.exerciseNameRow}
      >
        <Text style={styles.exNum}>{index + 1}.</Text>
        <Text style={styles.exerciseName}>{name}</Text>
        {hasVideo && (
          <TouchableOpacity
            onPress={openVideo}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.demoChip}
          >
            <Text style={styles.demoChipGlyph}>▶</Text>
            <Text style={styles.demoChipText}>Demo</Text>
          </TouchableOpacity>
        )}
      </TouchableOpacity>
      {prescription ? <PrescriptionBlock text={prescription} /> : null}
      {logType === 'none' ? (
        <View style={styles.logRow}>
          <TouchableOpacity
            style={[styles.markDoneBtn, done && styles.markDoneBtnDone]}
            onPress={save}
            disabled={saving}
            accessibilityRole="button"
            accessibilityState={{ selected: done }}
          >
            {saving ? (
              <ActivityIndicator size="small" color={P.gold} />
            ) : (
              <Text style={[styles.markDoneText, done && styles.markDoneTextDone]}>
                {done ? '✓ Done' : 'Mark done'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.logRow}>
          {logType === 'weight_reps' && (
            <>
              <TextInput
                style={styles.logIn}
                value={weight}
                onChangeText={setWeight}
                placeholder="weight"
                placeholderTextColor={P.muted}
                keyboardType="decimal-pad"
              />
              <Text style={styles.logX}>×</Text>
              <TextInput
                style={styles.logIn}
                value={reps}
                onChangeText={setReps}
                placeholder="reps"
                placeholderTextColor={P.muted}
                keyboardType="number-pad"
              />
            </>
          )}
          {logType === 'distance_time' && (
            <>
              <TextInput
                style={styles.logIn}
                value={distance}
                onChangeText={setDistance}
                placeholder="km"
                placeholderTextColor={P.muted}
                keyboardType="decimal-pad"
              />
              <TextInput
                style={[styles.logIn, styles.logInTime]}
                value={duration}
                onChangeText={setDuration}
                placeholder="mm:ss"
                placeholderTextColor={P.muted}
              />
            </>
          )}
          {logType === 'time' && (
            <TextInput
              style={[styles.logIn, styles.logInTime]}
              value={duration}
              onChangeText={setDuration}
              placeholder="mm:ss"
              placeholderTextColor={P.muted}
            />
          )}
          {logType === 'reps' && (
            <TextInput
              style={styles.logIn}
              value={reps}
              onChangeText={setReps}
              placeholder="reps"
              placeholderTextColor={P.muted}
              keyboardType="number-pad"
            />
          )}
          <TouchableOpacity
            style={[styles.logSave, !canSave && styles.logSaveDisabled]}
            onPress={save}
            disabled={saving || !canSave}
          >
            {saving ? (
              <ActivityIndicator size="small" color={P.gold} />
            ) : (
              <Text style={styles.logSaveText}>{saved ? '✓' : 'Log'}</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// ---- Card view (docked) --------------------------------------------------------
// Three fixed zones: header (title + "Hide ›", pills, coach note) never scrolls;
// ONLY the exercise list scrolls, capped at LIST_MAX_HEIGHT with soft gradient
// fades at both scroll edges instead of a hard clip; footer (solid-gold Finish
// → "Completed ✓" when done, + quiet Skip) is always visible. Mirrors CardView
// in ChatCoach.tsx.
function CardView({ card, updating, onHide, onLog, onFinish, onFlagDemo }) {
  const type = typeof card.workout_type === 'string' ? card.workout_type : null;
  const exercises = Array.isArray(card.exercises) ? card.exercises : [];
  const isDone = /done|complete/i.test(card.status || '');

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {card.title || 'Session'}
        </Text>
        <TouchableOpacity
          style={styles.hideBtn}
          onPress={onHide}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel="Hide card"
        >
          <Text style={styles.hideBtnText}>Hide ›</Text>
        </TouchableOpacity>
      </View>

      {(type || card.status) ? (
        <View style={styles.pillRow}>
          {type ? (
            <View style={[styles.pill, styles.pillType]}>
              <Text style={styles.pillTypeText}>{labelFor(type)}</Text>
            </View>
          ) : null}
          {card.status ? (
            <View style={[styles.pill, isDone ? styles.pillDone : styles.pillPlanned]}>
              <Text style={isDone ? styles.pillDoneText : styles.pillPlannedText}>
                {card.status}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {card.coach_note ? <Text style={styles.coachNote}>“{card.coach_note}”</Text> : null}

      {/* Scrollable middle: ONLY the exercise list. Pinned gradient fades at the
          top and bottom edges replace the hard clip line; they're paint-only
          (pointerEvents none) so rows underneath stay tappable. */}
      <View style={styles.exListWrap}>
        <ScrollView
          style={{ maxHeight: LIST_MAX_HEIGHT }}
          contentContainerStyle={styles.exListContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {exercises.map((ex, i) =>
            ex && typeof ex === 'object' ? (
              <ExerciseRow
                key={`${typeof ex.name === 'string' ? ex.name : 'ex'}-${i}`}
                ex={ex}
                index={i}
                cardType={type}
                onLog={(logged) => onLog(card, i, logged)}
                onFlagDemo={onFlagDemo}
              />
            ) : null,
          )}
        </ScrollView>
        <LinearGradient
          colors={['#1c1c1e', 'rgba(28,28,30,0)']}
          style={styles.fadeTop}
          pointerEvents="none"
        />
        <LinearGradient
          colors={['rgba(28,28,30,0)', '#1c1c1e']}
          style={styles.fadeBottom}
          pointerEvents="none"
        />
      </View>

      {/* Close-out footer: the one solid-gold action on the card, plus a quiet skip. */}
      <View style={styles.cardFooter}>
        <TouchableOpacity
          style={[styles.finishBtn, (isDone || updating) && { opacity: 0.5 }]}
          disabled={isDone || updating}
          onPress={() => {
            hapticMedium();
            onFinish(card, 'done');
          }}
        >
          {updating ? (
            <ActivityIndicator size="small" color={P.goldInk} />
          ) : (
            <Text style={styles.finishBtnText}>{isDone ? 'Completed ✓' : 'Finish workout'}</Text>
          )}
        </TouchableOpacity>
        {!isDone && (
          <TouchableOpacity
            style={styles.skipBtn}
            disabled={updating}
            onPress={() => onFinish(card, 'skipped')}
          >
            <Text style={styles.skipBtnText}>Skip</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// ---- Morning Pre-Flight -----------------------------------------------------
// Soft, once-a-day readiness check-in above the message list. Never a popup,
// never a nag: it renders only when today has no readiness_check row (the
// coach can also log readiness from chat, so an existing row — manual OR
// auto — hides it), Skip hides it for the rest of this app session, and any
// query error renders nothing. May reappear on a fresh open tomorrow — correct.
let preflightSkippedOn = null; // module-level same-session skip flag (no storage by design)

const PF_SCALE = [1, 2, 3, 4, 5];

function MorningPreFlight() {
  const [phase, setPhase] = useState('loading'); // loading | form | confirm | hidden
  const [soreness, setSoreness] = useState(null);
  const [stiffness, setStiffness] = useState(null);
  const [energy, setEnergy] = useState(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let alive = true;
    if (preflightSkippedOn === localToday()) {
      setPhase('hidden');
      return undefined;
    }
    (async () => {
      try {
        const { data, error } = await supabase
          .from('readiness_check')
          .select('id')
          .eq('check_date', localToday())
          .maybeSingle();
        if (!alive) return;
        if (error) {
          // Table missing / RLS deny / network — render nothing, never nag.
          console.warn('[CoachScreen] readiness pre-flight fetch error:', error.message);
          setPhase('hidden');
          return;
        }
        setPhase(data ? 'hidden' : 'form');
      } catch (err) {
        if (alive) {
          console.warn('[CoachScreen] readiness pre-flight fetch threw:', err?.message || err);
          setPhase('hidden');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const logIt = async () => {
    if (soreness == null || stiffness == null || energy == null || saving) return;
    setSaving(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth?.user?.id;
      if (!userId) throw new Error('not signed in');
      const { error } = await supabase.from('readiness_check').upsert(
        {
          user_id: userId,
          check_date: localToday(),
          soreness,
          joint_stiffness: stiffness,
          sleep_energy: energy,
          note: note.trim() || null,
          source: 'manual',
        },
        { onConflict: 'user_id,check_date' },
      );
      if (error) throw error;
      setPhase('confirm');
      setTimeout(() => {
        Animated.timing(fade, { toValue: 0, duration: 400, useNativeDriver: true }).start(
          () => setPhase('hidden'),
        );
      }, 2000);
    } catch (err) {
      console.warn('[CoachScreen] readiness pre-flight save failed:', err?.message || err);
      setPhase('hidden'); // fail quietly — never block the chat
    } finally {
      setSaving(false);
    }
  };

  const skip = () => {
    preflightSkippedOn = localToday();
    setPhase('hidden');
  };

  if (phase === 'hidden' || phase === 'loading') return null;

  if (phase === 'confirm') {
    return (
      <Animated.View style={[styles.pfCard, styles.pfConfirm, { opacity: fade }]}>
        <Ionicons name="checkmark-circle" size={16} color={P.gold} style={{ marginRight: 6 }} />
        <Text style={styles.pfConfirmText}>Logged — the coach will factor it in</Text>
      </Animated.View>
    );
  }

  const renderScale = (label, low, high, value, set) => (
    <View style={styles.pfRow} key={label}>
      <Text style={styles.pfLabel}>{label}</Text>
      <Text style={[styles.pfEnd, { textAlign: 'right' }]}>{low}</Text>
      <View style={styles.pfPips}>
        {PF_SCALE.map((n) => {
          const sel = value === n;
          return (
            <TouchableOpacity
              key={n}
              onPress={() => set(n)}
              accessibilityLabel={`${label} ${n} of 5`}
              style={[
                styles.pfPip,
                sel
                  ? { backgroundColor: P.gold, borderColor: P.gold }
                  : { backgroundColor: P.input, borderColor: 'rgba(255,255,255,0.12)' },
              ]}
            >
              <Text style={[styles.pfPipText, { color: sel ? P.goldInk : P.muted }]}>{n}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.pfEnd}>{high}</Text>
    </View>
  );

  const ready = soreness != null && stiffness != null && energy != null;

  return (
    <View style={styles.pfCard}>
      <Text style={styles.pfTitle}>How are we feeling today?</Text>
      {renderScale('Soreness', 'none', 'rough', soreness, setSoreness)}
      {renderScale('Stiffness', 'none', 'rough', stiffness, setStiffness)}
      {renderScale('Energy', 'rough', 'great', energy, setEnergy)}
      <TextInput
        style={styles.pfNote}
        value={note}
        onChangeText={setNote}
        placeholder="Anything the coach should know? (optional)"
        placeholderTextColor="#666666"
        maxLength={200}
      />
      <View style={styles.pfActions}>
        <TouchableOpacity
          onPress={logIt}
          disabled={!ready || saving}
          style={[styles.pfLogButton, (!ready || saving) && { opacity: 0.4 }]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={P.goldInk} />
          ) : (
            <Text style={styles.pfLogText}>Log it</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={skip} style={styles.pfSkipButton} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.pfSkipText}>Skip</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function CoachScreen({ navigation, route }) {
  const { isPremium, showPaywall } = useUser();

  // Conversation is disposable — component state only, never persisted.
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Cards persist — DB-backed, refreshed after every turn. One card at a time
  // sits in the dock (openId); exitId keeps the outgoing card mounted while
  // the collapse animation runs.
  const [cards, setCards] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [exitId, setExitId] = useState(null);
  const [updatingCardId, setUpdatingCardId] = useState(null);
  const exitTimer = useRef(null);

  // Dock slide/fade — mirrors .cardDock's 0.28s translateX + opacity collapse.
  const dockProg = useSharedValue(0);
  const dockStyle = useAnimatedStyle(() => ({
    opacity: dockProg.value,
    transform: [{ translateX: (1 - dockProg.value) * DOCK_SLIDE }],
  }));

  // T15 capped-state banner. Dismissible; re-shown on every capped response.
  const [capped, setCapped] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Sunday weekly-review nudge (replaces the retired Sunday Strategist
  // auto-trigger): the coach IS the strategist, but only when the athlete
  // opts in. Chip shows on Sundays until used or dismissed this session.
  const [reviewDismissed, setReviewDismissed] = useState(false);
  const isSunday = new Date().getDay() === 0;
  const reviewDone = messages.some(
    (m) => m.role === 'user' && m.content === WEEKLY_REVIEW_PROMPT,
  );
  const showReviewChip = isSunday && !reviewDone && !reviewDismissed && !capped;

  const feedRef = useRef(null);

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  // ── Dock open/hide ──
  const openCardById = useCallback(
    (id) => {
      if (!id) return;
      if (exitTimer.current) {
        clearTimeout(exitTimer.current);
        exitTimer.current = null;
      }
      setExitId(null);
      setOpenId(id);
      dockProg.value = withTiming(1, { duration: DOCK_MS });
    },
    [dockProg],
  );

  const hideDock = useCallback(() => {
    setOpenId((cur) => {
      if (cur) {
        setExitId(cur);
        if (exitTimer.current) clearTimeout(exitTimer.current);
        exitTimer.current = setTimeout(() => setExitId(null), DOCK_MS + 40);
      }
      return null;
    });
    dockProg.value = withTiming(0, { duration: DOCK_MS });
  }, [dockProg]);

  // ── Cards: fetch today's from agent_workout_cards (RLS scopes to user) ──
  const fetchCards = useCallback(async () => {
    // Stale-card guardrail — fire-and-forget (never blocks the fetch); if any
    // yesterday-or-older 'planned' cards got retired, refetch quietly.
    supabase.auth
      .getUser()
      .then(({ data }) => {
        const uid = data?.user?.id;
        if (!uid) return null;
        return retireStaleCards(supabase, uid, localToday());
      })
      .then((res) => {
        if (res && res.retired > 0) fetchCards();
      })
      .catch(() => {});

    try {
      const { data, error } = await supabase
        .from('agent_workout_cards')
        .select('*')
        .eq('card_date', localToday())
        .neq('status', 'skipped')
        .order('created_at', { ascending: true });
      if (error) {
        // Table missing / RLS deny / network — degrade silently to no cards.
        console.warn('[CoachScreen] cards fetch error:', error.message);
        return;
      }
      setCards(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('[CoachScreen] cards fetch threw:', err?.message || err);
    }
  }, []);

  useEffect(() => {
    fetchCards();
  }, [fetchCards]);

  // Seed from a Stats insight row: prefill the composer once on mount so the
  // athlete can review the message and send it themselves (never auto-send).
  useEffect(() => {
    const seed = route?.params?.seed;
    if (typeof seed === 'string' && seed.length > 0) setInput(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-open today's card when arriving with { openTodayCard: true } (e.g.
  // TrainingScreen's "Start today's session" CTA). Cards land async, so the
  // request is parked in a ref and consumed exactly once the moment cards
  // exist — after that it's null, so refetches never re-open a card the
  // athlete has hidden. Depending on route?.params (object identity) re-arms
  // on a fresh navigate even when the screen stayed mounted.
  const autoOpenRef = useRef(null);
  useEffect(() => {
    if (route?.params?.openTodayCard) {
      autoOpenRef.current = { cardId: route.params.openCardId ?? null };
    }
  }, [route?.params]);

  useEffect(() => {
    const req = autoOpenRef.current;
    if (!req || cards.length === 0) return;
    const target =
      (req.cardId && cards.find((c) => c.id === req.cardId)) ||
      cards.find((c) => c.status !== 'done') ||
      cards[0];
    autoOpenRef.current = null;
    if (target?.id) openCardById(target.id);
    // The switcher's active segment derives from openCard.workout_type, so
    // opening the card selects its type segment automatically.
  }, [cards, openCardById]);

  // Auto-scroll the feed on new messages / thinking state.
  useEffect(() => {
    const t = setTimeout(() => {
      feedRef.current?.scrollToEnd?.({ animated: true });
    }, 80);
    return () => clearTimeout(t);
  }, [messages, busy]);

  // Auto-scroll when the keyboard opens, so the latest message stays visible.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => {
        feedRef.current?.scrollToEnd?.({ animated: true });
      }, 50);
    });
    return () => sub.remove();
  }, []);

  // ── Chat turn: coach-chat edge function ──
  const send = async () => sendText(input.trim());

  const sendText = async (text) => {
    if (!text || busy) return;
    setInput('');
    const next = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('coach-chat', {
        body: {
          date: localToday(),
          // Only role/content go upstream — never local decorations.
          messages: next.map(({ role, content }) => ({ role, content })),
        },
      });
      if (error) throw error;

      const reply = typeof data?.reply === 'string' && data.reply.length > 0
        ? data.reply
        : 'Hmm — I didn\'t get a proper reply back. Try again?';
      setMessages([...next, { role: 'assistant', content: reply }]);

      // Capped: reply renders normally, cards stay interactive, banner explains.
      const isCapped = data?.capped === true;
      setCapped(isCapped);
      if (isCapped) setBannerDismissed(false);

      // Freshest cards: prefer the response payload, fall back to a refetch.
      if (Array.isArray(data?.cards) && data.cards.length > 0) {
        const fresh = data.cards.filter((c) => c && c.status !== 'skipped');
        setCards(fresh);
        // Pop open the newest card so the change is visible.
        const newest = fresh[fresh.length - 1];
        if (newest?.id) openCardById(newest.id);
      } else {
        await fetchCards();
      }
    } catch (err) {
      console.warn('[CoachScreen] coach-chat error:', err?.message || err);
      setMessages([
        ...next,
        { role: 'assistant', content: 'Sorry — I couldn\'t process that. Check your connection and try again?' },
      ]);
    } finally {
      setBusy(false);
    }
  };

  // ── Card status: Finish / Skip (direct table write, RLS-scoped) ──
  // Optimistic: 'done' flips the status pill in place (card stays docked);
  // 'skipped' collapses the dock and drops the card, matching the fetch
  // filter. On failure, revert quietly — no alert spam.
  const setCardStatus = async (card, status) => {
    if (!card?.id || updatingCardId) return;
    setUpdatingCardId(card.id);
    const prevCards = cards;
    if (status === 'skipped') {
      setCards((cs) => cs.filter((c) => c.id !== card.id));
      hideDock();
    } else {
      setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, status } : c)));
    }
    try {
      const { error } = await supabase
        .from('agent_workout_cards')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', card.id);
      if (error) {
        console.warn('[CoachScreen] card status update error:', error.message);
        setCards(prevCards);
      }
    } catch (err) {
      console.warn('[CoachScreen] card status update threw:', err?.message || err);
      setCards(prevCards);
    } finally {
      setUpdatingCardId(null);
    }
  };

  // ── Per-exercise logging (mirrors coach-web-tester/lib/coach.ts logExercise) ──
  // Map the card's exercises jsonb with the typed logged shape at that index
  // ({top_weight, reps} | {distance, duration} | {duration} | {reps} | {done};
  // ExerciseRow builds it per log variant), write it back, and update local
  // state optimistically so the ✓ is instant.
  const logExercise = async (card, index, logged) => {
    if (!card?.id) return;
    const exercises = (Array.isArray(card.exercises) ? card.exercises : []).map((e, i) =>
      i === index ? { ...e, logged } : e,
    );
    setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, exercises } : c)));
    const { error } = await supabase
      .from('agent_workout_cards')
      .update({ exercises, updated_at: new Date().toISOString() })
      .eq('id', card.id);
    if (error) throw error;
  };

  // ── Demo flag: long-press → "Wrong video?" → flag_exercise_demo RPC ──
  // Catalog id looked up by normalized name; no row found → silent skip
  // (flag UI is polish, never critical path — never surface an error).
  const flagDemo = async (exerciseName) => {
    try {
      const norm = normalizeExerciseName(exerciseName);
      if (!norm) return;
      const { data, error } = await supabase
        .from('exercise_catalog')
        .select('id')
        .eq('normalized_name', norm)
        .maybeSingle();
      if (error || !data?.id) return;
      await supabase.rpc('flag_exercise_demo', { catalog_id: data.id });
    } catch (err) {
      // Silent by design.
      console.warn('[CoachScreen] flagDemo skipped:', err?.message || err);
    }
  };

  const confirmFlagDemo = (exerciseName) => {
    Alert.alert(
      'Wrong video?',
      `Flag the demo for "${exerciseName}" so it gets re-resolved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Flag it', style: 'destructive', onPress: () => flagDemo(exerciseName) },
      ],
    );
  };

  // ── Segmented switcher: group today's cards by type ──
  // One segment per workout_type, count badge when a type has >1 card. Tap
  // opens the first card of that type; tapping again cycles within the type —
  // unless the type has a single card and it's already open, in which case the
  // tap collapses the dock (same animated hide path as the Hide button).
  const cardGroups = [];
  for (const c of cards) {
    const type = c?.workout_type || 'session';
    const existing = cardGroups.find((g) => g.type === type);
    if (existing) existing.group.push(c);
    else cardGroups.push({ type, group: [c] });
  }

  const onSegPress = (group) => {
    hapticLight();
    const idx = group.findIndex((c) => c.id === openId);
    if (idx >= 0 && group.length === 1) {
      hideDock();
      return;
    }
    const next = group[(idx + 1) % group.length] || group[0];
    if (next?.id) openCardById(next.id);
  };

  const openCard = cards.find((c) => c.id === openId) || null;
  // Keep the outgoing card rendered while the collapse animation plays.
  const dockCard = openCard || cards.find((c) => c.id === exitId) || null;

  // ── Renderers ──

  const renderBubble = (m, i) => {
    const isUser = m.role === 'user';
    return (
      <View
        key={i}
        style={[styles.bubble, isUser ? styles.userBubble : styles.coachBubble]}
      >
        <Text style={[styles.bubbleText, { color: isUser ? P.goldInk : P.text }]}>
          {m.content}
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Top bar — matches MemoriesScreen convention (headerShown: false on RootStack). */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="chevron-back" size={26} color={P.text} />
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>Coach</Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {/* Card zone above the feed: segmented switcher + sliding card dock.
            The switcher stays visible when the dock is collapsed, for re-open. */}
        {cardGroups.length > 0 && (
          <View style={styles.segBar}>
            {cardGroups.map(({ type, group }) => {
              const active = openCard != null && (openCard.workout_type || 'session') === type;
              return (
                <TouchableOpacity
                  key={type}
                  onPress={() => onSegPress(group)}
                  style={[styles.seg, active && styles.segActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.segLabel, { color: active ? P.goldInk : P.muted }]}>
                    {labelFor(type)}
                  </Text>
                  {group.length > 1 && (
                    <View style={[styles.segCount, active && styles.segCountActive]}>
                      <Text style={[styles.segCountText, active && { color: P.goldInk }]}>
                        {group.length}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {dockCard && (
          <Reanimated.View style={[styles.dockWrap, dockStyle]}>
            {/* Scrolling lives INSIDE CardView (exercise list only) so the card's
                header and Finish/Skip footer stay fixed and always reachable. */}
            <CardView
              card={dockCard}
              updating={updatingCardId === dockCard.id}
              onHide={hideDock}
              onLog={logExercise}
              onFinish={setCardStatus}
              onFlagDemo={confirmFlagDemo}
            />
          </Reanimated.View>
        )}

        {/* Chat feed */}
        <ScrollView
          ref={feedRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.feedContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Morning Pre-Flight — soft once-a-day readiness check-in, above the messages */}
          <MorningPreFlight />
          {messages.length === 0 && !busy ? (
            <View style={styles.emptyState}>
              <Ionicons name="chatbubbles-outline" size={44} color={P.gold} />
              <Text style={styles.emptyStateText}>{EMPTY_STATE_LINE}</Text>
            </View>
          ) : (
            messages.map(renderBubble)
          )}
          {busy && (
            <View style={[styles.bubble, styles.coachBubble]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <ActivityIndicator size="small" color={P.gold} style={{ marginRight: 8 }} />
                <Text style={[styles.bubbleText, { color: P.muted, fontStyle: 'italic' }]}>
                  Coach is thinking…
                </Text>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Capped banner — dismissible; cards stay interactive, input stays live. */}
        {capped && !bannerDismissed && (
          <View style={styles.cappedBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cappedText}>
                Daily coaching limit reached — your cards and plan still work. Chat resets tomorrow.
              </Text>
              {isPremium !== true && (
                <TouchableOpacity onPress={() => { try { showPaywall && showPaywall(); } catch (e) {} }}>
                  <Text style={styles.upgradeText}>★ Upgrade for more daily coaching</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              onPress={() => setBannerDismissed(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={18} color={P.muted} />
            </TouchableOpacity>
          </View>
        )}

        {/* Sunday weekly-review nudge */}
        {showReviewChip && (
          <View style={styles.reviewRow}>
            <TouchableOpacity
              onPress={() => sendText(WEEKLY_REVIEW_PROMPT)}
              disabled={busy}
              style={styles.reviewChip}
              testID="weekly-review-chip"
            >
              <Text style={{ color: P.text, fontSize: 14 }}>
                🗓 <Text style={{ fontWeight: '700' }}>It's Sunday</Text> — review last week & plan the week ahead?
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setReviewDismissed(true)}
              accessibilityLabel="Dismiss weekly review suggestion"
              style={{ padding: 8 }}
            >
              <Text style={{ color: '#888888', fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Quick-chat chips — convenience prefill row, hidden the moment the
            composer has text or a turn is in flight. Tap seeds the SAME input
            state the seed/prefill mechanism writes into; never auto-sends. */}
        {input.length === 0 && !busy && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.quickAskRow}
            contentContainerStyle={styles.quickAskContent}
          >
            {QUICK_ASKS.map((ask) => (
              <TouchableOpacity
                key={ask}
                onPress={() => {
                  hapticLight();
                  setInput(ask);
                }}
                style={styles.quickAskChip}
                accessibilityRole="button"
                accessibilityLabel={`Ask: ${ask}`}
              >
                <Text style={styles.quickAskChipText}>{ask}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Composer */}
        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Talk to your coach…"
            placeholderTextColor="#666666"
            multiline
            maxLength={2000}
            editable={!busy}
          />
          <TouchableOpacity
            onPress={send}
            disabled={busy || !input.trim()}
            style={[styles.sendButton, (busy || !input.trim()) && { opacity: 0.4 }]}
          >
            <Ionicons name="arrow-up" size={22} color={P.goldInk} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: P.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: P.border,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: P.text,
  },
  feedContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexGrow: 1,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
  },
  emptyStateText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 14,
    color: P.muted,
  },
  bubble: {
    maxWidth: '85%',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
  },
  userBubble: {
    alignSelf: 'flex-end',
    borderBottomRightRadius: 4,
    backgroundColor: P.gold,
  },
  coachBubble: {
    alignSelf: 'flex-start',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    backgroundColor: P.card,
    borderColor: P.border,
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 21,
  },
  cappedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    backgroundColor: 'rgba(212,175,55,0.12)',
    borderColor: P.gold,
  },
  cappedText: {
    fontSize: 13,
    lineHeight: 18,
    color: P.text,
  },
  upgradeText: {
    color: P.gold,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 6,
    gap: 8,
  },
  reviewChip: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.45)',
    backgroundColor: 'rgba(212,175,55,0.12)',
  },
  // ---- Segmented card switcher (mirrors .segBar / .seg / .segCount) ----
  segBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
  },
  seg: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: 'rgba(28,28,30,0.92)',
  },
  segActive: {
    backgroundColor: P.gold,
    borderColor: P.gold,
  },
  segLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  segCount: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    backgroundColor: 'rgba(212,175,55,0.14)',
    borderColor: 'rgba(212,175,55,0.4)',
  },
  segCountActive: {
    backgroundColor: 'rgba(22,19,9,0.14)',
    borderColor: 'rgba(22,19,9,0.35)',
  },
  segCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: P.gold,
  },
  // ---- Card dock (mirrors .cardDock / .card.pinned) ----
  dockWrap: {
    paddingHorizontal: 12,
    marginBottom: 4,
  },
  // Radius + shadow live on this outer View, which must NOT have
  // overflow:'hidden' — that kills shadows on iOS. The gradient fades sit well
  // inside the padded scroll area, so no inner clipping wrapper is needed.
  card: {
    backgroundColor: P.card,
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: 14,
    padding: 16,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: P.text,
  },
  hideBtn: {
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginLeft: 10,
  },
  hideBtnText: {
    color: P.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  pillType: {
    borderWidth: 1,
    borderColor: P.border,
  },
  pillTypeText: {
    color: P.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  pillPlanned: {
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: 'transparent',
  },
  pillPlannedText: {
    color: P.muted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  pillDone: {
    backgroundColor: 'rgba(88,177,95,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(88,177,95,0.35)',
  },
  pillDoneText: {
    color: P.ok,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  coachNote: {
    marginTop: 8,
    fontSize: 13,
    lineHeight: 18,
    fontStyle: 'italic',
    color: P.muted,
  },
  exListWrap: {
    marginTop: 10,
    position: 'relative',
  },
  exListContent: {
    paddingBottom: 12, // last row never sits flush against the footer hairline
  },
  fadeTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 20,
    zIndex: 2,
  },
  fadeBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 20,
    zIndex: 2,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: P.border,
  },
  finishBtn: {
    flex: 1,
    backgroundColor: P.gold,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishBtnText: {
    color: P.goldInk,
    fontSize: 13,
    fontWeight: '600',
  },
  skipBtn: {
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  skipBtnText: {
    color: P.muted,
    fontSize: 13,
    fontWeight: '500',
  },
  // ---- Exercise rows (mirrors .exlist li / .demoChip / .presc / .logrow) ----
  exerciseRow: {
    borderTopWidth: 1,
    borderTopColor: P.border,
    paddingVertical: 8,
  },
  exerciseNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  exNum: {
    width: 20,
    fontSize: 13,
    fontWeight: '600',
    color: P.muted,
  },
  exerciseName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: P.text,
  },
  demoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.45)',
  },
  demoChipGlyph: {
    color: P.gold,
    fontSize: 8,
  },
  demoChipText: {
    color: P.gold,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  presc: {
    marginTop: 4,
  },
  prescLine: {
    fontFamily: MONO,
    fontSize: 12,
    lineHeight: 19,
    color: P.muted,
    marginTop: 2,
  },
  prescLabel: {
    fontWeight: '600',
    color: '#cfcfd4',
  },
  volChip: {
    alignSelf: 'flex-start',
    marginTop: 5,
    marginBottom: 3,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    backgroundColor: 'rgba(212,175,55,0.08)',
  },
  volChipText: {
    color: P.gold,
    fontSize: 12,
    fontWeight: '600',
  },
  volChipLabel: {
    fontWeight: '700',
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  logIn: {
    width: 78,
    backgroundColor: P.input,
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    fontSize: 13,
    fontFamily: MONO,
    color: P.text,
  },
  logX: {
    color: P.muted,
    fontSize: 13,
  },
  logSave: {
    backgroundColor: P.input,
    borderWidth: 1,
    borderColor: P.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logSaveText: {
    color: P.gold,
    fontSize: 13,
    fontWeight: '600',
  },
  logSaveDisabled: {
    opacity: 0.5,
  },
  logInTime: {
    width: 86,
  },
  // Ghost "Mark done" check for none-type work; gold ✓ state when toggled.
  markDoneBtn: {
    alignSelf: 'flex-start',
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: 'transparent',
  },
  markDoneBtnDone: {
    borderColor: 'rgba(212,175,55,0.45)',
    backgroundColor: 'rgba(212,175,55,0.08)',
  },
  markDoneText: {
    color: P.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  markDoneTextDone: {
    color: P.gold,
  },
  // ---- Morning Pre-Flight ----
  pfCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
    backgroundColor: P.card,
    borderColor: P.border,
  },
  pfTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
    color: P.text,
  },
  pfRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  pfLabel: {
    width: 62,
    fontSize: 12,
    color: P.muted,
  },
  pfEnd: {
    width: 34,
    fontSize: 10,
    color: P.muted,
  },
  pfPips: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  pfPip: {
    flex: 1,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pfPipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pfNote: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    backgroundColor: P.input,
    borderColor: 'rgba(255,255,255,0.12)',
    color: P.text,
  },
  pfActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 10,
  },
  pfLogButton: {
    flex: 1,
    backgroundColor: P.gold,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pfLogText: {
    color: P.goldInk,
    fontWeight: '700',
    fontSize: 13,
  },
  pfSkipButton: {
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  pfSkipText: {
    fontSize: 13,
    fontWeight: '600',
    color: P.muted,
  },
  pfConfirm: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pfConfirmText: {
    fontSize: 13,
    color: P.muted,
  },
  // ---- Quick-ask chips (mirrors TrainingScreen's heroAskChip look) ----
  quickAskRow: {
    flexGrow: 0, // never steal vertical space from the feed
  },
  quickAskContent: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 8,
  },
  quickAskChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: P.card,
  },
  quickAskChipText: {
    color: P.muted,
    fontSize: 12,
    fontWeight: '500',
  },
  // ---- Composer ----
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: P.border,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: P.input,
    borderColor: 'rgba(255,255,255,0.12)',
    color: P.text,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: P.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
