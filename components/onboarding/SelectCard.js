// components/onboarding/SelectCard.js — full-width single-select option card.
// Selected: gold fill + gold-ink text. Unselected: card bg + hairline border.
// Press-spring 0.97 (tokens.motion.press) + light haptic via PressableScale.
// Dark-only; spacing/type/radius from theme/tokens.js.
import React from 'react';
import { Text, StyleSheet } from 'react-native';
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

export default function SelectCard({ label, description, selected, onPress }) {
  return (
    <PressableScale
      style={[styles.card, selected && styles.cardSelected]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
    >
      <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
      {!!description && (
        <Text style={[styles.description, selected && styles.descriptionSelected]}>
          {description}
        </Text>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    paddingHorizontal: space.lg + space.xs,
    paddingVertical: space.lg,
    borderRadius: radius.card,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.hairline,
    marginBottom: space.md,
  },
  cardSelected: {
    backgroundColor: C.gold,
    borderColor: C.gold,
  },
  label: {
    ...type.heading,
    color: C.text,
  },
  labelSelected: {
    color: C.goldInk,
  },
  description: {
    ...type.caption,
    color: C.textDim,
    marginTop: space.xs,
  },
  descriptionSelected: {
    color: C.goldInk,
  },
});
