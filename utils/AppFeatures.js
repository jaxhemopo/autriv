import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import Sound from 'react-native-sound';
import DeviceInfo from 'react-native-device-info';
import { PermissionsAndroid, Platform } from 'react-native';

// Haptic Feedback Options
const hapticOptions = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

// Sound Configuration
Sound.setCategory('Playback');

// Haptic Feedback Functions
export const haptics = {
  // Light haptic feedback
  light: () => {
    ReactNativeHapticFeedback.trigger('impactLight', hapticOptions);
  },
  
  // Medium haptic feedback
  medium: () => {
    ReactNativeHapticFeedback.trigger('impactMedium', hapticOptions);
  },
  
  // Heavy haptic feedback
  heavy: () => {
    ReactNativeHapticFeedback.trigger('impactHeavy', hapticOptions);
  },
  
  // Success haptic feedback
  success: () => {
    ReactNativeHapticFeedback.trigger('notificationSuccess', hapticOptions);
  },
  
  // Warning haptic feedback
  warning: () => {
    ReactNativeHapticFeedback.trigger('notificationWarning', hapticOptions);
  },
  
  // Error haptic feedback
  error: () => {
    ReactNativeHapticFeedback.trigger('notificationError', hapticOptions);
  },
  
  // Selection haptic feedback
  selection: () => {
    ReactNativeHapticFeedback.trigger('selection', hapticOptions);
  },
};

// Sound Effects
export const sounds = {
  // Success sound
  success: new Sound('success.mp3', Sound.MAIN_BUNDLE, (error) => {
    if (error) {
      console.log('Failed to load success sound:', error);
    }
  }),
  
  // Error sound
  error: new Sound('error.mp3', Sound.MAIN_BUNDLE, (error) => {
    if (error) {
      console.log('Failed to load error sound:', error);
    }
  }),
  
  // Click sound
  click: new Sound('click.mp3', Sound.MAIN_BUNDLE, (error) => {
    if (error) {
      console.log('Failed to load click sound:', error);
    }
  }),
  
  // Play sound with error handling
  play: (sound) => {
    if (sound && sound.isLoaded()) {
      sound.play((error) => {
        if (error) {
          console.log('Failed to play sound:', error);
        }
      });
    }
  },
  
  // Stop all sounds
  stopAll: () => {
    Sound.stopAll();
  },
};

// Device Information
export const deviceInfo = {
  // Get device brand
  getBrand: () => DeviceInfo.getBrand(),
  
  // Get device model
  getModel: () => DeviceInfo.getModel(),
  
  // Get system version
  getSystemVersion: () => DeviceInfo.getSystemVersion(),
  
  // Get app version
  getAppVersion: () => DeviceInfo.getVersion(),
  
  // Get build number
  getBuildNumber: () => DeviceInfo.getBuildNumber(),
  
  // Check if device is tablet
  isTablet: () => DeviceInfo.isTablet(),
  
  // Get device ID
  getDeviceId: () => DeviceInfo.getDeviceId(),
  
  // Get unique ID
  getUniqueId: () => DeviceInfo.getUniqueId(),
  
  // Get device name
  getDeviceName: () => DeviceInfo.getDeviceName(),
  
  // Get battery level
  getBatteryLevel: () => DeviceInfo.getBatteryLevel(),
  
  // Check if device is charging
  isCharging: () => DeviceInfo.isPowerConnected(),
  
  // Get total memory
  getTotalMemory: () => DeviceInfo.getTotalMemory(),
  
  // Get used memory
  getUsedMemory: () => DeviceInfo.getUsedMemory(),
  
  // Get free memory
  getFreeMemory: () => DeviceInfo.getFreeMemory(),
  
  // Get carrier
  getCarrier: () => DeviceInfo.getCarrier(),
  
  // Get timezone
  getTimezone: () => DeviceInfo.getTimezone(),
  
  // Get locale
  getLocale: () => DeviceInfo.getLocale(),
  
  // Get country
  getCountry: () => DeviceInfo.getCountry(),
  
  // Get user agent
  getUserAgent: () => DeviceInfo.getUserAgent(),
  
  // Check if device has notch
  hasNotch: () => DeviceInfo.hasNotch(),
  
  // Get device type
  getDeviceType: () => DeviceInfo.getDeviceType(),
};

