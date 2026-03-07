import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * A secure storage adapter for Supabase that uses Expo SecureStore.
 * SecureStore encrypts data on the device (Keychain on iOS, Keystore on Android).
 * 
 * Note: Android has a historical logical limit of 2048 bytes for keys/values in earlier versions,
 * but modern implementations largely support standard token sizes. 
 * If you encounter size limit errors with very large session objects, 
 * a hybrid approach (Key in SecureStore + Encrypted Data in AsyncStorage) may be needed.
 * For most authentications, this direct adapter is sufficient and most secure.
 */
const SecureStoreAdapter = {
    getItem: (key) => {
        return SecureStore.getItemAsync(key);
    },
    setItem: (key, value) => {
        return SecureStore.setItemAsync(key, value);
    },
    removeItem: (key) => {
        return SecureStore.deleteItemAsync(key);
    },
};

export default SecureStoreAdapter;
