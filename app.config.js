import 'dotenv/config';

// Load app.json
import appJson from './app.json';

export default ({ config }) => {
    return {
        ...appJson.expo,
        // Override name based on environment
        name: process.env.EXPO_PUBLIC_APP_NAME || appJson.expo.name,
        // Ensure plugin configs persist
        extra: {
            ...appJson.expo.extra,
            eas: {
                ...appJson.expo.extra?.eas
            }
        }
    };
};
