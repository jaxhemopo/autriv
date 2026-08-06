// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const eslintConfigPrettier = require('eslint-config-prettier');

module.exports = defineConfig([
  expoConfig,
  // Disable stylistic rules that conflict with Prettier (Prettier owns formatting).
  eslintConfigPrettier,
  {
    ignores: [
      'dist/*',
      'android/*',
      'ios/*',
      '.expo/*',
      'Safekeep/*',
      'scripts/*',
      'assets/*',
      'supabase/functions/*', // Deno runtime — linted separately, not with the Expo config
    ],
  },
  {
    rules: {
      // Metro/TypeScript resolve these imports (e.g. @expo/vector-icons); the
      // import plugin's resolver does not understand RN/Expo module resolution,
      // so it produces false positives. Genuinely missing modules fail the build.
      'import/no-unresolved': 'off',
      // Apostrophes and quotes in JSX copy are fine in React Native UIs.
      'react/no-unescaped-entities': 'off',
    },
  },
]);
