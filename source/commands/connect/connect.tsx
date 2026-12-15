import * as React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { useExitOnCtrlCDWithKeybindings } from '../../hooks/useExitOnCtrlCDWithKeybindings.js'
import { Box, Text, useInput } from '../../ink.js'
import type { LocalJSXCommandCall, LocalJSXCommandOnDone } from '../../types/command.js'
import { CODEX_GATEWAY_URL, getCodexModelIds } from '../../utils/model/codexGateway.js'
import { isHotkey } from '../../utils/hotkey.js'
import { getProxyFetchOptions } from '../../utils/proxy.js'

const KEY_ENV_PREFIX = 'GLM_ZAI_CODING_PLAN_KEY='

/** Local env file read by the launcher on every start (mode 0600). */
function getEnvFilePath(): string {
  return join(
    process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'),
    'claude-cli-portable',
    'env',
  )
}

function isKeyPersisted(): boolean {
  try {
    return readFileSync(getEnvFilePath(), 'utf8')
      .split(/\r?\n/)
      .some(line => line.startsWith(KEY_ENV_PREFIX) && line.slice(KEY_ENV_PREFIX.length).trim() !== '')
  } catch {
    return false
  }
}

/** Persist the key the same way the launcher reads it: temp file + rename. */
function persistKey(key: string): string | undefined {
  let tmp: string | undefined
  try {
    const path = getEnvFilePath()
    mkdirSync(dirname(path), { recursive: true })
    tmp = join(dirname(path), `.env-${process.pid}-${Date.now()}`)
    writeFileSync(tmp, `${KEY_ENV_PREFIX}${key}\n`, { mode: 0o600, flag: 'wx' })
    renameSync(tmp, path)
    return undefined
  } catch (error) {
    // Не оставляем осиротевший tmp-файл, если rename не прошёл.
    if (tmp !== undefined) {
      try {
        rmSync(tmp, { force: true })
      } catch {
        // очистка best-effort
      }
    }
    const message = (error as Error).message
    if (/EACCES|EPERM/.test(message)) {
      return `${message} — нет прав: проверьте владельца каталога (CLI запускали под root? см. README)`
    }
    return message
  }
}

type Props = {
  onDone: LocalJSXCommandOnDone
}

type GatewayStatus = 'checking' | 'up' | 'down'
type ZaiStatus =
  | 'idle'
  | 'no-key'
  | 'checking'
  | 'ok'
  | 'invalid-key'
  | 'quota'
  | 'unreachable'
  | 'http-error'
type Mode = 'view' | 'key-entry'

const CODEX_MODEL_RE = /^gpt-[a-z0-9.-]+$/
const ZAI_DEFAULT_BASE_URL = 'https://api.z.ai/api/anthropic'

function getModelsFilePath(): string {
  return (
    process.env.CODEX_MODELS_FILE ??
    join(
      process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'),
      'claude-cli-portable',
      'models.txt',
    )
  )
}

