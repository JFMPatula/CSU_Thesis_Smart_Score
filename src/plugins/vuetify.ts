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

import { createAppTheme, getStoredTheme } from '@/styles/tokens'

const vuetify = createVuetify({
  theme: {
    defaultTheme: getStoredTheme(),
    themes: {
      light: createAppTheme('light'),
      dark: createAppTheme('dark'),
    },
  },
})

// Export vuetify instance for dynamic theme updates
export { vuetify }

// https://vuetifyjs.com/en/introduction/why-vuetify/#feature-guides
export default vuetify
