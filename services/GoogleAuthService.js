import { supabase } from '../supabaseClient';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';

export const GoogleAuthService = {
  // Extract tokens from URL fragment (after #)
  extractTokensFromUrl(url) {
    const [, fragment] = url.split('#');
    if (!fragment) return null;

    const params = new URLSearchParams(fragment);
    return {
      accessToken: params.get('access_token'),
      refreshToken: params.get('refresh_token'),
      tokenType: params.get('token_type'),
    };
  },

  // Sign in with Google using Supabase OAuth
  async signInWithGoogle() {
    try {
      console.log('Starting Supabase OAuth flow...');

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: 'autriv://auth/callback',
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      });

      if (error) {
        console.error('Supabase OAuth error:', error);
        throw error;
      }

      console.log('OAuth URL generated:', data.url);

      // Setup Linking listener to capture the URL if WebBrowser fails to return it
      let authUrl = null;
      const handleUrl = (event) => {
        if (event.url && event.url.startsWith('autriv://')) {
          console.log('Linking caught URL:', event.url);
          authUrl = event.url;
        }
      };

      const subscription = Linking.addEventListener('url', handleUrl);

      // Use WebBrowser to open the OAuth URL
      const result = await WebBrowser.openAuthSessionAsync(
        data.url,
        'autriv://auth/callback'
      );

      // Cleanup listener
      subscription.remove();

      // Check if we caught the URL via Linking if WebBrowser returned cancel/dismiss but we got a URL
      if ((result.type === 'cancel' || result.type === 'dismiss') && authUrl) {
        console.log('WebBrowser cancelled but Linking caught the URL. Proceeding...');
        // Construct a success result manually
        const combinedResult = { type: 'success', url: authUrl };
        return this.handleAuthResult(combinedResult);
      } else if (result.type === 'success') {
        return this.handleAuthResult(result);
      } else {
        // If we have an authUrl, use it regardless of result type
        if (authUrl) {
          return this.handleAuthResult({ type: 'success', url: authUrl });
        }
      }

      if (result.type === 'cancel') {
        throw new Error('Authentication was cancelled by user');
      } else {
        throw new Error('Authentication failed');
      }
    } catch (error) {
      console.error('Google Sign-In Error:', error);
      throw error;
    }
  },

  async handleAuthResult(result) {
    console.log('WebBrowser result:', result);

    if (result.type === 'success' && result.url) {
      console.log('OAuth flow completed successfully');
      console.log('Result URL:', result.url);

      // Extract tokens from the URL fragment
      const tokens = this.extractTokensFromUrl(result.url);
      console.log('Extracted tokens:', {
        accessToken: !!tokens?.accessToken,
        refreshToken: !!tokens?.refreshToken,
        tokenType: tokens?.tokenType
      });

      if (tokens?.accessToken && tokens?.refreshToken) {
        // Manually set the session with the extracted tokens
        const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
        });

        console.log('Manual session set result:', sessionData);
        console.log('Manual session error:', sessionError);

        if (sessionError) {
          throw sessionError;
        }

        if (sessionData.session) {
          console.log('Session established successfully');
          return { success: true, session: sessionData.session };
        }
      }

      // Fallback: wait and check for session
      await new Promise(resolve => setTimeout(resolve, 2000));

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

      console.log('Fallback session data:', sessionData);
      console.log('Fallback session error:', sessionError);

      if (sessionData.session) {
        console.log('Session found via fallback');
        return { success: true, session: sessionData.session };
      } else {
        throw new Error('No session established after OAuth flow');
      }
    } else if (result.type === 'cancel') {
      throw new Error('Authentication was cancelled by user');
    } else {
      throw new Error('Authentication failed');
    }
  },

  // Check if Google Sign-In is available
  isGoogleSignInAvailable() {
    // Since we're using Supabase OAuth, we don't need a client ID in the app
    // The configuration is handled in Supabase dashboard
    return true;
  },
};