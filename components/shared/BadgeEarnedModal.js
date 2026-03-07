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

const BadgeEarnedModal = ({ visible, badge, onDismiss }) => {
    const { isDarkMode, colors } = useTheme();
    const scaleAnim = useRef(new Animated.Value(0)).current;
    const opacityAnim = useRef(new Animated.Value(0)).current;
    const rotateAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (visible) {
            // Trigger haptics on earn
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

            // Entry Animation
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
                }),
                Animated.timing(rotateAnim, {
                    toValue: 1,
                    duration: 600,
                    useNativeDriver: true,
                })
            ]).start();
        } else {
            scaleAnim.setValue(0);
            opacityAnim.setValue(0);
            rotateAnim.setValue(0);
        }
    }, [visible]);

    if (!badge) return null;

    const rotation = rotateAnim.interpolate({
        inputRange: [0, 1],
        outputRange: ['-15deg', '0deg']
    });

    const isFoundation = badge.key === 'first_7_days';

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
                        transform: [
                            { scale: scaleAnim },
                            { rotate: rotation }
                        ]
                    }
                ]}>
                    <LinearGradient
                        colors={isDarkMode ? ['#2A2A2A', '#1A1A1A'] : ['#FFFFFF', '#F0F0F0']}
                        style={styles.card}
                    >
                        <View style={styles.glowContainer}>
                            <LinearGradient
                                colors={[badge.color || '#D4AF37', 'transparent']}
                                style={styles.glow}
                            />
                        </View>

                        <Text style={styles.title}>ACHIEVEMENT UNLOCKED</Text>

                        <View style={styles.badgeContainer}>
                            {badge.image ? (
                                <Image source={badge.image} style={styles.badgeImage} resizeMode="contain" />
                            ) : (
                                <View style={[styles.iconFallback, { backgroundColor: (badge.color || '#D4AF37') + '20' }]}>
                                    <Ionicons name={badge.icon || 'star'} size={60} color={badge.color || '#D4AF37'} />
                                </View>
                            )}
                        </View>

                        <Text style={[styles.badgeName, { color: colors.text }]}>{badge.title}</Text>
                        <Text style={[styles.description, { color: colors.textSecondary }]}>
                            {badge.description}
                        </Text>

                        {isFoundation && (
                            <View style={styles.specialMessageContainer}>
                                <Ionicons name="sparkles" size={16} color="#D4AF37" />
                                <Text style={styles.specialMessage}>
                                    Visit the stats screen to see your first AUTRIV WEEKLY INSIGHT.
                                </Text>
                            </View>
                        )}

                        <TouchableOpacity
                            style={[styles.button, { backgroundColor: badge.color || '#D4AF37' }]}
                            onPress={onDismiss}
                            activeOpacity={0.8}
                        >
                            <Text style={styles.buttonText}>LFG</Text>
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
        backgroundColor: 'rgba(0,0,0,0.7)',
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
        top: -100,
        left: 0,
        right: 0,
        height: 200,
        alignItems: 'center',
        opacity: 0.3,
    },
    glow: {
        width: 300,
        height: 300,
        borderRadius: 150,
    },
    title: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 3,
        color: '#D4AF37',
        marginBottom: 25,
    },
    badgeContainer: {
        width: 160,
        height: 160,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 20,
    },
    badgeImage: {
        width: '100%',
        height: '100%',
    },
    iconFallback: {
        width: 120,
        height: 120,
        borderRadius: 60,
        justifyContent: 'center',
        alignItems: 'center',
    },
    badgeName: {
        fontSize: 28,
        fontWeight: '900',
        textAlign: 'center',
        marginBottom: 10,
    },
    description: {
        fontSize: 16,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 25,
        paddingHorizontal: 10,
    },
    specialMessageContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
        padding: 12,
        borderRadius: 12,
        marginBottom: 25,
        marginHorizontal: 10,
    },
    specialMessage: {
        color: '#D4AF37',
        fontSize: 13,
        fontWeight: '600',
        marginLeft: 8,
        flex: 1,
    },
    button: {
        width: '100%',
        paddingVertical: 18,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    buttonText: {
        color: '#000',
        fontSize: 18,
        fontWeight: '900',
        letterSpacing: 1,
    }
});

export default BadgeEarnedModal;
