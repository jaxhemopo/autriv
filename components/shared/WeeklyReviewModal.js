import React, { useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Modal,
    TouchableOpacity,
    Image,
    Animated,
    Dimensions,
    Platform
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../context/ThemeContext';

const { width, height } = Dimensions.get('window');

const WeeklyReviewModal = ({ visible, onDismiss, onViewAnalysis }) => {
    const { isDarkMode, colors } = useTheme();
    const scaleAnim = useRef(new Animated.Value(0)).current;
    const opacityAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (visible) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

            Animated.parallel([
                Animated.spring(scaleAnim, {
                    toValue: 1,
                    tension: 50,
                    friction: 7,
                    useNativeDriver: true,
                }),
                Animated.timing(opacityAnim, {
                    toValue: 1,
                    duration: 400,
                    useNativeDriver: true,
                })
            ]).start();
        } else {
            scaleAnim.setValue(0);
            opacityAnim.setValue(0);
        }
    }, [visible]);

    if (!visible) return null;

    return (
        <Modal
            transparent
            visible={visible}
            animationType="fade"
            onRequestClose={onDismiss}
        >
            <View style={styles.overlay}>
                <BlurView intensity={20} tint="dark" style={StyleSheet.absoluteFill} />

                <Animated.View style={[
                    styles.container,
                    {
                        opacity: opacityAnim,
                        transform: [{ scale: scaleAnim }]
                    }
                ]}>
                    <LinearGradient
                        colors={isDarkMode ? ['#2A2A2A', '#1A1A1A'] : ['#FFFFFF', '#F0F0F0']}
                        style={styles.card}
                    >
                        <View style={styles.glowContainer}>
                            <LinearGradient
                                colors={['#D4AF37', 'transparent']}
                                style={styles.glow}
                            />
                        </View>

                        <Text style={styles.title}>SUNDAY STRATEGIST</Text>

                        <View style={styles.iconContainer}>
                            <View style={styles.iconCircle}>
                                <Ionicons name="bar-chart" size={50} color="#D4AF37" />
                                <View style={styles.sparkleContainer}>
                                    <Ionicons name="sparkles" size={20} color="#FFD93D" />
                                </View>
                            </View>
                        </View>

                        <Text style={[styles.heading, { color: colors.text }]}>Weekly Insight Ready</Text>
                        <Text style={[styles.description, { color: colors.textSecondary }]}>
                            We've rounded up your week and analyzed your performance. Ready to see your new strategy?
                        </Text>

                        <TouchableOpacity
                            style={styles.primaryButton}
                            onPress={onViewAnalysis}
                            activeOpacity={0.8}
                        >
                            <LinearGradient
                                colors={['#D4AF37', '#BF953F']}
                                style={styles.buttonGradient}
                            >
                                <Text style={styles.buttonText}>VIEW ANALYSIS</Text>
                            </LinearGradient>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.secondaryButton}
                            onPress={onDismiss}
                        >
                            <Text style={[styles.secondaryButtonText, { color: colors.textSecondary }]}>MAYBE LATER</Text>
                        </TouchableOpacity>
                    </LinearGradient>
                </Animated.View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.8)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    container: {
        width: width * 0.85,
        maxWidth: 400,
        borderRadius: 32,
        overflow: 'hidden',
        ...Platform.select({
            ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.5,
                shadowRadius: 20,
            },
            android: {
                elevation: 10,
            },
        }),
    },
    card: {
        padding: 30,
        alignItems: 'center',
        borderRadius: 32,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
    },
    glowContainer: {
        position: 'absolute',
        top: -150,
        left: 0,
        right: 0,
        height: 300,
        alignItems: 'center',
        opacity: 0.2,
    },
    glow: {
        width: height * 0.5,
        height: height * 0.5,
        borderRadius: height * 0.25,
    },
    title: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 4,
        color: '#D4AF37',
        marginBottom: 30,
    },
    iconContainer: {
        marginBottom: 25,
    },
    iconCircle: {
        width: 120,
        height: 120,
        borderRadius: 60,
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: 'rgba(212, 175, 55, 0.2)',
    },
    sparkleContainer: {
        position: 'absolute',
        top: 15,
        right: 15,
    },
    heading: {
        fontSize: 26,
        fontWeight: '900',
        textAlign: 'center',
        marginBottom: 12,
    },
    description: {
        fontSize: 16,
        textAlign: 'center',
        lineHeight: 24,
        marginBottom: 35,
        paddingHorizontal: 15,
    },
    primaryButton: {
        width: '100%',
        height: 60,
        borderRadius: 16,
        overflow: 'hidden',
        marginBottom: 15,
    },
    buttonGradient: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    buttonText: {
        color: '#1A1A1A',
        fontSize: 16,
        fontWeight: '900',
        letterSpacing: 1,
    },
    secondaryButton: {
        paddingVertical: 10,
    },
    secondaryButtonText: {
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: 1,
    }
});

export default WeeklyReviewModal;
