/**
 * plugins/index.ts
 *
 * Automatically included in `./src/main.ts`
 */

// Plugins
import vuetify from './vuetify'
import pinia from '../stores'
import router from '../router'
import toast from './toast'
import { installDesignTokens } from '@/styles/tokens'

// Types
import type { App } from 'vue'

export function registerPlugins (app: App) {
  installDesignTokens()

  app
    .use(vuetify)
    .use(router)
    .use(pinia)

  toast(app)
}
