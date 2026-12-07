/**
 * Product-wide limits and constants. Limits exist to protect the user's
 * browser memory; they are shown to the user, never hidden.
 */
export const APP_NAME = 'OpenLeaf PDF'

/** Largest PDF accepted for upload. Everything is processed in browser memory. */
export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024

/** Upper bound on pixels for a single rendered page canvas (memory guard). */
export const MAX_CANVAS_PIXELS = 16_777_216 // 4096 x 4096

/** Zoom presets (1 = 100 % = true physical size). */
export const ZOOM_LEVELS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5] as const
export const MIN_ZOOM = ZOOM_LEVELS[0]
export const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]
