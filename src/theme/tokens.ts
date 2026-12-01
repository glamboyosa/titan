/**
 * Colors are picked in OKLCH and stored as gamut-mapped sRGB hex, because React Native
 * does not parse oklch() on every platform. The source value sits next to each hex.
 *
 * The accent is a fill colour for buttons and markers, not a text colour on paper:
 * in light mode it falls below 4.5:1 against paper, so small text stays ink.
 */
export const colors = {
  light: {
    paper: '#f8f5f1', // oklch(0.972 0.006 85)
    surface: '#efece8', // oklch(0.945 0.007 85)
    ink: '#13161c', // oklch(0.2 0.012 260)
    muted: '#5a5e65', // oklch(0.48 0.012 260)
    rule: '#cdcac5', // oklch(0.84 0.008 85)
    run: '#007c59', // oklch(0.52 0.11 165)
    walk: '#286cab', // oklch(0.52 0.12 250)
    accent: '#ea5400', // oklch(0.64 0.2 42)
    onAccent: '#13161c',
  },
  dark: {
    paper: '#0c0d10', // oklch(0.16 0.006 260)
    surface: '#15171a', // oklch(0.205 0.007 260)
    ink: '#f0eeea', // oklch(0.95 0.006 85)
    muted: '#9b9fa5', // oklch(0.7 0.01 260)
    rule: '#33353a', // oklch(0.33 0.008 260)
    run: '#4dbc92', // oklch(0.72 0.12 165)
    walk: '#6da9e7', // oklch(0.72 0.11 250)
    accent: '#f6722b', // oklch(0.7 0.18 45)
    onAccent: '#0c0d10',
  },
} as const;

export type Scheme = keyof typeof colors;

export const fonts = {
  display: 'Anton_400Regular',
  label: 'JetBrainsMono_500Medium',
  body: 'InterTight_400Regular',
  bodyStrong: 'InterTight_600SemiBold',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const border = { hairline: 1, heavy: 2 } as const;

/** Minimum touch target in points (Apple HIG and Material both land on 44–48). */
export const minTouch = 44;
