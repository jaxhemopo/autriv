// components/onboarding/StepShell.js — shared layout for onboarding steps:
// ProgressDots → coach-voice header ("YOUR COACH" label + headline question in
// title type + optional dim subtext; tone-matches the intake step's coach
// card) → keyboard-aware scrollable content slot → footer (quiet ghost Back
// left, gold primary right; disabled = dimmed gold, never light-theme grey).
// Content fades + slides 8→0 on mount (motion.fadeInMs). Dark-only; tokens
// for all spacing/type. Purely presentational — navigation/save handlers are
// passed in via onNext/onBack.
import React, { useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { space, radius, type, motion, screenPadding } from '../../theme/tokens';
import ProgressDots from './ProgressDots';
import PressableScale from './PressableScale';

const C = {
  bg: '#1A1A1A',
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
  goldPressed: 'rgba(212,175,55,0.9)', // pressed-state tint on the ghost Back
  hairline: 'rgba(255,255,255,0.08)',
};

export default function StepShell({
  stepIndex,
  totalSteps,
  coachLine,
  title,
  subtitle,
  onNext,
  onBack,
  nextLabel = 'Continue',
  nextDisabled,
  nextTestID,
  // Optional quiet ghost action rendered beside the primary button (e.g. the
  // intake step's "Skip"). Backward-compatible: omitted → footer is unchanged.
  secondaryLabel,
  onSecondary,
  secondaryDisabled,
  secondaryTestID,
  children,
}) {
  // Content entrance: fade + translateY 8→0 over motion.fadeInMs. Mirrors
  // TrainingScreen's FadeSlideIn (shared-value approach; no entering=).
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(1, {
      duration: motion.fadeInMs,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress]);
  const contentStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 8 }],
  }));

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.dotsWrap}>
        <ProgressDots stepIndex={stepIndex} totalSteps={totalSteps} />
      </View>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View style={contentStyle}>
          <Text style={styles.coachLabel}>YOUR COACH</Text>
          <Text style={styles.title}>{coachLine || title}</Text>
          {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
          <View style={styles.body}>{children}</View>
        </Animated.View>
      </ScrollView>
      <View style={styles.footer}>
        {onBack ? (
          // Crafted ghost Back: chevron + label in textDim, no border or heavy
          // bg — clearly secondary to the gold primary. PressableScale supplies
          // the 0.97 spring + light haptic; the render-prop children (RN
          // Pressable's function-children API) tint icon + label gold while
          // pressed.
          <PressableScale
            style={styles.backButton}
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            {({ pressed }) => (
              <>
                <Ionicons
                  name="chevron-back"
                  size={18}
                  color={pressed ? C.goldPressed : C.textDim}
                />
                <Text style={[styles.backText, pressed && styles.backTextPressed]}>
                  Back
                </Text>
              </>
            )}
          </PressableScale>
        ) : (
          <View />
        )}
        <View style={styles.footerActions}>
          {!!secondaryLabel && !!onSecondary && (
            <PressableScale
              style={[styles.secondaryButton, secondaryDisabled && styles.secondaryDisabled]}
              onPress={onSecondary}
              disabled={secondaryDisabled}
              testID={secondaryTestID}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!secondaryDisabled }}
            >
              <Text style={styles.secondaryText}>{secondaryLabel}</Text>
            </PressableScale>
          )}
          <PressableScale
            style={[styles.nextButton, nextDisabled && styles.nextButtonDisabled]}
            onPress={onNext}
            disabled={nextDisabled}
            testID={nextTestID}
            accessibilityRole="button"
            accessibilityState={{ disabled: !!nextDisabled }}
          >
            <Text style={styles.nextText}>{nextLabel}</Text>
          </PressableScale>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
  },
  dotsWrap: {
    paddingTop: space.xxxl + space.md,
    paddingBottom: space.lg,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: screenPadding,
    paddingBottom: space.xl,
  },
  coachLabel: {
    ...type.caption,
    color: C.gold,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: space.sm,
  },
  title: {
    ...type.title,
    color: C.text,
    marginBottom: space.sm,
  },
  subtitle: {
    ...type.body,
    color: C.textDim,
    lineHeight: 22,
  },
  body: {
    marginTop: space.xl,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: screenPadding,
    paddingTop: space.md,
    paddingBottom: space.xxl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingLeft: space.sm,
    paddingRight: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.pill,
  },
  backText: {
    ...type.label,
    color: C.textDim,
  },
  backTextPressed: {
    color: C.goldPressed,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  secondaryButton: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.pill,
  },
  secondaryDisabled: {
    opacity: 0.4,
  },
  secondaryText: {
    ...type.label,
    color: C.textDim,
  },
  nextButton: {
    paddingHorizontal: space.xxl,
    paddingVertical: space.md + 2,
    borderRadius: radius.pill,
    backgroundColor: C.gold,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 140,
  },
  nextButtonDisabled: {
    opacity: 0.4,
  },
  nextText: {
    ...type.label,
    fontSize: 16,
    color: C.goldInk,
  },
});
