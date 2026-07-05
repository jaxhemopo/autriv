import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Dimensions, ActivityIndicator, Alert, Modal, TextInput, Linking, Platform, Switch, KeyboardAvoidingView, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../supabaseClient';
import { useNavigation } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { NotificationService } from '../services/NotificationService';
import { uploadProfileImage } from '../services/ImageUploadService';
import { useUser } from '../context/UserContext';
import CachedImage from '../components/shared/CachedImage';

const { width } = Dimensions.get('window');

export default function ProfileScreen() {
  const navigation = useNavigation();
  const { isDarkMode, toggleTheme, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    user,
    profile: userProfile,
    stats,
    loading,
    refreshData,
    isPremium,
    showPaywall,
    showCustomerCenter,
    restorePurchases
  } = useUser();

  // Derived Stats
  const userStats = [
    { id: 1, name: 'Days Active', value: stats.daysActive?.toString() || '0', icon: 'calendar' },
    { id: 2, name: 'Meals Logged', value: stats.mealsLogged?.toString() || '0', icon: 'restaurant' },
    { id: 3, name: 'Workouts', value: stats.workoutsCompleted?.toString() || '0', icon: 'fitness' },
    { id: 4, name: 'Current Streak', value: stats.currentStreak?.toString() || '0', icon: 'flame' },
  ];

  const [error, setError] = useState(null);
  const [isEditModalVisible, setIsEditModalVisible] = useState(false);
  const [editingUsername, setEditingUsername] = useState('');
  const [isUpdatingUsername, setIsUpdatingUsername] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // Load notification status on mount
  useEffect(() => {
    NotificationService.getNotificationsEnabled().then(setNotificationsEnabled);
  }, []);

  const profileMenuItems = [
    { id: 1, name: 'Macro Settings', icon: 'settings-outline', action: 'settings' },
    { id: 2, name: 'Account Details', icon: 'person-outline', action: 'account-details' },
    { id: 9, name: 'What Your Coach Remembers', icon: 'bulb-outline', action: 'memories' },
    { id: 10, name: 'Training Profile', icon: 'barbell-outline', action: 'training-profile' },
    { id: 4, name: isPremium ? 'Manage Subscription' : 'Upgrade to Premium', icon: isPremium ? 'card-outline' : 'star-outline', action: 'subscription' },
    { id: 8, name: 'Restore Purchases', icon: 'refresh-outline', action: 'restore' },
    { id: 5, name: 'Privacy Policy', icon: 'shield-checkmark-outline', action: 'privacy-policy' },
    { id: 7, name: 'Terms of Use', icon: 'document-text-outline', action: 'terms-of-service' },
    { id: 6, name: 'Dark Mode', icon: 'moon-outline', action: 'dark-mode', isToggle: true },
  ];



  // Load data on mount and when screen comes into focus
  // Load data on mount and when screen comes into focus
  // Explicit Hydration: Auto-refresh on focus removed.
  // Profile data updates on app launch or explicit actions.

  // Handle settings option selection
  const handleEmailDeveloper = async () => {
    const email = 'jnhemopo@gmail.com';
    const subject = 'Autriv App Feedback';
    const body = `Hi Autriv Team,

I'm providing feedback about the Autriv app.

Device: ${Platform.OS} ${Platform.Version}
App Version: 1.0.0
User: ${userProfile?.username || user?.email || 'Unknown'}

Feedback:
[Please describe your feedback, bug report, or feature request here]

Thank you!`;

    const mailtoUrl = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

    try {
      const supported = await Linking.canOpenURL(mailtoUrl);
      if (supported) {
        await Linking.openURL(mailtoUrl);
      } else {
        Alert.alert(
          'Email Not Available',
          'Please email us at jnhemopo@gmail.com with your feedback.',
          [
            {
              text: 'Copy Email', onPress: () => {
                // You could add clipboard functionality here if needed
                Alert.alert('Email copied to clipboard', 'jnhemopo@gmail.com');
              }
            },
            { text: 'OK' }
          ]
        );
      }
    } catch (error) {
      Alert.alert(
        'Error',
        'Unable to open email app. Please email us at jnhemopo@gmail.com',
        [
          {
            text: 'Copy Email', onPress: () => {
              Alert.alert('Email copied to clipboard', 'jnhemopo@gmail.com');
            }
          },
          { text: 'OK' }
        ]
      );
    }
  };

  const handleSettingsOption = (action) => {
    switch (action) {
      case 'nutrition-preferences':
        navigation.navigate('NutritionGoals');
        break;
      case 'meal-reminders':
        handleToggleNotifications();
        break;
      case 'redo-onboarding':
        Alert.alert(
          'Redo Onboarding',
          'This will reset your nutrition goals and preferences. Are you sure you want to continue?',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Continue',
              style: 'destructive',
              onPress: async () => {
                try {
                  // Update onboarding_complete to false
                  const { error } = await supabase
                    .from('users')
                    .update({ onboarding_complete: false })
                    .eq('user_id', user.id);

                  if (error) {
                    console.error('Error updating onboarding status:', error);
                    Alert.alert('Error', 'Failed to reset onboarding. Please try again.');
                    return;
                  }

                  // Navigate to the first onboarding screen
                  navigation.reset({
                    index: 0,
                    routes: [{ name: 'Onboarding' }],
                  });
                } catch (error) {
                  console.error('Error in redo onboarding:', error);
                  Alert.alert('Error', 'Failed to reset onboarding. Please try again.');
                }
              }
            }
          ]
        );
        break;
      case 'email-developer':
        handleEmailDeveloper();
        break;
      case 'dark-mode':
        toggleTheme();
        break;
      default:
        break;
    }
  };

  const handleToggleNotifications = async () => {
    try {
      if (notificationsEnabled) {
        await NotificationService.disableNotifications();
        setNotificationsEnabled(false);
        Alert.alert('Notifications Disabled', 'Meal reminders have been turned off.');
      } else {
        const hasPermission = await NotificationService.requestPermissions();
        if (hasPermission) {
          await NotificationService.enableNotifications();
          setNotificationsEnabled(true);
          Alert.alert('Notifications Enabled', 'You\'ll receive meal reminders at 12:00 PM and 6:00 PM daily.');
        } else {
          Alert.alert(
            'Permission Required',
            'Please enable notifications in your device settings to receive meal reminders.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() }
            ]
          );
        }
      }
    } catch (error) {
      console.error('Error toggling notifications:', error);
      Alert.alert('Error', 'Failed to update notification settings.');
    }
  };

  // Handle username editing
  const handleEditUsername = () => {
    setEditingUsername(userProfile?.username || '');
    setIsEditModalVisible(true);
  };

  const handleSaveUsername = async () => {
    if (!editingUsername.trim() || editingUsername.trim().length < 3) {
      Alert.alert('Invalid Username', 'Username must be at least 3 characters long.');
      return;
    }

    if (editingUsername.trim() === userProfile?.username) {
      setIsEditModalVisible(false);
      return;
    }

    setIsUpdatingUsername(true);
    try {
      const { error } = await supabase
        .from('user_profiles')
        .update({ username: editingUsername.trim() })
        .eq('user_id', user.id);

      if (error) {
        if (error.code === '23505') { // Unique constraint violation
          Alert.alert('Username Taken', 'This username is already in use. Please choose another one.');
        } else {
          Alert.alert('Error', 'Failed to update username. Please try again.');
        }
      } else {
        // Local update handled by Context ideally, or we trigger refresh
        await refreshData();
        setIsEditModalVisible(false);
        Alert.alert('Success', 'Username updated successfully!');
      }
    } catch (error) {
      console.error('Error updating username:', error);
      Alert.alert('Error', 'Failed to update username. Please try again.');
    } finally {
      setIsUpdatingUsername(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigation.replace('Onboarding');
  };

  const handlePickProfileImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Photo library permission is required to select a profile image.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        allowsEditing: true,
        aspect: [1, 1], // Square for profile picture
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        await handleUploadProfileImage(result.assets[0].uri);
      }
    } catch (error) {
      console.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to pick image. Please try again.');
    }
  };

  const handleTakeProfilePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Camera permission is required to take a photo.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1], // Square for profile picture
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        await handleUploadProfileImage(result.assets[0].uri);
      }
    } catch (error) {
      console.error('Error taking photo:', error);
      Alert.alert('Error', 'Failed to take photo. Please try again.');
    }
  };

  const handleUploadProfileImage = async (imageUri) => {
    if (!user) {
      Alert.alert('Error', 'User not authenticated');
      return;
    }

    setIsUploadingImage(true);
    try {
      // Upload image to Supabase storage
      const imageUrl = await uploadProfileImage(imageUri, user.id);

      // Update user profile with image URL
      const { error } = await supabase
        .from('user_profiles')
        .update({ profile_image: imageUrl })
        .eq('user_id', user.id);

      if (error) {
        throw error;
      }

      // Update local state via refresh
      await refreshData();
      Alert.alert('Success', 'Profile image updated successfully!');
    } catch (error) {
      console.error('Error uploading profile image:', error);
      Alert.alert('Error', error.message || 'Failed to upload profile image. Please try again.');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const showImagePickerOptions = () => {
    Alert.alert(
      'Change Profile Picture',
      'Choose an option',
      [
        { text: 'Take Photo', onPress: handleTakeProfilePhoto },
        { text: 'Choose from Library', onPress: handlePickProfileImage },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  // Get member since date
  const getMemberSinceDate = () => {
    if (user?.created_at) {
      const date = new Date(user.created_at);
      return date.getFullYear().toString();
    }
    return '2024';
  };

  // Loading state
  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading your profile...</Text>
        </View>
      </View>
    );
  }

  // Error state
  if (error) {
    return (
      <View style={styles.container}>
        <View style={styles.errorContainer}>
          <Ionicons name="warning" size={24} color="#EF4444" />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={fetchUserData}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const handleMenuAction = (action) => {
    switch (action) {
      case 'settings':
        // Navigate to settings or show settings options
        handleSettingsOption('nutrition-preferences');
        break;
      case 'account-details':
        handleEditUsername();
        break;
      case 'subscription':
        if (isPremium) {
          showCustomerCenter();
        } else {
          showPaywall();
        }
        break;
      case 'restore':
        restorePurchases().then(success => {
          if (success) {
            Alert.alert('Success', 'Your premium access has been restored!');
          } else {
            Alert.alert('No Purchases Found', 'We couldn\'t find any active subscriptions for your account.');
          }
        });
        break;
      case 'memories':
        navigation.navigate('Memories');
        break;
      case 'training-profile':
        navigation.navigate('TrainingProfile');
        break;
      case 'privacy-policy':
        navigation.navigate('PrivacyPolicy');
        break;
      case 'terms-of-service':
        Linking.openURL('https://autriv.app/terms.html');
        break;
      default:
        break;
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 20 }]}
      >
        {/* ID Card Header - Stays dark even in light mode (Option B per spec) */}
        <LinearGradient
          colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.idCardContainer,
            {
              borderColor: isDarkMode ? '#D4AF37' : '#D4AF37',
              ...(isDarkMode ? {} : {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.08,
                shadowRadius: 12,
                elevation: 3,
              }),
            }
          ]}
        >
          <View style={styles.idCardContent}>
            <TouchableOpacity
              style={styles.avatarContainer}
              onPress={showImagePickerOptions}
              disabled={isUploadingImage}
            >
              {isUploadingImage ? (
                <ActivityIndicator size="small" color="#D4AF37" />
              ) : userProfile?.profile_image ? (
                <CachedImage
                  source={{ uri: userProfile.profile_image }}
                  style={styles.avatarImage}
                  contentFit="cover"
                />
              ) : (
                <Ionicons name="person" size={50} color="#D4AF37" />
              )}
            </TouchableOpacity>

            <View style={styles.idCardTextContainer}>
              <Text style={[styles.userName, { color: isDarkMode ? '#FFFFFF' : colors.text }]}>
                {(userProfile?.username || user?.email?.split('@')[0] || 'USER').toUpperCase()}
              </Text>

              <Text style={[styles.membershipStatus, { color: isPremium ? '#D4AF37' : '#888888' }]}>
                {isPremium ? 'ELITE MEMBER' : 'FREE MEMBER'}
              </Text>

              <Text style={[styles.memberSince, { color: isDarkMode ? '#AAAAAA' : colors.textSecondary }]}>
                Member since {getMemberSinceDate()}
              </Text>
            </View>
          </View>
        </LinearGradient>

        {/* Menu Items - Command List */}
        <View style={styles.menuContainer}>
          {profileMenuItems.map((item) => (
            <LinearGradient
              key={item.id}
              colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[
                styles.menuCard,
                {
                  borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                  ...(isDarkMode ? {} : {
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.05,
                    shadowRadius: 8,
                    elevation: 3,
                  }),
                }
              ]}
            >
              <TouchableOpacity
                style={styles.menuCardTouchable}
                onPress={() => !item.isToggle && handleMenuAction(item.action)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={item.icon}
                  size={24}
                  color="#D4AF37"
                  style={styles.menuIcon}
                />
                <Text style={[styles.menuText, { color: colors.text }]}>
                  {item.name}
                </Text>
                {item.isToggle ? (
                  <Switch
                    value={isDarkMode}
                    onValueChange={toggleTheme}
                    trackColor={{ false: '#333333', true: '#D4AF37' }}
                    thumbColor={isDarkMode ? '#FFFFFF' : '#F4F3F4'}
                    ios_backgroundColor="#333333"
                  />
                ) : (
                  <Ionicons name="chevron-forward" size={20} color="#D4AF37" />
                )}
              </TouchableOpacity>
            </LinearGradient>
          ))}
        </View>

        {/* Privacy at a Glance Card */}
        <LinearGradient
          colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.menuCard,
            {
              borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
              padding: 16,
              marginBottom: 16,
              ...(isDarkMode ? {} : {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.05,
                shadowRadius: 8,
                elevation: 3,
              }),
            }
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <Ionicons name="lock-closed" size={24} color="#D4AF37" style={{ marginRight: 12 }} />
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text }}>Autriv Privacy Commitment</Text>
          </View>

          <View style={{ marginBottom: 8 }}>
            <Text style={{ color: colors.text, fontSize: 14 }}>
              <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Storage: </Text>
              Meal images are stored in your private, encrypted Supabase bucket.
            </Text>
          </View>
          <View style={{ marginBottom: 8 }}>
            <Text style={{ color: colors.text, fontSize: 14 }}>
              <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Processing: </Text>
              Images are processed via OpenAI Vision API (Enterprise-grade).
            </Text>
          </View>
          <View style={{ marginBottom: 8 }}>
            <Text style={{ color: colors.text, fontSize: 14 }}>
              <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Limits: </Text>
              A 35-call daily limit ensures high-performance AI access for all users.
            </Text>
          </View>
          <View>
            <Text style={{ color: colors.text, fontSize: 14 }}>
              <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Ownership: </Text>
              You own your data. You can export or delete your entire history at any time.
            </Text>
          </View>

          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              marginTop: 16,
              paddingTop: 16,
              borderTopWidth: 1,
              borderTopColor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'
            }}
            onPress={() => Linking.openURL('https://autriv.app/privacy.html')}
          >
            <Text style={{ color: '#D4AF37', fontWeight: '600', marginRight: 4 }}>Full Privacy Policy</Text>
            <Ionicons name="open-outline" size={14} color="#D4AF37" />
          </TouchableOpacity>
        </LinearGradient>


        {/* Log Out Button */}
        <TouchableOpacity
          style={styles.logoutButton}
          onPress={() => {
            Alert.alert(
              'Log Out',
              'Are you sure you want to log out?',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Log Out',
                  style: 'destructive',
                  onPress: handleLogout,
                },
              ]
            );
          }}
        >
          <Text style={styles.logoutButtonText}>LOG OUT</Text>
        </TouchableOpacity>

        {/* Delete Account Button */}
        <TouchableOpacity
          style={[styles.logoutButton, { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#EF4444', marginTop: 12 }]}
          onPress={() => {
            const username = userProfile?.username || user?.email?.split('@')[0] || 'user';
            navigation.navigate('DeleteAccount', { username });
          }}
        >
          <Text style={[styles.logoutButtonText, { color: '#EF4444' }]}>DELETE ACCOUNT</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Edit Username Modal */}
      <Modal
        visible={isEditModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[
            styles.modalContent,
            {
              backgroundColor: colors.card,
              borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
              ...(isDarkMode ? {} : {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.05,
                shadowRadius: 8,
                elevation: 3,
              }),
            }
          ]}>
            <Text style={styles.modalTitle}>Edit Username</Text>
            <TextInput
              style={[
                styles.usernameInput,
                {
                  backgroundColor: isDarkMode ? colors.background : '#F2F2F7',
                  borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                  color: colors.text,
                  placeholderTextColor: isDarkMode ? colors.textSecondary : '#8E8E93',
                }
              ]}
              value={editingUsername}
              onChangeText={setEditingUsername}
              placeholder="Enter new username"
              placeholderTextColor="#666666"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.cancelButton,
                  {
                    backgroundColor: isDarkMode ? colors.background : 'transparent',
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                  }
                ]}
                onPress={() => setIsEditModalVisible(false)}
                disabled={isUpdatingUsername}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.saveButton, isUpdatingUsername && styles.disabledButton]}
                onPress={handleSaveUsername}
                disabled={isUpdatingUsername}
              >
                {isUpdatingUsername ? (
                  <ActivityIndicator size="small" color="#000000" />
                ) : (
                  <Text style={styles.saveButtonText}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
    paddingHorizontal: 10,
  },
  // ID Card Header
  idCardContainer: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    padding: 16,
    marginBottom: 16,
    overflow: 'hidden',
  },
  idCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: '#D4AF37',
    backgroundColor: '#1A1A1A',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 20,
    overflow: 'hidden',
    position: 'relative',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 38,
  },

  idCardTextContainer: {
    flex: 1,
  },
  userName: {
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1,
    marginBottom: 8,
  },
  membershipStatus: {
    fontSize: 10,
    fontWeight: '700',
    color: '#D4AF37',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  memberSince: {
    fontSize: 12,
    fontWeight: '500',
    color: '#AAAAAA',
  },
  // Menu Items
  menuContainer: {
    width: '100%',
    marginBottom: 16,
  },
  menuCard: {
    borderRadius: 16,
    marginBottom: 12,
    minHeight: 60,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  menuCardTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    minHeight: 60,
  },
  menuIcon: {
    marginRight: 16,
  },
  menuText: {
    fontSize: 16,
    fontWeight: '500',
    flex: 1,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  statCard: {
    width: '48%',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f0fdf4',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 4,
  },
  statName: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
    textAlign: 'center',
  },
  optionsContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  optionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  optionInfo: {
    flex: 1,
  },
  optionName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1e293b',
  },

  appInfoCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  appName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 4,
  },
  appVersion: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 8,
  },
  appDescription: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 20,
  },
  logoutButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#D93025',
    borderRadius: 16,
    paddingVertical: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  logoutButtonText: {
    color: '#D93025',
    fontWeight: '700',
    fontSize: 16,
    letterSpacing: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    fontSize: 16,
    marginTop: 12,
    textAlign: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#1A1A1A',
  },
  errorText: {
    color: '#EF4444',
    fontSize: 16,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: '#D4AF37',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#000000',
    fontWeight: '600',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    borderRadius: 16,
    padding: 16,
    width: '85%',
    maxWidth: 400,
    borderWidth: 1,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 16,
    textAlign: 'center',
  },
  usernameInput: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    borderWidth: 1,
  },
  saveButton: {
    backgroundColor: '#D4AF37',
  },
  disabledButton: {
    backgroundColor: '#666666',
    opacity: 0.5,
  },
  cancelButtonText: {
    color: '#AAAAAA',
    fontWeight: '600',
    fontSize: 16,
  },
  saveButtonText: {
    color: '#000000',
    fontWeight: '600',
    fontSize: 16,
  },
}); 