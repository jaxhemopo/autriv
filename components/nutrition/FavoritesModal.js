import React from 'react';
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    FlatList,
    StyleSheet
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const FavoritesModal = ({
    visible,
    onClose,
    favesTab,
    onTabChange,
    faveMeals,
    recentMeals,
    onSelectMeal,
    isDarkMode,
    colors
}) => {
    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent={true}
            onRequestClose={onClose}
        >
            <View style={styles.centeredModalContainer}>
                <View style={[styles.favesModalCard, {
                    backgroundColor: isDarkMode ? '#1a1a1a' : '#ffffff',
                    borderColor: isDarkMode ? '#404040' : '#e2e8f0',
                }]}>
                    <View style={styles.favesTabRow}>
                        <TouchableOpacity
                            style={[styles.favesTabBtn, favesTab === 'faves' && styles.favesTabBtnActive, {
                                backgroundColor: favesTab === 'faves'
                                    ? (isDarkMode ? '#c0c0c0' : '#D4AF37')
                                    : (isDarkMode ? '#404040' : colors.pillTabBackground),
                                borderColor: isDarkMode ? '#606060' : colors.border,
                            }]}
                            onPress={() => onTabChange('faves')}
                        >
                            <Text style={[styles.favesTabText, favesTab === 'faves' && styles.favesTabTextActive, {
                                color: favesTab === 'faves'
                                    ? (isDarkMode ? '#000000' : '#ffffff')
                                    : colors.text
                            }]}>Favourites</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.favesTabBtn, favesTab === 'recent' && styles.favesTabBtnActive, {
                                backgroundColor: favesTab === 'recent'
                                    ? (isDarkMode ? '#c0c0c0' : '#D4AF37')
                                    : (isDarkMode ? '#404040' : colors.pillTabBackground),
                                borderColor: isDarkMode ? '#606060' : colors.border,
                            }]}
                            onPress={() => onTabChange('recent')}
                        >
                            <Text style={[styles.favesTabText, favesTab === 'recent' && styles.favesTabTextActive, {
                                color: favesTab === 'recent'
                                    ? (isDarkMode ? '#000000' : '#ffffff')
                                    : colors.text
                            }]}>Recent</Text>
                        </TouchableOpacity>
                    </View>
                    <FlatList
                        data={favesTab === 'faves' ? faveMeals : recentMeals}
                        keyExtractor={item => item.meal_id}
                        renderItem={({ item }) => (
                            <TouchableOpacity
                                style={[styles.faveMealCard, {
                                    backgroundColor: isDarkMode ? '#404040' : '#f8fafc',
                                    borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                                }]}
                                onPress={() => onSelectMeal(item)}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Text style={[styles.faveMealName, { color: colors.text }]}>{item.meal_name}</Text>
                                    {item.favourite && <Ionicons name="heart" size={16} color="#D4AF37" style={{ marginLeft: 6 }} />}
                                </View>
                                <Text style={[styles.faveMealMacros, { color: colors.textSecondary }]}>{item.calories} kcal | P: {item.protein}g C: {item.carbs}g F: {item.fat}g</Text>
                            </TouchableOpacity>
                        )}
                        ListEmptyComponent={<Text style={[styles.emptyText, { color: colors.textSecondary }]}>No meals found</Text>}
                        style={{ width: '100%', marginTop: 8 }}
                    />
                    <TouchableOpacity style={[styles.inputCancelButtonFull, {
                        backgroundColor: isDarkMode ? '#404040' : '#f1f5f9',
                        borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                    }]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close favourites modal">
                        <Text style={[styles.inputCancelButtonText, { color: isDarkMode ? '#e0e0e0' : '#64748b' }]}>Close</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    centeredModalContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    favesModalCard: {
        width: '90%',
        height: '70%',
        borderRadius: 16,
        padding: 20,
        borderWidth: 1,
    },
    favesTabRow: {
        flexDirection: 'row',
        marginBottom: 16,
        gap: 12,
    },
    favesTabBtn: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 8,
        alignItems: 'center',
        borderWidth: 1,
    },
    favesTabBtnActive: {
        // Styling handled dynamically
    },
    favesTabText: {
        fontWeight: '600',
        fontSize: 14,
    },
    favesTabTextActive: {
        fontWeight: '700',
    },
    faveMealCard: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 8,
    },
    faveMealName: {
        fontWeight: '600',
        fontSize: 16,
        marginBottom: 4,
    },
    faveMealMacros: {
        fontSize: 12,
    },
    emptyText: {
        textAlign: 'center',
        padding: 20,
        fontStyle: 'italic',
    },
    inputCancelButtonFull: {
        width: '100%',
        paddingVertical: 12,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        marginTop: 10,
    },
    inputCancelButtonText: {
        fontWeight: '600',
        fontSize: 16,
    },
});

export default FavoritesModal;
