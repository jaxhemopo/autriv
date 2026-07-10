// components/onboarding/Stepper.js — round gold −/+ stepper with a
// tabular-nums value readout. Clamps to [min, max] in `step` increments;
// light haptic per tick (via PressableScale). Optional format(v) for the
// readout (e.g. v => `${v} min`). Optional `slider` prop ({ min, max, step },
// defaulting to the stepper's own min/max/step) renders a gold Slider under
// the −/value/+ row for coarse control (value-first row, slider beneath),
// with min/max scale captions and a light haptic on release. When `slider`
// is present the readout upsizes to type.title. Backward-compatible: without
// `slider` the render output is the original single row. Dark-only; tokens
// for spacing/type.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Slider from '@react-native-community/slider';
import { space, type } from '../../theme/tokens';
import PressableScale, { triggerHaptic } from './PressableScale';

const C = {
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
  track: 'rgba(255,255,255,0.12)',
};

export default function Stepper({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  format,
  slider,
  // Opt-in gold value readout (e.g. the training step's live minutes).
  // Backward-compatible: omitted → readout stays text-colored.
  accent,
}) {
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const atMin = value <= min;
  const atMax = value >= max;
  const fmt = (v) => (format ? format(v) : String(v));

  const decrease = () => {
    const next = clamp(value - step);
    if (next !== value) onChange(next);
  };
  const increase = () => {
    const next = clamp(value + step);
    if (next !== value) onChange(next);
  };

  const row = (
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
      <Text style={[styles.value, slider && styles.valueLarge, accent && styles.valueAccent]}>{fmt(value)}</Text>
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

  if (!slider) return row;

  const sMin = slider.min ?? min;
  const sMax = slider.max ?? max;
  const sStep = slider.step ?? step;

  return (
    <View>
      {row}
      <Slider
        style={styles.slider}
        minimumValue={sMin}
        maximumValue={sMax}
        step={sStep}
        value={value}
        onValueChange={onChange}
        onSlidingComplete={() => triggerHaptic('light')}
        minimumTrackTintColor={C.gold}
        maximumTrackTintColor={C.track}
        thumbTintColor={C.gold}
      />
      <View style={styles.scaleRow}>
        <Text style={styles.scaleText}>{fmt(sMin)}</Text>
        <Text style={styles.scaleText}>{fmt(sMax)}</Text>
      </View>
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
  valueLarge: {
    ...type.title,
    minWidth: 132,
  },
  valueAccent: {
    color: C.gold,
  },
  slider: {
    width: '100%',
    height: 40,
    marginTop: space.sm,
  },
  scaleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  scaleText: {
    ...type.caption,
    color: C.textDim,
  },
});
