import { readFileSync } from 'node:fs'

const PROVIDERS = {
  zai: { baseURL: 'https://api.z.ai/api/anthropic', key: 'GLM_ZAI_CODING_PLAN_KEY' },
} as const

const MODELS = [
  { provider: 'zai', value: 'glm-5.4', label: 'GLM-5.4', description: 'GLM-5.4 · новейший флагман (ноябрь 2026)' },
  { provider: 'zai', value: 'glm-5.3-flash', label: 'GLM-5.3 Flash', description: 'GLM-5.3 Flash · быстрый, расход квоты в 3 раза ниже' },
] as const

export function getLocalProviderModelOptions() {
  const provider = process.env.CLAUDE_CODE_LOCAL_PROVIDER
  return provider === 'freellm' || provider === 'zai' ? MODELS : []
}

export function getAlternateModelProvider(model: string | undefined) {
  const selected = getLocalProviderModelOptions().find(option => option.value === model)
  if (!selected || selected.provider === process.env.CLAUDE_CODE_LOCAL_PROVIDER) return undefined

  const { baseURL, key } = PROVIDERS[selected.provider]
  let token = process.env[key]
  const keyFile = process.env.CLAUDE_CODE_LOCAL_PROVIDER_ENV_FILE
  if (!token && keyFile) {
    try {
      const prefix = `${key}=`
      token = readFileSync(keyFile, 'utf8')
        .split(/\r?\n/)
        .find(line => line.startsWith(prefix))
        ?.slice(prefix.length)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  if (!token) throw new Error(`Missing credential for ${selected.provider} (${key})`)

  return { baseURL, token }
}
