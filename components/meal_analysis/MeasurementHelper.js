import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, ScrollView, useColorScheme } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const MeasurementHelper = ({ visible, onClose }) => {
    const isDarkMode = useColorScheme() === 'dark';

    const colors = {
        background: isDarkMode ? '#121212' : '#f5f5f5',
        surface: isDarkMode ? '#1e1e1e' : '#ffffff',
        text: isDarkMode ? '#e0e0e0' : '#1f2937',
        textSecondary: isDarkMode ? '#a0a0a0' : '#6b7280',
        border: isDarkMode ? '#333333' : '#e5e7eb',
        primary: '#D4AF37', // Gold
    };

    const guides = [
        {
            icon: 'water-outline',
            label: '1 Teaspoon',
            type: 'Liquids/Fine Powders',
            value: '~5g'
        },
        {
            icon: 'restaurant-outline',
            label: '1 Tablespoon',
            type: 'Nut Butters/Oils',
            value: '~15g'
        },
        {
            icon: 'copy-outline', // Deck of cards
            label: 'Deck of Cards',
            type: 'Meat/Protein',
            value: '~100g – 110g'
        },
        {
            icon: 'hand-left-outline', // Fist
            label: 'Clenched Fist',
            type: 'Rice/Pasta/Carbs',
            value: '~130g – 150g'
        },
        {
            icon: 'finger-print-outline', // Thumb tip approximation
            label: 'Thumb Tip',
            type: 'Fats/Butter/Mayo',
            value: '~5g – 7g'
        }
    ];

    return (
        <Modal
            visible={visible}
            transparent={true}
            animationType="fade"
            onRequestClose={onClose}
        >
            <View style={styles.modalOverlay}>
                <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>

                    <View style={styles.header}>
                        <View style={styles.titleContainer}>
                            <Ionicons name="resize-outline" size={24} color={colors.primary} />
                            <Text style={[styles.title, { color: colors.text }]}>Visual Portion Guide</Text>
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                            <Ionicons name="close" size={24} color={colors.textSecondary} />
                        </TouchableOpacity>
                    </View>

                    <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                        Use common objects to estimate portion sizes.
                    </Text>

                    <ScrollView style={styles.listContainer}>
                        {guides.map((item, index) => (
                            <View
                                key={index}
                                style={[
                                    styles.row,
                                    { borderBottomColor: colors.border },
                                    index === guides.length - 1 && styles.lastRow
                                ]}
                            >
                                <View style={styles.iconCol}>
                                    <View style={[styles.iconBadge, { backgroundColor: isDarkMode ? '#333' : '#f0f0f0' }]}>
                                        <Ionicons name={item.icon} size={22} color={colors.primary} />
                                    </View>
                                </View>

                                <View style={styles.infoCol}>
                                    <Text style={[styles.label, { color: colors.text }]}>{item.label}</Text>
                                    <Text style={[styles.type, { color: colors.textSecondary }]}>{item.type}</Text>
                                </View>

                                <View style={styles.valueCol}>
                                    <Text style={[styles.value, { color: colors.primary }]}>{item.value}</Text>
                                </View>
                            </View>
                        ))}
                    </ScrollView>

                    <TouchableOpacity
                        style={[styles.doneButton, { backgroundColor: colors.primary }]}
                        onPress={onClose}
                    >
                        <Text style={styles.doneButtonText}>Got it</Text>
                    </TouchableOpacity>

                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.6)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20
    },
    modalContent: {
        width: '100%',
        maxWidth: 360,
        borderRadius: 16,
        padding: 20,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 5,
        elevation: 10
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8
    },
    titleContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10
    },
    title: {
        fontSize: 20,
        fontWeight: 'bold'
    },
    subtitle: {
        fontSize: 14,
        marginBottom: 20
    },
    listContainer: {
        marginBottom: 20
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1
    },
    lastRow: {
        borderBottomWidth: 0
    },
    iconCol: {
        width: 50,
        alignItems: 'center'
    },
    iconBadge: {
        width: 40,
        height: 40,
        borderRadius: 20,
        justifyContent: 'center',
        alignItems: 'center'
    },
    infoCol: {
        flex: 1,
        paddingHorizontal: 10
    },
    label: {
        fontSize: 16,
        fontWeight: '600'
    },
    type: {
        fontSize: 12,
        marginTop: 2
    },
    valueCol: {
        alignItems: 'flex-end',
        minWidth: 80
    },
    value: {
        fontSize: 16,
        fontWeight: '700'
    },
    doneButton: {
        paddingVertical: 12,
        borderRadius: 12,
        alignItems: 'center'
    },
    doneButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '600'
    }
});

export default MeasurementHelper;