/** Fetch the GPT model catalog from the local Codex gateway (mux). */
async function fetchGatewayModelIds(timeoutMs = 4000): Promise<string[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${CODEX_GATEWAY_URL}/v1/models?provider=codex`, {
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const payload = (await response.json()) as { data?: Array<{ id?: unknown }> }
    const ids = [
      ...new Set(
        (payload.data ?? [])
          .map(item => String(item.id))
          .filter(id => CODEX_MODEL_RE.test(id)),
      ),
    ]
    ids.sort()
    return ids
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Minimal request against the Anthropic-compatible endpoint to verify
 * connectivity and key validity. Costs at most 1 token of quota.
 */
async function testZaiProvider(
  token: string,
): Promise<{ status: ZaiStatus; detail?: string }> {
  const baseURL = (
    process.env.ANTHROPIC_BASE_URL || ZAI_DEFAULT_BASE_URL
  ).replace(/\/+$/, '')
  const model = process.env.ANTHROPIC_SMALL_FAST_MODEL || 'glm-5.3-flash'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const proxyOptions = getProxyFetchOptions({ forAnthropicAPI: true }) as Record<
      string,
      unknown
    >
    const response = await fetch(`${baseURL}/v1/messages`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'OK' }],
      }),
      ...proxyOptions,
    } as RequestInit)
    if (response.ok) return { status: 'ok' }
    // Surface the provider's own message: 429 may mean quota, no balance,
    // or no subscription — the body tells them apart.
    let providerMessage: string | undefined
    try {
      const payload = (await response.json()) as {
        error?: { message?: string; code?: string | number }
      }
      if (payload.error?.message) {
        providerMessage = String(payload.error.message)
          // Drop the trailing bracketed request id, keep the reason.
          .replace(/\]\[[0-9a-zA-Z-]{12,}\]?\s*$/, ']')
          .slice(0, 200)
      }
    } catch {
      // Non-JSON error body — status code is all we have.
    }
    if (response.status === 401 || response.status === 403)
      return { status: 'invalid-key', detail: providerMessage }
    if (response.status === 429) return { status: 'quota', detail: providerMessage }
    return {
      status: 'http-error',
      detail: providerMessage ?? `HTTP ${response.status}`,
    }
  } catch {
    return { status: 'unreachable' }
  } finally {
    clearTimeout(timer)
  }
}

/** Persist the catalog the same way update-models.py does: temp file + rename. */
function persistCatalog(ids: string[]): string | undefined {
  try {
    const path = getModelsFilePath()
    mkdirSync(dirname(path), { recursive: true })
    const tmp = join(dirname(path), `.models-${process.pid}-${Date.now()}`)
    writeFileSync(tmp, `${ids.join('\n')}\n`, { mode: 0o600, flag: 'wx' })
    renameSync(tmp, path)
    return undefined
  } catch (error) {
    return (error as Error).message
  }
}

function zaiStatusLabel(
  status: ZaiStatus,
  detail?: string,
): { text: string; color: 'success' | 'error' | undefined } {
  switch (status) {
    case 'ok':
      return { text: 'работает', color: 'success' }
    case 'invalid-key':
      return {
        text: detail ? `ключ отклонён · ${detail}` : 'ключ отклонён (401/403)',
        color: 'error',
      }
    case 'quota':
      return {
        text: detail ? `HTTP 429 · ${detail}` : 'HTTP 429 · квота или лимит',
        color: 'error',
      }
    case 'unreachable':
      return { text: 'endpoint недоступен', color: 'error' }
    case 'http-error':
      return { text: `ошибка: ${detail ?? 'неизвестно'}`, color: 'error' }
    case 'no-key':
      return { text: 'ключ не задан', color: 'error' }
    case 'checking':
      return { text: 'проверяется…', color: undefined }
    default:
      return { text: 'не проверялось', color: undefined }
  }
}

export function Connect({ onDone }: Props): React.ReactNode {
  const [mode, setMode] = useState<Mode>('view')
  const [keyDraft, setKeyDraft] = useState('')
  const [gateway, setGateway] = useState<{ status: GatewayStatus; ids: string[] }>({
    status: 'checking',
    ids: [],
  })
  const [zai, setZai] = useState<{ status: ZaiStatus; detail?: string }>({
    status: 'idle',
  })
  const [notice, setNotice] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [keyUpdatedAt, setKeyUpdatedAt] = useState<string | undefined>()

  const close = useCallback(() => {
    onDone('Connect закрыт', { display: 'system' })
  }, [onDone])

  useExitOnCtrlCDWithKeybindings(close)

  const checkGateway = useCallback(async () => {
    setGateway({ status: 'checking', ids: [] })
    try {
      const ids = await fetchGatewayModelIds()
      setGateway({ status: 'up', ids })
    } catch {
      setGateway({ status: 'down', ids: [] })
    }
  }, [])

  useEffect(() => {
    void checkGateway()
  }, [checkGateway])

  const refreshCatalog = useCallback(async () => {
    setBusy(true)
    setNotice(undefined)
    try {
      const ids = await fetchGatewayModelIds()
      setGateway({ status: 'up', ids })
      if (ids.length === 0) {
        setNotice('Шлюз доступен, но GPT-моделей не вернул; каталог не изменён')
        return
      }
      process.env.CLAUDE_CODE_CODEX_MODELS = ids.join(' ')
      const persistError = persistCatalog(ids)
      setNotice(
        persistError
          ? `Каталог обновлён в сессии (${ids.length} моделей), но файл не записан: ${persistError}`
          : `Каталог GPT обновлён: ${ids.length} моделей — доступны сразу и в /model`,
      )
    } catch {
      setGateway({ status: 'down', ids: [] })
      setNotice('Шлюз недоступен — GPT-запросы не пройдут. Перезапустите launcher или ./mux-start')
    } finally {
      setBusy(false)
    }
  }, [])

  const runTests = useCallback(async () => {
    setBusy(true)
    setNotice(undefined)
    void checkGateway()
    const token = process.env.ANTHROPIC_AUTH_TOKEN || process.env.GLM_ZAI_CODING_PLAN_KEY || ''
    if (!token) {
      setZai({ status: 'no-key' })
    } else {
      setZai({ status: 'checking' })
      setZai(await testZaiProvider(token))
    }
    setBusy(false)
  }, [checkGateway])

  const confirmKey = useCallback(
    (value: string) => {
      const trimmed = value.trim()
      if (trimmed) {
        // ANTHROPIC_AUTH_TOKEN drives requests; the source var keeps
        // getAlternateModelProvider() consistent. The env file makes the
        // key survive future launches (the launcher reads it).
        process.env.GLM_ZAI_CODING_PLAN_KEY = trimmed
        process.env.ANTHROPIC_AUTH_TOKEN = trimmed
        setZai({ status: 'idle' })
        const persistError = persistKey(trimmed)
        setNotice(
          persistError
            ? `Ключ применён для сессии, но не сохранён в файл: ${persistError}`
            : 'Ключ Z.ai сохранён и применён · нажмите t для проверки',
        )
        setKeyUpdatedAt(new Date().toLocaleTimeString())
      } else {
        setNotice('Введён пустой ключ — ничего не изменено')
      }
      setKeyDraft('')
      setMode('view')
    },
    [],
  )

  useInput(
    (input, key) => {
      if (mode === 'key-entry') {
        if (key.escape) {
          setKeyDraft('')
          setMode('view')
          return
        }
        if (key.return) {
          confirmKey(keyDraft)
          return
        }
        if (key.backspace || key.delete) {
          setKeyDraft(draft => draft.slice(0, -1))
          return
        }
        if (key.ctrl || key.meta || key.tab) return
        if (input) {
          // Pasted text may arrive as one event, possibly with a trailing
          // newline — treat that as Enter, like a terminal prompt would.
          const containsReturn = /[\r\n]/.test(input)
          const cleaned = input.replace(/[\x00-\x1f\x7f]/g, '')
          if (containsReturn) {
            confirmKey(keyDraft + cleaned)
          } else if (cleaned) {
            setKeyDraft(draft => draft + cleaned)
          }
        }
        return
      }
      if (key.escape) {
        close()
        return
      }
      if (busy || key.return || key.ctrl || key.meta || key.tab) return
      if (isHotkey(input, 'r')) void refreshCatalog()
      else if (isHotkey(input, 't')) void runTests()
      else if (isHotkey(input, 'k')) {
        setKeyDraft('')
        setMode('key-entry')
      } else if (isHotkey(input, 'q')) close()
    },
    { isActive: true },
  )

  const hasZaiKey = Boolean(
    process.env.ANTHROPIC_AUTH_TOKEN || process.env.GLM_ZAI_CODING_PLAN_KEY,
  )
  const keyPersisted = isKeyPersisted()
  const keyLabel = !hasZaiKey
    ? 'не задан'
    : keyPersisted
      ? 'задан (сохранён)'
      : 'задан (не сохранён)'
  const zaiBase = process.env.ANTHROPIC_BASE_URL || ZAI_DEFAULT_BASE_URL
  const mainModel = process.env.ANTHROPIC_MODEL || 'glm-5.4'
  const fastModel = process.env.ANTHROPIC_SMALL_FAST_MODEL || 'glm-5.3-flash'
  const codexIds = getCodexModelIds()
  const catalogDefined = process.env.CLAUDE_CODE_CODEX_MODELS !== undefined
  const zaiStatus = zaiStatusLabel(zai.status, zai.detail)

  const gatewayLine =
    gateway.status === 'checking'
      ? { text: 'проверяется…', color: undefined as 'success' | 'error' | undefined }
      : gateway.status === 'up'
        ? {
            text: `доступен${gateway.ids.length > 0 ? ` · ${gateway.ids.length} GPT-моделей` : ''}`,
            color: 'success' as const,
          }
        : { text: 'недоступен — перезапустите launcher или ./mux-start', color: 'error' as const }

  const preview =
    codexIds.length > 6
      ? `${codexIds.slice(0, 6).join(', ')} … и ещё ${codexIds.length - 6}`
      : codexIds.length > 0
        ? codexIds.join(', ')
        : 'пуст'

  return (
    <Box flexDirection="column" paddingX={1} gap={1}>
      <Text bold>Connect · модели и провайдеры</Text>

      <Box flexDirection="column" marginLeft={2}>
        <Text bold>Z.ai (GLM)</Text>
        <Text dimColor> └ endpoint: {zaiBase}</Text>
        <Text dimColor>
          {' '}
          └ модели: {mainModel} (основная) · {fastModel} (быстрая)
        </Text>
        <Text>
          {' '}
          └ ключ: {keyLabel}
          {keyUpdatedAt ? ` (обновлён ${keyUpdatedAt})` : ''}
        </Text>
        <Text>
          {' '}
          └ проверка:{' '}
          <Text color={zaiStatus.color}>{zaiStatus.text}</Text>
        </Text>
      </Box>

      <Box flexDirection="column" marginLeft={2}>
        <Text bold>Codex gateway (GPT)</Text>
        <Text dimColor> └ endpoint: {CODEX_GATEWAY_URL}</Text>
        <Text>
          {' '}
          └ шлюз: <Text color={gatewayLine.color}>{gatewayLine.text}</Text>
        </Text>
        <Text dimColor>
          {' '}
          └ каталог: {catalogDefined ? preview : 'не загружен (переменная не задана)'}
        </Text>
      </Box>

      {notice && (
        <Box marginLeft={2}>
          <Text color="permission">{notice}</Text>
        </Box>
      )}

      {mode === 'key-entry' ? (
        <Box marginLeft={2}>
          <Text>Ключ Z.ai: </Text>
          <Text>{'•'.repeat(keyDraft.length)}</Text>
          <Text dimColor> [enter — применить · esc — отмена]</Text>
        </Box>
      ) : (
        <Box marginLeft={2}>
          <Text dimColor>
            {busy ? 'выполняется…' : '[r] каталог GPT · [t] проверить · [k] ключ Z.ai · [esc] закрыть'}
          </Text>
        </Box>
      )}
    </Box>
  )
}

export const call: LocalJSXCommandCall = onDone =>
  Promise.resolve(<Connect onDone={onDone} />)
