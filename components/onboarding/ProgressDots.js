// components/onboarding/ProgressDots.js — onboarding progress indicator.
// Completed steps: gold-filled. Current: gold ring. Upcoming: faint.
// Dark-only; spacing from theme/tokens.js.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { space } from '../../theme/tokens';

const GOLD = '#D4AF37';
const FAINT = 'rgba(255,255,255,0.12)';

export default function ProgressDots({ stepIndex, totalSteps }) {
  return (
    <View style={styles.row}>
      {Array.from({ length: totalSteps }).map((_, i) => {
        const style =
          i < stepIndex
            ? styles.completed
            : i === stepIndex
              ? styles.current
              : styles.upcoming;
        return <View key={i} style={[styles.dot, style]} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: space.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  completed: {
    backgroundColor: GOLD,
  },
  current: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: GOLD,
  },
  upcoming: {
    backgroundColor: FAINT,
  },
});
