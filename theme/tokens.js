// theme/tokens.js — single source of truth for spacing, type, radius, motion.
// Colors stay in context/ThemeContext.js (theme-dependent); these are not.
// Screens should import from here instead of hardcoding numbers.

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };

export const radius = { card: 12, hero: 20, pill: 999 };

export const type = {
  display: { fontSize: 34, fontWeight: '700' },
  title:   { fontSize: 24, fontWeight: '700' },
  heading: { fontSize: 18, fontWeight: '600' },
  body:    { fontSize: 16, fontWeight: '400' },
  label:   { fontSize: 14, fontWeight: '600', letterSpacing: 0.3 },
  caption: { fontSize: 12, fontWeight: '500' },
};

export const motion = {
  press:  { damping: 15, stiffness: 400 },
  expand: { damping: 18, stiffness: 220 },
  fadeInMs: 220,
  screenMs: 280,
};

export const screenPadding = 24;
