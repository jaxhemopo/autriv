import React, { useState } from 'react';
import {
    View,
    Text,
    Modal,
    TouchableOpacity,
    StyleSheet,
    ScrollView,
    TouchableWithoutFeedback,
    Dimensions
} from 'react-native';
import { BlurView } from 'expo-blur'; // Assuming Expo
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';

const MUSCLE_GROUPS = [
    'Quadriceps', 'Hamstrings', 'Glutes', 'Calves',
    'Chest', 'Back', 'Lats', 'Traps',
    'Shoulders', 'Biceps', 'Triceps', 'Forearms',
    'Abs', 'Core'
];

const FocusSessionModal = ({ visible, onClose, onGenerate }) => {
    const { colors, isDarkMode } = useTheme();
    const [selectedMuscles, setSelectedMuscles] = useState([]);

    const toggleMuscle = (muscle) => {
        if (selectedMuscles.includes(muscle)) {
            setSelectedMuscles(selectedMuscles.filter(m => m !== muscle));
        } else {
            setSelectedMuscles([...selectedMuscles, muscle]);
        }
    };

    const handleGenerate = () => {
        onGenerate(selectedMuscles);
        onClose();
        setSelectedMuscles([]); // Reset after generation? Or keep?
    };

    return (
        <Modal
            visible={visible}
            transparent={true}
            animationType="fade"
            onRequestClose={onClose}
        >
            <TouchableWithoutFeedback onPress={onClose}>
                <View style={styles.modalOverlay}>
                    <TouchableWithoutFeedback onPress={() => { }}>
                        <View style={[styles.modalContent, { backgroundColor: isDarkMode ? '#1A1A1A' : '#FFFFFF', borderColor: isDarkMode ? 'rgba(255,255,255,0.1)' : '#E5E5EA' }]}>
                            <View style={styles.header}>
                                <Text style={[styles.title, { color: colors.text }]}>FOCUS SESSION</Text>
                                <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                                    Select target muscles for a light session
                                </Text>
                            </View>

                            <ScrollView style={styles.optionsContainer} contentContainerStyle={styles.optionsContent}>
                                <View style={styles.grid}>
                                    {MUSCLE_GROUPS.map((muscle) => {
                                        const isSelected = selectedMuscles.includes(muscle);
                                        return (
                                            <TouchableOpacity
                                                key={muscle}
                                                onPress={() => toggleMuscle(muscle)}
                                                activeOpacity={0.7}
                                                style={[
                                                    styles.musclePill,
                                                    {
                                                        backgroundColor: isSelected ? '#D4AF37' : (isDarkMode ? '#333333' : '#F2F2F7'),
                                                        borderColor: isSelected ? '#D4AF37' : (isDarkMode ? '#444' : '#E5E5EA')
                                                    }
                                                ]}
                                            >
                                                {isSelected && (
                                                    <Ionicons name="checkmark" size={16} color="#1A1A1A" style={{ marginRight: 4 }} />
                                                )}
                                                <Text style={[
                                                    styles.muscleText,
                                                    { color: isSelected ? '#1A1A1A' : colors.text }
                                                ]}>
                                                    {muscle}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </ScrollView>

                            <View style={styles.footer}>
                                <TouchableOpacity
                                    onPress={handleGenerate}
                                    disabled={selectedMuscles.length === 0}
                                    style={[styles.generateButton, { opacity: selectedMuscles.length === 0 ? 0.5 : 1 }]}
                                >
                                    <LinearGradient
                                        colors={['#D4AF37', '#BF953F']}
                                        start={{ x: 0, y: 0 }}
                                        end={{ x: 1, y: 0 }}
                                        style={styles.gradient}
                                    >
                                        <Text style={styles.generateButtonText}>GENERATE SESSION</Text>
                                        <Ionicons name="flash" size={18} color="#1A1A1A" />
                                    </LinearGradient>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </TouchableWithoutFeedback>
                </View>
            </TouchableWithoutFeedback>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20
    },
    modalContent: {
        width: '100%',
        maxWidth: 400,
        borderRadius: 24,
        borderWidth: 1,
        padding: 24,
        maxHeight: '80%',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.5,
        shadowRadius: 20,
        elevation: 10,
    },
    header: {
        marginBottom: 20,
        alignItems: 'center'
    },
    title: {
        fontSize: 20,
        fontWeight: '800',
        letterSpacing: 1,
        marginBottom: 8,
        textTransform: 'uppercase'
    },
    subtitle: {
        fontSize: 14,
        textAlign: 'center'
    },
    optionsContainer: {
        maxHeight: 300,
    },
    optionsContent: {
        paddingBottom: 20,
    },
    grid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 10
    },
    musclePill: {
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 20,
        borderWidth: 1,
        flexDirection: 'row',
        alignItems: 'center'
    },
    muscleText: {
        fontSize: 14,
        fontWeight: '600'
    },
    footer: {
        marginTop: 20
    },
    generateButton: {
        borderRadius: 16,
        shadowColor: '#D4AF37',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 5,
    },
    gradient: {
        paddingVertical: 16,
        paddingHorizontal: 24,
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8
    },
    generateButtonText: {
        color: '#1A1A1A',
        fontWeight: '700',
        fontSize: 16,
        letterSpacing: 0.5
    }
});

export default FocusSessionModal;
