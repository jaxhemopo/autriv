import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
  TouchableOpacity,
  Platform,
  Modal
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');

export default function AIProcessingOverlay({ isVisible, onCancel }) {
  const { isDarkMode, colors } = useTheme();
  const insets = useSafeAreaInsets();
  
  // Animations
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  
  // Dynamic Text State
  const [statusText, setStatusText] = useState("INITIALIZING...");
  
  // Processing Steps Cycle
  const steps = [
    "SCANNING INPUT...",
    "IDENTIFYING PATTERNS...",
    "ANALYZING NUTRITIONAL MATRIX...",
    "CALCULATING MACROS...",
    "VERIFYING DATABASE...",
    "FINALIZING..."
  ];

  useEffect(() => {
    if (isVisible) {
      // 1. Fade In
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }).start();

      // 2. Start Pulsing Logo (Breathing Effect)
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.2,
            duration: 1000,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1000,
            useNativeDriver: true,
          }),
        ])
      ).start();

      // 3. Fake Progress Bar (Indeterminate loading)
      Animated.loop(
        Animated.sequence([
            Animated.timing(progressAnim, {
                toValue: 1,
                duration: 2000,
                useNativeDriver: false, // Width doesn't support native driver
            }),
            Animated.timing(progressAnim, {
                toValue: 0,
                duration: 0,
                useNativeDriver: false,
            })
        ])
      ).start();

      // 4. Cycle Text
      let stepIndex = 0;
      const textInterval = setInterval(() => {
        stepIndex = (stepIndex + 1) % steps.length;
        setStatusText(steps[stepIndex]);
      }, 800);

      return () => {
        clearInterval(textInterval);
        // Reset animations
        pulseAnim.setValue(1);
        progressAnim.setValue(0);
      };
    } else {
      // Fade Out when hidden
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }).start();
    }
  }, [isVisible]);

  if (!isVisible) return null;

  // Interpolate width for progress bar
  const progressWidth = progressAnim.interpolate({
      inputRange: [0, 1],
      outputRange: ['0%', '100%']
  });

  // Theme-aware colors
  const goldColor = '#D4AF37';
  const backgroundColor = isDarkMode 
    ? 'rgba(13, 13, 13, 0.95)' // Deep Black
    : 'rgba(245, 247, 250, 0.95)'; // Light mode: Platinum
  const progressTrackColor = isDarkMode ? '#333333' : '#E5E5EA';
  const cancelTextColor = isDarkMode ? '#666666' : '#8E8E93';

  return (
    <Modal transparent visible={isVisible} animationType="none">
        <Animated.View style={[styles.container, { opacity: fadeAnim }]}>
        
        {/* Dark Overlay */}
        <View style={[styles.backdrop, { backgroundColor }]} />

        <View style={styles.content}>
            {/* 1. Pulsing Logo */}
            <Animated.View 
                style={[
                    styles.logoContainer, 
                    { 
                      transform: [{ scale: pulseAnim }],
                      borderColor: goldColor,
                      shadowColor: goldColor,
                    }
                ]}
            >
                <Ionicons name="sparkles" size={48} color={goldColor} />
            </Animated.View>

            {/* 2. Dynamic Terminal Text */}
            <Text style={[styles.statusText, { color: goldColor }]}>{statusText}</Text>

            {/* 3. Progress Line */}
            <View style={[styles.progressTrack, { backgroundColor: progressTrackColor }]}>
                <Animated.View 
                    style={[
                        styles.progressBar, 
                        { 
                          width: progressWidth,
                          backgroundColor: goldColor,
                          shadowColor: goldColor,
                        }
                    ]} 
                />
            </View>
        </View>

        {/* 4. Cancel Button */}
        <TouchableOpacity 
          onPress={onCancel} 
          style={[styles.cancelButton, { bottom: insets.bottom + 60 }]}
        >
            <Text style={[styles.cancelText, { color: cancelTextColor }]}>CANCEL REQUEST</Text>
        </TouchableOpacity>

        </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.95, // High opacity to hide the screen behind it
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  logoContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 40,
    backgroundColor: 'rgba(212, 175, 55, 0.1)', // Subtle gold tint inside
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 10,
  },
  statusText: {
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', // The "Terminal" font
    fontWeight: 'bold',
    letterSpacing: 2,
    marginBottom: 20,
    textAlign: 'center',
  },
  progressTrack: {
    width: width * 0.6, // 60% of screen width
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 4,
  },
  cancelButton: {
    position: 'absolute',
    padding: 16,
  },
  cancelText: {
    fontSize: 12,
    fontWeight: 'bold',
    letterSpacing: 1,
    textDecorationLine: 'underline',
  },
});
