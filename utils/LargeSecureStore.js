import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import aesjs from 'aes-js';
import * as Crypto from 'expo-crypto';

const ENCRYPTION_KEY_NAME = 'supabase-encryption-key';

class LargeSecureStore {
    constructor() {
        this.cacheKey = null;
        this.initPromise = null;
    }

    async _getEncryptionKey() {
        // Return cached key if available
        if (this.cacheKey) return this.cacheKey;

        // Prevent multiple simultaneous initialization calls
        if (this.initPromise) return this.initPromise;

        this.initPromise = (async () => {
            try {
                let key = await SecureStore.getItemAsync(ENCRYPTION_KEY_NAME);
                if (!key) {
                    console.log('🔒 [LargeSecureStore] Generating new encryption key...');
                    const randomBytes = await Crypto.getRandomBytesAsync(32);
                    key = aesjs.utils.hex.fromBytes(randomBytes);
                    await SecureStore.setItemAsync(ENCRYPTION_KEY_NAME, key);
                }
                this.cacheKey = aesjs.utils.hex.toBytes(key);
                return this.cacheKey;
            } catch (error) {
                console.error('🔒 [LargeSecureStore] Key initialization failed:', error);
                throw error;
            } finally {
                this.initPromise = null;
            }
        })();

        return this.initPromise;
    }

    async getItem(key) {
        try {
            const encryptionKey = await this._getEncryptionKey();
            const encryptedHex = await AsyncStorage.getItem(key);
            if (!encryptedHex) return null;

            const encryptedBytes = aesjs.utils.hex.toBytes(encryptedHex);
            // Use an explicit counter for determinism in each operation
            const aesCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
            const decryptedBytes = aesCtr.decrypt(encryptedBytes);

            return aesjs.utils.utf8.fromBytes(decryptedBytes);
        } catch (error) {
            console.error('🔒 [LargeSecureStore] Error reading from storage:', error);
            return null;
        }
    }

    async setItem(key, value) {
        try {
            const encryptionKey = await this._getEncryptionKey();
            const valueBytes = aesjs.utils.utf8.toBytes(value);
            // Use an explicit counter for determinism in each operation
            const aesCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
            const encryptedBytes = aesCtr.encrypt(valueBytes);
            const encryptedHex = aesjs.utils.hex.fromBytes(encryptedBytes);

            await AsyncStorage.setItem(key, encryptedHex);
        } catch (error) {
            console.error('🔒 [LargeSecureStore] Error writing to storage:', error);
        }
    }

    async removeItem(key) {
        try {
            await AsyncStorage.removeItem(key);
        } catch (error) {
            console.error('🔒 [LargeSecureStore] Error removing from storage:', error);
        }
    }
}

export default new LargeSecureStore();
