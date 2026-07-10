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
// Dark-only palette matching the onboarding kit; staggered fade+slide
// entrances via plain shared values (no `entering=` — repo convention).
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
// deadline) reads as a build-week-by-week line instead of a countdown.
function goalCountdown(goal) {
  if (!goal) return { open: false, text: null };
  if (goal.archetype === 'open' || !goal.deadline) {
    return { open: true, text: 'Open-ended — we build week by week' };
  }
  const deadline = new Date(goal.deadline);
  if (isNaN(deadline.getTime())) return { open: false, text: null };
  const days = Math.ceil((deadline.getTime() - Date.now()) / 86400000);
  if (days <= 0) return { open: false, text: 'due' };
  if (days >= 14) return { open: false, text: `${Math.floor(days / 7)}w to go` };
  return { open: false, text: `${days}d` };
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

  const countdown = goalCountdown(goal);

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
          <FadeSlideIn delay={nextDelay()} style={styles.card}>
            <Text style={styles.sectionLabel}>GOAL</Text>
            <Text style={styles.goalText}>{goal.text}</Text>
            {countdown.open ? (
              <Text style={styles.openEnded}>{countdown.text}</Text>
            ) : countdown.text ? (
              <View style={styles.chipGold}>
                <Text style={styles.chipGoldText}>{countdown.text}</Text>
              </View>
            ) : null}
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
            {!!program.block_intent && (
              <Text style={styles.phaseIntent}>{program.block_intent}</Text>
            )}
          </FadeSlideIn>
        )}

        {hasSplit && (
          <FadeSlideIn delay={nextDelay()} style={styles.card}>
            <Text style={styles.sectionLabel}>SPLIT</Text>
            <View style={styles.chipRow}>
              {split.map((focus, i) => (
                <View key={`${focus}-${i}`} style={styles.chip}>
                  <Text style={styles.chipText}>{titleCase(focus)}</Text>
                </View>
              ))}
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
            <Text style={styles.todayText}>
              {[
                `First session: ${todayCard.title}`,
                todayCard.type ? titleCase(todayCard.type) : null,
                typeof todayCard.exercises_count === 'number'
                  ? `${todayCard.exercises_count} exercises`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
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
  goalText: {
    ...type.heading,
    color: P.text,
    lineHeight: 24,
  },
  openEnded: {
    ...type.caption,
    fontSize: 13,
    color: P.textDim,
    fontStyle: 'italic',
    marginTop: space.sm,
  },
  chipGold: {
    alignSelf: 'flex-start',
    backgroundColor: P.gold,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 1,
    marginTop: space.sm,
  },
  chipGoldText: {
    ...type.caption,
    fontWeight: '700',
    color: P.goldInk,
    letterSpacing: 0.4,
  },
  phaseTitle: {
    ...type.heading,
    color: P.gold,
  },
  phaseIntent: {
    ...type.label,
    fontWeight: '400',
    color: P.text,
    lineHeight: 20,
    marginTop: space.xs + 2,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  chip: {
    borderWidth: 1,
    borderColor: P.hairline,
    backgroundColor: P.bg,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
  },
  chipText: {
    ...type.caption,
    fontSize: 13,
    color: P.text,
    letterSpacing: 0.3,
  },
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
  todayText: {
    ...type.label,
    fontWeight: '500',
    color: P.text,
    lineHeight: 21,
  },
  fallbackText: {
    ...type.label,
    fontWeight: '400',
    color: P.text,
    lineHeight: 21,
  },
  footer: {
    paddingHorizontal: screenPadding,
    paddingTop: space.md,
    paddingBottom: space.md,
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
