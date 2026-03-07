// App Configuration - Works for both development and production
// This file should be updated with your actual API keys

export const AppConfig = {
  // Supabase Configuration
  SUPABASE: {
    URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY
  },

  // OpenAI Configuration
  OPENAI: {
    API_KEY: 'your_openai_api_key', // TODO: Add your OpenAI API key
    MODEL: 'gpt-4',
    BASE_URL: 'https://api.openai.com/v1'
  },

  // FatSecret Configuration (optional)
  FATSECRET: {
    CONSUMER_KEY: 'your_fatsecret_consumer_key', // TODO: Add your FatSecret key
    CONSUMER_SECRET: 'your_fatsecret_consumer_secret', // TODO: Add your FatSecret secret
    BASE_URL: 'https://platform.fatsecret.com/rest/server.api'
  },

  // AI Analysis Configuration
  AI_ANALYSIS: {
    WEBHOOK_URL: 'https://hook.eu1.make.com/your-training-analysis-webhook', // TODO: Add your Make.com webhook URL
    TIMEOUT: 30000, // 30 seconds
    MAX_RETRIES: 3,
  },

  // App Settings
  APP: {
    NAME: process.env.EXPO_PUBLIC_APP_NAME || 'Autriv',
    VERSION: '1.0.0',
    BUILD_NUMBER: '1'
  },

  // Feature Flags
  FEATURES: {
    FOOD_DATABASE_ENABLED: true,
    AUTO_POPULATE_DATABASE: true,
    OPENAI_ENABLED: false, // Set to true when you add OpenAI key
    FATSECRET_ENABLED: false // Set to true when you add FatSecret keys
  },

  // API Limits
  LIMITS: {
    FOOD_SEARCH_LIMIT: 10,
    DATABASE_POPULATION_LIMIT: 50,
    OPENAI_DAILY_CALLS: 1000,
    FATSECRET_DAILY_CALLS: 100
  },

  // RevenueCat Configuration
  REVENUECAT: {
    API_KEY: 'appl_CkYopTbFWNCyypBbSDTnNwgRbLy',
    ENTITLEMENT_ID: 'Autriv Premium'
  }
};

// Development vs Production Configuration
export const getConfig = () => {
  // You can add environment-specific logic here
  // For now, we'll use the same config for all environments

  if (__DEV__) {
    console.log('Running in development mode');
    return {
      ...AppConfig,
      DEBUG: true
    };
  } else {
    console.log('Running in production mode');
    return {
      ...AppConfig,
      DEBUG: false
    };
  }
};

// Export individual configs for easy access
export const { SUPABASE, APP, FEATURES, LIMITS, AI_ANALYSIS } = AppConfig; 