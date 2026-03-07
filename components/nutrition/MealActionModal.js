import React from 'react';
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    StyleSheet
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const MealActionModal = ({
    visible,
    onClose,
    mealName,
    isFavorite,
    onToggleFavorite,
    onDelete,
    isDarkMode,
    colors
}) => {
    return (
        <Modal
            visible={visible}
            onRequestClose={onClose}
            animationType="slide"
            presentationStyle="pageSheet"
            accessible={true}
        >
            <View style={styles.centeredModalContainer} accessible={true} accessibilityLabel="Meal actions modal">
                <View style={[styles.compactModalCard, {
                    backgroundColor: isDarkMode ? '#2A2A2A' : '#ffffff',
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : '#e2e8f0',
                    borderWidth: 1,
                }]} accessible={true}>
                    <Text style={[styles.modalTitle, { color: colors.text }]}>Meal Actions</Text>
                    <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>{mealName || 'Unnamed Meal'}</Text>
                    <View style={styles.actionButtonContainer}>
                        <TouchableOpacity
                            style={[styles.actionButton, {
                                backgroundColor: isDarkMode ? '#404040' : '#f8fafc',
                                borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                            }]}
                            onPress={onToggleFavorite}
                            accessibilityRole="button"
                            accessibilityLabel={isFavorite ? "Remove from favorites" : "Add to favorites"}
                        >
                            <Ionicons
                                name={isFavorite ? "heart" : "heart-outline"}
                                size={24}
                                color="#D4AF37"
                            />
                            <Text style={[styles.actionButtonText, { color: colors.text }]}>
                                {isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.actionButton, {
                                backgroundColor: isDarkMode ? '#404040' : '#f8fafc',
                                borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                            }]}
                            onPress={onDelete}
                            accessibilityRole="button"
                            accessibilityLabel="Delete meal"
                        >
                            <Ionicons name="trash" size={24} color={isDarkMode ? '#f87171' : '#F44336'} />
                            <Text style={[styles.actionButtonText, { color: colors.text }]}>Delete</Text>
                        </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                        style={[styles.mealActionCancelButton, {
                            backgroundColor: isDarkMode ? '#404040' : '#f1f5f9',
                            borderColor: isDarkMode ? '#606060' : '#e2e8f0',
                        }]}
                        onPress={onClose}
                        accessibilityRole="button"
                        accessibilityLabel="Cancel meal action"
                    >
                        <Text style={[styles.inputCancelButtonText, { color: isDarkMode ? '#e0e0e0' : '#64748b' }]}>Cancel</Text>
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
    compactModalCard: {
        width: '80%',
        borderRadius: 16,
        padding: 20,
        alignItems: 'center',
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '700',
        marginBottom: 8,
    },
    modalSubtitle: {
        fontSize: 16,
        marginBottom: 20,
    },
    actionButtonContainer: {
        width: '100%',
        gap: 12,
    },
    actionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        gap: 12,
    },
    actionButtonText: {
        fontSize: 16,
        fontWeight: '600',
    },
    mealActionCancelButton: {
        width: '100%',
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        marginTop: 20,
        alignItems: 'center',
    },
    inputCancelButtonText: {
        fontSize: 16,
        fontWeight: '600',
    },
});

export default MealActionModal;
