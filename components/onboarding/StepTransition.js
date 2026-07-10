// components/onboarding/StepTransition.js — slide+fade between onboarding
// steps. Forward navigation slides in from the right, back from the left
// (direction inferred by tracking the previous step index). Plain
// useSharedValue / useAnimatedStyle / withTiming — no `entering=` layout
// animations (no precedent in this repo). Purely visual: children render
// exactly as passed.
import React, { useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { motion } from '../../theme/tokens';

const OFFSET = 32;
const BG = '#1A1A1A';

export default function StepTransition({ stepIndex, children }) {
  const prevStep = useRef(stepIndex);
  const translateX = useSharedValue(OFFSET);
  const opacity = useSharedValue(0);

  useEffect(() => {
    // Forward (or first mount, where prev === current) enters from the right;
    // back enters from the left.
    const direction = stepIndex >= prevStep.current ? 1 : -1;
    prevStep.current = stepIndex;
    const timing = { duration: motion.screenMs, easing: Easing.out(Easing.cubic) };
    translateX.value = direction * OFFSET;
    opacity.value = 0;
    translateX.value = withTiming(0, timing);
    opacity.value = withTiming(1, timing);
  }, [stepIndex, translateX, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.fill, animatedStyle]}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BG,
  },
  fill: {
    flex: 1,
  },
});
