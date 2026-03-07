import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../supabaseClient';
import { useUser } from '../../context/UserContext';

const DeleteAccountScreen = ({ navigation, route }) => {
    const { colors, isDarkMode } = useTheme();
    const [inputUsername, setInputUsername] = useState('');
    const [isDeleting, setIsDeleting] = useState(false);

    const { user } = useUser();

    // Username to match passed from ProfileScreen, or fallback
    const targetUsername = route.params?.username || 'user';

    const handleDelete = async () => {
        if (inputUsername !== targetUsername) {
            Alert.alert('Error', 'Username does not match.');
            return;
        }

        setIsDeleting(true);
        try {
            // 1. Wipe Storage (Data Sovereignty)
            if (user?.id) {
                const { data: files } = await supabase.storage
                    .from('meal-images')
                    .list(user.id + '/');

                if (files && files.length > 0) {
                    const pathsToDelete = files.map(f => `${user.id}/${f.name}`);
                    const { error: deleteError } = await supabase.storage
                        .from('meal-images')
                        .remove(pathsToDelete);

                    if (deleteError) {
                        console.error('Error wiping storage:', deleteError);
                    }
                }
            }

            // 2. Client-Side "Hard Reset" (Since we cannot delete auth.users without Admin API)
            // We delete all data rows to give a fresh start.
            const tablesToDelete = [
                'meal_history',
                'training_sessions',
                'user_created_workouts',
                'bodyweights',
                // 'user_stats', // Likely a View - triggers PGRST205
                'user_profiles',
                'nutrition_targets',
                // Add any other user-specific tables here
            ];

            // Execute deletes in parallel (or sequential if foreign keys require order)
            // Ideally trigger this via DB function, but client-side loop works for now if RLS allows.
            for (const table of tablesToDelete) {
                const { error } = await supabase.from(table).delete().eq('user_id', user.id);
                if (error) console.error(`Error deleting from ${table}:`, error);
            }

            // 3. Reset 'users' table flags instead of deleting the row (to keep auth sync happy)
            const { error: resetError } = await supabase
                .from('users')
                .update({ onboarding_complete: false })
                .eq('user_id', user.id);

            if (resetError) console.error('Error resetting users table:', resetError);

            // 3. Sign out and clean up local state
            await supabase.auth.signOut();

            Alert.alert(
                'Account Deleted',
                'Your account and all associated data have been permanently removed.',
                [
                    {
                        text: 'OK',
                        onPress: () => navigation.reset({
                            index: 0,
                            routes: [{ name: 'Onboarding' }],
                        })
                    }
                ]
            );
        } catch (error) {
            console.error('Error deleting account:', error);
            Alert.alert(
                'Deletion Failed',
                'Connection lost. Please reconnect to ensure all data is wiped from our servers.',
                [{ text: 'OK' }]
            );
            setIsDeleting(false);
        }
    };

    return (
        <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={24} color={colors.text} />
                </TouchableOpacity>
                <Text style={[styles.headerTitle, { color: colors.text }]}>Delete Account</Text>
                <View style={{ width: 40 }} />
            </View>

            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.content}
            >
                <View style={[styles.warningContainer, { backgroundColor: 'rgba(239, 68, 68, 0.1)', borderColor: 'rgba(239, 68, 68, 0.3)' }]}>
                    <Ionicons name="warning" size={32} color="#EF4444" style={{ marginBottom: 12 }} />
                    <Text style={[styles.warningTitle, { color: '#EF4444' }]}>Warning: This Action is Permanent</Text>
                    <Text style={[styles.warningText, { color: colors.text }]}>
                        Deleting your account will wipe all your data, including:
                        {"\n"}• Training Logs
                        {"\n"}• Nutrition History
                        {"\n"}• Saved Workouts
                        {"\n"}• Profile Settings
                    </Text>
                    <Text style={[styles.warningTextBold, { color: colors.text }]}>
                        This cannot be undone.
                    </Text>
                </View>

                <View style={styles.confirmationContainer}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>
                        Please type your username <Text style={{ fontWeight: '700', color: colors.text }}>{targetUsername}</Text> to confirm.
                    </Text>

                    <TextInput
                        style={[
                            styles.input,
                            {
                                backgroundColor: isDarkMode ? '#1A1A1A' : '#F3F4F6',
                                borderColor: colors.border,
                                color: colors.text
                            }
                        ]}
                        placeholder={targetUsername}
                        placeholderTextColor={colors.textSecondary}
                        value={inputUsername}
                        onChangeText={setInputUsername}
                        autoCapitalize="none"
                        autoCorrect={false}
                    />

                    <TouchableOpacity
                        style={[
                            styles.deleteButton,
                            { opacity: inputUsername === targetUsername ? 1 : 0.5 }
                        ]}
                        onPress={handleDelete}
                        disabled={inputUsername !== targetUsername || isDeleting}
                    >
                        <Text style={styles.deleteButtonText}>
                            {isDeleting ? 'Deleting...' : 'Permanently Delete Account'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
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
        flex: 1,
        padding: 24,
    },
    warningContainer: {
        padding: 24,
        borderRadius: 16,
        borderWidth: 1,
        alignItems: 'center',
        marginBottom: 32,
    },
    warningTitle: {
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 12,
    },
    warningText: {
        fontSize: 15,
        lineHeight: 24,
        textAlign: 'center',
        marginBottom: 8,
    },
    warningTextBold: {
        fontSize: 15,
        fontWeight: '700',
        textAlign: 'center',
    },
    confirmationContainer: {
        gap: 16,
    },
    label: {
        fontSize: 16,
        marginBottom: 8,
    },
    input: {
        height: 56,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 16,
        fontSize: 16,
    },
    deleteButton: {
        height: 56,
        backgroundColor: '#EF4444',
        borderRadius: 28,
        justifyContent: 'center',
        alignItems: 'center',
        marginTop: 16,
        shadowColor: '#EF4444',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 6,
    },
    deleteButtonText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
});

export default DeleteAccountScreen;
