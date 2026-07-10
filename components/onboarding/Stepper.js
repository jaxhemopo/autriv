// components/onboarding/Stepper.js — round gold −/+ stepper with a
// tabular-nums value readout. Clamps to [min, max] in `step` increments;
// light haptic per tick (via PressableScale). Optional format(v) for the
// readout (e.g. v => `${v} min`). Dark-only; tokens for spacing/type.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { space, type } from '../../theme/tokens';
import PressableScale from './PressableScale';

const C = {
  text: '#F5F5F5',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
};

export default function Stepper({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  format,
}) {
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const atMin = value <= min;
  const atMax = value >= max;

  const decrease = () => {
    const next = clamp(value - step);
    if (next !== value) onChange(next);
  };
  const increase = () => {
    const next = clamp(value + step);
    if (next !== value) onChange(next);
  };

  return (
    <View style={styles.row}>
      <PressableScale
        style={[styles.button, atMin && styles.buttonDim]}
        onPress={decrease}
        disabled={atMin}
        accessibilityRole="button"
        accessibilityLabel="Decrease"
      >
        <Text style={styles.glyph}>−</Text>
      </PressableScale>
      <Text style={styles.value}>{format ? format(value) : String(value)}</Text>
      <PressableScale
        style={[styles.button, atMax && styles.buttonDim]}
        onPress={increase}
        disabled={atMax}
        accessibilityRole="button"
        accessibilityLabel="Increase"
      >
        <Text style={styles.glyph}>+</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
  },
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonDim: {
    opacity: 0.4,
  },
  glyph: {
    color: C.goldInk,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 24,
  },
  value: {
    ...type.heading,
    color: C.text,
    minWidth: 88,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});
