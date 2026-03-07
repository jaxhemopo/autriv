import React from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Modal,
    TextInput,
    ActivityIndicator,
    FlatList
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const AddIngredientModal = ({
    visible,
    onClose,
    colors,
    searchQuery,
    setSearchQuery,
    searchResults,
    isSearching,
    onSearch,
    onAddIngredient,
    onClearSearch,
    onShowCustomFood,
    navigation,
    userId,
    currentMealData,
    onTakePhoto, // Callback for taking photo
    // Navigation actions (since we can't pass navigation ref directly easily if it's complex)
    // or we can pass navigation prop
}) => {

    const renderQuickAddButton = (icon, label, onPress) => (
        <TouchableOpacity
            style={[styles.quickAddButton, { backgroundColor: colors.primary }]}
            onPress={onPress}
        >
            <Ionicons name={icon} size={24} color="#ffffff" />
            <Text style={styles.quickAddButtonText}>{label}</Text>
        </TouchableOpacity>
    );

    return (
        <Modal
            visible={visible}
            onRequestClose={() => {
                onClose();
                onClearSearch();
            }}
            animationType="slide"
            presentationStyle="pageSheet"
        >
            <View style={[styles.modalContainer, { backgroundColor: colors.background }]}>
                {/* Header */}
                <View style={styles.modalHeader}>
                    <TouchableOpacity onPress={onClose} style={styles.headerBtn}>
                        <Ionicons name="arrow-back" size={28} color={colors.primary} />
                    </TouchableOpacity>
                    <Text style={[styles.modalTitle, { color: colors.text }]}>Add Ingredient</Text>
                    <TouchableOpacity
                        onPress={() => {
                            onClose();
                            onShowCustomFood();
                        }}
                        style={styles.headerBtn}
                    >
                        <Ionicons name="add-circle" size={28} color={colors.primary} />
                    </TouchableOpacity>
                </View>

                {/* Quick Add Options */}
                <View style={styles.addOptionsSection}>
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>Quick Add</Text>
                    <View style={styles.quickAddGrid}>
                        {/* Favorites Button */}
                        {renderQuickAddButton("heart", "Favorites", () => {
                            onClose();
                            navigation.navigate('FavoritesAndRecent', {
                                userId: userId,
                                currentMealData: currentMealData,
                                isAddingIngredient: true,
                                onIngredientAdded: onAddIngredient
                            });
                        })}

                        {/* AI Analyze Button */}
                        {renderQuickAddButton("sparkles", "AI Analyze", () => {
                            onClose();
                            navigation.navigate('DescribeWithAI', {
                                userId: userId,
                                currentMealData: currentMealData,
                                isAddingIngredient: true,
                                onIngredientAdded: onAddIngredient
                            });
                        })}

                        {/* Barcode Button */}
                        {renderQuickAddButton("barcode", "Scan Barcode", () => {
                            onClose();
                            navigation.navigate('BarcodeScanner', {
                                userId: userId,
                                currentMealData: currentMealData,
                                isAddingIngredient: true,
                                onIngredientAdded: onAddIngredient
                            });
                        })}

                        {/* Photo Button */}
                        {renderQuickAddButton("camera", "Take Photo", () => {
                            onClose();
                            if (onTakePhoto) onTakePhoto();
                        })}
                    </View>
                </View>

                {/* Search Input */}
                <View style={styles.searchSection}>
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>Search Foods</Text>
                    <View style={[styles.searchInputContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
                        <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
                        <TextInput
                            style={[styles.searchInput, { color: colors.text }]}
                            placeholder="Search for foods..."
                            value={searchQuery}
                            onChangeText={(text) => {
                                setSearchQuery(text);
                                onSearch(text);
                            }}
                            placeholderTextColor={colors.textSecondary}
                        />
                        {searchQuery.length > 0 && (
                            <TouchableOpacity
                                style={styles.clearSearchButton}
                                onPress={onClearSearch}
                            >
                                <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                            </TouchableOpacity>
                        )}
                    </View>
                </View>

                {isSearching && (
                    <View style={styles.searchingIndicator}>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={[styles.searchingText, { color: colors.textSecondary }]}>Searching...</Text>
                    </View>
                )}

                {/* Search Results */}
                <FlatList
                    data={searchResults}
                    keyExtractor={(item, index) => item.id || `search-${index}-${Date.now()}`}
                    style={styles.searchResultsList}
                    showsVerticalScrollIndicator={false}
                    renderItem={({ item }) => (
                        <TouchableOpacity
                            style={[styles.searchResultItem, { backgroundColor: colors.card }]}
                            onPress={() => onAddIngredient(item)}
                        >
                            <View style={styles.searchResultContent}>
                                <Text style={[styles.foodName, { color: colors.text }]} numberOfLines={1}>
                                    {item.name}
                                </Text>
                                <Text style={[styles.foodMacros, { color: colors.textSecondary }]}>
                                    {item.calories} cal | P: {item.protein}g C: {item.carbs}g F: {item.fat}g
                                </Text>
                                {item.serving_weight_grams > 0 && (
                                    <Text style={[styles.servingInfo, { color: colors.textSecondary }]}>
                                        {item.serving_weight_grams}g serving
                                    </Text>
                                )}
                            </View>
                            <Ionicons name="add-circle-outline" size={24} color={colors.primary} />
                        </TouchableOpacity>
                    )}
                    ListEmptyComponent={
                        searchQuery.length > 0 && !isSearching ? (
                            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                                No foods found. Try adding a custom food!
                            </Text>
                        ) : null
                    }
                />
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalContainer: {
        flex: 1,
        paddingTop: 16,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingBottom: 16,
    },
    headerBtn: {
        padding: 8,
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '700',
    },
    addOptionsSection: {
        paddingHorizontal: 20,
        marginBottom: 24,
    },
    sectionTitle: {
        fontSize: 18,
        fontWeight: '600',
        marginBottom: 12,
    },
    quickAddGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
    },
    quickAddButton: {
        width: '48%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        gap: 8,
    },
    quickAddButtonText: {
        color: '#ffffff',
        fontWeight: '600',
        fontSize: 14,
    },
    searchSection: {
        paddingHorizontal: 20,
        marginBottom: 16,
    },
    searchInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        height: 48,
    },
    searchIcon: {
        marginRight: 8,
    },
    searchInput: {
        flex: 1,
        height: '100%',
        fontSize: 16,
    },
    clearSearchButton: {
        padding: 4,
    },
    searchingIndicator: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
        gap: 8,
    },
    searchingText: {
        fontSize: 14,
    },
    searchResultsList: {
        flex: 1,
        paddingHorizontal: 20,
    },
    searchResultItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        borderRadius: 12,
        marginBottom: 8,
    },
    searchResultContent: {
        flex: 1,
        marginRight: 12,
    },
    foodName: {
        fontSize: 16,
        fontWeight: '600',
        marginBottom: 4,
    },
    foodMacros: {
        fontSize: 14,
    },
    servingInfo: {
        fontSize: 12,
        marginTop: 2,
        fontStyle: 'italic',
    },
    emptyText: {
        textAlign: 'center',
        marginTop: 24,
        fontSize: 16,
    },
});

export default AddIngredientModal;
