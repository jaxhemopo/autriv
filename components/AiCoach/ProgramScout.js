import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Platform, TouchableOpacity, Linking, Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import * as Haptics from 'expo-haptics';

const ProgramScout = ({
    message,
    subMessage,
    actionText,
    isLoading = false,
    onActionPress,
    onPress,
    currentIndex,
    total
}) => {
    const { isDarkMode, colors } = useTheme();

    // Standard Card Gradient & Border
    const cardGradientColors = isDarkMode ? ['#2A2A2A', '#1F1F1F'] : ['#FFFFFF', '#FFFFFF'];
    const cardBorderColor = isDarkMode ? 'rgba(212, 175, 55, 0.3)' : colors.border; // Keep Gold tint for AI on Dark

    // Pulse Animation
    const pulseAnim = useRef(new Animated.Value(0.3)).current;

    useEffect(() => {
        if (isLoading) {
            Animated.loop(
                Animated.sequence([
                    Animated.timing(pulseAnim, {
                        toValue: 0.6,
                        duration: 800,
                        useNativeDriver: true,
                    }),
                    Animated.timing(pulseAnim, {
                        toValue: 0.3,
                        duration: 800,
                        useNativeDriver: true,
                    }),
                ])
            ).start();
        } else {
            pulseAnim.setValue(1); // Reset to full opacity
        }
    }, [isLoading]);

    // Default handler if none provided
    const handlePress = onActionPress || (() => {
        console.log("ProgramScout action pressed");
    });

    const shadowStyle = isDarkMode ? {} : {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 3,
    };

    if (isLoading) {
        return (
            <View style={[styles.wrapper, shadowStyle]}>
                <LinearGradient
                    colors={cardGradientColors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.container, { borderColor: cardBorderColor, borderWidth: 1 }]}
                >
                    <Animated.View style={[styles.loadingContent, { opacity: pulseAnim }]}>
                        <View style={styles.loadingHeader} />
                        <View style={styles.loadingBar1} />
                        <View style={styles.loadingBar2} />
                        <View style={styles.loadingButton} />
                    </Animated.View>
                </LinearGradient>
            </View>
        );
    }

    return (
        <View style={[styles.wrapper, shadowStyle]}>
            <LinearGradient
                colors={cardGradientColors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.container, { borderColor: cardBorderColor, borderWidth: 1 }]}
            >
                <TouchableOpacity
                    activeOpacity={onPress ? 0.9 : 1}
                    onPress={() => {
                        if (onPress) {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            onPress();
                        }
                    }}
                    disabled={!onPress}
                    style={styles.content}
                >
                    <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                            <Ionicons name="sparkles" size={16} color="#D4AF37" style={{ marginRight: 6 }} />
                            <Text style={styles.goldLabel}>AI COACH</Text>
                        </View>
                        {total > 1 && (
                            <View style={styles.counterBadge}>
                                <Text style={styles.counterText}>{currentIndex + 1}/{total}</Text>
                            </View>
                        )}
                    </View>

                    <Text style={[styles.message, { color: colors.text }]}>{message || "Scouting your program..."}</Text>
                    {subMessage && (
                        <Text style={[styles.subMessage, { color: colors.textSecondary }]}>{subMessage}</Text>
                    )}

                    {actionText ? (
                        <TouchableOpacity
                            onPress={(e) => {
                                // e.stopPropagation(); // React Native TouchableOpacity doesn't have stopPropagation like web
                                // But if we wrap, nested TouchableOpacity works independently in RN
                                onActionPress ? onActionPress() : console.log("Action pressed");
                            }}
                            style={styles.actionButton}
                        >
                            <LinearGradient
                                colors={['#D4AF37', '#B4941F']}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={styles.actionGradient}
                            >
                                <Text style={styles.actionText}>{actionText}</Text>
                                <Ionicons name="arrow-forward" size={14} color="#000" />
                            </LinearGradient>
                        </TouchableOpacity>
                    ) : null}
                </TouchableOpacity>
            </LinearGradient>
        </View>
    );
};

const styles = StyleSheet.create({
    wrapper: {
        marginBottom: 16, // Reduced from 20
        // Add shadow/glow in wrapper
        shadowColor: '#D4AF37',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 8,
        elevation: 4,
    },
    container: {
        borderRadius: 16, // Reduced from 20
        overflow: 'hidden',
        // Background controlled by LinearGradient now
        minHeight: 100, // Reduced from 140
    },
    loadingContainer: {
        justifyContent: 'center',
    },
    loadingContent: {
        paddingVertical: 14,
        paddingHorizontal: 16,
        gap: 10,
    },
    loadingHeader: {
        width: 80,
        height: 10,
        backgroundColor: 'rgba(212, 175, 55, 0.2)', // Tinted gold
        borderRadius: 3,
        marginBottom: 2,
    },
    loadingBar1: {
        width: '90%',
        height: 14,
        backgroundColor: 'rgba(150, 150, 150, 0.1)', // Neutral skeleton color
        borderRadius: 3,
    },
    loadingBar2: {
        width: '60%',
        height: 14,
        backgroundColor: 'rgba(150, 150, 150, 0.1)', // Neutral skeleton color
        borderRadius: 3,
    },
    loadingButton: {
        width: 110,
        height: 32,
        backgroundColor: 'rgba(212, 175, 55, 0.15)',
        borderRadius: 10,
        marginTop: 6,
    },
    content: {
        paddingVertical: 14,
        paddingHorizontal: 16,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 6, // Reduced from 8
    },
    goldLabel: {
        color: '#D4AF37',
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1.2,
    },
    message: {
        fontSize: 15, // Reduced from 16
        fontWeight: '600',
        marginBottom: 4,
        lineHeight: 20,
    },
    subMessage: {
        fontSize: 12,
        color: '#888',
        marginBottom: 12,
        lineHeight: 16,
    },
    actionButton: {
        alignSelf: 'flex-start',
        borderRadius: 10, // Reduced from 12
        overflow: 'hidden',
    },
    actionGradient: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8, // Reduced from 10
        paddingHorizontal: 14, // Reduced from 16
        gap: 6,
    },
    actionText: {
        color: '#000000',
        fontSize: 12, // Reduced from 13
        fontWeight: '700',
        letterSpacing: 0.4,
    },
    borderOverlay: {
        ...StyleSheet.absoluteFillObject,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(212, 175, 55, 0.25)', // Gold tint
        pointerEvents: 'none',
    },
    counterBadge: {
        backgroundColor: 'rgba(212, 175, 55, 0.15)',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 8,
    },
    counterText: {
        color: '#D4AF37',
        fontSize: 10,
        fontWeight: '800',
    }
});

export default ProgramScout;
