export type AppThemeName = 'light' | 'dark'

type AppThemeColors = Record<string, string> & {
  background: string
  surface: string
  primary: string
  secondary: string
  success: string
  warning: string
  error: string
  info: string
  'on-background': string
  'on-surface': string
  'on-primary': string
  'on-secondary': string
  'on-success': string
  'on-warning': string
  'on-error': string
  'on-info': string
}

export interface AppPalette {
  background: string
  surface: string
  surfaceLight: string
  surfaceBright: string
  surfaceVariant: string
  primary: string
  primaryText: string
  onPrimary: string
  text: string
  secondaryText: string
  muted: string
  border: string
  error: string
  warning: string
  info: string
  success: string
}

export const darkPalette: AppPalette = {
  background: '#0B0B0B',
  surface: '#1C2A06',
  surfaceLight: '#243607',
  surfaceBright: '#2C4209',
  surfaceVariant: '#223208',
  primary: '#C9F31D',
  primaryText: '#C9F31D',
  onPrimary: '#0B0B0B',
  text: '#F6FFD9',
  secondaryText: '#F6FFD9',
  muted: '#F6FFD9',
  border: '#F6FFD9',
  error: '#FF6B6B',
  warning: '#FFB74D',
  info: '#8ECAE6',
  success: '#C9F31D',
}

export const lightPalette: AppPalette = {
  background: '#f2f4ea',
  surface: '#ffffff',
  surfaceLight: '#f7f9f1',
  surfaceBright: '#ffffff',
  surfaceVariant: '#e9ecdf',
  primary: '#C9F31D',
  primaryText: '#4c5a00',
  onPrimary: '#0B0B0B',
  text: '#1b1d16',
  secondaryText: '#4f5347',
  muted: '#6b7060',
  border: '#7d8473',
  error: '#b3261e',
  warning: '#8a5a00',
  info: '#0f5f86',
  success: '#2e7d32',
}

export const palettes: Record<AppThemeName, AppPalette> = {
  light: lightPalette,
  dark: darkPalette,
}

export const palette = darkPalette
export const limeText60 = 'rgba(246, 255, 217, 0.60)'
export const limeText15 = 'rgba(246, 255, 217, 0.15)'

export const fonts = {
  body: "'Plus Jakarta Sans', sans-serif",
  label: "'Jost', sans-serif",
} as const

export const typeScale = {
  h1: '48px',
  h2: '32px',
  h3: '24px',
  h4: '22px',
  h5: '20px',
  h6: '16px',
  button: '16px',
  bodyLarge: '18px',
  body: '15px',
  bodySmall: '14px',
  label: '13px',
  caption: '12px',
} as const

function hexToRgbString(hex: string): string {
  const value = hex.replace('#', '')
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  return `${r}, ${g}, ${b}`
}

const limeGreyScale = {
  grey: '#989D87',
  'grey-lighten-5': '#F6FFD9',
  'grey-lighten-4': '#E3ECC9',
  'grey-lighten-3': '#CBD3B4',
  'grey-lighten-2': '#B4BB9F',
  'grey-lighten-1': '#989D87',
  'grey-darken-1': '#7C806E',
  'grey-darken-2': '#606355',
  'grey-darken-3': '#43463D',
  'grey-darken-4': '#2E2F2A',
}

const lightGreyScale = {
  grey: '#5a5a62',
  'grey-lighten-5': '#f7f7f9',
  'grey-lighten-4': '#e9e9ee',
  'grey-lighten-3': '#d6d6dd',
  'grey-lighten-2': '#6f6f78',
  'grey-lighten-1': '#62626b',
  'grey-darken-1': '#52525a',
  'grey-darken-2': '#45454c',
  'grey-darken-3': '#36363c',
  'grey-darken-4': '#2a2a2f',
}

