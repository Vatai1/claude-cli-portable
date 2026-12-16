import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canUseLegacyZaiKey, readProviderRegistry, updateProviderRegistry, type RegistryOptions } from './providerRegistry.js'
import { encodeLocalProviderModel, decodeLocalProviderModel, getLocalProviderModelOptions, resolveLocalProviderModel } from './localProviderModels.js'

const dirs: string[] = []
function setup(): RegistryOptions {
  const dataHome = mkdtempSync(join(tmpdir(), 'provider-registry-test-'))
  dirs.push(dataHome)
  return { dataHome, env: {} }
}
function path(options: RegistryOptions, name: string) { return join(options.dataHome!, 'claude-cli-portable', name) }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

describe('provider registry', () => {
  test('namespaces custom providers and fails closed when removed or disabled', async () => {
    const options = setup()
    const previous = process.env.XDG_DATA_HOME
    process.env.XDG_DATA_HOME = options.dataHome
    try {
      await updateProviderRegistry(r => {
        for (const id of ['one', 'two']) r.providers.push({ id, name: id, kind: 'anthropic-compatible', enabled: true, models: ['claude-example', 'gpt-example', 'Shared[1m]'], disabledModels: [], quotaEnabled: false, baseURL: 'https://example.test', secret: 'fake' })
      }, options)
      const a = encodeLocalProviderModel('one', 'Shared[1m]')
      const b = encodeLocalProviderModel('two', 'Shared[1m]')
      expect(a).not.toBe(b)
      expect(a.replace(/\[(1|2)m\]/gi, '')).toBe(a)
      expect(decodeLocalProviderModel(a)?.model).toBe('Shared[1m]')
      expect(resolveLocalProviderModel(a)?.id).toBe('one')
      expect(resolveLocalProviderModel('claude-example')).toBeUndefined()
      expect(resolveLocalProviderModel('gpt-example')).toBeUndefined()
      expect(getLocalProviderModelOptions().filter(x => x.label === 'Shared[1m]')).toHaveLength(2)
      await updateProviderRegistry(r => { r.providers.find(p => p.id === 'one')!.enabled = false }, options)
      expect(() => resolveLocalProviderModel(a)).toThrow()
      await updateProviderRegistry(r => { r.providers = r.providers.filter(p => p.id !== 'one') }, options)
      expect(() => resolveLocalProviderModel(a)).toThrow()
      expect(resolveLocalProviderModel(b)?.id).toBe('two')
    } finally {
      if (previous === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = previous
    }
  })
  test('defaults and environment overrides, without writing', () => {
    const options = setup()
    options.env = { CLAUDE_GPT_QUOTA: 'OFF', GLM_MODEL: 'custom-glm', GLM_BASE_URL: 'https://example.test', LIBRECHAT_FREELLM_API_KEY: 'test-secret', CLAUDE_CODE_CODEX_MODELS: 'gpt-a invalid gpt-a gpt-b' }
    const { providers } = readProviderRegistry(options)
    expect(providers.map(p => p.id)).toEqual(['codex', 'zai', 'freellm'])
    expect(providers[0]!.models).toEqual(['gpt-a', 'gpt-b'])
    expect(providers[0]!.quotaEnabled).toBe(false)
    expect(providers[1]!.models).toEqual(['custom-glm', 'glm-5.3-flash'])
    expect(providers[2]!.enabled).toBe(false)
    expect(providers[2]!.models).toEqual(['auto'])
    expect(() => statSync(path(options, 'providers.json'))).toThrow()
  })

  test('persists order, models, custom provider and private secret', async () => {
    const options = setup()
    await updateProviderRegistry(r => {
      r.providers[0]!.enabled = false
      r.providers[1]!.models = ['one', 'two']
      r.providers.unshift({ id: 'custom', name: 'Custom', kind: 'anthropic-compatible', enabled: true, models: ['model'], disabledModels: [], quotaEnabled: false, baseURL: 'https://example.test/api', secret: 'private-test-value' })
    }, options)
    const providers = readProviderRegistry(options).providers
    expect(providers.map(p => p.id)).toEqual(['custom', 'codex', 'zai', 'freellm'])
    expect(providers[0]!.secret).toBe('private-test-value')
    expect(providers[1]!.enabled).toBe(false)
    expect(providers[2]!.models).toEqual(['one', 'two'])
    expect(statSync(path(options, 'providers.json')).mode & 0o777).toBe(0o600)
  })

  test('imports legacy settings once and keeps environment precedence', async () => {
    const options = setup()
    mkdirSync(path(options, ''), { recursive: true })
    writeFileSync(path(options, 'env'), 'CLAUDE_GLM_QUOTA=false\nGLM_ZAI_CODING_PLAN_KEY=legacy-test\n')
    await updateProviderRegistry(r => { r.providers[0]!.enabled = false }, options)
    expect(readProviderRegistry(options).providers[1]!.quotaEnabled).toBe(false)
    expect(readProviderRegistry(options).providers[1]!.secret).toBe('legacy-test')
    await updateProviderRegistry(r => { r.providers[1]!.quotaEnabled = true }, options)
    expect(readProviderRegistry(options).providers[1]!.quotaEnabled).toBe(true)
    expect(readProviderRegistry({ ...options, env: { CLAUDE_GLM_QUOTA: 'no', GLM_ZAI_CODING_PLAN_KEY: 'env-test' } }).providers[1]!.secret).toBe('env-test')
    expect(readProviderRegistry({ ...options, env: { CLAUDE_GLM_QUOTA: 'no' } }).providers[1]!.quotaEnabled).toBe(true)
    expect(readFileSync(path(options, 'env'), 'utf8')).toContain('legacy-test')
  })

  test('rejects invalid changes without modifying previous data', async () => {
    const options = setup()
    await updateProviderRegistry(() => {}, options)
    const before = readFileSync(path(options, 'providers.json'), 'utf8')
    await expect(updateProviderRegistry(r => { r.providers.push({ id: 'bad', name: 'Bad', kind: 'anthropic-compatible', enabled: true, models: [], disabledModels: [], quotaEnabled: false, baseURL: 'https://user:pass@example.test' }) }, options)).rejects.toThrow()
    expect(readFileSync(path(options, 'providers.json'), 'utf8')).toBe(before)
    await expect(updateProviderRegistry(r => { r.providers.pop() }, options)).rejects.toThrow()
  })

  test('preserves disabled models and quota choices across reads and catalog updates', async () => {
    const options = setup()
    options.env = { CLAUDE_CODE_CODEX_MODELS: 'gpt-a gpt-b', CLAUDE_GPT_QUOTA: 'false', CLAUDE_GLM_QUOTA: 'false' }
    await updateProviderRegistry(r => {
      r.providers[0]!.disabledModels = ['gpt-a']
      r.providers[0]!.quotaEnabled = true
      r.providers[1]!.quotaEnabled = true
    }, options)
    options.env.CLAUDE_CODE_CODEX_MODELS = 'gpt-b gpt-c'
    const providers = readProviderRegistry(options).providers
    expect(providers[0]!.models).toEqual(['gpt-a', 'gpt-b', 'gpt-c'])
    expect(providers[0]!.disabledModels).toEqual(['gpt-a'])
    expect(providers[0]!.quotaEnabled).toBe(true)
    expect(providers[1]!.quotaEnabled).toBe(true)
    await updateProviderRegistry(r => { r.providers[0]!.disabledModels = ['gpt-c'] }, options)
    expect(readProviderRegistry(options).providers[0]!.disabledModels).toEqual(['gpt-c'])
  })

  test('migrates old registries and rejects invalid disabled models', async () => {
    const options = setup()
    await updateProviderRegistry(() => {}, options)
    const file = path(options, 'providers.json')
    const stored = JSON.parse(readFileSync(file, 'utf8'))
    for (const p of stored.providers) delete p.disabledModels
    writeFileSync(file, JSON.stringify(stored))
    expect(readProviderRegistry(options).providers.every(p => p.disabledModels.length === 0)).toBe(true)
    await updateProviderRegistry(() => {}, options)
    expect(JSON.parse(readFileSync(file, 'utf8')).providers[0].disabledModels).toEqual([])
    for (const invalid of [['glm-5.4', 'glm-5.4'], [''], [42], null]) {
      await expect(updateProviderRegistry(r => { r.providers[1]!.disabledModels = invalid as string[] }, options)).rejects.toThrow()
    }
  })

  test('does not resurrect a deleted legacy secret after the first save', async () => {
    const options = setup()
    mkdirSync(path(options, ''), { recursive: true })
    writeFileSync(path(options, 'env'), 'GLM_ZAI_CODING_PLAN_KEY=legacy-test\n')
    await updateProviderRegistry(() => {}, options)
    expect(readProviderRegistry(options).providers[1]!.secret).toBe('legacy-test')
    expect(canUseLegacyZaiKey(options)).toBe(true)
    await updateProviderRegistry(r => { delete r.providers[1]!.secret }, options)
    expect(canUseLegacyZaiKey(options)).toBe(false)
    expect(readProviderRegistry(options).providers[1]!.secret).toBeUndefined()
    expect(readProviderRegistry({ ...options, env: { GLM_ZAI_CODING_PLAN_KEY: 'override' } }).providers[1]!.secret).toBeUndefined()
  })

  test('keeps disabled identifiers when models disappear and return to the Codex catalog', async () => {
    const options = setup()
    options.env = { CLAUDE_CODE_CODEX_MODELS: 'gpt-a' }
    await updateProviderRegistry(r => { r.providers[0]!.disabledModels = ['gpt-a'] }, options)
    options.env.CLAUDE_CODE_CODEX_MODELS = ''
    await updateProviderRegistry(r => { r.providers[0]!.models = [] }, options)
    expect(readProviderRegistry(options).providers[0]!.disabledModels).toEqual(['gpt-a'])
    options.env.CLAUDE_CODE_CODEX_MODELS = 'gpt-a'
    await updateProviderRegistry(() => {}, options)
    expect(readProviderRegistry(options).providers[0]!.models).toContain('gpt-a')
    expect(readProviderRegistry(options).providers[0]!.disabledModels).toEqual(['gpt-a'])
  })

  test('validates environment connection settings before reads and writes', async () => {
    const options = setup()
    await updateProviderRegistry(() => {}, options)
    const before = readFileSync(path(options, 'providers.json'), 'utf8')
    for (const env of [
      { GLM_BASE_URL: 'https://user:pass@example.test' },
      { GLM_ZAI_CODING_PLAN_KEY: 'bad\nsecret' },
    ]) {
      expect(() => readProviderRegistry({ ...options, env })).toThrow()
      await expect(updateProviderRegistry(() => {}, { ...options, env })).rejects.toThrow()
      expect(readFileSync(path(options, 'providers.json'), 'utf8')).toBe(before)
    }
  })

  test('ignores whitespace-only legacy model environment settings on first save', async () => {
    const options = setup()
    options.env = { GLM_MODEL: '  ', GLM_FAST_MODEL: '\t' }
    await updateProviderRegistry(() => {}, options)
    const providers = readProviderRegistry(options).providers
    expect(providers.map(p => p.id)).toEqual(['codex', 'zai', 'freellm'])
    expect(providers[1]!.models).toEqual(['glm-5.4', 'glm-5.3-flash'])
  })

  test('creates FreeLLM builtin disabled by default and imports its URL/key from env', async () => {
    const options = setup()
    options.env = { FREELLM_BASE_URL: 'https://free.example.test/api', LIBRECHAT_FREELLM_API_KEY: 'fake-free', FREELLM_MODEL: '  ' }
    await updateProviderRegistry(() => {}, options)
    let providers = readProviderRegistry(options).providers
    expect(providers.map(p => p.id)).toEqual(['codex', 'zai', 'freellm'])
    expect(providers[2]).toMatchObject({ name: 'FreeLLM', kind: 'anthropic-compatible', baseURL: 'https://free.example.test/api', secret: 'fake-free', models: ['auto'], quotaEnabled: false })
    expect(providers[2]!.enabled).toBe(true)
    await expect(updateProviderRegistry(r => { r.providers = r.providers.filter(p => p.id !== 'freellm') }, options)).rejects.toThrow()
    providers = readProviderRegistry(options).providers
    expect(providers.map(p => p.id)).toEqual(['codex', 'zai', 'freellm'])

    const other = setup()
    const clean = readProviderRegistry(other).providers
    expect(clean.map(p => p.id)).toEqual(['codex', 'zai', 'freellm'])
    expect(clean.find(p => p.id === 'freellm')!.enabled).toBe(false)
    expect(clean.find(p => p.id === 'freellm')!.models).toEqual(['auto'])
  })

  test('migrates a stored legacy FreeLLM without a URL from the environment', async () => {
    const options = setup()
    await updateProviderRegistry(() => {}, options)
    const file = path(options, 'providers.json')
    const stored = JSON.parse(readFileSync(file, 'utf8'))
    const existing = stored.providers.find((p: any) => p.id === 'freellm')
    if (existing) { delete existing.baseURL; existing.quotaEnabled = true }
    writeFileSync(file, JSON.stringify(stored))
    options.env = { FREELLM_BASE_URL: 'https://free.example.test/api' }
    const free = readProviderRegistry(options).providers.find(p => p.id === 'freellm')!
    expect(free).toMatchObject({ baseURL: 'https://free.example.test/api', quotaEnabled: false })
    await expect(updateProviderRegistry(r => { r.providers = r.providers.filter(p => p.id !== 'freellm') }, options)).rejects.toThrow()
    expect(readProviderRegistry(options).providers.map(p => p.id)).toContain('freellm')
  })

  test('serializes competing processes without lost updates', async () => {
    const options = setup()
    const module = new URL('./providerRegistry.ts', import.meta.url).pathname
    const script = `import { updateProviderRegistry } from ${JSON.stringify(module)}; await updateProviderRegistry(r => { r.providers[1].models.push(process.argv[2]) }, { dataHome: process.argv[1], env: {}, lockTimeoutMs: 10000 });`
    const children = Array.from({ length: 12 }, (_, i) => Bun.spawn([process.execPath, '-e', script, options.dataHome!, `model-${i}`], { stdout: 'pipe', stderr: 'pipe' }))
    const results = await Promise.all(children.map(async child => ({ code: await child.exited, error: await new Response(child.stderr).text() })))
    expect(results).toEqual(Array.from({ length: 12 }, () => ({ code: 0, error: '' })))
    const models = readProviderRegistry(options).providers[1]!.models
    for (let i = 0; i < 12; i++) expect(models).toContain(`model-${i}`)
  })

  test('explicit connection edits override launcher settings without changing the environment', async () => {
    const options = setup()
    options.env = { GLM_ZAI_CODING_PLAN_KEY: 'old-key', GLM_BASE_URL: 'https://old.test', LIBRECHAT_FREELLM_API_KEY: 'old-free', FREELLM_BASE_URL: 'https://old-free.test' }
    await updateProviderRegistry(r => {
      r.providers[1]!.secret = 'new-key'; r.providers[1]!.baseURL = 'https://new.test'
      const free = r.providers.find(p => p.id === 'freellm')!
      free.secret = 'new-free'; free.baseURL = 'https://new-free.test'
    }, options)
    const p = readProviderRegistry(options).providers
    const free = p.find(x => x.id === 'freellm')!
    expect([p[1]!.secret, p[1]!.baseURL, free.secret, free.baseURL]).toEqual(['new-key', 'https://new.test', 'new-free', 'https://new-free.test'])
    expect(options.env.GLM_ZAI_CODING_PLAN_KEY).toBe('old-key')
    const module = new URL('./providerRegistry.ts', import.meta.url).pathname
    const script = `import { readProviderRegistry } from ${JSON.stringify(module)}; const p = readProviderRegistry({ dataHome: process.argv[1], env: { GLM_ZAI_CODING_PLAN_KEY: 'old-key', GLM_BASE_URL: 'https://old.test' } }).providers[1]; if (p.secret !== 'new-key' || p.baseURL !== 'https://new.test') process.exit(1);`
    const child = Bun.spawn([process.execPath, '-e', script, options.dataHome!], { stdout: 'pipe', stderr: 'pipe' })
    expect(await child.exited).toBe(0)
    await updateProviderRegistry(r => { delete r.providers[1]!.secret }, options)
    expect(readProviderRegistry(options).providers[1]!.secret).toBeUndefined()
    await expect(updateProviderRegistry(r => { delete r.providers.find(p => p.id === 'freellm')!.baseURL }, options)).rejects.toThrow('Custom providers require an Anthropic-compatible URL')
    expect(readProviderRegistry(options).providers.find(p => p.id === 'freellm')!.baseURL).toBe('https://new-free.test')
  })

  test('retains configured model env values and disabled models after saves', async () => {
    const options = setup()
    options.env = { FREELLM_BASE_URL: 'https://free.example.test/api' }
    await updateProviderRegistry(r => { r.providers[1]!.disabledModels = ['glm-extra']; r.providers.find(p => p.id === 'freellm')!.disabledModels = ['free-fast'] }, options)
    options.env = { GLM_MODEL: 'glm-extra', GLM_FAST_MODEL: 'glm-fast', FREELLM_MODEL: 'free-main', FREELLM_FAST_MODEL: 'free-fast' }
    await updateProviderRegistry(r => { r.providers[1]!.quotaEnabled = false }, options)
    const p = readProviderRegistry(options).providers
    const free = p.find(x => x.id === 'freellm')!
    expect(p[1]!.models).toContain('glm-extra'); expect(p[1]!.models).toContain('glm-fast')
    expect(free.models).toContain('free-main'); expect(free.models).toContain('free-fast')
    expect(p[1]!.disabledModels).toEqual(['glm-extra']); expect(free.disabledModels).toEqual(['free-fast'])
  })

  test('times out rather than stealing an existing lock', async () => {
    const options = setup()
    mkdirSync(path(options, 'providers.lock'), { recursive: true })
    await expect(updateProviderRegistry(() => {}, { ...options, lockTimeoutMs: 20 })).rejects.toThrow('lock timeout')
    expect(statSync(path(options, 'providers.lock')).isDirectory()).toBe(true)
  })
})
