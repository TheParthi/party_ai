import type { components } from './api'

export type { components, paths } from './api'
/** A named schema from the backend's OpenAPI document. */
export type Schema<Name extends keyof components['schemas']> = components['schemas'][Name]
