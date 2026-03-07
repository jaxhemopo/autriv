import React, { memo } from 'react';
import { TouchableOpacity, Text, StyleSheet } from 'react-native';

const DateChip = ({ item, selectedDate, onSelect, colors }) => {
    const isSelected = selectedDate === item.value;

    return (
        <TouchableOpacity
            style={[
                styles.dateChip,
                isSelected && styles.dateChipSelected,
                { backgroundColor: isSelected ? '#D4AF37' : colors.card }
            ]}
            onPress={() => onSelect(item.value)}
            accessibilityRole="button"
            accessibilityLabel={`Select date ${item.label}`}
            accessibilityState={{ selected: isSelected }}
        >
            <Text style={[
                styles.dateChipText,
                isSelected && styles.dateChipTextSelected,
                { color: isSelected ? '#ffffff' : colors.text }
            ]}>
                {item.label}
            </Text>
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    dateChip: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 20,
        marginRight: 8,
        borderWidth: 1,
        borderColor: 'transparent',
    },
    dateChipSelected: {
        backgroundColor: '#D4AF37', // Gold
    },
    dateChipText: {
        fontSize: 14,
        fontWeight: '600',
    },
    dateChipTextSelected: {
        color: '#1A1A1A', // Dark text on gold
        fontWeight: '700',
    },
});

export default memo(DateChip);
