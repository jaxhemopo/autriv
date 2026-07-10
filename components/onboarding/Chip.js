// components/onboarding/Chip.js — pill single-select option. Same states as
// SelectCard: selected = gold fill + gold-ink text; unselected = card bg +
// hairline. Press-spring + light haptic via PressableScale. Dark-only.
import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { space, radius, type } from '../../theme/tokens';
import PressableScale from './PressableScale';

const C = {
  card: '#2A2A2A',
  text: '#F5F5F5',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
  hairline: 'rgba(255,255,255,0.08)',
};

export default function Chip({ label, selected, onPress, testID }) {
  return (
    <PressableScale
      style={[styles.chip, selected && styles.chipSelected]}
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
    >
      <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: space.lg,
    paddingVertical: space.sm + 2,
    borderRadius: radius.pill,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.hairline,
    alignSelf: 'flex-start',
  },
  chipSelected: {
    backgroundColor: C.gold,
    borderColor: C.gold,
  },
  label: {
    ...type.label,
    color: C.text,
  },
  labelSelected: {
    color: C.goldInk,
  },
});
