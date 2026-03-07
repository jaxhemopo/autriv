import React from 'react';
import {
    Modal,
    View,
    Text,
    TextInput,
    TouchableOpacity,
    KeyboardAvoidingView,
    Platform,
    FlatList,
    Keyboard,
    StyleSheet
} from 'react-native';
import DateChip from './DateChip';

const LogMealModal = ({
    visible,
    onClose,
    manualInput,
    setManualInput,
    onSubmit,
    dateOptions,
    onDateSelect,
    isDarkMode,
    colors
}) => {
    return (
        <Modal
            visible={visible}
            onRequestClose={() => {
                onClose();
                Keyboard.dismiss();
            }}
            animationType="slide"
            presentationStyle="pageSheet"
            accessible={true}
        >
            <KeyboardAvoidingView
                style={{ flex: 1, backgroundColor: colors.background }}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
            >
                <View style={[styles.modal, { backgroundColor: colors.background }]} accessible={true} accessibilityLabel="Log meal modal">
                    <Text style={[styles.modalTitle, { color: colors.text }]}>Log Meal</Text>

                    <TextInput
                        style={[styles.input, {
                            backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                            color: colors.text,
                            borderColor: isDarkMode ? '#404040' : colors.border,
                            borderWidth: 1,
                        }]}
                        placeholder="Food Name"
                        value={manualInput.food}
                        onChangeText={(text) => setManualInput({ ...manualInput, food: text })}
                        placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
                        accessibilityLabel="Food name input"
                    />
                    <TextInput
                        style={[styles.input, {
                            backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                            color: colors.text,
                            borderColor: isDarkMode ? '#404040' : colors.border,
                            borderWidth: 1,
                        }]}
                        placeholder="Serving Size (e.g., 200g, 1 cup, 100ml)"
                        value={manualInput.serving_size}
                        onChangeText={(text) => setManualInput({ ...manualInput, serving_size: text })}
                        placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
                        accessibilityLabel="Serving size input"
                    />
                    <View style={styles.dateInputContainer}>
                        <Text style={[styles.dateLabel, { color: colors.text }]}>Date</Text>
                        <FlatList
                            data={dateOptions}
                            renderItem={({ item }) => (
                                <DateChip
                                    item={item}
                                    selectedDate={manualInput.meal_date}
                                    onSelect={onDateSelect}
                                    colors={colors}
                                />
                            )}
                            keyExtractor={(item) => item.value}
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.dateSelectorContainer}
                        />
                    </View>
                    <TextInput
                        style={[styles.input, {
                            backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                            color: colors.text,
                            borderColor: isDarkMode ? '#404040' : colors.border,
                            borderWidth: 1,
                        }]}
                        placeholder="Calories"
                        keyboardType="numeric"
                        returnKeyType="done"
                        value={manualInput.calories}
                        onChangeText={(text) => setManualInput({ ...manualInput, calories: text })}
                        onSubmitEditing={() => Keyboard.dismiss()}
                        placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
                        accessibilityLabel="Calories input"
                    />
                    <TextInput
                        style={[styles.input, {
                            backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                            color: colors.text,
                            borderColor: isDarkMode ? '#404040' : colors.border,
                            borderWidth: 1,
                        }]}
                        placeholder="Protein (g)"
                        keyboardType="numeric"
                        returnKeyType="done"
                        value={manualInput.protein}
                        onChangeText={(text) => setManualInput({ ...manualInput, protein: text })}
                        onSubmitEditing={() => Keyboard.dismiss()}
                        placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
                        accessibilityLabel="Protein input"
                    />
                    <TextInput
                        style={[styles.input, {
                            backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                            color: colors.text,
                            borderColor: isDarkMode ? '#404040' : colors.border,
                            borderWidth: 1,
                        }]}
                        placeholder="Carbs (g)"
                        keyboardType="numeric"
                        returnKeyType="done"
                        value={manualInput.carbs}
                        onChangeText={(text) => setManualInput({ ...manualInput, carbs: text })}
                        onSubmitEditing={() => Keyboard.dismiss()}
                        placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
                        accessibilityLabel="Carbs input"
                    />
                    <TextInput
                        style={[styles.input, {
                            backgroundColor: isDarkMode ? '#1a1a1a' : colors.card,
                            color: colors.text,
                            borderColor: isDarkMode ? '#404040' : colors.border,
                            borderWidth: 1,
                        }]}
                        placeholder="Fat (g)"
                        keyboardType="numeric"
                        returnKeyType="done"
                        value={manualInput.fat}
                        onChangeText={(text) => setManualInput({ ...manualInput, fat: text })}
                        onSubmitEditing={() => Keyboard.dismiss()}
                        placeholderTextColor={isDarkMode ? '#808080' : colors.textSecondary}
                        accessibilityLabel="Fat input"
                    />

                    <View style={styles.modalButtonContainerColumn}>
                        <TouchableOpacity style={styles.inputModalButtonFull} onPress={onSubmit} accessibilityRole="button" accessibilityLabel="Submit meal">
                            <Text style={styles.inputModalButtonText}>Submit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.inputCancelButtonFull, {
                            backgroundColor: isDarkMode ? '#404040' : colors.card,
                            borderColor: isDarkMode ? '#606060' : colors.border,
                        }]} onPress={() => {
                            onClose();
                            Keyboard.dismiss();
                        }} accessibilityRole="button" accessibilityLabel="Cancel meal">
                            <Text style={[styles.inputCancelButtonText, { color: isDarkMode ? '#e0e0e0' : colors.text }]}>Cancel</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modal: {
        flex: 1,
        padding: 20,
        justifyContent: 'center', // Center vertically
    },
    modalTitle: {
        fontSize: 24,
        fontWeight: 'bold',
        marginBottom: 20,
        textAlign: 'center',
    },
    input: {
        padding: 15,
        borderRadius: 12,
        fontSize: 16,
        marginBottom: 12,
        // input styles will be overridden by inline styles for colors
    },
    dateInputContainer: {
        marginBottom: 16,
    },
    dateLabel: {
        fontSize: 16,
        fontWeight: '600',
        marginBottom: 8,
    },
    dateSelectorContainer: {
        gap: 8,
    },
    modalButtonContainerColumn: {
        flexDirection: 'column',
        gap: 12,
        marginTop: 24,
    },
    inputModalButtonFull: {
        backgroundColor: '#D4AF37',
        borderRadius: 12,
        paddingVertical: 16,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#D4AF37',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 4,
    },
    inputModalButtonText: {
        color: '#1A1A1A',
        fontWeight: '700',
        fontSize: 16,
    },
    inputCancelButtonFull: {
        borderRadius: 12,
        paddingVertical: 16,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
    },
    inputCancelButtonText: {
        fontWeight: '600',
        fontSize: 16,
    },
});

export default LogMealModal;
