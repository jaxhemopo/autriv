// screens/PlanBuildingScreen.js — B-003 T15: the plan-building interstitial.
//
// Onboarding hands off here after the intake step. This screen AWAITS the
// blocking onboarding-plan edge function (goal extraction + program +
// today's card, server-side) while a gold orb pulses and coach-voice lines
// cycle. It ALWAYS moves forward:
//   status ok|partial → replace('PlanReveal', { plan: data })
//   failed / invoke error / throw → replace('PlanReveal', { plan: null })
// A minimum ~2s display keeps the moment feeling considered even when the
// function returns fast. No back affordance: headerShown false + gesture
// disabled in App.js, Android hardware back is a no-op while mounted.
//
// Dark-only palette matching the onboarding kit; plain shared-value
// animations (no `entering=` layout animations — repo convention).
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, BackHandler } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withRepeat,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import { supabase } from '../supabaseClient';
import { space, type, screenPadding } from '../theme/tokens';

const P = {
  bg: '#1A1A1A',
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
};

const COACH_LINES = [
  'Reading what you told me…',
  'Shaping your weeks…',
  "Picking today's session…",
  'Setting up your first week…',
];

const MIN_DISPLAY_MS = 2000; // feels considered, never a flash
const LINE_CYCLE_MS = 2500;
const LINE_FADE_MS = 220;

const ORB_SIZE = 96;
const RING_SIZE = 128;

export default function PlanBuildingScreen({ navigation, route }) {
  const { eventText = '', weaknessText = '', freeText = '', userId } = route?.params ?? {};

  // ── Orb: soft breathing scale + opacity; outer ring pulses outward. ──
  const orbScale = useSharedValue(1);
  const orbOpacity = useSharedValue(0.75);
  const ringScale = useSharedValue(0.9);
  const ringOpacity = useSharedValue(0.35);

  useEffect(() => {
    const breathe = { duration: 1100, easing: Easing.inOut(Easing.quad) };
    orbScale.value = withRepeat(
      withSequence(withTiming(1.08, breathe), withTiming(1, breathe)),
      -1,
      false
    );
    orbOpacity.value = withRepeat(
      withSequence(withTiming(1, breathe), withTiming(0.75, breathe)),
      -1,
      false
    );
    // Sonar ring: expand + fade out, snap back, repeat.
    ringScale.value = withRepeat(
      withSequence(
        withTiming(1.55, { duration: 2200, easing: Easing.out(Easing.quad) }),
        withTiming(0.9, { duration: 1 })
      ),
      -1,
      false
    );
    ringOpacity.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 2200, easing: Easing.out(Easing.quad) }),
        withTiming(0.35, { duration: 1 })
      ),
      -1,
      false
    );
  }, [orbScale, orbOpacity, ringScale, ringOpacity]);

  const orbStyle = useAnimatedStyle(() => ({
    opacity: orbOpacity.value,
    transform: [{ scale: orbScale.value }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value }],
  }));

  // ── Coach lines: cycle with a fade every ~2.5s. ──
  const [lineIndex, setLineIndex] = useState(0);
  const lineOpacity = useSharedValue(1);

  const advanceLine = () => {
    setLineIndex((i) => (i + 1) % COACH_LINES.length);
    lineOpacity.value = withTiming(1, { duration: LINE_FADE_MS });
  };

  useEffect(() => {
    const id = setInterval(() => {
      lineOpacity.value = withTiming(0, { duration: LINE_FADE_MS }, (finished) => {
        if (finished) runOnJS(advanceLine)();
      });
    }, LINE_CYCLE_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lineStyle = useAnimatedStyle(() => ({ opacity: lineOpacity.value }));

  // ── Android hardware back: no-op while the plan builds. ──
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  // ── The blocking call. Never traps the user here: every outcome routes
  // forward to PlanReveal (with the plan, or with null for the warm fallback).
  useEffect(() => {
    let cancelled = false;
    const startedAt = Date.now();

    (async () => {
      let plan = null;
      try {
        if (userId) {
          const { data, error } = await supabase.functions.invoke('onboarding-plan', {
            body: { user_id: userId, eventText, weaknessText, freeText },
          });
          if (!error && data && (data.status === 'ok' || data.status === 'partial')) {
            plan = data;
          } else if (error) {
            console.warn('[plan-building] onboarding-plan invoke error:', error?.message || error);
          } else {
            console.warn('[plan-building] onboarding-plan returned status:', data?.status);
          }
        } else {
          console.warn('[plan-building] missing userId — skipping plan generation');
        }
      } catch (e) {
        console.warn('[plan-building] onboarding-plan threw:', e?.message || e);
      }

      // Minimum display so a fast response still reads as deliberate work.
      const remaining = MIN_DISPLAY_MS - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      if (!cancelled) {
        navigation.replace('PlanReveal', { plan });
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.orbWrap}>
        <Animated.View style={[styles.ring, ringStyle]} />
        <Animated.View style={[styles.orb, orbStyle]} />
      </View>
      <Animated.View style={lineStyle}>
        <Text style={styles.coachLine}>{COACH_LINES[lineIndex]}</Text>
      </Animated.View>
      <Text style={styles.subLine}>Your coach is building your plan</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: P.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: screenPadding,
  },
  orbWrap: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xxl,
  },
  ring: {
    position: 'absolute',
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: 1.5,
    borderColor: P.gold,
  },
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    backgroundColor: P.gold,
    shadowColor: P.gold,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 12,
  },
  coachLine: {
    ...type.heading,
    color: P.text,
    textAlign: 'center',
    marginBottom: space.sm,
  },
  subLine: {
    ...type.caption,
    color: P.textDim,
    textAlign: 'center',
    letterSpacing: 0.4,
  },
});
