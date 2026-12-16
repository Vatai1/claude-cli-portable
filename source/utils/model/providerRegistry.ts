import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

export type ProviderId = string
export type Provider = {
  id: ProviderId
  name: string
  kind: 'codex' | 'anthropic-compatible'
  enabled: boolean
  models: string[]
  disabledModels: string[]
  quotaEnabled: boolean
  baseURL?: string
  secret?: string
}
export type DefaultModel = { providerId: ProviderId; model: string }
export type Registry = { providers: Provider[]; defaultModel?: DefaultModel | null; keySources?: Record<string, string> }
export type RegistryOptions = { dataHome?: string; env?: NodeJS.ProcessEnv; lockTimeoutMs?: number }
type Stored = { version: 1; providers: Provider[]; connectionOverrides?: Record<string, Array<'secret' | 'baseURL'>>; defaultModel?: DefaultModel | null }

type ConnectionOverrides = NonNullable<Stored['connectionOverrides']>
function readOverrides(dir: string): ConnectionOverrides {
  try { return (JSON.parse(readFileSync(join(dir, 'providers.json'), 'utf8')) as Stored).connectionOverrides ?? {} }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error }
}

const builtinIds = ['codex', 'zai', 'freellm']
const falseValues = ['0', 'off', 'false', 'no']
const nonempty = (value: string | undefined) => value || undefined
const quota = (value: string | undefined, fallback: boolean) => value === undefined ? fallback : !falseValues.includes(value.trim().toLowerCase())

function directory(options: RegistryOptions): string {
  const home = options.dataHome ?? nonempty((options.env ?? process.env).XDG_DATA_HOME) ?? join(homedir(), '.local', 'share')
  if (!isAbsolute(home)) throw new Error('XDG data home must be an absolute path')
  return join(home, 'claude-cli-portable')
}

function legacyEnv(dir: string): Record<string, string> {
  let body: string
  try { body = readFileSync(join(dir, 'env'), 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
  const result: Record<string, string> = Object.create(null)
  for (const line of body.split(/\r?\n/)) {
    const match = /^(GLM_ZAI_CODING_PLAN_KEY|CLAUDE_GPT_QUOTA|CLAUDE_GLM_QUOTA)=(.*)$/.exec(line)
    if (match && result[match[1]!] === undefined) result[match[1]!] = match[2]!
  }
  return result
}

function freeDefault(env: NodeJS.ProcessEnv): Provider {
  const freeURL = nonempty(env.FREELLM_BASE_URL)
  let baseURL: string | undefined
  if (freeURL) {
    try {
      const url = new URL(freeURL)
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) baseURL = freeURL
    } catch {}
  }
  if (!baseURL && env.CLAUDE_CODE_LOCAL_PROVIDER === 'freellm') {
    const launcherURL = nonempty(env.ANTHROPIC_BASE_URL)
    if (launcherURL) {
      try {
        const url = new URL(launcherURL)
        if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) baseURL = launcherURL
      } catch {}
    }
  }
  const configured = !!nonempty(env.LIBRECHAT_FREELLM_API_KEY) || !!nonempty(env.ANTHROPIC_AUTH_TOKEN) && env.CLAUDE_CODE_LOCAL_PROVIDER === 'freellm' || env.CLAUDE_CODE_LOCAL_PROVIDER === 'freellm' && !!baseURL
  return { id: 'freellm', name: 'FreeLLM', kind: 'anthropic-compatible', enabled: configured && !!baseURL, models: ['auto'], disabledModels: [], quotaEnabled: false, ...(baseURL ? { baseURL } : {}) }
}
function defaults(env: NodeJS.ProcessEnv): Provider[] {
  return [
    { id: 'codex', name: 'Codex', kind: 'codex', enabled: true, models: [], disabledModels: [], quotaEnabled: true, baseURL: 'http://127.0.0.1:18766' },
    { id: 'zai', name: 'Z.ai', kind: 'anthropic-compatible', enabled: true, models: ['glm-5.4', 'glm-5.3-flash'], disabledModels: [], quotaEnabled: true, baseURL: 'https://api.z.ai/api/anthropic' },
    freeDefault(env),
  ]
}

