import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

const ProgramCTACard = ({
    isDarkMode,
    colors,
    hasCompletedProgram,
    onHide,
    onSelect
}) => {
    return (
        <LinearGradient
            colors={isDarkMode ? ['#333333', '#222222'] : ['#E5E5EA', '#FFFFFF']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
                styles.ctaCard,
                {
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                    borderWidth: 1,
                    ...(isDarkMode ? {
                        shadowColor: '#D4AF37',
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.4,
                        shadowRadius: 10,
                        elevation: 5,
                    } : {
                        shadowColor: '#000',
                        shadowOffset: { width: 0, height: 2 },
                        shadowOpacity: 0.08,
                        shadowRadius: 12,
                        elevation: 3,
                    }),
                }
            ]}
        >
            <View style={styles.header}>
                <Text style={[styles.sectionLabel, { color: '#D4AF37' }]}>START A PROGRAM</Text>
                <TouchableOpacity onPress={onHide} style={styles.closeButton}>
                    <Ionicons name="close" size={20} color={isDarkMode ? 'rgba(255, 255, 255, 0.5)' : 'rgba(0, 0, 0, 0.4)'} />
                </TouchableOpacity>
            </View>

            <View style={styles.content}>
                <Text style={[styles.title, { color: colors.text }]}>
                    We see you do not have a program in progress.
                </Text>

                {!hasCompletedProgram && (
                    <View style={styles.recommendationBox}>
                        <Ionicons name="star" size={16} color="#D4AF37" />
                        <Text style={[styles.recommendationText, { color: colors.textSecondary }]}>
                            We recommend starting with our <Text style={{ color: '#D4AF37', fontWeight: '700' }}>Anabolic</Text> program to create the foundation.
                        </Text>
                    </View>
                )}

                <Text style={[styles.subtitle, { color: colors.textSecondary, marginBottom: 0 }]}>
                    Select from the options below in your library to get started.
                </Text>
            </View>
        </LinearGradient>
    );
};

const styles = StyleSheet.create({
    ctaCard: {
        borderRadius: 16,
        padding: 16,
        marginTop: 12,
        marginBottom: 16,
        overflow: 'hidden',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    sectionLabel: {
        fontSize: 12,
        fontWeight: '700',
        letterSpacing: 1.5,
        textTransform: 'uppercase',
    },
    closeButton: {
        padding: 4,
    },
    content: {
        marginTop: 12,
    },
    title: {
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 8,
    },
    subtitle: {
        fontSize: 14,
        marginBottom: 16,
    },
    recommendationBox: {
        flexDirection: 'row',
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
        padding: 12,
        borderRadius: 12,
        marginBottom: 16,
        alignItems: 'center',
        gap: 8,
    },
    recommendationText: {
        fontSize: 13,
        flex: 1,
        lineHeight: 18,
    },
    actionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 14,
        paddingHorizontal: 20,
        borderRadius: 12,
        gap: 8,
        shadowColor: '#D4AF37',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 6,
    },
    actionButtonText: {
        color: '#1A1A1A',
        fontSize: 16,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
});

export default ProgramCTACard;
