import { createClient } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';
import { SUPABASE } from './config/AppConfig';
import LargeSecureStore from './utils/LargeSecureStore';

console.log('Supabase Configuration:', {
  url: SUPABASE.URL,
  key: SUPABASE.PUBLISHABLE_KEY ? 'Key loaded' : 'No key found'
});

export const supabase = createClient(
  SUPABASE.URL,
  SUPABASE.PUBLISHABLE_KEY,
  {
    auth: {
      // Use SecureStore adapter for robust handling of tokens
      storage: LargeSecureStore,
      // Enable persistent sessions
      persistSession: true,
      // Auto-refresh tokens
      autoRefreshToken: true,
      // Detect session in URL should be FALSE for React Native apps
      detectSessionInUrl: false,
    }
  }
); 