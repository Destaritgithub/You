import type { ExposedApi } from '../shared/types'

// Makes `window.api` strongly typed everywhere in the renderer.
declare global {
  interface Window {
    api: ExposedApi
  }
}

export {}
