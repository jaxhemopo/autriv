import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStepCount } from '../hooks/useStepCount';
import { useTheme } from '../context/ThemeContext';

const StepCountCard = () => {
    const { steps, loading, error } = useStepCount();
    const { colors, isDarkMode } = useTheme();

    const GOAL = 10000;
    const progress = Math.min(steps / GOAL, 1);
    const percent = Math.round(progress * 100);

    if (loading) return null;
    if (error) return null;

    // Consistent Card Style using LinearGradient
    const cardGradientColors = isDarkMode ? ['#2A2A2A', '#1F1F1F'] : ['#FFFFFF', '#FFFFFF'];
    const cardBorderColor = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border;

    // Light Mode Shadow (Dark mode handles depth via gradient/border)
    const shadowStyle = isDarkMode ? {} : {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 3,
    };

    return (
        <View style={[styles.container, shadowStyle]}>
            <LinearGradient
                colors={cardGradientColors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                    styles.gradientContainer,
                    { borderColor: cardBorderColor, borderWidth: 1 }
                ]}
            >
                <View style={styles.content}>
                    {/* Header Row: Icon, Title, Value */}
                    <View style={styles.headerRow}>
                        <View style={styles.titleContainer}>
                            <Ionicons name="footsteps" size={18} color="#D4AF37" style={{ marginRight: 6 }} />
                            <Text style={[styles.title, { color: colors.textSecondary }]}>Steps</Text>
                        </View>
                        <View style={styles.valueContainer}>
                            <Text style={[styles.currentValue, { color: colors.text }]}>{steps.toLocaleString()}</Text>
                            <Text style={[styles.goalValue, { color: colors.textSecondary }]}> / {GOAL.toLocaleString()}</Text>
                        </View>
                    </View>

                    {/* Progress Bar Track */}
                    <View style={[styles.progressBarTrack, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}>
                        {/* Gradient Fill */}
                        <LinearGradient
                            colors={['#D4AF37', '#BF953F']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={[styles.progressBarFill, { width: `${percent}%` }]}
                        />
                    </View>
                </View>
            </LinearGradient>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        marginBottom: 16,
        borderRadius: 16,
        // Remove overflow: hidden to allow shadow to show outside on light mode
        // overflow: 'hidden', 
    },
    gradientContainer: {
        borderRadius: 16,
        paddingVertical: 16,
        paddingHorizontal: 16,
    },
    content: {
        flexDirection: 'column',
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    titleContainer: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    title: {
        fontSize: 15,
        fontWeight: '600',
    },
    valueContainer: {
        flexDirection: 'row',
        alignItems: 'baseline',
    },
    currentValue: {
        fontSize: 18, // Slightly larger for emphasis
        fontWeight: '800',
        fontFamily: Platform.OS === 'ios' ? 'System' : 'Roboto',
    },
    goalValue: {
        fontSize: 13,
        fontWeight: '500',
    },
    progressBarTrack: {
        height: 8, // Slightly taller for better visibility
        borderRadius: 4,
        width: '100%',
        overflow: 'hidden',
    },
    progressBarFill: {
        height: '100%',
        borderRadius: 4,
    },
});

export default StepCountCard;
