export const palette = {
  background: '#1e1e25',
  surface: '#2d2d36',
  primary: '#d5ff5f',
  onPrimary: '#1e1e25',
  text: '#f3f3f3',
  secondaryText: '#bababa',
  muted: '#656566',
  border: '#656566',
  error: '#ff6b6b',
  warning: '#ffb74d',
  info: '#8ecae6',
  success: '#d5ff5f',
} as const

export const fonts = {
  body: "'Plus Jakarta Sans', sans-serif",
  label: "'Jost', sans-serif",
} as const

export const typeScale = {
  h1: '48px',
  h2: '32px',
  h3: '24px',
  h4: '22px',
  h5: '18px',
  h6: '15px',
  button: '20px',
  bodyLarge: '18px',
  body: '15px',
  bodySmall: '14px',
  label: '13px',
  caption: '11px',
} as const

function hexToRgbString(hex: string): string {
  const value = hex.replace('#', '')
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  return `${r}, ${g}, ${b}`
}

const themeColors = {
  primary: palette.primary,
  'on-primary': palette.onPrimary,
  'primary-darken-1': palette.primary,
  'primary-darken-2': palette.primary,
  'primary-lighten-1': palette.primary,
  'primary-lighten-2': palette.primary,
  secondary: palette.surface,
  'on-secondary': palette.text,
  'secondary-darken-1': palette.surface,
  'secondary-lighten-1': palette.surface,
  accent: palette.primary,
  'on-accent': palette.onPrimary,
  background: palette.background,
  'on-background': palette.text,
  surface: palette.surface,
  'on-surface': palette.text,
  'surface-bright': palette.surface,
  'surface-light': palette.surface,
  'surface-variant': palette.surface,
  'on-surface-variant': palette.secondaryText,
  outline: palette.muted,
  'outline-variant': palette.muted,
  'border-color': palette.border,
  error: palette.error,
  'on-error': palette.onPrimary,
  success: palette.success,
  'on-success': palette.onPrimary,
  warning: palette.warning,
  'on-warning': palette.onPrimary,
  info: palette.info,
  'on-info': palette.onPrimary,
  white: palette.text,
  black: palette.background,
  grey: palette.muted,
  'grey-lighten-5': palette.text,
  'grey-lighten-4': palette.secondaryText,
  'grey-lighten-3': palette.secondaryText,
  'grey-lighten-2': palette.muted,
  'grey-lighten-1': palette.muted,
  'grey-darken-1': palette.surface,
  'grey-darken-2': palette.surface,
  'grey-darken-3': palette.surface,
  'grey-darken-4': palette.background,
  blue: palette.info,
  green: palette.success,
  'light-green': palette.success,
  red: palette.error,
  orange: palette.warning,
  'deep-orange': palette.error,
  gold: palette.primary,
  purple: palette.primary,
  indigo: palette.info,
  teal: palette.info,
}

export function createAppTheme() {
  return {
    dark: true,
    colors: { ...themeColors },
    variables: {
      'border-color': palette.border,
      'border-opacity': 0.12,
      'high-emphasis-opacity': 0.87,
      'medium-emphasis-opacity': 0.7,
      'disabled-opacity': 0.5,
      'idle-opacity': 0.1,
      'hover-opacity': 0.04,
      'focus-opacity': 0.12,
      'selected-opacity': 0.08,
      'activated-opacity': 0.12,
      'pressed-opacity': 0.16,
      'dragged-opacity': 0.08,
    },
  }
}

export function installDesignTokens(): void {
  const root = document.documentElement
  const variables: Record<string, string> = {
    '--app-color-background': palette.background,
    '--app-color-surface': palette.surface,
    '--app-color-primary': palette.primary,
    '--app-color-on-primary': palette.onPrimary,
    '--app-color-text': palette.text,
    '--app-color-text-secondary': palette.secondaryText,
    '--app-color-muted': palette.muted,
    '--app-color-border': palette.border,
    '--app-color-error': palette.error,
    '--app-color-warning': palette.warning,
    '--app-color-info': palette.info,
    '--app-color-success': palette.success,
    '--app-color-background-rgb': hexToRgbString(palette.background),
    '--app-color-surface-rgb': hexToRgbString(palette.surface),
    '--app-color-primary-rgb': hexToRgbString(palette.primary),
    '--app-color-text-rgb': hexToRgbString(palette.text),
    '--app-color-secondary-text-rgb': hexToRgbString(palette.secondaryText),
    '--app-color-muted-rgb': hexToRgbString(palette.muted),
    '--app-color-border-rgb': hexToRgbString(palette.border),
    '--app-color-error-rgb': hexToRgbString(palette.error),
    '--app-color-warning-rgb': hexToRgbString(palette.warning),
    '--app-color-info-rgb': hexToRgbString(palette.info),
    '--app-color-success-rgb': hexToRgbString(palette.success),
    '--app-font-body': fonts.body,
    '--app-font-label': fonts.label,
    '--app-text-h1': typeScale.h1,
    '--app-text-h2': typeScale.h2,
    '--app-text-h3': typeScale.h3,
    '--app-text-h4': typeScale.h4,
    '--app-text-h5': typeScale.h5,
    '--app-text-h6': typeScale.h6,
    '--app-text-button': typeScale.button,
    '--app-text-body-large': typeScale.bodyLarge,
    '--app-text-body': typeScale.body,
    '--app-text-body-small': typeScale.bodySmall,
    '--app-text-label': typeScale.label,
    '--app-text-caption': typeScale.caption,
  }

  Object.entries(variables).forEach(([name, value]) => {
    root.style.setProperty(name, value)
  })
}
