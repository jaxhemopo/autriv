import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import aesjs from 'aes-js';
import * as Crypto from 'expo-crypto';

const ENCRYPTION_KEY_NAME = 'supabase-encryption-key';
// Records written by the current scheme are prefixed so legacy AES-CTR records
// (which reused a fixed counter of 1) can be detected and re-encrypted on read.
const V2_PREFIX = 'v2:';
const IV_BYTE_LENGTH = 16;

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
            const stored = await AsyncStorage.getItem(key);
            if (!stored) return null;

            // Current format: "v2:" + hex(iv || ciphertext) with a random per-write IV.
            if (stored.startsWith(V2_PREFIX)) {
                const combined = aesjs.utils.hex.toBytes(stored.slice(V2_PREFIX.length));
                const iv = combined.slice(0, IV_BYTE_LENGTH);
                const ciphertext = combined.slice(IV_BYTE_LENGTH);
                const aesCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(iv));
                return aesjs.utils.utf8.fromBytes(aesCtr.decrypt(ciphertext));
            }

            // Legacy format: hex(ciphertext) encrypted with a fixed counter of 1.
            // Decrypt it, then re-encrypt with a random IV so the record upgrades
            // in place — existing sessions survive the migration without re-login.
            const legacyBytes = aesjs.utils.hex.toBytes(stored);
            const legacyCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
            const plaintext = aesjs.utils.utf8.fromBytes(legacyCtr.decrypt(legacyBytes));
            await this.setItem(key, plaintext);
            return plaintext;
        } catch (error) {
            console.error('🔒 [LargeSecureStore] Error reading from storage:', error);
            return null;
        }
    }

    async setItem(key, value) {
        try {
            const encryptionKey = await this._getEncryptionKey();
            const valueBytes = aesjs.utils.utf8.toBytes(value);

            // Random 16-byte IV per write so identical plaintexts never produce
            // identical ciphertexts (the previous fixed counter broke this).
            const iv = await Crypto.getRandomBytesAsync(IV_BYTE_LENGTH);
            const aesCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(iv));
            const ciphertext = aesCtr.encrypt(valueBytes);

            // Persist the IV alongside the ciphertext: "v2:" + hex(iv || ciphertext).
            const combined = new Uint8Array(iv.length + ciphertext.length);
            combined.set(iv, 0);
            combined.set(ciphertext, iv.length);
            const encryptedHex = aesjs.utils.hex.fromBytes(combined);

            await AsyncStorage.setItem(key, V2_PREFIX + encryptedHex);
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
