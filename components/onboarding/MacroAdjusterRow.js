// components/onboarding/MacroAdjusterRow.js — labelled −/+ adjuster row for
// the calculator step: label + signed percentage readout on the left, round
// gold −/+ buttons flanking a tabular-nums value on the right. Purely
// presentational — the adjustment math stays in the screen and arrives via
// onDecrease/onIncrease. Press-spring + light haptic via PressableScale.
// Dark-only; spacing/type/radius from theme/tokens.js.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { space, radius, type } from '../../theme/tokens';
import PressableScale from './PressableScale';

const C = {
  card: '#2A2A2A',
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
  hairline: 'rgba(255,255,255,0.08)',
};

export default function MacroAdjusterRow({
  label,
  value,
  unit,
  percentage,
  onDecrease,
  onIncrease,
  disabled,
}) {
  return (
    <View style={styles.row}>
      <View style={styles.labelCol}>
        <Text style={styles.label}>{label}</Text>
        {percentage !== undefined && (
          <Text style={styles.percentage}>
            {percentage >= 0 ? '+' : ''}{Math.round(percentage * 100)}%
          </Text>
        )}
      </View>
      <View style={styles.controls}>
        <PressableScale
          style={[styles.button, disabled && styles.buttonDim]}
          onPress={onDecrease}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
        >
          <Text style={styles.glyph}>−</Text>
        </PressableScale>
        <Text style={styles.value}>{value} {unit}</Text>
        <PressableScale
          style={[styles.button, disabled && styles.buttonDim]}
          onPress={onIncrease}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
        >
          <Text style={styles.glyph}>+</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.lg,
    paddingHorizontal: space.lg + space.xs,
    backgroundColor: C.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: C.hairline,
    marginBottom: space.md,
  },
  labelCol: {
    flex: 1,
  },
  label: {
    ...type.heading,
    fontSize: 16,
    color: C.text,
  },
  percentage: {
    ...type.caption,
    color: C.textDim,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
  },
  button: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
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
