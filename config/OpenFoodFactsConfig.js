// Open Food Facts API Configuration
export const OPENFOODFACTS_CONFIG = {
  // API Endpoints
  PRODUCTION_URL: 'https://world.openfoodfacts.org',
  STAGING_URL: 'https://world.openfoodfacts.net',
  
  // API Version
  API_VERSION: 'v2',
  
  // App Identification
  APP_NAME: 'Autriv',
  APP_VERSION: '1.0',
  CONTACT_EMAIL: 'nutrition@autriv.app',
  
  // Rate Limiting
  RATE_LIMITS: {
    PRODUCT_QUERIES: 100, // requests per minute
    SEARCH_QUERIES: 10,   // requests per minute
    FACET_QUERIES: 2      // requests per minute
  },
  
  // User Agent String
  USER_AGENT: 'Autriv/1.0 (nutrition@autriv.app)',
  
  // Request Headers
  DEFAULT_HEADERS: {
    'User-Agent': 'Autriv/1.0 (nutrition@autriv.app)',
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  },
  
  // Error Messages
  ERROR_MESSAGES: {
    RATE_LIMIT_EXCEEDED: 'Rate limit exceeded. Please try again later.',
    PRODUCT_NOT_FOUND: 'Product not found in Open Food Facts database.',
    NETWORK_ERROR: 'Network error. Please check your connection.',
    API_ERROR: 'Open Food Facts API error. Please try again.'
  },
  
  // Barcode Formats Supported
  SUPPORTED_BARCODE_FORMATS: [
    'UPC-A',    // 12 digits
    'UPC-E',    // 8 digits
    'EAN-13',   // 13 digits
    'EAN-8',    // 8 digits
    'Code 128', // Variable length
    'Code 39'   // Variable length
  ],
  
  // Nutrition Fields to Extract
  NUTRITION_FIELDS: {
    CALORIES: ['energy-kcal_100g', 'energy_100g'],
    PROTEIN: ['proteins_100g'],
    CARBS: ['carbohydrates_100g'],
    FAT: ['fat_100g'],
    FIBER: ['fiber_100g'],
    SUGAR: ['sugars_100g'],
    SODIUM: ['sodium_100g'],
    SALT: ['salt_100g'],
    SATURATED_FAT: ['saturated-fat_100g'],
    CHOLESTEROL: ['cholesterol_100g']
  },
  
  // Product Information Fields
  PRODUCT_FIELDS: {
    NAME: ['product_name', 'product_name_en', 'generic_name'],
    BRAND: ['brands'],
    CATEGORY: ['categories'],
    INGREDIENTS: ['ingredients_text'],
    ALLERGENS: ['allergens_tags'],
    NUTRITION_GRADE: ['nutrition_grade_fr'],
    NOVA_GROUP: ['nova_group'],
    ECO_SCORE: ['ecoscore_grade'],
    SERVING_SIZE: ['serving_size'],
    IMAGE_URL: ['image_front_url', 'image_url']
  }
};

// Helper function to build API URL
export const buildOpenFoodFactsURL = (endpoint, barcode, useStaging = false) => {
  const baseURL = useStaging ? OPENFOODFACTS_CONFIG.STAGING_URL : OPENFOODFACTS_CONFIG.PRODUCTION_URL;
  const version = OPENFOODFACTS_CONFIG.API_VERSION;
  return `${baseURL}/api/${version}/${endpoint}/${barcode}.json`;
};

// Helper function to validate barcode format
export const validateBarcode = (barcode) => {
  if (!barcode || typeof barcode !== 'string') {
    return false;
  }
  
  const cleanBarcode = barcode.replace(/\D/g, ''); // Remove non-digits
  
  // Check common barcode lengths
  const validLengths = [8, 12, 13]; // EAN-8, UPC-A, EAN-13
  return validLengths.includes(cleanBarcode.length);
};

// Helper function to extract nutrition value with fallbacks
export const extractNutritionValue = (product, fieldNames) => {
  for (const fieldName of fieldNames) {
    const value = product[fieldName];
    if (value !== undefined && value !== null && !isNaN(value)) {
      let numValue = parseFloat(value);
      
      // Convert kJ to kcal if needed
      if (fieldName === 'energy_100g' && numValue > 1000) {
        numValue = numValue / 4.184; // Convert kJ to kcal
      }
      
      return numValue;
    }
  }
  return 0;
};

// Helper function to extract product information
export const extractProductInfo = (product, fieldNames) => {
  for (const fieldName of fieldNames) {
    const value = product[fieldName];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return '';
};
