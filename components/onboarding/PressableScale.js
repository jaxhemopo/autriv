// components/onboarding/PressableScale.js — shared press affordance for the
// onboarding kit. Mirrors screens/TrainingScreen.js: scale to 0.97 on press-in
// with tokens.motion.press, back to 1 on release, light haptic on press.
// Dark-only; no theme lookups.
import React from 'react';
import { Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { motion } from '../../theme/tokens';

export const triggerHaptic = (strength) => {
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

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export default function PressableScale({
  style,
  onPress,
  hapticStyle = 'light',
  disabled,
  children,
  ...rest
}) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  return (
    <AnimatedPressable
      style={[style, animatedStyle]}
      disabled={disabled}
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
}