function validateDefault(registry: Registry): void {
  const d = registry.defaultModel
  if (d === undefined || d === null) return
  if (!d.providerId || !d.model || typeof d.providerId !== 'string' || typeof d.model !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(d.providerId) || !d.model.trim()) throw new Error('Invalid default model')
  const p = registry.providers.find(x => x.id === d.providerId)
  if (!p || !p.enabled || !p.models.includes(d.model) || p.disabledModels.includes(d.model)) throw new Error('Invalid default model')
}

function clearDefaultIfUnavailable(registry: Registry): void {
  const d = registry.defaultModel
  if (!d) return
  const p = registry.providers.find(x => x.id === d.providerId)
  if (!p || !p.enabled || !p.models.includes(d.model) || p.disabledModels.includes(d.model)) registry.defaultModel = null
}

function sameOrigin(a?: string, b?: string): boolean {
  if (!a || !b) return false
  try { return new URL(a).origin === new URL(b).origin } catch { return false }
}

function envDefaultUrl(p: Provider, env: NodeJS.ProcessEnv, overrides: ConnectionOverrides): string | undefined {
  if (overrides[p.id]?.includes('baseURL')) return undefined
  if (p.id === 'zai') return nonempty(env.GLM_BASE_URL) ?? (env.CLAUDE_CODE_LOCAL_PROVIDER === 'zai' ? nonempty(env.ANTHROPIC_BASE_URL) : undefined)
  if (p.id === 'freellm') return nonempty(env.FREELLM_BASE_URL) ?? (env.CLAUDE_CODE_LOCAL_PROVIDER === 'freellm' ? nonempty(env.ANTHROPIC_BASE_URL) : undefined)
  return undefined
}

function envDefaultSecret(p: Provider, env: NodeJS.ProcessEnv): string | undefined {
  if (p.id === 'zai') return nonempty(env.GLM_ZAI_CODING_PLAN_KEY)
  if (p.id === 'freellm') return nonempty(env.LIBRECHAT_FREELLM_API_KEY)
  return undefined
}

function validate(providers: Provider[]): void {
  if (!Array.isArray(providers)) throw new Error('Invalid provider registry')
  const ids = new Set<string>()
  for (const p of providers) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(p.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || !['codex', 'anthropic-compatible'].includes(p.kind) || typeof p.enabled !== 'boolean' || typeof p.quotaEnabled !== 'boolean' || !Array.isArray(p.models) || p.models.some(m => typeof m !== 'string' || !m.trim()) || new Set(p.models).size !== p.models.length || (p.secret !== undefined && (typeof p.secret !== 'string' || !p.secret || /[\r\n\0]/.test(p.secret)))) throw new Error('Invalid provider registry')
    if (!Array.isArray(p.disabledModels) || p.disabledModels.some(m => typeof m !== 'string' || !m.trim()) || new Set(p.disabledModels).size !== p.disabledModels.length) throw new Error('Invalid disabled models')
    if (p.baseURL !== undefined) {
      try {
        const url = new URL(p.baseURL)
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error()
      } catch { throw new Error('Invalid provider URL') }
    }
    if (!builtinIds.includes(p.id) && (p.kind !== 'anthropic-compatible' || !p.baseURL)) throw new Error('Custom providers require an Anthropic-compatible URL')
    if (p.id === 'freellm' && (p.kind !== 'anthropic-compatible' || (p.enabled && !p.baseURL))) throw new Error('Custom providers require an Anthropic-compatible URL')
    if ((p.id === 'codex') !== (p.kind === 'codex')) throw new Error('Invalid provider kind')
    ids.add(p.id)
  }
  if (builtinIds.some(id => !ids.has(id))) throw new Error('Built-in providers cannot be removed')
}