function buildDarkColors (): AppThemeColors {
  return {
    primary: darkPalette.primary,
    'on-primary': darkPalette.onPrimary,
    'primary-darken-1': '#B7DE18',
    'on-primary-darken-1': darkPalette.onPrimary,
    'primary-darken-2': '#A5C916',
    'on-primary-darken-2': darkPalette.onPrimary,
    'primary-lighten-1': '#D7F64A',
    'on-primary-lighten-1': darkPalette.onPrimary,
    'primary-lighten-2': '#E4FA84',
    'on-primary-lighten-2': darkPalette.onPrimary,
    secondary: '#989D87',
    'on-secondary': darkPalette.background,
    'secondary-darken-1': '#7C806E',
    'on-secondary-darken-1': darkPalette.background,
    'secondary-lighten-1': '#CBD3B4',
    'on-secondary-lighten-1': darkPalette.background,
    accent: darkPalette.primary,
    'on-accent': darkPalette.onPrimary,
    background: darkPalette.background,
    'on-background': darkPalette.text,
    surface: darkPalette.surface,
    'on-surface': darkPalette.text,
    'surface-bright': darkPalette.surfaceBright,
    'on-surface-bright': darkPalette.text,
    'surface-light': darkPalette.surfaceLight,
    'on-surface-light': darkPalette.text,
    'surface-variant': darkPalette.surfaceVariant,
    'on-surface-variant': '#989D87',
    outline: '#989D87',
    'outline-variant': '#2E2F2A',
    shadow: '#000000',
    error: darkPalette.error,
    'on-error': darkPalette.onPrimary,
    success: darkPalette.success,
    'on-success': darkPalette.onPrimary,
    warning: darkPalette.warning,
    'on-warning': darkPalette.onPrimary,
    info: darkPalette.info,
    'on-info': darkPalette.onPrimary,
    white: '#F6FFD9',
    'on-white': darkPalette.background,
    black: darkPalette.background,
    'on-black': darkPalette.text,
    ...limeGreyScale,
    'on-grey': darkPalette.background,
    'on-grey-lighten-5': darkPalette.background,
    'on-grey-lighten-4': darkPalette.background,
    'on-grey-lighten-3': darkPalette.background,
    'on-grey-lighten-2': darkPalette.background,
    'on-grey-lighten-1': darkPalette.background,
    'on-grey-darken-1': darkPalette.text,
    'on-grey-darken-2': darkPalette.text,
    'on-grey-darken-3': darkPalette.text,
    'on-grey-darken-4': darkPalette.text,
    blue: darkPalette.info,
    'on-blue': darkPalette.onPrimary,
    green: darkPalette.success,
    'on-green': darkPalette.onPrimary,
    'light-green': darkPalette.success,
    'on-light-green': darkPalette.onPrimary,
    red: darkPalette.error,
    'on-red': darkPalette.onPrimary,
    orange: darkPalette.warning,
    'on-orange': darkPalette.onPrimary,
    'deep-orange': darkPalette.error,
    'on-deep-orange': darkPalette.onPrimary,
    gold: darkPalette.primary,
    'on-gold': darkPalette.onPrimary,
    purple: darkPalette.primary,
    'on-purple': darkPalette.onPrimary,
    indigo: darkPalette.info,
    'on-indigo': darkPalette.onPrimary,
    teal: darkPalette.info,
    'on-teal': darkPalette.onPrimary,
  }
}

function buildLightColors (): AppThemeColors {
  return {
    primary: lightPalette.primary,
    'on-primary': lightPalette.onPrimary,
    'primary-darken-1': '#B7DE18',
    'on-primary-darken-1': lightPalette.onPrimary,
    'primary-darken-2': '#A5C916',
    'on-primary-darken-2': lightPalette.onPrimary,
    'primary-lighten-1': '#D7F64A',
    'on-primary-lighten-1': lightPalette.onPrimary,
    'primary-lighten-2': '#E4FA84',
    'on-primary-lighten-2': lightPalette.onPrimary,
    secondary: lightPalette.secondaryText,
    'on-secondary': '#ffffff',
    'secondary-darken-1': '#3f4238',
    'on-secondary-darken-1': '#ffffff',
    'secondary-lighten-1': '#686c60',
    'on-secondary-lighten-1': '#ffffff',
    accent: lightPalette.primary,
    'on-accent': lightPalette.onPrimary,
    background: lightPalette.background,
    'on-background': lightPalette.text,
    surface: lightPalette.surface,
    'on-surface': lightPalette.text,
    'surface-bright': lightPalette.surfaceBright,
    'on-surface-bright': lightPalette.text,
    'surface-light': lightPalette.surfaceLight,
    'on-surface-light': lightPalette.text,
    'surface-variant': lightPalette.surfaceVariant,
    'on-surface-variant': lightPalette.secondaryText,
    outline: lightPalette.border,
    'outline-variant': '#d6dccb',
    shadow: '#000000',
    error: lightPalette.error,
    'on-error': '#ffffff',
    success: lightPalette.success,
    'on-success': '#ffffff',
    warning: lightPalette.warning,
    'on-warning': '#ffffff',
    info: lightPalette.info,
    'on-info': '#ffffff',
    white: '#ffffff',
    'on-white': lightPalette.text,
    black: lightPalette.text,
    'on-black': '#ffffff',
    ...lightGreyScale,
    'on-grey': '#ffffff',
    'on-grey-lighten-5': lightPalette.text,
    'on-grey-lighten-4': lightPalette.text,
    'on-grey-lighten-3': lightPalette.text,
    'on-grey-lighten-2': '#ffffff',
    'on-grey-lighten-1': '#ffffff',
    'on-grey-darken-1': '#ffffff',
    'on-grey-darken-2': '#ffffff',
    'on-grey-darken-3': '#ffffff',
    'on-grey-darken-4': '#ffffff',
    blue: lightPalette.info,
    'on-blue': '#ffffff',
    green: lightPalette.success,
    'on-green': '#ffffff',
    'light-green': '#388e3c',
    'on-light-green': '#ffffff',
    red: lightPalette.error,
    'on-red': '#ffffff',
    orange: lightPalette.warning,
    'on-orange': '#ffffff',
    'deep-orange': '#bf360c',
    'on-deep-orange': '#ffffff',
    gold: '#7a5b00',
    'on-gold': '#ffffff',
    purple: '#6a1b9a',
    'on-purple': '#ffffff',
    indigo: '#283593',
    'on-indigo': '#ffffff',
    teal: '#00695c',
    'on-teal': '#ffffff',
  }
}

