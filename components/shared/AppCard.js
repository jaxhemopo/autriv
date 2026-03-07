import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { Ionicons } from '@expo/vector-icons';

const AppCard = ({ title, children, icon, onPress, style, contentStyle }) => {
    const { colors, isDarkMode } = useTheme();

    const CardComponent = onPress ? TouchableOpacity : View;

    return (
        <CardComponent
            style={[
                styles.card,
                {
                    backgroundColor: colors.card,
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                    shadowColor: isDarkMode ? '#000' : '#000',
                },
                style
            ]}
            onPress={onPress}
            activeOpacity={0.7}
        >
            {title && (
                <View style={styles.header}>
                    <View style={styles.titleRow}>
                        {icon && <Ionicons name={icon} size={20} color={colors.primary} style={styles.icon} />}
                        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
                    </View>
                    {onPress && <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />}
                </View>
            )}
            <View style={[styles.content, contentStyle]}>
                {children}
            </View>
        </CardComponent>
    );
};

const styles = StyleSheet.create({
    card: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 16,
        marginBottom: 16,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 2,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    icon: {
        marginRight: 8,
    },
    title: {
        fontSize: 16,
        fontWeight: '600',
    },
    content: {
        // flex: 1,
    }
});

export default AppCard;
