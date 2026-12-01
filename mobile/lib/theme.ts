// Compatibility shape for older UI components; values follow the Home design system.

import { backyrdTheme } from "../theme/backyrd";

export const colors = {
  background: backyrdTheme.color.background,
  primary: backyrdTheme.color.pink,
  accent: backyrdTheme.color.surface,
  highlight: backyrdTheme.color.surfaceElevated,
  text: {
    primary: backyrdTheme.color.textPrimary,
    secondary: backyrdTheme.color.textSecondary,
    muted: backyrdTheme.color.textMuted,
  },
  border: backyrdTheme.color.border,
  overlay: "rgba(0,0,0,0.6)",
};

export const spacing = {
  xs: backyrdTheme.spacing.xxs,
  sm: backyrdTheme.spacing.xs,
  md: backyrdTheme.spacing.md,
  lg: backyrdTheme.spacing.xl,
  xl: backyrdTheme.spacing.xxl,
};

export const radius = {
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  full: 9999,
};

export const typography = {
  fontRegular: backyrdTheme.type.body,
  fontBold: backyrdTheme.type.bodyBold,
  h1: { fontFamily: backyrdTheme.type.display, fontSize: 30 },
  h2: { fontFamily: backyrdTheme.type.display, fontSize: 24 },
  body: { fontFamily: backyrdTheme.type.body, fontSize: 16 },
  small: { fontFamily: backyrdTheme.type.body, fontSize: 14 },
};

export const theme = {
  colors,
  spacing,
  radius,
  typography,
};
