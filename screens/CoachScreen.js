// screens/CoachScreen.js
//
// The in-app agentic coach chat (client for the coach-chat edge function).
// Mirrors the working reference client in coach-web-tester/components/ChatCoach.tsx
// + coach-web-tester/lib/coach.ts, translated to React Native.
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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';

const EMPTY_STATE_LINE = 'Tell me how you\'re feeling today, or ask for a session.';

// Weekly review (replaces the retired Sunday Strategist): one ordinary coach
// turn, sent by the Sunday chip. Must stay in sync with the web tester's
// WEEKLY_REVIEW_PROMPT and coach-prompt-additions.md §6.
const WEEKLY_REVIEW_PROMPT =
  "Let's do the weekly review — how did last week actually go, and what's the plan for this week?";

// Card-type chip labels/icons (mirrors ChatCoach.tsx ICONS map, Ionicons instead of emoji).
const TYPE_ICONS = {
  strength: 'barbell-outline',
  mobility: 'body-outline',
  'rehab-prehab': 'bandage-outline',
  conditioning: 'walk-outline',
};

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

// ---- Morning Pre-Flight -----------------------------------------------------
// Soft, once-a-day readiness check-in above the message list. Never a popup,
// never a nag: it renders only when today has no readiness_check row (the
// coach can also log readiness from chat, so an existing row — manual OR
// auto — hides it), Skip hides it for the rest of this app session, and any
// query error renders nothing. May reappear on a fresh open tomorrow — correct.
let preflightSkippedOn = null; // module-level same-session skip flag (no storage by design)

const PF_SCALE = [1, 2, 3, 4, 5];

