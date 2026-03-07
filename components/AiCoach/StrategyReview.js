import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Platform, TouchableOpacity, LayoutAnimation } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';

const StrategyReview = ({
    title = "Autriv Weekly Insight",
    overview,
    focusAreas = [],
}) => {
    const { isDarkMode, colors } = useTheme();

    // Standard Card Style matching StepCountCard
    const cardGradientColors = isDarkMode ? ['#2A2A2A', '#1F1F1F'] : ['#FFFFFF', '#FFFFFF'];
    const cardBorderColor = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border;

    const shadowStyle = isDarkMode ? {} : {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 3,
    };

    const [isExpanded, setIsExpanded] = useState(false);
    const [timeLeft, setTimeLeft] = useState('');

    useEffect(() => {
        const calculateTimeLeft = () => {
            const now = new Date();
            const nextSunday = new Date(now);

            // Calculate next Sunday
            const day = now.getDay();
            const daysUntilSunday = (7 - day) % 7;

            // If it's Sunday but BEFORE 6pm, next review is TODAY at 6pm.
            // If it's Sunday AFTER 6pm, next review is NEXT Sunday.

            if (day === 0 && now.getHours() < 12) {
                // It is Sunday, before 12pm
                nextSunday.setHours(12, 0, 0, 0);
            } else if (day === 0 && now.getHours() >= 12) {
                // It is Sunday, after 12pm -> Next Sunday
                nextSunday.setDate(now.getDate() + 7);
                nextSunday.setHours(12, 0, 0, 0);
            } else {
                // Mon-Sat
                nextSunday.setDate(now.getDate() + daysUntilSunday);
                nextSunday.setHours(12, 0, 0, 0);
                // Fix: if daysUntilSunday is 0 (should correspond to above Sunday logic), but here it handles Mo-Sat (1-6)
                // Actually (7-1)%7 = 6... works.
                // Special case: if calculate lands on same day in past (not possible with logic above)
            }

            // Correct logic simpler:
            // Find next occurance of Sunday 12:00
            // const target = new Date();
            // target.setDate(target.getDate() + (7 - target.getDay()) % 7);
            // target.setHours(18, 0, 0, 0);
            // if (target <= now) target.setDate(target.getDate() + 7);

            const diff = nextSunday - now;

            if (diff <= 0) {
                setTimeLeft('Review Ready');
                return;
            }

            const days = Math.floor(diff / (1000 * 60 * 60 * 24));
            const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
            const minutes = Math.floor((diff / 1000 / 60) % 60);

            if (days > 0) {
                setTimeLeft(`${days}d ${hours}h`);
            } else {
                setTimeLeft(`${hours}h ${minutes}m`);
            }
        };

        calculateTimeLeft();
        const timer = setInterval(calculateTimeLeft, 60000); // Update every minute
        return () => clearInterval(timer);
    }, []);

    const toggleExpand = () => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setIsExpanded(!isExpanded);
    };

    return (
        <View style={[styles.wrapper, shadowStyle]}>
            <LinearGradient
                colors={cardGradientColors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.container, { borderColor: cardBorderColor, borderWidth: 1 }]}
            >
                <View style={styles.content}>
                    {/* Header */}
                    <View style={styles.header}>
                        <Text style={[styles.title, { color: isDarkMode ? '#FFFFFF' : colors.text }]}>{title}</Text>
                        <View style={styles.timerContainer}>
                            <Ionicons name="time-outline" size={14} color={isDarkMode ? "rgba(255,255,255,0.5)" : colors.textSecondary} style={{ marginRight: 4 }} />
                            <Text style={[styles.countdown, { color: isDarkMode ? "rgba(255,255,255,0.5)" : colors.textSecondary }]}>{timeLeft}</Text>
                        </View>
                    </View>

                    {/* Section 2: This Weeks Focus Points (Checklist) - NOW FIRST */}
                    {focusAreas && focusAreas.length > 0 && (
                        <View style={styles.section}>
                            <Text style={[styles.sectionHeader, { color: isDarkMode ? 'rgba(255, 255, 255, 0.4)' : colors.textSecondary }]}>THIS WEEKS FOCUS POINTS</Text>
                            <View style={[styles.checklist, { backgroundColor: isDarkMode ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.03)' }]}>
                                {focusAreas.map((area, index) => (
                                    <View key={index} style={styles.checklistItem}>
                                        <View style={styles.bullet} />
                                        <Text style={[styles.checklistText, { color: isDarkMode ? '#FFFFFF' : colors.text }]}>{area}</Text>
                                    </View>
                                ))}
                            </View>
                        </View>
                    )}

                    {/* Section 1: The Analysis (Collapsible) - NOW SECOND */}
                    {overview && (
                        <View style={styles.section}>
                            <TouchableOpacity onPress={toggleExpand} style={styles.expandHeader}>
                                <Text style={[styles.sectionHeader, { color: isDarkMode ? 'rgba(255, 255, 255, 0.4)' : colors.textSecondary }]}>ANALYSIS & VERDICT</Text>
                                <Ionicons name={isExpanded ? "chevron-up" : "chevron-down"} size={14} color={isDarkMode ? "rgba(255,255,255,0.4)" : colors.textSecondary} />
                            </TouchableOpacity>
                            {isExpanded && (
                                <Text style={[styles.overviewText, { color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : colors.text }]}>{overview}</Text>
                            )}
                        </View>
                    )}
                </View>

                {/* Border Overlay removed (handled by LinearGradient) */}
            </LinearGradient>
        </View>
    );
};

const styles = StyleSheet.create({
    wrapper: {
        marginBottom: 16,
        marginHorizontal: 0,
    },
    container: {
        borderRadius: 16,
        overflow: 'hidden',
        // Background controlled by LinearGradient now
    },
    content: {
        paddingVertical: 16,
        paddingHorizontal: 16,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center', // Align center like StepCountCard
        marginBottom: 12, // Reduced from 20
    },
    title: {
        fontSize: 15, // Reduced from 18
        fontWeight: '600', // Reduced from 700
        letterSpacing: 0.5,
        marginBottom: 0, // Removed bottom margin as alignment is center
    },
    countdown: {
        fontSize: 12,
        color: 'rgba(255, 255, 255, 0.5)',
        fontWeight: '500',
    },
    iconBadge: {
        width: 32,
        height: 32,
        borderRadius: 10,
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: 'rgba(212, 175, 55, 0.3)',
    },
    section: {
        marginBottom: 12, // Reduced from 20
    },
    sectionHeader: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
    },
    expandHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
        paddingVertical: 4,
    },
    overviewText: {
        fontSize: 15,
        lineHeight: 22,
    },
    checklist: {
        gap: 8, // Reduced from 12
        backgroundColor: 'rgba(0,0,0,0.2)',
        padding: 12,
        borderRadius: 12,
    },
    checklistItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
    },
    bullet: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#D4AF37', // Gold bullet
        marginTop: 8,
    },
    checklistText: {
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        flex: 1,
    },
    // borderOverlay removed
});

export default StrategyReview;
