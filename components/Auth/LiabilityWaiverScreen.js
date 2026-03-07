import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, SafeAreaView } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../supabaseClient';

const LiabilityWaiverScreen = ({ onAccept }) => {
    const { colors, isDarkMode } = useTheme();
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleAccept = async () => {
        setIsSubmitting(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (user) {
                // Update user metadata to record acceptance
                const { error } = await supabase.auth.updateUser({
                    data: { has_accepted_waiver: true, waiver_accepted_at: new Date().toISOString() }
                });

                if (error) throw error;
            }
            // Proceed regardless of auth state (e.g. if logic allows offline) but typically we want it saved.
            // For now, if no user (shouldn't happen in this flow usually), we just proceed locally.
            onAccept();
        } catch (error) {
            console.error('Error accepting waiver:', error);
            Alert.alert('Error', 'Could not save your acceptance. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDecline = () => {
        Alert.alert(
            'Action Required',
            'You must accept the liability waiver to use Autriv. The application will not be accessible without this agreement.',
            [{ text: 'OK' }]
        );
    };

    return (
        <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
            <LinearGradient
                colors={isDarkMode ? ['#121212', '#1E1E1E'] : ['#F9FAFB', '#F3F4F6']}
                style={styles.container}
            >
                <View style={styles.header}>
                    <View style={styles.iconContainer}>
                        <Ionicons name="shield-checkmark" size={48} color="#D4AF37" />
                    </View>
                    <Text style={[styles.title, { color: colors.text }]}>One Last Step</Text>
                    <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                        Please review and accept our safety disclaimer to continue.
                    </Text>
                </View>

                <ScrollView style={styles.content} contentContainerStyle={styles.scrollContent}>
                    <View style={[styles.card, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.05)' : '#FFFFFF', borderColor: colors.border }]}>
                        <Text style={[styles.legalText, { color: colors.text }]}>
                            <Text style={{ fontWeight: '700', color: '#D4AF37' }}>User Experience Required:</Text>
                            {"\n"}
                            Autriv is a high-performance tracking tool designed for individuals who have prior experience with resistance training and nutritional principles. By using this app, you acknowledge that you have the foundational knowledge required to perform exercises safely and understand your personal dietary needs.
                            {"\n\n"}
                            <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Not Medical Advice:</Text>
                            {"\n"}
                            Autriv is for tracking and consistency purposes only. We do not provide medical diagnosis or professional coaching. Always consult with a physician before beginning any new exercise or nutrition regimen.
                            {"\n\n"}
                            <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Assumption of Risk:</Text>
                            {"\n"}
                            You are responsible for your own safety. If you are unsure of a movement or a nutritional requirement, seek guidance from a certified professional.
                        </Text>
                    </View>
                </ScrollView>

                <View style={styles.footer}>
                    <TouchableOpacity
                        style={[styles.button, styles.acceptButton]}
                        onPress={handleAccept}
                        disabled={isSubmitting}
                    >
                        {isSubmitting ? (
                            <Text style={styles.buttonText}>Processing...</Text>
                        ) : (
                            <Text style={styles.buttonText}>I Accept</Text>
                        )}
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.declineButton}
                        onPress={handleDecline}
                        disabled={isSubmitting}
                    >
                        <Text style={[styles.declineText, { color: colors.textSecondary }]}>Decline</Text>
                    </TouchableOpacity>
                </View>
            </LinearGradient>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
    },
    container: {
        flex: 1,
        padding: 24,
    },
    header: {
        alignItems: 'center',
        marginBottom: 32,
        marginTop: 20,
    },
    iconContainer: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: 'rgba(212, 175, 55, 0.1)',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
        borderWidth: 1,
        borderColor: 'rgba(212, 175, 55, 0.3)',
    },
    title: {
        fontSize: 24,
        fontWeight: '700',
        marginBottom: 8,
    },
    subtitle: {
        fontSize: 16,
        textAlign: 'center',
        lineHeight: 24,
    },
    content: {
        flex: 1,
    },
    scrollContent: {
        paddingBottom: 24,
    },
    card: {
        padding: 24,
        borderRadius: 16,
        borderWidth: 1,
    },
    legalText: {
        fontSize: 16,
        lineHeight: 26,
        textAlign: 'left',
    },
    footer: {
        marginTop: 16,
        gap: 12,
    },
    button: {
        height: 56,
        borderRadius: 28,
        justifyContent: 'center',
        alignItems: 'center',
    },
    acceptButton: {
        backgroundColor: '#D4AF37', // Gold
        shadowColor: '#D4AF37',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 6,
    },
    buttonText: {
        color: '#000000',
        fontSize: 16,
        fontWeight: '700',
    },
    declineButton: {
        height: 48,
        justifyContent: 'center',
        alignItems: 'center',
    },
    declineText: {
        fontSize: 14,
        fontWeight: '600',
    },
});

export default LiabilityWaiverScreen;