function MorningPreFlight({ colors, isDarkMode }) {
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

  const cardColors = {
    backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
    borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border,
  };

  if (phase === 'confirm') {
    return (
      <Animated.View style={[styles.pfCard, styles.pfConfirm, cardColors, { opacity: fade }]}>
        <Ionicons name="checkmark-circle" size={16} color="#D4AF37" style={{ marginRight: 6 }} />
        <Text style={[styles.pfConfirmText, { color: colors.textSecondary }]}>
          Logged — the coach will factor it in
        </Text>
      </Animated.View>
    );
  }

  const renderScale = (label, low, high, value, set) => (
    <View style={styles.pfRow} key={label}>
      <Text style={[styles.pfLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.pfEnd, { color: colors.textSecondary, textAlign: 'right' }]}>{low}</Text>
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
                  ? { backgroundColor: '#D4AF37', borderColor: '#D4AF37' }
                  : {
                      backgroundColor: isDarkMode ? '#2A2A2A' : '#F5F5F5',
                      borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : colors.border,
                    },
              ]}
            >
              <Text style={[styles.pfPipText, { color: sel ? '#1A1A1A' : colors.textSecondary }]}>
                {n}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[styles.pfEnd, { color: colors.textSecondary }]}>{high}</Text>
    </View>
  );

  const ready = soreness != null && stiffness != null && energy != null;

  return (
    <View style={[styles.pfCard, cardColors]}>
      <Text style={[styles.pfTitle, { color: colors.text }]}>How are we feeling today?</Text>
      {renderScale('Soreness', 'none', 'rough', soreness, setSoreness)}
      {renderScale('Stiffness', 'none', 'rough', stiffness, setStiffness)}
      {renderScale('Energy', 'rough', 'great', energy, setEnergy)}
      <TextInput
        style={[
          styles.pfNote,
          {
            color: colors.text,
            backgroundColor: isDarkMode ? '#2A2A2A' : '#F5F5F5',
            borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : colors.border,
          },
        ]}
        value={note}
        onChangeText={setNote}
        placeholder="Anything the coach should know? (optional)"
        placeholderTextColor={isDarkMode ? '#666666' : '#999999'}
        maxLength={200}
      />
      <View style={styles.pfActions}>
        <TouchableOpacity
          onPress={logIt}
          disabled={!ready || saving}
          style={[styles.pfLogButton, (!ready || saving) && { opacity: 0.4 }]}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#1A1A1A" />
          ) : (
            <Text style={styles.pfLogText}>Log it</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={skip} style={styles.pfSkipButton} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={[styles.pfSkipText, { color: colors.textSecondary }]}>Skip</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function CoachScreen({ navigation, route }) {
  const { colors, isDarkMode } = useTheme();
  const { isPremium, showPaywall } = useUser();

  // Conversation is disposable — component state only, never persisted.
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Cards persist — DB-backed, refreshed after every turn.
  const [cards, setCards] = useState([]);
  const [cardsOpen, setCardsOpen] = useState(true);
  const [updatingCardId, setUpdatingCardId] = useState(null);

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

  // ── Cards: fetch today's from agent_workout_cards (RLS scopes to user) ──
  const fetchCards = useCallback(async () => {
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
        setCards(data.cards.filter((c) => c && c.status !== 'skipped'));
        setCardsOpen(true);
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

  // ── Card status: Mark done / Skipped (direct table write, RLS-scoped) ──
  const setCardStatus = async (card, status) => {
    if (!card?.id || updatingCardId) return;
    setUpdatingCardId(card.id);
    try {
      const { error } = await supabase
        .from('agent_workout_cards')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', card.id);
      if (error) {
        console.warn('[CoachScreen] card status update error:', error.message);
      }
      await fetchCards();
    } catch (err) {
      console.warn('[CoachScreen] card status update threw:', err?.message || err);
    } finally {
      setUpdatingCardId(null);
    }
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

  const openVideo = (url) => {
    if (typeof url !== 'string' || url.length === 0) return;
    Linking.openURL(url).catch(() => {});
  };

  // ── Renderers ──

  const renderExerciseRow = (ex, i) => {
    if (!ex || typeof ex !== 'object') return null;
    const name = typeof ex.name === 'string' ? ex.name : 'Exercise';
    const hasVideo = typeof ex.video_link === 'string' && ex.video_link.length > 0;
    const prescription = typeof ex.prescription === 'string' ? ex.prescription : null;
    const logged = ex.logged && typeof ex.logged === 'object' ? ex.logged : null;
    return (
      <TouchableOpacity
        key={`${name}-${i}`}
        activeOpacity={0.7}
        onLongPress={hasVideo ? () => confirmFlagDemo(name) : undefined}
        delayLongPress={550}
        style={[styles.exerciseRow, { borderTopColor: isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)' }]}
      >
        <View style={styles.exerciseNameRow}>
          <Text style={[styles.exerciseName, { color: colors.text }]}>{name}</Text>
          {hasVideo && (
            <TouchableOpacity
              onPress={() => openVideo(ex.video_link)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.playButton}
            >
              <Ionicons name="play-circle-outline" size={20} color="#D4AF37" />
            </TouchableOpacity>
          )}
        </View>
        {prescription ? (
          <Text style={[styles.prescriptionText, { color: colors.textSecondary }]}>
            {prescription}
          </Text>
        ) : null}
        {logged && (logged.weight || logged.reps) ? (
          <Text style={[styles.loggedText, { color: '#D4AF37' }]}>
            logged: {logged.weight || '?'} × {logged.reps || '?'}
          </Text>
        ) : null}
      </TouchableOpacity>
    );
  };

  const renderCard = (card) => {
    if (!card) return null;
    const type = typeof card.workout_type === 'string' ? card.workout_type : null;
    const icon = TYPE_ICONS[type] || 'clipboard-outline';
    const exercises = Array.isArray(card.exercises) ? card.exercises : [];
    const isDone = card.status === 'done';
    const isUpdating = updatingCardId === card.id;
    return (
      <View
        key={card.id || `${card.title}-${type}`}
        style={[
          styles.card,
          {
            backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
            borderColor: isDone ? '#D4AF37' : (isDarkMode ? 'rgba(255,255,255,0.1)' : colors.border),
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>
            {card.title || 'Session'}
          </Text>
          {type ? (
            <View style={[styles.typeChip, { borderColor: '#D4AF37' }]}>
              <Ionicons name={icon} size={11} color="#D4AF37" style={{ marginRight: 4 }} />
              <Text style={styles.typeChipText}>{type}</Text>
            </View>
          ) : null}
        </View>
        {card.coach_note ? (
          <Text style={[styles.coachNote, { color: colors.textSecondary }]}>
            “{card.coach_note}”
          </Text>
        ) : null}
        {exercises.map(renderExerciseRow)}
        <View style={styles.cardActions}>
          {isDone ? (
            <View style={styles.doneBadge}>
              <Ionicons name="checkmark-circle" size={16} color="#D4AF37" style={{ marginRight: 4 }} />
              <Text style={styles.doneBadgeText}>Done</Text>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => setCardStatus(card, 'done')}
              disabled={isUpdating}
              style={[styles.actionButton, styles.doneButton, isUpdating && { opacity: 0.5 }]}
            >
              {isUpdating ? (
                <ActivityIndicator size="small" color="#1A1A1A" />
              ) : (
                <Text style={styles.doneButtonText}>Mark done</Text>
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => setCardStatus(card, 'skipped')}
            disabled={isUpdating}
            style={[
              styles.actionButton,
              { borderWidth: 1, borderColor: isDarkMode ? 'rgba(255,255,255,0.2)' : colors.border },
              isUpdating && { opacity: 0.5 },
            ]}
          >
            <Text style={[styles.skipButtonText, { color: colors.textSecondary }]}>Skipped</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderBubble = (m, i) => {
    const isUser = m.role === 'user';
    return (
      <View
        key={i}
        style={[
          styles.bubble,
          isUser
            ? [styles.userBubble, { backgroundColor: '#D4AF37' }]
            : [styles.coachBubble, { backgroundColor: isDarkMode ? '#2A2A2A' : '#FFFFFF', borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : colors.border }],
        ]}
      >
        <Text style={[styles.bubbleText, { color: isUser ? '#1A1A1A' : colors.text }]}>
          {m.content}
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top bar — matches MemoriesScreen convention (headerShown: false on RootStack). */}
      <View style={[styles.topBar, { borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.topBarTitle, { color: colors.text }]}>Coach</Text>
        <View style={{ width: 36 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {/* Chat feed */}
        <ScrollView
          ref={feedRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.feedContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Morning Pre-Flight — soft once-a-day readiness check-in, above the messages */}
          <MorningPreFlight colors={colors} isDarkMode={isDarkMode} />
          {messages.length === 0 && !busy ? (
            <View style={styles.emptyState}>
              <Ionicons name="chatbubbles-outline" size={44} color="#D4AF37" />
              <Text style={[styles.emptyStateText, { color: colors.textSecondary }]}>
                {EMPTY_STATE_LINE}
              </Text>
            </View>
          ) : (
            messages.map(renderBubble)
          )}
          {busy && (
            <View
              style={[
                styles.bubble,
                styles.coachBubble,
                { backgroundColor: isDarkMode ? '#2A2A2A' : '#FFFFFF', borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : colors.border },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <ActivityIndicator size="small" color="#D4AF37" style={{ marginRight: 8 }} />
                <Text style={[styles.bubbleText, { color: colors.textSecondary, fontStyle: 'italic' }]}>
                  Coach is thinking…
                </Text>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Capped banner — dismissible; cards stay interactive, input stays live. */}
        {capped && !bannerDismissed && (
          <View style={[styles.cappedBanner, { backgroundColor: isDarkMode ? 'rgba(212,175,55,0.12)' : 'rgba(212,175,55,0.15)', borderColor: '#D4AF37' }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cappedText, { color: colors.text }]}>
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
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        )}

        {/* Today's session — persistent, collapsible card dock above the input. */}
        {cards.length > 0 && (
          <View style={[styles.dock, { borderTopColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
            <TouchableOpacity style={styles.dockHeader} onPress={() => setCardsOpen((v) => !v)} activeOpacity={0.7}>
              <Ionicons name="today-outline" size={16} color="#D4AF37" style={{ marginRight: 6 }} />
              <Text style={[styles.dockTitle, { color: colors.text }]}>
                Today's session{cards.length > 1 ? `s (${cards.length})` : ''}
              </Text>
              <Ionicons name={cardsOpen ? 'chevron-down' : 'chevron-up'} size={18} color={colors.textSecondary} />
            </TouchableOpacity>
            {cardsOpen && (
              <ScrollView style={styles.dockScroll} keyboardShouldPersistTaps="handled">
                {cards.map(renderCard)}
              </ScrollView>
            )}
          </View>
        )}

        {/* Sunday weekly-review nudge */}
        {showReviewChip && (
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 6, gap: 8 }}>
            <TouchableOpacity
              onPress={() => sendText(WEEKLY_REVIEW_PROMPT)}
              disabled={busy}
              style={{
                flex: 1,
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: 'rgba(212,175,55,0.45)',
                backgroundColor: 'rgba(212,175,55,0.12)',
              }}
              testID="weekly-review-chip"
            >
              <Text style={{ color: colors.text, fontSize: 14 }}>
                🗓 <Text style={{ fontWeight: '700' }}>It's Sunday</Text> — review last week & plan the week ahead?
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setReviewDismissed(true)}
              accessibilityLabel="Dismiss weekly review suggestion"
              style={{ padding: 8 }}
            >
              <Text style={{ color: isDarkMode ? '#888888' : '#999999', fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Composer */}
        <View style={[styles.composer, { borderTopColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
          <TextInput
            style={[
              styles.input,
              {
                color: colors.text,
                backgroundColor: isDarkMode ? '#2A2A2A' : '#FFFFFF',
                borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : colors.border,
              },
            ]}
            value={input}
            onChangeText={setInput}
            placeholder="Talk to your coach…"
            placeholderTextColor={isDarkMode ? '#666666' : '#999999'}
            multiline
            maxLength={2000}
            editable={!busy}
          />
          <TouchableOpacity
            onPress={send}
            disabled={busy || !input.trim()}
            style={[styles.sendButton, (busy || !input.trim()) && { opacity: 0.4 }]}
          >
            <Ionicons name="arrow-up" size={22} color="#1A1A1A" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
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
  },
  coachBubble: {
    alignSelf: 'flex-start',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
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
  },
  cappedText: {
    fontSize: 13,
    lineHeight: 18,
  },
  upgradeText: {
    color: '#D4AF37',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  dock: {
    borderTopWidth: 1,
    paddingTop: 4,
  },
  dockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  dockTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  dockScroll: {
    maxHeight: 320,
    paddingHorizontal: 12,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  typeChipText: {
    color: '#D4AF37',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  coachNote: {
    fontSize: 13,
    lineHeight: 18,
    fontStyle: 'italic',
    marginBottom: 8,
  },
  exerciseRow: {
    borderTopWidth: 1,
    paddingVertical: 8,
  },
  exerciseNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  exerciseName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  playButton: {
    marginLeft: 8,
  },
  prescriptionText: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 3,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  loggedText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 10,
  },
  actionButton: {
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 96,
  },
  doneButton: {
    backgroundColor: '#D4AF37',
  },
  doneButtonText: {
    color: '#1A1A1A',
    fontWeight: '700',
    fontSize: 13,
  },
  skipButtonText: {
    fontWeight: '600',
    fontSize: 13,
  },
  doneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  doneBadgeText: {
    color: '#D4AF37',
    fontWeight: '700',
    fontSize: 13,
  },
  // ---- Morning Pre-Flight ----
  pfCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  pfTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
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
  },
  pfEnd: {
    width: 34,
    fontSize: 10,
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
  },
  pfActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 10,
  },
  pfLogButton: {
    flex: 1,
    backgroundColor: '#D4AF37',
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pfLogText: {
    color: '#1A1A1A',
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
  },
  pfConfirm: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pfConfirmText: {
    fontSize: 13,
  },
  // ---- Composer ----
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderTopWidth: 1,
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
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#D4AF37',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
