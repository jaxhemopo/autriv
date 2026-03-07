import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

/**
 * FeedbackAlert Component
 * Displays the highest priority feedback item.
 * 
 * @param {Object} props
 * @param {Array} props.feedback - Array of feedback items
 * @param {Function} props.onDismiss - Callback when dismiss button is pressed (id) => void
 * @param {Function} props.onPress - Callback when alert is pressed (item) => void
 */
const FeedbackAlert = ({ feedback, onDismiss, onPress }) => {
    const { isDarkMode, colors } = useTheme();

    if (!feedback || feedback.length === 0) return null;

    // Take the highest priority item (first one, as they are sorted)
    const item = feedback[0];

    const handleDismiss = () => {
        if (onDismiss) {
            onDismiss(item.id);
        }
    };

    const handlePress = () => {
        if (onPress) {
            onPress(item);
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.card, borderColor: item.color || colors.primary }]}>
            <TouchableOpacity
                style={styles.contentContainer}
                onPress={handlePress}
                activeOpacity={0.7}
            >
                <View style={[styles.iconContainer, { backgroundColor: item.color ? `${item.color}20` : `${colors.primary}20` }]}>
                    <Ionicons
                        name={item.icon || 'information-circle'}
                        size={24}
                        color={item.color || colors.primary}
                    />
                </View>

                <View style={styles.textContainer}>
                    <Text style={[styles.message, { color: colors.text }]}>
                        {item.message}
                    </Text>
                </View>
            </TouchableOpacity>

            <TouchableOpacity
                style={styles.dismissButton}
                onPress={handleDismiss}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 20,
        marginTop: 16,
        marginBottom: 8,
        padding: 12,
        borderRadius: 12,
        borderLeftWidth: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    contentContainer: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    iconContainer: {
        width: 40,
        height: 40,
        borderRadius: 20,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    textContainer: {
        flex: 1,
        marginRight: 8,
    },
    message: {
        fontSize: 14,
        fontWeight: '500',
        lineHeight: 20,
    },
    dismissButton: {
        padding: 4,
    },
});

export default FeedbackAlert;
