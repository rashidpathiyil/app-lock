import AppLock from '../../../src/module'

export default defineNuxtConfig({
  modules: [AppLock],
  compatibilityDate: '2026-11-01',
  appLock: {
    exclude: ['/api/public/**'],
  },
})
