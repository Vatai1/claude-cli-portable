export const CODEX_GATEWAY_URL = 'http://127.0.0.1:18766'
export const CODEX_CATALOG_ERROR = 'Codex model catalog is unavailable. Run update-models.py and restart Claude Code.'

const CODEX_MODEL_ID = /^gpt-[a-z0-9.-]+$/

export function getCodexModelIds(): string[] {
  const ids = (process.env.CLAUDE_CODE_CODEX_MODELS ?? '').split(/\s+/)
  return [...new Set(ids.filter(id => CODEX_MODEL_ID.test(id)))]
}

export function getCodexModelStatus(model: string | undefined) {
  if (!model || process.env.CLAUDE_CODE_CODEX_MODELS === undefined) return undefined

  const ids = getCodexModelIds()
  if (ids.includes(model)) return 'available'
  // Never send an unknown GPT model to the GLM provider.
  if (CODEX_MODEL_ID.test(model.toLowerCase())) {
    return 'catalog-unavailable'
  }
  return undefined
}

export function isCodexGatewayModel(model: string | undefined): boolean {
  return getCodexModelStatus(model) !== undefined
}
