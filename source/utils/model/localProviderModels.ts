import { readFileSync } from 'node:fs'
import { canUseLegacyProviderKey, readProviderRegistry, type Provider } from './providerRegistry.js'

const prefix = 'local-provider:'
const builtins = new Set(['codex', 'zai', 'freellm'])

// Hex encoding survives model normalization, including IDs containing [1m].
export function encodeLocalProviderModel(provider: string, model: string): string {
  return `${prefix}${Buffer.from(provider, 'utf8').toString('hex')}:${Buffer.from(model, 'utf8').toString('hex')}`
}

export function decodeLocalProviderModel(value: string): { provider: string; model: string } | undefined {
  if (!value.startsWith(prefix)) return undefined
  const match = /^local-provider:((?:[0-9a-f]{2})+):((?:[0-9a-f]{2})+)$/.exec(value)
  if (!match) throw new Error('Invalid local provider model ID')
  const provider = Buffer.from(match[1]!, 'hex').toString('utf8')
  const model = Buffer.from(match[2]!, 'hex').toString('utf8')
  if (encodeLocalProviderModel(provider, model) !== value) throw new Error('Invalid local provider model ID')
  return { provider, model }
}

/** Resolve before using any cache or legacy routing. Never pick between providers. */
export function resolveLocalProviderModel(model: string | undefined): Provider | undefined {
  if (!model) return undefined
  const providers = readProviderRegistry().providers
  const decoded = decodeLocalProviderModel(model)
  if (decoded) {
    const provider = providers.find(p => p.id === decoded.provider)
    if (!provider || !provider.enabled || !provider.models.includes(decoded.model) || provider.disabledModels.includes(decoded.model)) throw new Error(`Local provider model '${model}' is unavailable`)
    return provider
  }
  const matches = providers.filter(p => builtins.has(p.id) && (p.models.includes(model) || p.disabledModels.includes(model)))
  const active = matches.filter(p => p.enabled && p.models.includes(model) && !p.disabledModels.includes(model))
  if (/^(claude-|gpt-)/i.test(model) && active.some(p => p.id !== 'codex')) throw new Error(`Model '${model}' is ambiguous with a built-in model`)
  if (active.length > 1) throw new Error(`Model '${model}' is ambiguous across providers: ${active.map(p => p.id).join(', ')}`)
  if (active.length === 1) return active[0]
  if (matches.length) throw new Error(`Model '${model}' is disabled`)
  return undefined
}

export function assertCodexEnabled(model: string | undefined): void {
  const codex = readProviderRegistry().providers.find(p => p.id === 'codex')
  if (!codex?.enabled || (model && codex.disabledModels.includes(model))) throw new Error('Codex provider or model is disabled')
}

export function getActiveProviderModels(): { provider: Provider; value: string }[] {
  const providers = readProviderRegistry().providers
  const candidates = providers.flatMap(provider => provider.enabled
    ? provider.models.filter(value => !provider.disabledModels.includes(value)).map(value => ({ provider, value }))
    : [])
  return candidates.map(({ provider, value }) => ({ provider, value: builtins.has(provider.id) ? value : encodeLocalProviderModel(provider.id, value) }))
}

export function getLocalProviderModelOptions() {
  return getActiveProviderModels().filter(({ provider }) => provider.kind !== 'codex').map(({ provider, value }) => {
    const model = decodeLocalProviderModel(value)?.model ?? value
    return { provider: provider.id, value, label: model === 'auto' && provider.id === 'freellm' ? 'FreeLLM auto' : model,
      description: `${provider.name} · ${model}` }
  })
}

export function getAlternateModelProvider(model: string | undefined) {
  const provider = resolveLocalProviderModel(model)
  if (!provider || provider.kind === 'codex') return undefined
  if (!provider.baseURL) throw new Error(`Missing base URL for ${provider.id}`)
  let token = provider.secret
  // Preserve the launcher's legacy credential file for built-in providers.
  const key = provider.id === 'zai' ? 'GLM_ZAI_CODING_PLAN_KEY' : provider.id === 'freellm' ? 'LIBRECHAT_FREELLM_API_KEY' : undefined
  const keyFile = process.env.CLAUDE_CODE_LOCAL_PROVIDER_ENV_FILE
  if (!token && key && keyFile && canUseLegacyProviderKey(provider.id)) {
    try {
      token = readFileSync(keyFile, 'utf8').split(/\r?\n/).find(line => line.startsWith(`${key}=`))?.slice(key.length + 1)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  if (!token) throw new Error(`Missing credential for ${provider.id}`)
  return { baseURL: provider.baseURL, token }
}