export function createAppTheme (mode: AppThemeName = 'dark') {
  const light = mode === 'light'
  return {
    dark: !light,
    colors: light ? buildLightColors() : buildDarkColors(),
    variables: {
      'border-color': light ? '#1b1d16' : '#F6FFD9',
      'border-opacity': light ? 0.2 : 0.6,
      'high-emphasis-opacity': light ? 0.87 : 1,
      'medium-emphasis-opacity': light ? 0.65 : 0.6,
      'disabled-opacity': light ? 0.45 : 0.38,
      'idle-opacity': light ? 0.08 : 0.1,
      'hover-opacity': light ? 0.06 : 0.06,
      'focus-opacity': 0.12,
      'selected-opacity': light ? 0.1 : 0.1,
      'activated-opacity': light ? 0.14 : 0.12,
      'pressed-opacity': light ? 0.18 : 0.16,
      'dragged-opacity': 0.08,
    },
  }
}

export const THEME_STORAGE_KEY = 'csu-smartscore-theme'

export function isAppThemeName (value: string | null): value is AppThemeName {
  return value === 'light' || value === 'dark'
}

export function getStoredTheme (): AppThemeName {
  if (typeof window === 'undefined') return 'dark'
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isAppThemeName(stored) ? stored : 'dark'
  } catch {
    return 'dark'
  }
}

export function persistTheme (mode: AppThemeName): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // Storage can be unavailable in privacy modes; theme still applies for the session.
  }
}

export function installDesignTokens (mode: AppThemeName = 'dark'): void {
  if (typeof document === 'undefined') return

  const root = document.documentElement
  const colors = palettes[mode]
  const dark = mode === 'dark'
  const secondaryText = dark ? limeText60 : colors.secondaryText
  const muted = dark ? limeText60 : colors.muted
  const border = dark ? limeText60 : colors.border
  const divider = dark ? limeText15 : colors.border
  const secondaryTextRgb = hexToRgbString(dark ? colors.text : colors.secondaryText)
  const mutedRgb = hexToRgbString(dark ? colors.text : colors.muted)
  const borderRgb = hexToRgbString(dark ? colors.text : colors.border)
  const dividerRgb = hexToRgbString(dark ? colors.text : colors.border)
  const shadow = dark ? hexToRgbString(colors.background) : '110, 116, 100'
  const variables: Record<string, string> = {
    '--app-color-background': colors.background,
    '--app-color-surface': colors.surface,
    '--app-color-surface-light': colors.surfaceLight,
    '--app-color-surface-bright': colors.surfaceBright,
    '--app-color-surface-variant': colors.surfaceVariant,
    '--app-color-primary': colors.primary,
    '--app-color-primary-text': colors.primaryText,
    '--app-color-on-primary': colors.onPrimary,
    '--app-color-text': colors.text,
    '--app-color-text-secondary': secondaryText,
    '--app-color-muted': muted,
    '--app-color-border': border,
    '--app-color-divider': divider,
    '--app-color-secondary-text-alpha': dark ? '0.6' : '1',
    '--app-color-border-alpha': dark ? '0.6' : '1',
    '--app-color-divider-alpha': dark ? '0.15' : '0.2',
    '--app-color-error': colors.error,
    '--app-color-warning': colors.warning,
    '--app-color-info': colors.info,
    '--app-color-success': colors.success,
    '--app-color-background-rgb': hexToRgbString(colors.background),
    '--app-color-surface-rgb': hexToRgbString(colors.surface),
    '--app-color-surface-light-rgb': hexToRgbString(colors.surfaceLight),
    '--app-color-surface-bright-rgb': hexToRgbString(colors.surfaceBright),
    '--app-color-surface-variant-rgb': hexToRgbString(colors.surfaceVariant),
    '--app-color-primary-rgb': hexToRgbString(colors.primary),
    '--app-color-primary-text-rgb': hexToRgbString(colors.primaryText),
    '--app-color-text-rgb': hexToRgbString(colors.text),
    '--app-color-secondary-text-rgb': secondaryTextRgb,
    '--app-color-muted-rgb': mutedRgb,
    '--app-color-border-rgb': borderRgb,
    '--app-color-divider-rgb': dividerRgb,
    '--app-color-error-rgb': hexToRgbString(colors.error),
    '--app-color-warning-rgb': hexToRgbString(colors.warning),
    '--app-color-info-rgb': hexToRgbString(colors.info),
    '--app-color-success-rgb': hexToRgbString(colors.success),
    '--app-color-shadow-rgb': shadow,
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

  root.dataset.appTheme = mode
  root.style.colorScheme = mode

  const themeColor = document.querySelector('meta[name="theme-color"]')
  if (themeColor) {
    themeColor.setAttribute('content', colors.background)
  }
}
