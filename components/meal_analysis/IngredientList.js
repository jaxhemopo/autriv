import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';

const IngredientList = ({
    ingredients,
    onUpdatePortion,
    onManualEdit,
    getNutrition,
    colors,
    isDarkMode,
    onAddIngredient
}) => {
    if (!ingredients || ingredients.length === 0) {
        return (
            <View style={styles.emptyContainer}>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                    No ingredients loaded
                </Text>
                <View style={styles.bottomAddIngredientContainer}>
                    <TouchableOpacity
                        onPress={onAddIngredient}
                        style={[styles.addIngredientButton, {
                            backgroundColor: colors.primary,
                            shadowColor: '#000',
                            shadowOpacity: 0.2,
                        }]}
                    >
                        <Ionicons name="add-circle" size={22} color="#ffffff" />
                        <Text style={[styles.addIngredientText, { color: '#ffffff' }]}>Add Ingredient</Text>
                    </TouchableOpacity>
                </View>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {ingredients.map((ingredient, index) => {
                const portionGrams = ingredient.portionGrams || 0;

                // Determine serving type info
                const servingType = ingredient.serving_type || 'per_100g';
                const macrosStoredAs = ingredient.macros_stored_as || 'per_100g';
                const isPerServingModel = (servingType === 'per_serving') || (macrosStoredAs === 'per_serving');
                const isTrueUnitServing = isPerServingModel && (!ingredient.serving_weight_grams || ingredient.serving_weight_grams <= 1);
                const isPerServing = isTrueUnitServing;

                const isRemoved = portionGrams === 0;

                return (
                    <View
                        key={ingredient.id || index}
                        style={[styles.ingredientCard, {
                            backgroundColor: colors.card,
                            borderColor: isRemoved ? colors.error : colors.border,
                            opacity: isRemoved ? 0.7 : 1
                        }]}
                    >
                        {/* Header Row */}
                        <View style={styles.ingredientHeader}>
                            <View style={styles.ingredientTitleRow}>
                                <Text style={[styles.ingredientName, { color: colors.text }]}>
                                    {ingredient.name}
                                </Text>
                                {ingredient.brand_name && (
                                    <Text style={[styles.brandName, { color: colors.textSecondary }]}>
                                        {ingredient.brand_name}
                                    </Text>
                                )}
                            </View>
                            <TouchableOpacity
                                onPress={() => onUpdatePortion(index, 0)}
                                style={styles.removeButton}
                            >
                                <Ionicons name="close-circle-outline" size={24} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {isRemoved && (
                            <Text style={[styles.removedMessage, { color: colors.error }]}>
                                🚫 Removed from meal
                            </Text>
                        )}

                        {/* Serving type indicator */}
                        {ingredient.serving_type && portionGrams > 0 && (
                            <Text style={[styles.servingTypeText, {
                                color: isPerServing
                                    ? (isDarkMode ? '#D4AF37' : '#D4AF37')
                                    : (isDarkMode ? '#3b82f6' : '#2563eb')
                            }]}>
                                {(ingredient.serving_qty === 1 && ingredient.serving_unit) ||
                                    isPerServing
                                    ? '🍔 Fixed serving' : '⚖️ Per 100g'}
                                {ingredient.serving_detection_reason && (
                                    <Text style={[styles.servingReasonText, { color: isDarkMode ? '#9ca3af' : '#6b7280' }]}>
                                        {' '}({ingredient.serving_detection_reason})
                                    </Text>
                                )}
                            </Text>
                        )}

                        <View style={styles.ingredientDetails}>
                            <View style={styles.portionRow}>
                                <Text style={[styles.portionText, { color: colors.textSecondary }, isRemoved && styles.removedText]}>
                                    {isRemoved ? 'Removed' : (
                                        (() => {
                                            // Check if it's a per-serving item with unit-based serving (bun, burger, cup, serving, etc.)
                                            const isWeightUnit = /^(g|gram|grams)$/i.test(ingredient.serving_unit || '');

                                            if (isPerServing && !isWeightUnit) {
                                                // Unit-based per-serving: show as "Portion: 1 burger", "Portion: 2 servings", etc.
                                                return `Portion: ${portionGrams} ${ingredient.serving_unit || 'serving'}${portionGrams !== 1 ? 's' : ''}`;
                                            } else {
                                                // Weight-based (g/grams) or per-100g: show as "Portion: 30g", "Portion: 100g", etc.
                                                return `Portion: ${portionGrams}g`;
                                            }
                                        })()
                                    )}
                                </Text>
                                <TouchableOpacity
                                    style={styles.editButton}
                                    onPress={() => onManualEdit(index)}
                                >
                                    <Ionicons name="pencil" size={16} color={colors.primary} />
                                </TouchableOpacity>
                            </View>
                            {portionGrams > 0 && (() => {
                                const nutrition = getNutrition(ingredient);
                                const calories = Math.round(nutrition.calories || 0);
                                const protein = Math.round((nutrition.protein || 0) * 10) / 10;
                                return (
                                    <Text style={[styles.nutritionText, { color: colors.textSecondary }]}>
                                        {calories} cal, {protein}g protein
                                    </Text>
                                );
                            })()}
                        </View>

                        {/* Slider for portion adjustment */}
                        <View style={styles.sliderContainer}>
                            {/* Check if this is a per-serving item */}
                            {isPerServing ? (
                                // Per-serving slider (0-8 servings, 0 = removed)
                                <>
                                    <Slider
                                        style={styles.slider}
                                        minimumValue={0} // 0 = removed
                                        maximumValue={8} // 0-8 servings
                                        value={Math.min(8, Math.max(0, portionGrams))}
                                        onValueChange={(value) => onUpdatePortion(index, Math.round(value))}
                                        minimumTrackTintColor={colors.primary}
                                        maximumTrackTintColor={colors.border}
                                        thumbStyle={{ backgroundColor: colors.primary }}
                                    />
                                    <View style={styles.portionControls}>
                                        <TouchableOpacity
                                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                                            onPress={() => onUpdatePortion(index, Math.max(0, portionGrams - 1))}
                                        >
                                            <Ionicons name="remove" size={20} color={colors.text} />
                                        </TouchableOpacity>

                                        <Text style={[styles.sliderValue, { color: colors.textSecondary }]}>
                                            {portionGrams === 0 ? 'Removed' : `${Math.round(portionGrams)} serving${Math.round(portionGrams) !== 1 ? 's' : ''}`}
                                        </Text>

                                        <TouchableOpacity
                                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                                            onPress={() => onUpdatePortion(index, Math.min(8, portionGrams + 1))}
                                        >
                                            <Ionicons name="add" size={20} color={colors.text} />
                                        </TouchableOpacity>
                                    </View>
                                </>
                            ) : (
                                // Per-100g slider (0-500g)
                                <>
                                    <Slider
                                        style={styles.slider}
                                        minimumValue={0} // Allow 0g portions
                                        maximumValue={500}
                                        value={Math.min(500, Math.max(0, portionGrams))}
                                        onValueChange={(value) => onUpdatePortion(index, Math.round(value))}
                                        minimumTrackTintColor={colors.primary}
                                        maximumTrackTintColor={colors.border}
                                        thumbStyle={{ backgroundColor: colors.primary }}
                                    />
                                    <View style={styles.portionControls}>
                                        <TouchableOpacity
                                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                                            onPress={() => onUpdatePortion(index, Math.max(0, portionGrams - 1))}
                                        >
                                            <Ionicons name="remove" size={20} color={colors.text} />
                                        </TouchableOpacity>

                                        <Text style={[styles.sliderValue, { color: colors.textSecondary }]}>
                                            {Math.round(portionGrams)}g
                                        </Text>

                                        <TouchableOpacity
                                            style={[styles.arrowButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
                                            onPress={() => onUpdatePortion(index, Math.min(500, portionGrams + 1))}
                                        >
                                            <Ionicons name="add" size={20} color={colors.text} />
                                        </TouchableOpacity>
                                    </View>
                                </>
                            )}
                        </View>
                    </View>
                );
            })}

            {/* Additional Add Ingredient Button Below List */}
            <View style={styles.bottomAddIngredientContainer}>
                <TouchableOpacity
                    onPress={onAddIngredient}
                    style={[styles.addIngredientButton, {
                        backgroundColor: colors.primary,
                        paddingHorizontal: 20,
                        paddingVertical: 12,
                        borderRadius: 20,
                        shadowColor: '#000',
                        shadowOffset: { width: 0, height: 2 },
                        shadowOpacity: 0.2,
                        shadowRadius: 4,
                        elevation: 3,
                        alignSelf: 'center'
                    }]}
                >
                    <Ionicons name="add-circle" size={22} color="#ffffff" />
                    <Text style={[styles.addIngredientText, { color: '#ffffff', fontWeight: '600', fontSize: 16 }]}>Add Another Ingredient</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        width: '100%',
    },
    ingredientCard: {
        borderRadius: 16,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
    },
    ingredientHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 8,
    },
    ingredientTitleRow: {
        flex: 1,
        marginRight: 12,
    },
    ingredientName: {
        fontSize: 18,
        fontWeight: '600',
        marginBottom: 2,
    },
    brandName: {
        fontSize: 12,
    },
    removeButton: {
        padding: 4,
    },
    removedMessage: {
        fontSize: 14,
        fontWeight: '600',
        marginBottom: 8,
    },
    servingTypeText: {
        fontSize: 12,
        fontWeight: '600',
        marginBottom: 8,
    },
    servingReasonText: {
        fontWeight: '400',
        fontStyle: 'italic',
    },
    ingredientDetails: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    portionRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    portionText: {
        fontSize: 15,
        fontWeight: '500',
        marginRight: 8,
    },
    removedText: {
        textDecorationLine: 'line-through',
        opacity: 0.6,
    },
    editButton: {
        padding: 4,
    },
    nutritionText: {
        fontSize: 14,
    },
    sliderContainer: {
        marginTop: 8,
    },
    slider: {
        width: '100%',
        height: 40,
    },
    portionControls: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 8,
    },
    arrowButton: {
        width: 32,
        height: 32,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sliderValue: {
        fontSize: 14,
        fontWeight: '600',
    },
    bottomAddIngredientContainer: {
        marginTop: 16,
        marginBottom: 24,
        alignItems: 'center',
    },
    addIngredientButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    addIngredientText: {
        fontSize: 16,
        fontWeight: '600',
    },
    emptyContainer: {
        padding: 24,
        alignItems: 'center',
    },
    emptyText: {
        fontSize: 16,
        textAlign: 'center',
        marginBottom: 20,
    },
});

export default IngredientList;
