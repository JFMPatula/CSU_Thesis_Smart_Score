/**
 * Dynamic Theme Configuration
 *
 * The palette is defined in src/styles/tokens.ts. The external configuration
 * is still loaded so existing theme bootstrapping keeps working.
 */

import { createAppTheme } from '@/styles/tokens'

async function getColorsFromExternal (): Promise<{ primary: string, secondary: string }> {
  try {
    const response = await fetch('/data/external-page.json')
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    const data = await response.json()

    if (!data.theme?.primaryColor || !data.theme?.secondaryColor) {
      throw new Error('Theme colors not found in external-page.json')
    }

    return {
      primary: data.theme.primaryColor,
      secondary: data.theme.secondaryColor,
    }
  } catch (error) {
    console.error('Failed to load colors from external-page.json:', error)
    throw new Error(`Theme configuration unavailable: ${error instanceof Error ? error.message : 'Unknown error'}`)
  }
}

export { getColorsFromExternal }

export function createLightTheme (_primaryColor: string, _secondaryColor: string) {
  return createAppTheme('light')
}

export function createDarkTheme (_primaryColor: string, _secondaryColor: string) {
  return createAppTheme('dark')
}

export async function createDynamicThemes () {
  const { primary, secondary } = await getColorsFromExternal()
  return {
    light: createLightTheme(primary, secondary),
    dark: createDarkTheme(primary, secondary),
  }
}