function readStored(dir: string, env: NodeJS.ProcessEnv): Provider[] {
  let raw: string
  try { raw = readFileSync(join(dir, 'providers.json'), 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return defaults(env)
    throw error
  }
  const stored = JSON.parse(raw) as Stored
  if (!stored || stored.version !== 1) throw new Error('Unsupported provider registry version')
  if (Array.isArray(stored.providers)) for (const p of stored.providers) {
    if (p && typeof p === 'object' && p.id === 'freellm') {
      const freellm = p as Provider
      freellm.baseURL = nonempty(freellm.baseURL) ?? nonempty(env.FREELLM_BASE_URL) ?? (env.CLAUDE_CODE_LOCAL_PROVIDER === 'freellm' ? nonempty(env.ANTHROPIC_BASE_URL) : undefined)
      freellm.kind = 'anthropic-compatible'
      freellm.quotaEnabled = false
      if (!freellm.models?.length) freellm.models = ['auto']
      if (!Array.isArray(freellm.models)) freellm.models = ['auto']
    }
  }
  if (Array.isArray(stored.providers)) for (const p of stored.providers) {
    if (p && typeof p === 'object' && !Object.prototype.hasOwnProperty.call(p, 'disabledModels')) p.disabledModels = []
  }
  if (Array.isArray(stored.providers) && !stored.providers.some(p => p?.id === 'freellm')) {
    const at = Math.max(stored.providers.findIndex(p => p?.id === 'zai') + 1, stored.providers.length)
    stored.providers.splice(at, 0, freeDefault(env))
  }
  validate(stored.providers)
  return stored.providers
}

function readStoredFull(dir: string, env: NodeJS.ProcessEnv): { providers: Provider[]; defaultModel?: DefaultModel | null } {
  let raw: string
  try { raw = readFileSync(join(dir, 'providers.json'), 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { providers: defaults(env) }
    throw error
  }
  const providers = readStored(dir, env)
  let stored: Stored
  try { stored = JSON.parse(raw) as Stored } catch { throw new Error('Invalid provider registry') }
  if (stored.defaultModel !== undefined && stored.defaultModel !== null && (typeof stored.defaultModel !== 'object' || !('providerId' in stored.defaultModel) || !('model' in stored.defaultModel))) throw new Error('Invalid default model')
  return { providers, defaultModel: stored.defaultModel ?? null }
}
export function readStoredDefaultModel(dir: string, env: NodeJS.ProcessEnv): DefaultModel | null {
  return readStoredFull(dir, env).defaultModel ?? null
}

/** Read effective settings. Explicitly edited connections override the launcher environment. */
export function readProviderRegistry(options: RegistryOptions = {}): Registry {
  const env = options.env ?? process.env
  const dir = directory(options)
  const legacy = legacyEnv(dir)
  const hasStored = existsSync(join(dir, 'providers.json'))
  const stored = readStoredFull(dir, env)
  const providers = stored.providers
  const overrides = readOverrides(dir)
  const keySources: Record<string, string> = {}
  const activeProvider = env.CLAUDE_CODE_LOCAL_PROVIDER
  for (const p of providers) {
    if (p.secret) keySources[p.id] = 'providers.json'
    if (p.id === 'codex') {
      if (env.CLAUDE_CODE_CODEX_MODELS !== undefined) p.models = [...new Set([...p.models, ...env.CLAUDE_CODE_CODEX_MODELS.split(/\s+/).filter(x => /^gpt-[a-z0-9.-]+$/.test(x))])]
      if (!hasStored) p.quotaEnabled = quota(env.CLAUDE_GPT_QUOTA ?? legacy.CLAUDE_GPT_QUOTA, p.quotaEnabled)
    } else if (p.id === 'zai') {
      const defaultURL = envDefaultUrl(p, env, overrides)
      const launcher = activeProvider === 'zai' ? nonempty(env.ANTHROPIC_AUTH_TOKEN) : undefined
      const launcherURL = activeProvider === 'zai' ? nonempty(env.ANTHROPIC_BASE_URL) : undefined
      const storedSecret = p.secret
      const storedURL = p.baseURL
      if (!overrides.zai?.includes('baseURL') && defaultURL) p.baseURL = defaultURL
      if (!overrides.zai?.includes('secret')) {
        const explicit = envDefaultSecret(p, env)
        const legacySecret = !hasStored ? nonempty(legacy.GLM_ZAI_CODING_PLAN_KEY) : undefined
        // Launcher token is tied to its own ANTHROPIC_BASE_URL origin; when an explicit/default URL
        // points elsewhere, the token is sent only if the stored secret belongs to that origin.
        const launcherOK = launcher && (!defaultURL || sameOrigin(launcherURL, p.baseURL))
        const before = p.secret
        p.secret = explicit ?? (launcherOK ? launcher : (defaultURL && !sameOrigin(storedURL, p.baseURL) ? undefined : storedSecret)) ?? legacySecret
        if (p.secret && p.secret !== before) keySources[p.id] = explicit ? 'GLM_ZAI_CODING_PLAN_KEY' : launcherOK ? 'launcher' : legacySecret ? 'legacy env' : 'providers.json'
        else if (p.secret && !keySources[p.id]) keySources[p.id] = 'providers.json'
        else if (p.secret && explicit && explicit === p.secret) keySources[p.id] = 'GLM_ZAI_CODING_PLAN_KEY'
        else if (p.secret && launcherOK && launcher === p.secret) keySources[p.id] = 'launcher'
      }
      const models = [env.GLM_MODEL?.trim(), env.GLM_FAST_MODEL?.trim()].filter((m): m is string => !!m)
      if (!hasStored && models.length) p.models = [...new Set([env.GLM_MODEL?.trim() || 'glm-5.4', env.GLM_FAST_MODEL?.trim() || 'glm-5.3-flash'])]
      else p.models = [...new Set([...p.models, ...models])]
      if (!hasStored) p.quotaEnabled = quota(env.CLAUDE_GLM_QUOTA ?? legacy.CLAUDE_GLM_QUOTA, p.quotaEnabled)
    } else if (p.id === 'freellm') {
      const defaultURL = envDefaultUrl(p, env, overrides)
      const launcher = activeProvider === 'freellm' ? nonempty(env.ANTHROPIC_AUTH_TOKEN) : undefined
      const launcherURL = activeProvider === 'freellm' ? nonempty(env.ANTHROPIC_BASE_URL) : undefined
      const storedSecret = p.secret
      const storedURL = p.baseURL
      if (!overrides.freellm?.includes('baseURL') && defaultURL) p.baseURL = defaultURL
      if (!overrides.freellm?.includes('secret')) {
        const explicit = envDefaultSecret(p, env)
        const launcherOK = launcher && (!defaultURL || sameOrigin(launcherURL, p.baseURL))
        const before = p.secret
        p.secret = explicit ?? (launcherOK ? launcher : (defaultURL && !sameOrigin(storedURL, p.baseURL) ? undefined : storedSecret))
        if (p.secret && p.secret !== before) keySources[p.id] = explicit ? 'LIBRECHAT_FREELLM_API_KEY' : launcherOK ? 'launcher' : 'providers.json'
        else if (p.secret && !keySources[p.id]) keySources[p.id] = 'providers.json'
        else if (p.secret && explicit && explicit === p.secret) keySources[p.id] = 'LIBRECHAT_FREELLM_API_KEY'
        else if (p.secret && launcherOK && launcher === p.secret) keySources[p.id] = 'launcher'
      }
      if (!p.models.length) p.models = ['auto']
      const models = [env.FREELLM_MODEL?.trim(), env.FREELLM_FAST_MODEL?.trim()].filter((m): m is string => !!m)
      if (!hasStored && models.length) p.models = [...new Set([...p.models, ...models])]
      else p.models = [...new Set([...p.models, ...models])]
      if (!hasStored && (nonempty(env.LIBRECHAT_FREELLM_API_KEY) || nonempty(env.ANTHROPIC_AUTH_TOKEN) && activeProvider === 'freellm') && p.baseURL) p.enabled = true
    }
  }
  validate(providers)
  const registry: Registry = { providers, defaultModel: stored.defaultModel ?? null, keySources }
  try { validateDefault(registry) } catch { registry.defaultModel = null }
  return registry
}

export function canUseLegacyProviderKey(id: string, options: RegistryOptions = {}): boolean {
  return !readOverrides(directory(options))[id]?.includes('secret')
}

export function canUseLegacyZaiKey(options: RegistryOptions = {}): boolean {
  return canUseLegacyProviderKey('zai', options)
}

/** Serialize read-modify-write updates across cooperating processes. Callback receives persisted, not environment-overridden, values. */
export async function updateProviderRegistry(update: (registry: Registry) => void, options: RegistryOptions = {}): Promise<Registry> {
  const dir = directory(options)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const lock = join(dir, 'providers.lock')
  const deadline = Date.now() + (options.lockTimeoutMs ?? 5000)
  for (;;) {
    try { mkdirSync(lock, { mode: 0o700 }); break } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if (Date.now() >= deadline) throw new Error('Provider registry lock timeout')
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  }
  let temp: string | undefined
  try {
    // Reject invalid effective environment settings before changing persistent state.
    readProviderRegistry(options)
    const registry: Registry = existsSync(join(dir, 'providers.json'))
      ? { providers: readStored(dir, options.env ?? process.env), defaultModel: readStoredFull(dir, options.env ?? process.env).defaultModel ?? null }
      : readProviderRegistry({ ...options, dataHome: dirname(dir), env: Object.fromEntries(Object.entries(options.env ?? process.env).filter(([key]) => ['CLAUDE_CODE_CODEX_MODELS', 'CLAUDE_GPT_QUOTA', 'CLAUDE_GLM_QUOTA', 'GLM_MODEL', 'GLM_FAST_MODEL', 'FREELLM_BASE_URL', 'LIBRECHAT_FREELLM_API_KEY', 'FREELLM_MODEL', 'FREELLM_FAST_MODEL', 'CLAUDE_CODE_LOCAL_PROVIDER', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'].includes(key))) })
    const codex = registry.providers.find(p => p.id === 'codex')!
    const catalog = (options.env ?? process.env).CLAUDE_CODE_CODEX_MODELS
    if (catalog !== undefined) codex.models = [...new Set([...codex.models, ...catalog.split(/\s+/).filter(x => /^gpt-[a-z0-9.-]+$/.test(x))])]
    const overrides = readOverrides(dir)
    registry.providers = registry.providers.map(p => {
      if (!['zai', 'freellm'].includes(p.id)) return p // legacy freellm remains override-aware as a custom provider
      const mark = (key: string | symbol) => {
        if (key !== 'secret' && key !== 'baseURL') return
        overrides[p.id] = [...new Set<'secret' | 'baseURL'>([...(overrides[p.id] ?? []), key])]
      }
      return new Proxy(p, {
        set(target, key, value) { mark(key); return Reflect.set(target, key, value) },
        deleteProperty(target, key) { mark(key); return Reflect.deleteProperty(target, key) },
      })
    })
    const result = update(registry)
    if (result !== undefined) throw new Error('Registry update callback must be synchronous and return void')
    validate(registry.providers)
    clearDefaultIfUnavailable(registry)
    validateDefault(registry)
    temp = join(dir, `.providers-${randomUUID()}.tmp`)
    const fd = openSync(temp, 'wx', 0o600)
    try { writeFileSync(fd, JSON.stringify({ version: 1, providers: registry.providers, connectionOverrides: overrides, defaultModel: registry.defaultModel ?? null }, null, 2) + '\n'); fsyncSync(fd) } finally { closeSync(fd) }
    renameSync(temp, join(dir, 'providers.json'))
    temp = undefined
    return readProviderRegistry(options)
  } finally {
    if (temp && existsSync(temp)) unlinkSync(temp)
    rmdirSync(lock)
  }
}
