import { AppConfig } from '../config/AppConfig';
import { Platform } from 'react-native';
import { supabase } from '../supabaseClient';

class SubscriptionService {
    static isInitialized = false;
    static Purchases = null;

    /**
     * Safely gets the Purchases native module
     */
    static async getPurchases() {
        if (this.Purchases) return this.Purchases;
        try {
            // Lazy load the native module to prevent crashes on import if not available (Expo Go)
            const Purchases = require('react-native-purchases').default;
            this.Purchases = Purchases;
            return Purchases;
        } catch (error) {
            console.warn('💎 [SubscriptionService] Purchases native module not found. Are you in Expo Go?');
            return null;
        }
    }

    /**
     * Initializes the RevenueCat SDK and identifies the user
     * @param {string} userId - The unique user ID (e.g., Supabase user ID)
     */
    static async initialize(userId) {
        if (this.isInitialized) return;

        const Purchases = await this.getPurchases();
        if (!Purchases) {
            console.error('💎 [SubscriptionService] Initialization failed: RevenueCat native module is not available.');
            return;
        }

        try {
            // Configuration for RevenueCat
            Purchases.configure({
                apiKey: AppConfig.REVENUECAT.API_KEY,
                appUserID: userId
            });

            this.isInitialized = true;
            console.log('💎 [SubscriptionService] RevenueCat initialized for user:', userId);
        } catch (error) {
            console.error('💎 [SubscriptionService] Initialization failed:', error);
        }
    }

    /**
     * Syncs is_premium status to Supabase user_profiles table.
     * This ensures our internal DB reflects RC state.
     */
    static async syncPremiumToSupabase(isPremium) {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (user) {
                const { error } = await supabase
                    .from('user_profiles')
                    .update({ is_premium: isPremium })
                    .eq('user_id', user.id);

                if (error) throw error;
                console.log('💎 [SubscriptionService] Supabase is_premium synced:', isPremium);
            }
        } catch (error) {
            console.error('💎 [SubscriptionService] Sync to Supabase failed:', error);
        }
    }

    /**
     * Checks if the user has the 'Autriv Premium' entitlement
     * @returns {Promise<boolean>}
     */
    static async checkEntitlements() {
        const Purchases = await this.getPurchases();
        if (!Purchases) return false;
        try {
            const customerInfo = await Purchases.getCustomerInfo();
            const isPremium = typeof customerInfo.entitlements.active[AppConfig.REVENUECAT.ENTITLEMENT_ID] !== "undefined";

            // Sync status to Supabase
            await this.syncPremiumToSupabase(isPremium);

            return isPremium;
        } catch (error) {
            console.error('💎 [SubscriptionService] Entitlement check failed:', error);
            return false;
        }
    }

    /**
     * Retrieves current offerings configured in RevenueCat
     * @returns {Promise<Object|null>}
     */
    static async getOfferings() {
        const Purchases = await this.getPurchases();
        if (!Purchases) return null;
        try {
            const offerings = await Purchases.getOfferings();
            if (offerings.current !== null) {
                return offerings.current;
            }
            return null;
        } catch (error) {
            console.error('💎 [SubscriptionService] Failed to fetch offerings:', error);
            return null;
        }
    }

    /**
     * Initiates a purchase for a specific package
     * @param {Object} packageToPurchase - The RC package object
     * @returns {Promise<{success: boolean, customerInfo: Object|null, error: any}>}
     */
    static async purchasePackage(packageToPurchase) {
        const Purchases = await this.getPurchases();
        if (!Purchases) return { success: false, customerInfo: null, error: 'Module not available' };
        try {
            const { customerInfo } = await Purchases.purchasePackage(packageToPurchase);
            const isPremium = typeof customerInfo.entitlements.active[AppConfig.REVENUECAT.ENTITLEMENT_ID] !== "undefined";

            // Immediate sync on success
            if (isPremium) {
                await this.syncPremiumToSupabase(true);
            }

            return { success: isPremium, customerInfo, error: null };
        } catch (error) {
            if (!error.userCancelled) {
                console.error('💎 [SubscriptionService] Purchase failed:', error);
            }
            return { success: false, customerInfo: null, error };
        }
    }

    /**
     * Restores previous purchases
     * @returns {Promise<boolean>}
     */
    static async restorePurchases() {
        const Purchases = await this.getPurchases();
        if (!Purchases) return false;
        try {
            console.log('💎 [SubscriptionService] Restoring purchases...');
            const customerInfo = await Purchases.restorePurchases();
            const isPremium = typeof customerInfo.entitlements.active[AppConfig.REVENUECAT.ENTITLEMENT_ID] !== "undefined";

            // Sync status to Supabase
            await this.syncPremiumToSupabase(isPremium);

            return isPremium;
        } catch (error) {
            console.error('💎 [SubscriptionService] Restore failed:', error);
            return false;
        }
    }

    /**
     * Present the RevenueCat Paywall (remotely configured)
     * Note: This requires react-native-purchases-ui
     */
    static async presentPaywall(closable = true) {
        try {
            // Pre-fetch offerings to ensure paywall is ready
            await this.getOfferings();

            const RevenueCatUI = require('react-native-purchases-ui').default;
            const result = await RevenueCatUI.presentPaywall({
                displayCloseButton: closable,
            });

            console.log('💎 [SubscriptionService] Paywall dismissed. Checking entitlements...');
            return await this.checkEntitlements();
        } catch (error) {
            console.error('💎 [SubscriptionService] Failed to present paywall:', error);
            return false;
        }
    }

    /**
     * Present paywall only if user is NOT premium
     */
    static async presentPaywallIfNeeded(closable = true) {
        try {
            const RevenueCatUI = require('react-native-purchases-ui').default;

            // This is the optimized RC UI call
            const result = await RevenueCatUI.presentPaywallIfNeeded({
                requiredEntitlementIdentifier: AppConfig.REVENUECAT.ENTITLEMENT_ID,
                displayCloseButton: closable,
            });

            console.log('💎 [SubscriptionService] Paywall if needed result:', result);
            return await this.checkEntitlements();
        } catch (error) {
            console.error('💎 [SubscriptionService] Failed to present paywall if needed:', error);
            return await this.checkEntitlements();
        }
    }

    /**
     * Present the RevenueCat Customer Center
     */
    static async presentCustomerCenter() {
        try {
            const RevenueCatUI = require('react-native-purchases-ui').default;
            await RevenueCatUI.presentCustomerCenter();
        } catch (error) {
            console.error('💎 [SubscriptionService] Failed to present customer center:', error);
        }
    }

    /**
     * Gets current customer info
     */
    static async getCustomerInfo() {
        const Purchases = await this.getPurchases();
        if (!Purchases) return null;
        try {
            return await Purchases.getCustomerInfo();
        } catch (error) {
            console.error('💎 [SubscriptionService] Failed to get customer info:', error);
            return null;
        }
    }
}

export default SubscriptionService;
