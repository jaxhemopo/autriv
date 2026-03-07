import React, { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const MealCard = ({
    meal,
    index,
    colors,
    isDarkMode,
    navigation,
    userId,
    onAction,
    onTimePress
}) => {
    return (
        <TouchableOpacity
            style={[
                styles.mealCard,
                {
                    backgroundColor: isDarkMode ? '#2A2A2A' : colors.card,
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.05)' : colors.border,
                    shadowColor: isDarkMode ? '#000' : '#000',
                    shadowOpacity: isDarkMode ? 0 : 0.05,
                }
            ]}
            onPress={() => {
                // Navigate to RefinedMealAnalysisScreen in edit mode
                navigation.navigate('RefinedMealAnalysis', {
                    editingMealId: meal.meal_id,
                    originalDate: meal.timestamp, // Pass original created_at to preserve date
                    mealName: meal.meal_name,
                    userId: userId
                });
            }}
            activeOpacity={0.7}
        >
            <View style={styles.mealHeader}>
                <View style={styles.mealTitleRow}>
                    <Text style={[styles.mealName, { color: colors.text }]}>
                        {meal.meal_name || 'Unnamed Meal'}
                    </Text>
                    <TouchableOpacity
                        style={styles.mealTypeButton}
                        onPress={(e) => {
                            e.stopPropagation(); // Prevent card tap when clicking time
                            onTimePress && onTimePress(meal);
                        }}
                    >
                        <View style={[styles.mealTypeChip, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                            <Ionicons name="time-outline" size={14} color="#D4AF37" style={{ marginRight: 4 }} />
                            <Text style={styles.mealTypeLabel}>
                                {meal.timestamp ? new Date(meal.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'N/A'}
                            </Text>
                            <Ionicons name="pencil" size={10} color="#64748b" style={{ marginLeft: 4 }} />
                        </View>
                    </TouchableOpacity>
                </View>
                <View style={styles.mealActions}>
                    {meal.favourite && (
                        <Ionicons name="heart" size={16} color="#D4AF37" style={styles.favoriteIcon} />
                    )}
                    <TouchableOpacity
                        style={styles.mealActionButton}
                        onPress={(e) => {
                            e.stopPropagation(); // Prevent card tap when clicking action button
                            onAction && onAction(meal);
                        }}
                    >
                        <Ionicons name="ellipsis-vertical" size={16} color={colors.textSecondary} />
                    </TouchableOpacity>
                </View>
            </View>

            <View style={styles.mealCardContent}>
                <View style={styles.caloriesBadge}>
                    <Text style={[styles.mealCardCalories, { color: '#D4AF37' }]}>{Math.round(meal.calories || 0)}</Text>
                    <Text style={styles.caloriesUnit}>kcal</Text>
                </View>
                <View style={styles.mealCardMacros}>
                    <View style={styles.macroItem}>
                        <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>P</Text>
                        <Text style={[styles.mealCardMacro, { color: colors.text }]}>{Math.round(meal.protein || 0)}g</Text>
                    </View>
                    <View style={styles.macroItem}>
                        <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>C</Text>
                        <Text style={[styles.mealCardMacro, { color: colors.text }]}>{Math.round(meal.carbs || 0)}g</Text>
                    </View>
                    <View style={styles.macroItem}>
                        <Text style={[styles.macroLabel, { color: colors.textSecondary }]}>F</Text>
                        <Text style={[styles.mealCardMacro, { color: colors.text }]}>{Math.round(meal.fat || 0)}g</Text>
                    </View>
                </View>
            </View>
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    mealCard: {
        borderRadius: 16,
        padding: 16,
        marginBottom: 12,
        borderWidth: 1,
        shadowOffset: { width: 0, height: 2 },
        shadowRadius: 8,
        elevation: 2,
    },
    mealHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    mealTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    mealName: {
        fontSize: 16,
        fontWeight: '700',
        marginRight: 8,
        flexShrink: 1,
    },
    mealTypeButton: {
        marginLeft: 8,
    },
    mealTypeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12,
    },
    mealTypeLabel: {
        fontSize: 10,
        fontWeight: '600',
        color: '#64748b',
    },
    mealActions: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    favoriteIcon: {
        marginRight: 8,
    },
    mealActionButton: {
        padding: 4,
    },
    mealCardContent: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    caloriesBadge: {
        flexDirection: 'row',
        alignItems: 'baseline',
    },
    mealCardCalories: {
        fontSize: 20,
        fontWeight: '800',
        marginRight: 4,
    },
    caloriesUnit: {
        fontSize: 12,
        fontWeight: '600',
        color: '#888',
    },
    mealCardMacros: {
        flexDirection: 'row',
        gap: 12,
    },
    macroItem: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 4,
    },
    macroLabel: {
        fontSize: 10,
        fontWeight: '600',
    },
    mealCardMacro: {
        fontSize: 14,
        fontWeight: '600',
    },
});

export default memo(MealCard);
