import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  Alert,
  Modal,
  StatusBar,
  SafeAreaView,
  ScrollView
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UsageService } from '../services/UsageService';
import { supabase } from '../supabaseClient';
import { useUser } from '../context/UserContext';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export default function UnifiedMealLogScreen({ navigation }) {
  const { isDarkMode, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { stats, refreshUsage, isPremium, showPaywall } = useUser();
  const usageLimits = stats.usageLimits;

  useFocusEffect(
    React.useCallback(() => {
      refreshUsage();
    }, [refreshUsage])
  );

  const [showInfoModal, setShowInfoModal] = useState(false);

  const handleDescribeWithAI = () => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    navigation.navigate('DescribeWithAI');
  };

  const handleAnalyzePhoto = async () => {
    if (!isPremium) {
      showPaywall();
      return;
    }
    try {
      const hasSeen = await AsyncStorage.getItem('hasSeenPrivacyPopup');
      if (!hasSeen) {
        Alert.alert(
          "Your Privacy Choice",
          "Images are stored in your private vault and analyzed via secure AI. We never see your photos, and we never sell your data.",
          [
            {
              text: "Got it",
              onPress: async () => {
                await AsyncStorage.setItem('hasSeenPrivacyPopup', 'true');
                navigation.navigate('AnalyzePhoto');
              }
            }
          ]
        );
      } else {
        navigation.navigate('AnalyzePhoto');
      }
    } catch (e) {
      // Fallback
      navigation.navigate('AnalyzePhoto');
    }
  };

  const handleScanBarcode = () => {
    navigation.navigate('UnifiedBarcodeScanner');
  };

  const handleSearchManually = () => {
    navigation.navigate('FoodSearch');
  };

  const handleFavoritesAndRecent = () => {
    navigation.navigate('FavoritesAndRecent');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar
        translucent={true}
        backgroundColor="transparent"
        barStyle="light-content"
      />

      {/* Modal Card */}
      <LinearGradient
        colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.modalCard}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backButton}
          >
            <Ionicons name="chevron-back" size={24} color="#D4AF37" />
          </TouchableOpacity>

          <Text style={styles.title}>Log Fuel</Text>

          <TouchableOpacity
            onPress={() => setShowInfoModal(true)}
            style={styles.infoButton}
          >
            <Ionicons name="information-circle-outline" size={24} color="#D4AF37" />
          </TouchableOpacity>
        </View>

        {/* AI Counter */}
        {usageLimits && (
          <View style={styles.aiCounter}>
            <Ionicons name="sparkles" size={14} color="#D4AF37" />
            <Text style={styles.aiCounterText}>
              Daily AI: {UsageService.AI_LIMIT - usageLimits.ai_calls_today}/{UsageService.AI_LIMIT} Remaining
            </Text>
          </View>
        )}

        {/* Option Buttons */}
        <View style={styles.optionsContainer}>
          {/* Describe with AI */}
          <TouchableOpacity
            style={[styles.optionButton, !isPremium && styles.premiumOptionGlow]}
            onPress={handleDescribeWithAI}
            activeOpacity={0.8}
          >
            <Ionicons name="bulb" size={24} color="#1A1A1A" style={styles.optionIcon} />
            <Text style={styles.optionText}>Describe with AI</Text>
            {!isPremium && <Ionicons name="lock-closed" size={16} color="#1A1A1A" style={styles.lockIcon} />}
          </TouchableOpacity>

          {/* Analyze Photo */}
          <TouchableOpacity
            style={[styles.optionButton, !isPremium && styles.premiumOptionGlow]}
            onPress={handleAnalyzePhoto}
            activeOpacity={0.8}
          >
            <Ionicons name="camera" size={24} color="#1A1A1A" style={styles.optionIcon} />
            <Text style={styles.optionText}>Analyze Photo with AI</Text>
            {!isPremium && <Ionicons name="lock-closed" size={16} color="#1A1A1A" style={styles.lockIcon} />}
          </TouchableOpacity>

          {/* Scan Barcode */}
          <TouchableOpacity
            style={styles.optionButton}
            onPress={handleScanBarcode}
            activeOpacity={0.8}
          >
            <Ionicons name="barcode" size={24} color="#1A1A1A" style={styles.optionIcon} />
            <Text style={styles.optionText}>Scan Barcode</Text>
          </TouchableOpacity>

          {/* Search Manually */}
          <TouchableOpacity
            style={styles.optionButton}
            onPress={handleSearchManually}
            activeOpacity={0.8}
          >
            <Ionicons name="search" size={24} color="#1A1A1A" style={styles.optionIcon} />
            <Text style={styles.optionText}>Search Manually</Text>
          </TouchableOpacity>

          {/* Favorites & Recent */}
          <TouchableOpacity
            style={styles.optionButton}
            onPress={handleFavoritesAndRecent}
            activeOpacity={0.8}
          >
            <Ionicons name="heart" size={24} color="#1A1A1A" style={styles.optionIcon} />
            <Text style={styles.optionText}>Favorites & Recent</Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {/* Cancel Button */}
      <TouchableOpacity
        style={styles.cancelButton}
        onPress={() => navigation.goBack()}
        activeOpacity={0.7}
      >
        <Text style={styles.cancelText}>Cancel</Text>
      </TouchableOpacity>

      {/* Info Modal */}
      <Modal
        visible={showInfoModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowInfoModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.infoModalContent, { backgroundColor: isDarkMode ? '#1e1e1e' : '#ffffff' }]}>
            <View style={styles.infoModalHeader}>
              <Text style={[styles.infoModalTitle, { color: colors.text }]}>How to Log Your Fuel 🍱</Text>
              <TouchableOpacity onPress={() => setShowInfoModal(false)} style={styles.closeInfoButton}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.infoScrollView} showsVerticalScrollIndicator={true}>
              <Text style={[styles.infoSectionTitle, { color: colors.primary }]}>Describe with AI (Estimated Accuracy: 80-85%):</Text>
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>Use descriptive language (e.g., "3 large eggs and a sourdough slice") to help the AI identify specific ingredients.</Text>

              <Text style={[styles.infoSectionTitle, { color: colors.primary, marginTop: 12 }]}>Analyze Photo with AI (Estimated Accuracy: 75-80%):</Text>
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>Send a photo of your meal. Pro Tip: Add optional text to help identify hidden items (like oils or dressings).</Text>

              <View style={[styles.noteBox, { backgroundColor: isDarkMode ? '#332b00' : '#fff5cc' }]}>
                <Text style={[styles.noteText, { color: isDarkMode ? '#ffeb80' : '#b38600' }]}>
                  <Text style={{ fontWeight: 'bold' }}>Note on AI Hallucinations:</Text> AI cannot determine exact sizes or specific types (e.g., distinguishing low-fat vs. full-fat yogurt) from a photo alone. For maximum precision with these items, use the options below.
                </Text>
              </View>

              <Text style={[styles.infoSectionTitle, { color: colors.primary, marginTop: 12 }]}>Scan Barcode:</Text>
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>Scan a product's barcode for instant logging. If the item isn't found, you’ll be prompted to add it using the nutritional data on the packaging.</Text>

              <Text style={[styles.infoSectionTitle, { color: colors.primary, marginTop: 12 }]}>Search Manually:</Text>
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>Manually search our extensive database or add a missing item yourself.</Text>

              <Text style={[styles.infoSectionTitle, { color: colors.primary, marginTop: 12 }]}>Favorites & Recents:</Text>
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>Quickly re-select items from your recent logs or meals you’ve saved as favorites.</Text>

              <Text style={[styles.infoSectionTitle, { color: colors.primary, marginTop: 12 }]}>Help us improve:</Text>
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>If you find a food item in our database that is corrupted or inaccurate, please tap the Red Flag (🚩) icon in the review screen.</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 10,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backButton: {
    padding: 4,
  },
  infoButton: {
    padding: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    color: '#FFFFFF',
  },
  dotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 16,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#AAAAAA',
    opacity: 0.5,
  },
  optionsContainer: {
    gap: 12,
  },
  optionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: '#D4AF37',
  },
  optionIcon: {
    marginRight: 12,
  },
  optionText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: '#1A1A1A',
  },
  lockIcon: {
    marginLeft: 8,
  },
  premiumOptionGlow: {
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 5,
  },
  barcodeIcon: {
    marginLeft: 8,
  },
  cancelButton: {
    marginTop: 16,
    paddingVertical: 12,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '500',
    textAlign: 'center',
    color: '#AAAAAA',
  },
  aiCounter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(212, 175, 55, 0.1)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 16,
    alignSelf: 'center',
    gap: 6,
  },
  aiCounterText: {
    color: '#D4AF37',
    fontSize: 12,
    fontWeight: '600',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  infoModalContent: {
    width: '100%',
    maxWidth: 500,
    borderRadius: 20,
    padding: 20,
    maxHeight: '80%',
  },
  infoModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
    paddingBottom: 12,
  },
  infoModalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  closeInfoButton: {
    padding: 4,
  },
  infoScrollView: {
    paddingRight: 4,
  },
  infoSectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  infoText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  noteBox: {
    padding: 12,
    borderRadius: 8,
    marginVertical: 12,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 18,
  }
});
