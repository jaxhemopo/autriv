import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export class NotificationService {
  static NOTIFICATION_KEYS = {
    LUNCH_REMINDER: 'lunch_reminder',
    DINNER_REMINDER: 'dinner_reminder',
    NOTIFICATIONS_ENABLED: 'notifications_enabled',
  };

  // Request notification permissions
  static async requestPermissions() {
    try {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        console.log('Notification permissions not granted');
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error requesting notification permissions:', error);
      return false;
    }
  }

  // Schedule meal logging reminders
  static async scheduleMealReminders() {
    try {
      // Check if notifications are enabled
      const notificationsEnabled = await this.getNotificationsEnabled();
      if (!notificationsEnabled) {
        console.log('Notifications disabled by user');
        return;
      }

      // Request permissions first
      const hasPermission = await this.requestPermissions();
      if (!hasPermission) {
        console.log('No notification permissions');
        return;
      }

      // Cancel existing meal reminders
      await this.cancelMealReminders();

      // Schedule lunch reminder (12:00 PM)
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "🍽️ Time for Lunch!",
          body: "Don't forget to log your lunch in Autriv",
          data: { type: 'meal_reminder', meal: 'lunch' },
        },
        trigger: {
          hour: 12,
          minute: 0,
          repeats: true,
        },
        identifier: this.NOTIFICATION_KEYS.LUNCH_REMINDER,
      });

      // Schedule dinner reminder (6:00 PM)
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "🍽️ Time for Dinner!",
          body: "Don't forget to log your dinner in Autriv",
          data: { type: 'meal_reminder', meal: 'dinner' },
        },
        trigger: {
          hour: 18,
          minute: 0,
          repeats: true,
        },
        identifier: this.NOTIFICATION_KEYS.DINNER_REMINDER,
      });

      console.log('Meal reminders scheduled successfully');
    } catch (error) {
      console.error('Error scheduling meal reminders:', error);
    }
  }

  // Cancel meal logging reminders
  static async cancelMealReminders() {
    try {
      await Notifications.cancelScheduledNotificationAsync(this.NOTIFICATION_KEYS.LUNCH_REMINDER);
      await Notifications.cancelScheduledNotificationAsync(this.NOTIFICATION_KEYS.DINNER_REMINDER);
      console.log('Meal reminders cancelled');
    } catch (error) {
      console.error('Error cancelling meal reminders:', error);
    }
  }

  // Enable notifications
  static async enableNotifications() {
    try {
      await AsyncStorage.setItem(this.NOTIFICATION_KEYS.NOTIFICATIONS_ENABLED, 'true');
      await this.scheduleMealReminders();
    } catch (error) {
      console.error('Error enabling notifications:', error);
    }
  }

  // Disable notifications
  static async disableNotifications() {
    try {
      await AsyncStorage.setItem(this.NOTIFICATION_KEYS.NOTIFICATIONS_ENABLED, 'false');
      await this.cancelMealReminders();
    } catch (error) {
      console.error('Error disabling notifications:', error);
    }
  }

  // Get notification status
  static async getNotificationsEnabled() {
    try {
      const enabled = await AsyncStorage.getItem(this.NOTIFICATION_KEYS.NOTIFICATIONS_ENABLED);
      return enabled === 'true';
    } catch (error) {
      console.error('Error getting notification status:', error);
      return false;
    }
  }

  // Check if meal reminders are scheduled
  static async areMealRemindersScheduled() {
    try {
      const scheduledNotifications = await Notifications.getAllScheduledNotificationsAsync();
      const lunchScheduled = scheduledNotifications.some(
        notification => notification.identifier === this.NOTIFICATION_KEYS.LUNCH_REMINDER
      );
      const dinnerScheduled = scheduledNotifications.some(
        notification => notification.identifier === this.NOTIFICATION_KEYS.DINNER_REMINDER
      );
      return lunchScheduled && dinnerScheduled;
    } catch (error) {
      console.error('Error checking scheduled notifications:', error);
      return false;
    }
  }

  // Initialize notifications (call this when app starts)
  static async initialize() {
    try {
      const notificationsEnabled = await this.getNotificationsEnabled();
      if (notificationsEnabled) {
        await this.scheduleMealReminders();
      }
    } catch (error) {
      console.error('Error initializing notifications:', error);
    }
  }
}
