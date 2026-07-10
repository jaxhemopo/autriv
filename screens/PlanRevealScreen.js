// screens/PlanRevealScreen.js — B-003 T15: the plan reveal (the payoff).
//
// Receives { plan } from PlanBuildingScreen — the onboarding-plan response
// ({status, goal, program, split, today_card, warnings}) or null when the
// generator failed. Sections render only when their data exists; a total
// null shows a warm fallback line. Either way the ONE gold CTA is shown.
//
// "Let's go" runs the onboarding completion sequence that used to live in
// OnboardingScreen.finishOnboarding — replicated faithfully, same order:
//   1. supabase.from('users').update({ onboarding_complete: true })
//      .eq('user_id', id)  → on error: console.error + Alert + bail
//   2. await refreshData()
//   3. await showPaywall(false)   (non-closable — they must choose)
//   4. navigation.replace('LiabilityWaiver')
//
// "Talk it through with your coach" (quiet row above the CTA) does NOT
// complete onboarding: it navigates to the Coach root route with a seed
// that prefills the composer (CoachScreen reads route.params.seed once on
// mount, never auto-sends). The reveal screen stays in the stack, so the
// coach's back chevron returns here and "Let's go" still finishes the flow.
// Rationale: LiabilityWaiver's onward routing is an App.js render callback
// (onAccept → replace('MainTabs')), so a post-waiver destination cannot be
// intercepted from this file alone.
//
// Dark-only palette matching the onboarding kit; staggered fade+slide
// entrances via plain shared values (no `entering=` — repo convention).
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  Easing,
} from 'react-native-reanimated';
import { supabase } from '../supabaseClient';
import { useUser } from '../context/UserContext';
import PressableScale from '../components/onboarding/PressableScale';
import { space, radius, type, motion, screenPadding } from '../theme/tokens';

const P = {
  bg: '#1A1A1A',
  card: '#2A2A2A',
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
  hairline: 'rgba(255,255,255,0.08)',
};

const STAGGER_MS = 80;

