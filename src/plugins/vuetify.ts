/**
 * plugins/vuetify.ts
 *
 * Framework documentation: https://vuetifyjs.com`
 */

// Composables
import { createVuetify } from 'vuetify'

// Styles
import '@mdi/font/css/materialdesignicons.css'
import 'vuetify/styles'

import { createAppTheme } from '@/styles/tokens'

const appTheme = createAppTheme()

const vuetify = createVuetify({
  theme: {
    defaultTheme: 'dark',
    themes: {
      light: appTheme,
      dark: appTheme,
    },
  },
})

// Export vuetify instance for dynamic theme updates
export { vuetify }

// https://vuetifyjs.com/en/introduction/why-vuetify/#feature-guides
export default vuetify