// Permission Management
export const permissions = {
  // Request camera permission
  requestCamera: async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
          {
            title: 'Camera Permission',
            message: 'Autriv needs access to your camera to analyze food photos.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          }
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.warn(err);
        return false;
      }
    }
    return true; // iOS handles this through app.json
  },
  
  // Request storage permission
  requestStorage: async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
          {
            title: 'Storage Permission',
            message: 'Autriv needs access to your storage to save photos.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          }
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.warn(err);
        return false;
      }
    }
    return true;
  },
  
  // Request location permission
  requestLocation: async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location Permission',
            message: 'Autriv needs access to your location for workout tracking.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          }
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.warn(err);
        return false;
      }
    }
    return true;
  },
  
  // Request activity recognition permission
  requestActivityRecognition: async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION,
          {
            title: 'Activity Recognition Permission',
            message: 'Autriv needs access to activity recognition for fitness tracking.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          }
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.warn(err);
        return false;
      }
    }
    return true;
  },
  
  // Request body sensors permission
  requestBodySensors: async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.BODY_SENSORS,
          {
            title: 'Body Sensors Permission',
            message: 'Autriv needs access to body sensors for health tracking.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          }
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (err) {
        console.warn(err);
        return false;
      }
    }
    return true;
  },
};

// App State Management
export const appState = {
  // Check if app is in foreground
  isActive: true,
  
  // Set app active state
  setActive: (active) => {
    appState.isActive = active;
  },
  
  // Get app active state
  getActive: () => appState.isActive,
};

// Performance Monitoring
export const performance = {
  // Start performance measurement
  start: (name) => {
    if (__DEV__) {
      console.time(name);
    }
  },
  
  // End performance measurement
  end: (name) => {
    if (__DEV__) {
      console.timeEnd(name);
    }
  },
  
  // Measure function execution time
  measure: async (name, fn) => {
    performance.start(name);
    try {
      const result = await fn();
      performance.end(name);
      return result;
    } catch (error) {
      performance.end(name);
      throw error;
    }
  },
};

// Error Handling
export const errorHandler = {
  // Log error with device info
  log: (error, context = '') => {
    console.error(`[${context}] Error:`, error);
    console.error('Device Info:', {
      brand: deviceInfo.getBrand(),
      model: deviceInfo.getModel(),
      systemVersion: deviceInfo.getSystemVersion(),
      appVersion: deviceInfo.getAppVersion(),
    });
  },
  
  // Handle async errors
  handleAsync: (asyncFn) => {
    return async (...args) => {
      try {
        return await asyncFn(...args);
      } catch (error) {
        errorHandler.log(error, asyncFn.name);
        throw error;
      }
    };
  },
};

// Data Validation
export const validation = {
  // Validate email
  email: (email) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  },
  
  // Validate password strength
  password: (password) => {
    return password.length >= 8;
  },
  
  // Validate numeric input
  numeric: (value) => {
    return !isNaN(value) && value !== '';
  },
  
  // Validate required field
  required: (value) => {
    return value !== null && value !== undefined && value !== '';
  },
  
  // Validate weight input
  weight: (weight) => {
    const num = parseFloat(weight);
    return !isNaN(num) && num > 0 && num < 1000;
  },
  
  // Validate calorie input
  calories: (calories) => {
    const num = parseFloat(calories);
    return !isNaN(num) && num >= 0 && num < 10000;
  },
  
  // Validate macro input
  macro: (macro) => {
    const num = parseFloat(macro);
    return !isNaN(num) && num >= 0 && num < 1000;
  },
};

// Date and Time Utilities
export const dateTime = {
  // Format date for display
  formatDate: (date) => {
    return new Date(date).toLocaleDateString();
  },
  
  // Format time for display
  formatTime: (date) => {
    return new Date(date).toLocaleTimeString();
  },
  
  // Get relative time (e.g., "2 hours ago")
  getRelativeTime: (date) => {
    const now = new Date();
    const past = new Date(date);
    const diffInSeconds = Math.floor((now - past) / 1000);
    
    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} minutes ago`;
    if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hours ago`;
    if (diffInSeconds < 2592000) return `${Math.floor(diffInSeconds / 86400)} days ago`;
    return `${Math.floor(diffInSeconds / 2592000)} months ago`;
  },
  
  // Get start of day
  startOfDay: (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  },
  
  // Get end of day
  endOfDay: (date) => {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    return d;
  },
  
  // Check if date is today
  isToday: (date) => {
    const today = new Date();
    const checkDate = new Date(date);
    return today.toDateString() === checkDate.toDateString();
  },
  
  // Check if date is yesterday
  isYesterday: (date) => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const checkDate = new Date(date);
    return yesterday.toDateString() === checkDate.toDateString();
  },
};

export default {
  haptics,
  sounds,
  deviceInfo,
  permissions,
  appState,
  performance,
  errorHandler,
  validation,
  dateTime,
}; 