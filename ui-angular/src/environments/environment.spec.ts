import { describe, expect, it } from 'vitest'
import { environment as development } from './environment'
import { environment as production } from './environment.production'

// VITE_API_BASE_URL's two values, now typed constants swapped by angular.json
// `fileReplacements`. src/app/api/http.ts uses the value as-is (no `??`/`||` default left).
describe('API base URL per build', () => {
  it('is /api in development, which src/proxy.conf.json forwards to the gateway', () => {
    expect(development.apiBaseUrl).toBe('/api')
  })

  // `/` would make `${API_BASE_URL}/persons` the protocol-relative `//persons`.
  it('is the EMPTY string in production, so requests stay same-origin', () => {
    expect(production.apiBaseUrl).toBe('')
  })
})
