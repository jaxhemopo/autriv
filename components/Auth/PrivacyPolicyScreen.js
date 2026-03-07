import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, Linking } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

const PrivacyPolicyScreen = ({ navigation }) => {
    const { colors, isDarkMode } = useTheme();
    const [canAgree, setCanAgree] = React.useState(false);
    const [countdown, setCountdown] = React.useState(2);

    React.useEffect(() => {
        let timer;
        if (countdown > 0) {
            timer = setTimeout(() => setCountdown(c => c - 1), 1000);
        } else {
            setCanAgree(true);
        }
        return () => clearTimeout(timer);
    }, [countdown]);

    return (
        <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={24} color={colors.text} />
                </TouchableOpacity>
                <Text style={[styles.headerTitle, { color: colors.text }]}>Privacy & Safety</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView contentContainerStyle={styles.content}>
                {/* SAFETY PREAMBLE */}
                <View style={[styles.disclaimerContainer, { backgroundColor: isDarkMode ? '#1F1F1F' : '#F5F5F5', borderColor: '#D4AF37' }]}>
                    <View style={styles.disclaimerHeader}>
                        <Ionicons name="shield-checkmark" size={24} color="#D4AF37" />
                        <Text style={[styles.disclaimerTitle, { color: colors.text }]}>Safety & Usage Disclaimer</Text>
                    </View>

                    <Text style={[styles.disclaimerText, { color: colors.text }]}>
                        <Text style={{ fontWeight: '700' }}>User Experience: </Text>
                        Autriv is a high-performance tracking tool designed for individuals who have prior experience with resistance training and nutritional principles. By using this app, you acknowledge that you have the foundational knowledge required to perform exercises safely and understand your personal dietary needs.
                    </Text>

                    <Text style={[styles.disclaimerText, { color: colors.text }]}>
                        <Text style={{ fontWeight: '700' }}>Not Medical Advice: </Text>
                        Autriv is for tracking and consistency purposes only. We do not provide medical diagnosis or professional coaching. Always consult with a physician before beginning any new exercise or nutrition regimen.
                    </Text>

                    <Text style={[styles.disclaimerText, { color: colors.text }]}>
                        <Text style={{ fontWeight: '700' }}>Assumption of Risk: </Text>
                        You are responsible for your own safety. If you are unsure of a movement or a nutritional requirement, seek guidance from a certified professional.
                    </Text>
                </View>

                <Text style={[styles.lastUpdated, { color: colors.textSecondary }]}>Last Updated: January 2026</Text>

                <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: '#D4AF37' }]}>1. Our Commitment to Your Privacy</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        Autriv is built on the principle of data sovereignty. We collect only the information necessary to provide you with a personalized, automated coaching experience.
                    </Text>
                </View>

                <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: '#D4AF37' }]}>2. Data We Collect and Why</Text>
                    <Text style={[styles.subTitle, { color: colors.text }]}>Activity Data</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        We read step counts and energy expenditure from Apple HealthKit to calculate your metabolic output and adjust your daily targets.
                    </Text>

                    <Text style={[styles.subTitle, { color: colors.text }]}>Nutritional Data</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        We store your meal logs and macro-integrity gaps to provide the Autriv Weekly Insight.
                    </Text>

                    <Text style={[styles.subTitle, { color: colors.text }]}>Physical Metrics</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        We track your weight and training volume to monitor long-term recovery and performance trends.
                    </Text>
                </View>

                <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: '#D4AF37' }]}>3. AI Processing & Third-Party Services</Text>

                    <Text style={[styles.subTitle, { color: colors.text }]}>Image & Vision Analysis</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        When you use the AI Vision feature to log meals, the images you upload are transmitted to OpenAI for analysis. Please ensure images do not contain sensitive personal information or faces.
                    </Text>

                    <Text style={[styles.subTitle, { color: colors.text }]}>Text & Log Analysis</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        Numerical data and text-based logs are processed via OpenAI to generate coaching insights and Autriv Weekly Insights.
                    </Text>

                    <Text style={[styles.subTitle, { color: colors.text }]}>Data Training Disclosure</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        We utilize OpenAI’s API (Enterprise-grade) which, according to their current policies, does not use data submitted via the API to train their global models.
                    </Text>
                </View>

                <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: '#D4AF37' }]}>4. No Sale of Data</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        Autriv does not sell, rent, or trade your health or nutritional data to any third-party advertisers or data brokers.
                    </Text>
                </View>

                <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: '#D4AF37' }]}>5. Your Rights</Text>
                    <Text style={[styles.paragraph, { color: colors.text }]}>
                        You may export your data or request permanent account deletion at any time through the Autriv settings menu.
                    </Text>
                </View>

                <TouchableOpacity
                    style={[styles.externalLinkContainer, { borderColor: colors.border }]}
                    onPress={() => Linking.openURL('https://autriv.app/privacy.html')}
                >
                    <Ionicons name="globe-outline" size={20} color="#D4AF37" />
                    <Text style={[styles.externalLinkText, { color: colors.text }]}>View Full Privacy Policy</Text>
                    <Ionicons name="open-outline" size={16} color={colors.textSecondary} />
                </TouchableOpacity>

                <View style={{ height: 140 }} />
            </ScrollView>

            {/* CONSENT BUTTON */}
            <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
                <TouchableOpacity
                    style={[styles.agreeButton, { opacity: canAgree ? 1 : 0.5, backgroundColor: '#D4AF37' }]}
                    disabled={!canAgree}
                    onPress={() => navigation.goBack()}
                >
                    <Text style={styles.agreeButtonText}>
                        {canAgree ? "I Understand & Agree" : `Please read (${countdown})`}
                    </Text>
                </TouchableOpacity>
            </View>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 16,
    },
    backButton: {
        padding: 8,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '700',
    },
    content: {
        padding: 24,
    },
    lastUpdated: {
        fontSize: 14,
        marginBottom: 24,
        fontStyle: 'italic',
    },
    section: {
        marginBottom: 32,
    },
    sectionTitle: {
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 12,
    },
    subTitle: {
        fontSize: 16,
        fontWeight: '600',
        marginTop: 12,
        marginBottom: 4,
    },
    paragraph: {
        fontSize: 15,
        lineHeight: 24,
        marginBottom: 8,
    },
    disclaimerContainer: {
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        marginBottom: 32,
    },
    disclaimerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        gap: 10,
    },
    disclaimerTitle: {
        fontSize: 18,
        fontWeight: '800',
    },
    disclaimerText: {
        fontSize: 14,
        lineHeight: 22,
        marginBottom: 12,
    },
    footer: {
        padding: 24,
        borderTopWidth: 1,
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
    },
    agreeButton: {
        height: 56,
        borderRadius: 28,
        justifyContent: 'center',
        alignItems: 'center',
    },
    agreeButtonText: {
        color: '#000',
        fontWeight: '700',
        fontSize: 16,
    },
    externalLinkContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        borderStyle: 'dashed',
        gap: 10,
        marginTop: 8,
    },
    externalLinkText: {
        fontSize: 16,
        fontWeight: '600',
    }
});

export default PrivacyPolicyScreen;
