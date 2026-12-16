import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { updateProviderRegistry } from './providerRegistry.js'
import { encodeLocalProviderModel, resolveLocalProviderModel } from './localProviderModels.js'
import { getAnthropicClient } from '../../services/api/client.js'

type Captured = { url: string; headers: Headers; body: any; redirect?: RequestRedirect }
let home: string
let oldEnv: NodeJS.ProcessEnv
let oldFetch: typeof globalThis.fetch
let calls: Captured[]
let redirectResponse: boolean

const shared = 'Shared[1m]'
const model = (id: string) => encodeLocalProviderModel(id, shared)
const params = (id: string) => ({ model: id, max_tokens: 1, messages: [{ role: 'user' as const, content: 'hello' }] })
const fakeFetch: typeof fetch = async (input, init) => {
  calls.push({ url: input instanceof Request ? input.url : String(input), headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined, redirect: init?.redirect })
  if (redirectResponse) {
    if (init?.redirect === 'error') throw new TypeError('Redirect blocked by fetch')
    throw new Error('Redirect was not blocked')
  }
  return new Response(JSON.stringify({ id: 'test', type: 'message', role: 'assistant', content: [], model: shared, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } })
}

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'provider-routing-test-'))
  oldEnv = { ...process.env }
  for (const key of Object.keys(process.env)) delete process.env[key]
  Object.assign(process.env, { HOME: home, CLAUDE_CONFIG_DIR: join(home, 'claude'), CLAUDE_CODE_SIMPLE: '1', XDG_DATA_HOME: join(home, 'data'), XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'), ANTHROPIC_API_KEY: 'fake-anthropic-key', ANTHROPIC_AUTH_TOKEN: 'fake-global-token', ANTHROPIC_CUSTOM_HEADERS: 'Authorization: Bearer fake-custom-token\nx-api-key: fake-custom-key\nx-unwanted: fake-value' })
  oldFetch = globalThis.fetch
  globalThis.fetch = (() => { throw new Error('Unexpected network request') }) as typeof fetch
  calls = []
  redirectResponse = false
  await updateProviderRegistry(r => {
    for (const id of ['one', 'two']) r.providers.push({ id, name: id, kind: 'anthropic-compatible', enabled: true, models: [shared], disabledModels: [], quotaEnabled: false, baseURL: `https://${id}.example.test/api`, secret: `fake-${id}-token` })
  })
})
afterEach(() => {
  globalThis.fetch = oldFetch
  for (const key of Object.keys(process.env)) delete process.env[key]
  Object.assign(process.env, oldEnv)
  rmSync(home, { recursive: true, force: true })
})

async function client(id: string) {
  return getAnthropicClient({ model: id, apiKey: 'fake-anthropic-key', maxRetries: 0, fetchOverride: fakeFetch })
}

test('namespaced identical model IDs route independently and only selected credentials leave', async () => {
  for (const id of ['one', 'two']) {
    const selected = model(id)
    const sdk = await client(selected)
    await sdk.messages.create(params(selected))
    const request = calls.at(-1)!
    expect(request.url).toBe(`https://${id}.example.test/api/v1/messages`)
    expect(request.body.model).toBe(shared)
    expect(request.headers.get('authorization')).toBe(`Bearer fake-${id}-token`)
    expect(request.headers.get('x-api-key')).toBeNull()
    expect(request.headers.get('x-unwanted')).toBeNull()
    expect(request.redirect).toBe('error')
    expect(JSON.stringify([...request.headers])).not.toContain(`fake-${id === 'one' ? 'two' : 'one'}-token`)
  }
  expect(calls).toHaveLength(2)
})

test('countTokens sends the original custom model ID', async () => {
  const selected = model('one')
  const sdk = await client(selected)
  await sdk.messages.countTokens({ model: selected, messages: [{ role: 'user', content: 'hello' }] })
  expect(calls).toHaveLength(1)
  expect(calls[0]!.url).toBe('https://one.example.test/api/v1/messages/count_tokens')
  expect(calls[0]!.body.model).toBe(shared)
})