// Staggered entrance: fade + slide up, delay per section index.
function FadeSlideIn({ delay = 0, style, children }) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(14);

  useEffect(() => {
    const timing = { duration: motion.fadeInMs + 60, easing: Easing.out(Easing.cubic) };
    opacity.value = withDelay(delay, withTiming(1, timing));
    translateY.value = withDelay(delay, withTiming(0, timing));
  }, [delay, opacity, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

// Countdown chip text from the goal deadline. Open-ended archetype (or no
// deadline) yields open:true — no countdown chip, sub-line carries the tone.
function goalCountdown(goal) {
  if (!goal) return { open: false, text: null };
  if (goal.archetype === 'open' || !goal.deadline) {
    return { open: true, text: null };
  }
  const deadline = new Date(goal.deadline);
  if (isNaN(deadline.getTime())) return { open: false, text: null };
  const days = Math.ceil((deadline.getTime() - Date.now()) / 86400000);
  if (days <= 0) return { open: false, text: 'due' };
  if (days >= 14) return { open: false, text: `${Math.floor(days / 7)}w to go` };
  return { open: false, text: `${days}d` };
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "17 Aug" from an ISO-ish deadline; null when unparseable.
function formatDeadlineDate(deadline) {
  if (!deadline) return null;
  const d = new Date(deadline);
  if (isNaN(d.getTime())) return null;
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

// Archetype-aware sub-line under the goal hero.
function goalSubLine(goal, hasDeadlineChip) {
  const a = goal?.archetype;
  if (a === 'event') return 'Everything below builds toward this date.';
  if (a === 'target') return 'We chase the number, week by week.';
  if (a === 'timeframe' || a === 'open') {
    return 'Open-ended — we progress week by week and review as we go.';
  }
  // Unknown archetype: lean on whether a real date is on the board.
  return hasDeadlineChip
    ? 'Everything below builds toward this date.'
    : 'Open-ended — we progress week by week and review as we go.';
}

function titleCase(s) {
  const str = String(s || '').trim();
  return str.length > 0 ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

export default function PlanRevealScreen({ navigation, route }) {
  const plan = route?.params?.plan ?? null;
  const { refreshData, showPaywall } = useUser();
  const [finishing, setFinishing] = useState(false);

  const goal = plan?.goal ?? null;
  const program = plan?.program ?? null;
  const split = Array.isArray(plan?.split) ? plan.split.filter((s) => typeof s === 'string' && s.trim().length > 0) : [];
  const todayCard = plan?.today_card ?? null;

  const hasGoal = !!(goal && goal.text);
  const hasPhase = !!(program && (program.phase_name || program.length_weeks));
  const hasSplit = split.length > 0;
  const hasRationale = !!(program && program.rationale);
  const hasToday = !!(todayCard && todayCard.title);
  const hasAnything = hasGoal || hasPhase || hasSplit || hasRationale || hasToday;

  // Goal hero pieces: metric/target meta, deadline chip (date + countdown).
  const countdown = goalCountdown(goal);
  const deadlineDate = countdown.open ? null : formatDeadlineDate(goal?.deadline);
  const deadlineChipText = deadlineDate
    ? [deadlineDate, countdown.text].filter(Boolean).join(' · ')
    : null;
  const metricTarget = [goal?.metric, goal?.target]
    .filter((v) => v != null && String(v).trim().length > 0)
    .map((v) => String(v).trim())
    .join(' · ');

  // Phase bar: only when length_weeks is a usable positive number.
  const lengthWeeks = Number(program?.length_weeks);
  const hasPhaseBar = Number.isFinite(lengthWeeks) && lengthWeeks > 0;
  const weekOneWidth = hasPhaseBar
    ? `${Math.min(100, Math.max(6, Math.round(100 / lengthWeeks)))}%`
    : '0%';

  // Stagger: header first, then each visible section ~80ms apart, CTA last.
  let order = 0;
  const nextDelay = () => 120 + STAGGER_MS * order++;

  // ── Completion sequence (moved verbatim from OnboardingScreen.finishOnboarding) ──
  const handleLetsGo = async () => {
    if (finishing) return; // double-tap guard
    setFinishing(true);
    try {
      const { data: { user: authedUser } } = await supabase.auth.getUser();
      const finishUserId = authedUser?.id;
      if (!finishUserId) {
        Alert.alert('Error', 'Session expired — please sign in again.');
        setFinishing(false);
        return;
      }

      const { error: updateError } = await supabase
        .from('users')
        .update({ onboarding_complete: true })
        .eq('user_id', finishUserId);

      if (updateError) {
        console.error('[onboarding] users.onboarding_complete update error:', updateError);
        Alert.alert('Error', 'Failed to complete onboarding.');
        setFinishing(false);
        return;
      }

      // Force refresh of user data so MainTabs has correct info immediately
      await refreshData();

      // Trigger Paywall (will show if they don't have entitlement yet)
      // This allows them to start their free trial
      // Set to non-closable to ensure they have to make a choice
      await showPaywall(false);

      // Navigate to Liability Waiver to ensure legal check
      navigation.replace('LiabilityWaiver');
    } catch (e) {
      setFinishing(false);
      Alert.alert('Error', e?.message || 'Failed to complete onboarding.');
    }
  };

  // Seed the coach composer with a review prompt built from whatever plan
  // fields exist. CoachScreen prefills — the athlete sends it themselves.
  const buildCoachSeed = () => {
    const bits = [];
    if (program?.phase_name) bits.push(titleCase(program.phase_name));
    if (Number.isFinite(lengthWeeks) && lengthWeeks > 0) bits.push(`${lengthWeeks} weeks`);
    if (split.length > 0) {
      bits.push(`${split.length}-day split (${split.map(titleCase).join(' / ')})`);
    }
    const intro = bits.length > 0
      ? `I just got my plan — ${bits.join(', ')}. Can we go over it?`
      : 'I just got my plan. Can we go over it?';
    const goalBit = hasGoal ? ` I want to check: ${goal.text}.` : '';
    return `${intro}${goalBit} Anything you'd flag or adjust before I start?`;
  };

  // Review path: does NOT complete onboarding. Coach is a root route that
  // only needs a session; this screen stays in the stack so the coach's
  // back chevron lands back here and "Let's go" still finishes.
  const handleCoachReview = () => {
    if (finishing) return; // shared guard with the CTA
    navigation.navigate('Coach', { seed: buildCoachSeed(), fromPlanReveal: true });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <FadeSlideIn delay={nextDelay()}>
          <Text style={styles.kicker}>YOUR COACH</Text>
          <Text style={styles.title}>Here's your plan.</Text>
        </FadeSlideIn>

        {hasGoal && (
          <FadeSlideIn delay={nextDelay()} style={[styles.card, styles.goalCard]}>
            <Text style={styles.goalKicker}>THE GOAL</Text>
            <Text style={styles.goalText}>{goal.text}</Text>
            {(metricTarget.length > 0 || deadlineChipText) && (
              <View style={styles.goalMetaRow}>
                {metricTarget.length > 0 && (
                  <Text style={styles.goalMetric}>{metricTarget}</Text>
                )}
                {!!deadlineChipText && (
                  <View style={styles.chipGold}>
                    <Text style={styles.chipGoldText}>{deadlineChipText}</Text>
                  </View>
                )}
              </View>
            )}
            <Text style={styles.goalSubLine}>{goalSubLine(goal, !!deadlineChipText)}</Text>
          </FadeSlideIn>
        )}

        {hasPhase && (
          <FadeSlideIn delay={nextDelay()} style={styles.card}>
            <Text style={styles.sectionLabel}>PHASE</Text>
            <Text style={styles.phaseTitle}>
              {[
                program.phase_name ? titleCase(program.phase_name) : null,
                program.length_weeks ? `${program.length_weeks} weeks` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {hasPhaseBar && (
              <View style={styles.phaseBarWrap}>
                <View style={styles.phaseTrack}>
                  <View style={[styles.phaseTrackFill, { width: weekOneWidth }]} />
                </View>
                <View style={styles.phaseBarLabels}>
                  <Text style={styles.phaseBarWeek}>Week 1</Text>
                  {!!program.phase_name && (
                    <Text style={styles.phaseBarName} numberOfLines={1}>
                      {titleCase(program.phase_name)}
                    </Text>
                  )}
                </View>
              </View>
            )}
            {!!program.block_intent && (
              <Text style={styles.phaseIntent}>{program.block_intent}</Text>
            )}
          </FadeSlideIn>
        )}

        {hasSplit && (
          <FadeSlideIn delay={nextDelay()} style={styles.card}>
            <Text style={styles.sectionLabel}>SPLIT · YOUR WEEK</Text>
            <View style={styles.chipRow}>
              {split.map((focus, i) => {
                const isToday = hasToday && i === 0;
                return (
                  <View key={`${focus}-${i}`} style={[styles.chip, isToday && styles.chipToday]}>
                    <Text style={styles.chipDayLabel}>{`Day ${i + 1}`}</Text>
                    <View style={styles.chipFocusRow}>
                      <Text style={[styles.chipText, isToday && styles.chipTextToday]}>
                        {titleCase(focus)}
                      </Text>
                      {isToday && (
                        <View style={styles.todayTag}>
                          <Text style={styles.todayTagText}>TODAY</Text>
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          </FadeSlideIn>
        )}

        {hasRationale && (
          <FadeSlideIn delay={nextDelay()} style={[styles.card, styles.rationaleCard]}>
            <Text style={styles.sectionLabel}>WHY THIS PLAN</Text>
            <Text style={styles.rationaleText}>{`“${program.rationale}”`}</Text>
          </FadeSlideIn>
        )}

        {hasToday && (
          <FadeSlideIn delay={nextDelay()} style={styles.card}>
            <Text style={styles.sectionLabel}>TODAY</Text>
            {!!todayCard.type && (
              <View style={styles.todayTypeChip}>
                <Text style={styles.todayTypeChipText}>{titleCase(todayCard.type)}</Text>
              </View>
            )}
            <Text style={styles.todayTitle}>{todayCard.title}</Text>
            <Text style={styles.todaySub}>
              {typeof todayCard.exercises_count === 'number'
                ? `${todayCard.exercises_count} exercises · ready on your Today page`
                : 'Ready on your Today page'}
            </Text>
          </FadeSlideIn>
        )}

        {!hasAnything && (
          <FadeSlideIn delay={nextDelay()} style={[styles.card, styles.rationaleCard]}>
            <Text style={styles.sectionLabel}>YOUR COACH</Text>
            <Text style={styles.fallbackText}>
              Your plan is being set up — your coach will have today ready.
            </Text>
          </FadeSlideIn>
        )}
      </ScrollView>

      <FadeSlideIn delay={nextDelay()} style={styles.footer}>
        <PressableScale
          style={[styles.reviewRow, finishing && styles.ctaDisabled]}
          onPress={handleCoachReview}
          hapticStyle="light"
          disabled={finishing}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!finishing }}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={17} color={P.textDim} />
          <Text style={styles.reviewRowText}>Talk it through with your coach</Text>
          <Ionicons name="chevron-forward" size={15} color={P.textDim} />
        </PressableScale>
        <PressableScale
          style={[styles.cta, finishing && styles.ctaDisabled]}
          onPress={handleLetsGo}
          hapticStyle="medium"
          disabled={finishing}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!finishing }}
        >
          <Text style={styles.ctaText}>{finishing ? 'Setting up…' : "Let's go"}</Text>
        </PressableScale>
      </FadeSlideIn>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: P.bg,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: screenPadding,
    paddingBottom: space.xl,
  },
  kicker: {
    ...type.caption,
    fontWeight: '700',
    color: P.gold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: space.xs + 2,
  },
  title: {
    ...type.title,
    fontSize: 28,
    color: P.text,
    marginBottom: space.xl,
  },
  card: {
    backgroundColor: P.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: P.hairline,
    padding: space.lg,
    marginBottom: space.md,
  },
  sectionLabel: {
    ...type.caption,
    fontWeight: '700',
    color: P.textDim,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: space.sm,
  },
  // ── Goal hero ──
  goalCard: {
    padding: space.xl,
    marginBottom: space.lg,
  },
  goalKicker: {
    ...type.caption,
    fontWeight: '700',
    color: P.gold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: space.sm,
  },
  goalText: {
    ...type.title,
    color: P.text,
    lineHeight: 30,
  },
  goalMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
    marginTop: space.md,
  },
  goalMetric: {
    ...type.label,
    color: P.text,
    letterSpacing: 0.4,
  },
  goalSubLine: {
    ...type.caption,
    fontSize: 13,
    color: P.textDim,
    fontStyle: 'italic',
    marginTop: space.md,
  },
  chipGold: {
    alignSelf: 'flex-start',
    backgroundColor: P.gold,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 1,
  },
  chipGoldText: {
    ...type.caption,
    fontWeight: '700',
    color: P.goldInk,
    letterSpacing: 0.4,
  },
  // ── Phase ──
  phaseTitle: {
    ...type.heading,
    color: P.gold,
  },
  phaseBarWrap: {
    marginTop: space.md,
  },
  phaseTrack: {
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: P.hairline,
    overflow: 'hidden',
  },
  phaseTrackFill: {
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: P.gold,
  },
  phaseBarLabels: {
    marginTop: space.xs + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseBarWeek: {
    ...type.caption,
    fontSize: 11,
    fontWeight: '700',
    color: P.gold,
    letterSpacing: 0.6,
    position: 'absolute',
    left: 0,
    top: space.xs + 2,
  },
  phaseBarName: {
    ...type.caption,
    fontSize: 11,
    color: P.textDim,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    maxWidth: '60%',
  },
  phaseIntent: {
    ...type.label,
    fontWeight: '400',
    color: P.text,
    lineHeight: 20,
    marginTop: space.md,
  },
  // ── Split ──
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  chip: {
    borderWidth: 1,
    borderColor: P.hairline,
    backgroundColor: P.bg,
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  chipToday: {
    borderColor: P.gold,
  },
  chipDayLabel: {
    ...type.caption,
    fontSize: 10,
    fontWeight: '700',
    color: P.textDim,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  chipFocusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  chipText: {
    ...type.caption,
    fontSize: 13,
    color: P.text,
    letterSpacing: 0.3,
  },
  chipTextToday: {
    fontWeight: '700',
  },
  todayTag: {
    backgroundColor: P.gold,
    borderRadius: radius.pill,
    paddingHorizontal: space.xs + 2,
    paddingVertical: 1,
  },
  todayTagText: {
    fontSize: 9,
    fontWeight: '700',
    color: P.goldInk,
    letterSpacing: 0.8,
  },
  // ── Rationale ──
  rationaleCard: {
    borderLeftWidth: 3,
    borderLeftColor: P.gold,
  },
  rationaleText: {
    ...type.label,
    fontWeight: '400',
    fontStyle: 'italic',
    color: P.text,
    lineHeight: 21,
  },
  // ── Today mini-card ──
  todayTypeChip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: P.gold,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    marginBottom: space.sm,
  },
  todayTypeChipText: {
    ...type.caption,
    fontSize: 11,
    fontWeight: '700',
    color: P.gold,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  todayTitle: {
    ...type.heading,
    color: P.text,
    lineHeight: 24,
  },
  todaySub: {
    ...type.caption,
    fontSize: 13,
    color: P.textDim,
    marginTop: space.xs + 2,
  },
  fallbackText: {
    ...type.label,
    fontWeight: '400',
    color: P.text,
    lineHeight: 21,
  },
  // ── Footer ──
  footer: {
    paddingHorizontal: screenPadding,
    paddingTop: space.md,
    paddingBottom: space.md,
  },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    marginBottom: space.sm,
  },
  reviewRowText: {
    ...type.label,
    fontWeight: '500',
    color: P.textDim,
  },
  cta: {
    backgroundColor: P.gold,
    borderRadius: radius.pill,
    paddingVertical: space.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaDisabled: {
    opacity: 0.4,
  },
  ctaText: {
    ...type.label,
    fontSize: 17,
    color: P.goldInk,
  },
});
