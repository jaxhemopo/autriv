import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Dimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import * as Haptics from 'expo-haptics';

const { width } = Dimensions.get('window');

const NutritionNudge = ({ message, subMessage, isLoading, onPress, currentIndex, total }) => {
    const { isDarkMode, colors } = useTheme();

    if (!message && !isLoading) return null;

    const handlePress = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        if (onPress) onPress();
    };

    return (
        <TouchableOpacity
            onPress={handlePress}
            activeOpacity={0.9}
            style={styles.container}
        >
            <LinearGradient
                colors={isDarkMode ? ['#2A2A2A', '#1F1F1F'] : ['#FFFFFF', '#FFFFFF']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                    styles.gradient,
                    {
                        borderColor: isDarkMode ? '#D4AF37' : '#E5E7EB',
                        borderWidth: isDarkMode ? 0.5 : 1,
                    }
                ]}
            >
                <View style={styles.contentRow}>
                    <Ionicons
                        name="sparkles"
                        size={18}
                        color={isDarkMode ? '#D4AF37' : '#D97706'}
                        style={{ marginRight: 6 }}
                    />
                    {total > 1 && (
                        <View style={styles.counterBadge}>
                            <Text style={styles.counterText}>{currentIndex + 1}/{total}</Text>
                        </View>
                    )}

                    <View style={styles.textContainer}>
                        {isLoading ? (
                            <View style={styles.skeletonText} />
                        ) : (
                            <>
                                <Text style={[styles.message, { color: colors.text }]}>
                                    {message}
                                </Text>
                                {subMessage && (
                                    <Text style={[styles.subMessage, { color: colors.textSecondary }]}>
                                        {subMessage}
                                    </Text>
                                )}
                            </>
                        )}
                    </View>


                </View>
            </LinearGradient>
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    container: {
        width: '100%',
        marginVertical: 8,
        borderRadius: 16,
        shadowColor: "#000",
        shadowOffset: {
            width: 0,
            height: 4,
        },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 5,
    },
    gradient: {
        borderRadius: 16,
        padding: 16,
        width: '100%',
    },
    contentRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    // iconContainer removed
    textContainer: {
        flex: 1,
        marginRight: 8,
    },
    message: {
        fontSize: 14,
        fontWeight: '600',
        lineHeight: 20,
        letterSpacing: -0.2,
    },
    subMessage: {
        fontSize: 12,
        marginTop: 4,
    },
    skeletonText: {
        height: 14,
        width: '80%',
        backgroundColor: 'rgba(150, 150, 150, 0.1)',
        borderRadius: 4,
    },
    counterBadge: {
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 8,
        position: 'absolute',
        right: 0,
        top: 0
    },
    counterText: {
        color: '#D4AF37',
        fontSize: 10,
        fontWeight: '700',
    }
});

export default NutritionNudge;