for (const [id, key, selected] of [
  ['zai', 'GLM_ZAI_CODING_PLAN_KEY', 'glm-5.4'],
  ['freellm', 'LIBRECHAT_FREELLM_API_KEY', 'auto'],
] as const) {
  test(`${id} explicitly deleted credential does not fall back to the legacy env file`, async () => {
    const envFile = join(home, 'legacy-env')
    writeFileSync(envFile, `${key}=fake-legacy-token\n`)
    process.env.CLAUDE_CODE_LOCAL_PROVIDER_ENV_FILE = envFile
    const modelId = id === 'freellm' ? encodeLocalProviderModel('freellm', 'auto') : selected
    if (id === 'freellm') {
      process.env.FREELLM_BASE_URL = 'https://freellm.example.test/api'
      await updateProviderRegistry(r => {
        const free = r.providers.find(p => p.id === 'freellm')
        if (!free) r.providers.push({ id: 'freellm', name: 'FreeLLM', kind: 'anthropic-compatible', enabled: true, models: ['auto'], disabledModels: [], quotaEnabled: false, baseURL: 'https://freellm.example.test/api' })
        else { free.enabled = true; free.baseURL = 'https://freellm.example.test/api'; if (!free.models.includes('auto')) free.models.push('auto') }
      })
    }
    if (id === 'freellm') expect(resolveLocalProviderModel('auto')?.id).toBe('freellm')
    const before = await client(modelId)
    await before.messages.create(params(modelId))
    expect(calls).toHaveLength(1)
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer fake-legacy-token')
    expect(calls[0]!.body.model).toBe(id === 'freellm' ? 'auto' : selected)

    await updateProviderRegistry(r => { delete r.providers.find(p => p.id === id)!.secret })
    await expect(client(modelId)).rejects.toThrow(`Missing credential for ${id}`)
    expect(calls).toHaveLength(1)
  })
}

test('rejects another origin and mismatched model without invoking fetch', async () => {
  const sdk = await client(model('one'))
  await expect(Promise.resolve(sdk.get('https://other.example.test/v1/messages'))).rejects.toThrow()
  await expect(Promise.resolve(sdk.messages.create(params(model('two'))))).rejects.toThrow()
  await expect(Promise.resolve(sdk.messages.create(params(shared)))).rejects.toThrow()
  expect(calls).toHaveLength(0)
})

test('redirect responses cannot be followed', async () => {
  const sdk = await client(model('one'))
  redirectResponse = true
  await expect(Promise.resolve(sdk.messages.create(params(model('one'))))).rejects.toThrow()
  expect(calls).toHaveLength(1)
  expect(calls[0]!.redirect).toBe('error')
})

for (const state of ['disabled', 'removed', 'model-disabled'] as const) {
  test(`${state} provider or model fails before and after client creation`, async () => {
    const selected = model('one')
    const sdk = await client(selected)
    await updateProviderRegistry(r => {
      const p = r.providers.find(p => p.id === 'one')!
      if (state === 'disabled') p.enabled = false
      else if (state === 'removed') r.providers = r.providers.filter(p => p.id !== 'one')
      else p.disabledModels = [shared]
    })
    await expect(client(selected)).rejects.toThrow()
    await expect(Promise.resolve(sdk.messages.create(params(selected)))).rejects.toThrow()
    expect(calls).toHaveLength(0)
    const other = await client(model('two'))
    await other.messages.create(params(model('two')))
    expect(calls).toHaveLength(1)
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer fake-two-token')
  })
}

test('standard Claude model uses normal Anthropic client and preserves model', async () => {
  delete process.env.ANTHROPIC_AUTH_TOKEN
  delete process.env.ANTHROPIC_CUSTOM_HEADERS
  const standard = 'claude-sonnet-4-5'
  const previousMacro = (globalThis as any).MACRO
  ;(globalThis as any).MACRO = { VERSION: 'test' }
  try {
  const sdk = await client(standard)
  await sdk.messages.create(params(standard))
  expect(calls).toHaveLength(1)
  expect(calls[0]!.url).toBe('https://api.anthropic.com/v1/messages')
  expect(calls[0]!.body.model).toBe(standard)
  expect(calls[0]!.headers.get('authorization')).toBe('Bearer fake-anthropic-key')
  } finally { (globalThis as any).MACRO = previousMacro }
})

test('unknown GPT model fails closed rather than falling back', async () => {
  await expect(client('gpt-unknown-test')).rejects.toThrow('catalog')
  expect(calls).toHaveLength(0)
})
