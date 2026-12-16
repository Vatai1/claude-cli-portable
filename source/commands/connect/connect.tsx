import * as React from 'react'
import { useEffect, useState } from 'react'
import { useExitOnCtrlCDWithKeybindings } from '../../hooks/useExitOnCtrlCDWithKeybindings.js'
import { Box, Text, useInput } from '../../ink.js'
import type { LocalJSXCommandCall, LocalJSXCommandOnDone } from '../../types/command.js'
import { CODEX_GATEWAY_URL } from '../../utils/model/codexGateway.js'
import { getProxyFetchOptions } from '../../utils/proxy.js'
import { notifyUsageChange } from '../../components/SubscriptionUsage.js'
import { readProviderRegistry, updateProviderRegistry, type Provider, type Registry } from '../../utils/model/providerRegistry.js'

type Props = { onDone: LocalJSXCommandOnDone }
type ZaiStatus = 'idle' | 'no-key' | 'checking' | 'ok' | 'invalid-key' | 'quota' | 'unreachable' | 'http-error'
type ProviderWithDisabled = Provider & { disabledModels?: string[] }
type Screen = 'providers' | 'provider' | 'models' | 'entry'
type Entry = 'key' | 'url' | 'model' | 'name' | 'new-url' | 'new-models'

const CODEX_MODEL_RE = /^gpt-[a-z0-9.-]+$/
const ZAI_DEFAULT_BASE_URL = 'https://api.z.ai/api/anthropic'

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
  token: string, baseURLValue?: string, modelValue?: string,
): Promise<{ status: ZaiStatus; detail?: string }> {
  const baseURL = (
    baseURLValue || ZAI_DEFAULT_BASE_URL
  ).replace(/\/+$/, '')
  const model = modelValue || 'glm-5.3-flash'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const proxyOptions = getProxyFetchOptions({ forAnthropicAPI: true }) as Record<
      string,
      unknown
    >
    const response = await fetch(`${baseURL}/v1/messages`, {
      method: 'POST',
      redirect: 'error',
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
  const [registry, setRegistry] = useState<Registry | undefined>()
  const [notice, setNotice] = useState<string | undefined>()
  useEffect(() => {
    let active = true
    void (async () => {
      try { const result = await readProviderRegistry(); if (active) setRegistry(result) }
      catch (error) { if (active) setNotice(`Ошибка реестра: ${String(error)}`) }
    })()
    return () => { active = false }
  }, [])
  const [screen, setScreen] = useState<Screen>('providers')
  const [providerId, setProviderId] = useState('')
  const [cursor, setCursor] = useState(0)
  const [entry, setEntry] = useState<Entry>('key')
  const [draft, setDraft] = useState('')
  const [newName, setNewName] = useState('')
  const [newURL, setNewURL] = useState('')
  const [busy, setBusy] = useState(false)
  const [zai, setZai] = useState<{ status: ZaiStatus; detail?: string }>({ status: 'idle' })
  const provider = registry?.providers.find(p => p.id === providerId) as ProviderWithDisabled | undefined
  const close = () => onDone('Connect закрыт', { display: 'system' })
  useExitOnCtrlCDWithKeybindings(close)

  const save = async (change: (registry: Registry) => void, message: string) => {
    setBusy(true)
    try {
      const updated = await updateProviderRegistry(change)
      setRegistry(updated)
      setNotice(message)
      notifyUsageChange()
    } catch (error) { setNotice(`Ошибка сохранения: ${String(error)}`) }
    finally { setBusy(false) }
  }
  const changeProvider = (change: (p: ProviderWithDisabled) => void, message = 'Сохранено') => {
    void save(reg => {
      const p = reg.providers.find(item => item.id === providerId) as ProviderWithDisabled | undefined
      if (!p) throw new Error('Провайдер не найден')
      change(p)
    }, message)
  }
  const startEntry = (type: Entry, value = '') => { setEntry(type); setDraft(value); setScreen('entry') }
  const submit = (value: string) => {
    const v = value.trim()
    if (entry === 'name') {
      if (!v) { setNotice('Введите название'); return }
      setNewName(v); startEntry('new-url'); return
    }
    if (entry === 'new-url') {
      if (!v) { setNotice('Введите URL'); return }
      setNewURL(v); startEntry('new-models'); return
    }
    if (entry === 'new-models') {
      const models = [...new Set(v.split(/[\s,]+/).filter(Boolean))]
      if (!models.length) { setNotice('Введите хотя бы одну модель'); return }
      const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      void save(reg => { reg.providers.push({ id, name: newName, kind: 'anthropic-compatible', enabled: true, baseURL: newURL, models, disabledModels: [], quotaEnabled: false }) }, 'Провайдер добавлен')
      setScreen('providers'); setCursor(0); return
    }
    if (entry === 'model') {
      if (!v || /\s/.test(v)) { setNotice('Введите один идентификатор модели без пробелов'); return }
      changeProvider(p => { if (p.models.includes(v)) throw new Error('Модель уже существует'); p.models.push(v) })
      setScreen('models'); return
    }
    if (entry === 'key') {
      changeProvider(p => { if (v) p.secret = v; else delete p.secret }, 'Ключ сохранён')
      setZai({ status: 'idle' })
    } else changeProvider(p => { if (v) p.baseURL = v; else delete p.baseURL }, 'URL сохранён')
    setDraft(''); setScreen('provider')
  }
  const builtin = provider ? ['codex', 'zai', 'freellm'].includes(provider.id) : false
  const keySource = provider ? registry?.keySources?.[provider.id] : undefined
  const providerItems = provider ? [
    `Включён: ${provider.enabled ? 'да' : 'нет'}`,
    `Ключ: ${provider.secret ? `••••••••${keySource ? ` (${keySource})` : ''}` : 'не задан'}`,
    `URL: ${provider.baseURL || 'не задан'}`,
    `Модели: ${provider.models.length}`,
    ...(['codex', 'zai'].includes(provider.id) ? [`Квоты: ${provider.quotaEnabled ? 'вкл' : 'выкл'}`] : provider.id === 'freellm' ? ['Квоты: не поддерживается'] : []),
    ...(provider.id === 'codex' ? ['Обновить каталог Codex'] : []),
    ...(provider.id === 'zai' ? [`Проверить Z.ai: ${zaiStatusLabel(zai.status, zai.detail).text}`] : []),
    ...(!builtin ? ['Удалить провайдера'] : []),
  ] : []
  const items = screen === 'providers' ? [...(registry?.providers.map(p => `${p.name} · ${p.enabled ? 'вкл' : 'выкл'}`) ?? []), 'Добавить провайдера'] : screen === 'provider' ? providerItems : screen === 'models' ? [...(provider?.models.map(m => `${provider.disabledModels?.includes(m) ? '○' : '●'} ${m}${registry?.defaultModel?.providerId === provider?.id && registry.defaultModel?.model === m ? ' ★' : ''}`) ?? []), 'Добавить модель'] : []

  useInput((input, key) => {
    if (busy) return
    if (screen === 'entry') {
      if (key.escape) { setDraft(''); setScreen(entry === 'model' ? 'models' : entry === 'name' || entry === 'new-url' || entry === 'new-models' ? 'providers' : 'provider'); return }
      if (key.return) { submit(draft); return }
      if (key.backspace || key.delete) { setDraft(d => d.slice(0, -1)); return }
      if (key.ctrl || key.meta || key.tab) return
      if (input) {
        const clean = input.replace(/[\x00-\x1f\x7f]/g, '')
        if (/[\r\n]/.test(input)) submit(draft + clean)
        else setDraft(d => d + clean)
      }
      return
    }
    if (key.escape) { if (screen === 'providers') close(); else { setScreen(screen === 'models' ? 'provider' : 'providers'); setCursor(0) }; return }
    if (key.upArrow || key.downArrow) { if (items.length) setCursor(c => (c + (key.upArrow ? -1 : 1) + items.length) % items.length); return }
    if (screen === 'models' && provider && (input === 'd' || input === 'D') && cursor < provider.models.length) {
      const model = provider.models[cursor]!
      if (provider.disabledModels?.includes(model)) { setNotice('Включите модель, чтобы сделать её дефолтной'); return }
      void save(reg => {
        if (reg.defaultModel?.providerId === providerId && reg.defaultModel?.model === model) reg.defaultModel = null
        else reg.defaultModel = { providerId, model }
      }, 'Дефолтная модель обновлена')
      return
    }
    if (screen === 'models' && provider && (input === '[' || input === ']') && cursor < provider.models.length) {
      const index = cursor, next = index + (input === '[' ? -1 : 1)
      if (next < 0 || next >= provider.models.length) return
      const model = provider.models[index]!
      changeProvider(p => { const from = p.models.indexOf(model); const to = from + (input === '[' ? -1 : 1); if (from < 0 || to < 0 || to >= p.models.length) throw new Error('Порядок моделей изменился'); [p.models[from], p.models[to]] = [p.models[to]!, p.models[from]!] })
      setCursor(next); return
    }
    if (!key.return && input !== ' ') return
    if (screen === 'providers') {
      const selected = registry?.providers[cursor]
      if (selected) { setProviderId(selected.id); setScreen('provider'); setCursor(0) }
      else startEntry('name')
      return
    }
    if (!provider) return
    if (screen === 'models') {
      const model = provider.models[cursor]
      if (!model) { startEntry('model'); return }
      changeProvider(p => { if (!p.models.includes(model)) p.models.push(model); const disabled = p.disabledModels ?? []; p.disabledModels = disabled.includes(model) ? disabled.filter(m => m !== model) : [...disabled, model] })
      return
    }
    const item = providerItems[cursor]
    if (cursor === 0) changeProvider(p => { p.enabled = !p.enabled })
    else if (cursor === 1) startEntry('key')
    else if (cursor === 2) startEntry('url', provider.baseURL ?? '')
    else if (cursor === 3) { setScreen('models'); setCursor(0) }
    else if (item?.startsWith('Квоты:')) changeProvider(p => { p.quotaEnabled = !p.quotaEnabled })
    else if (item === 'Обновить каталог Codex') {
      setBusy(true)
      void (async () => {
        try {
          const ids = await fetchGatewayModelIds()
          if (!ids.length) throw new Error('Шлюз не вернул модели')
          await save(reg => {
            const p = reg.providers.find(x => x.id === 'codex') as ProviderWithDisabled | undefined
            if (!p) throw new Error('Codex не найден')
            p.models = [...new Set([...p.models, ...ids])]
          }, `Каталог обновлён: ${ids.length} моделей`)
        } catch (error) { setNotice(`Ошибка обновления каталога: ${String(error)}`) }
        finally { setBusy(false) }
      })()
    } else if (item?.startsWith('Проверить Z.ai:')) {
      if (!provider.secret) { setZai({ status: 'no-key' }); return }
      setBusy(true); setZai({ status: 'checking' })
      void testZaiProvider(provider.secret, provider.baseURL, provider.models.find(m => !provider.disabledModels?.includes(m))).then(setZai).finally(() => setBusy(false))
    } else if (item === 'Удалить провайдера') {
      void save(reg => { const i = reg.providers.findIndex(p => p.id === providerId); if (i < 0 || ['codex', 'zai', 'freellm'].includes(providerId)) throw new Error('Нельзя удалить провайдера'); reg.providers.splice(i, 1) }, 'Провайдер удалён')
      setScreen('providers'); setCursor(0)
    }
  })
  const prompt: Record<Entry, string> = { key: 'Ключ (пусто — удалить)', url: 'URL', model: 'ID модели', name: 'Название провайдера', 'new-url': 'Anthropic-compatible URL', 'new-models': 'Модели через пробел или запятую' }
  return <Box flexDirection="column" paddingX={1}>
    <Text bold>Connect · {screen === 'providers' ? 'провайдеры' : screen === 'entry' && ['name', 'new-url', 'new-models'].includes(entry) ? (newName || 'новый провайдер') : provider?.name ?? 'новый провайдер'}</Text>
    {screen === 'entry' ? <Text>{prompt[entry]}: {entry === 'key' ? '•'.repeat(draft.length) : draft}</Text> : items.map((item, i) => <Text key={i}>{i === cursor ? '› ' : '  '}{item}</Text>)}
    {notice && <Text color="permission">{notice}</Text>}
    <Text dimColor>{busy ? 'Выполняется…' : screen === 'entry' ? 'Enter — сохранить · Esc — отмена' : screen === 'models' ? '↑/↓ выбор · Space вкл/выкл · D дефолт · [ / ] переместить · Enter добавить · Esc назад' : '↑/↓ выбор · Enter/Space открыть или переключить · Esc назад'}</Text>
  </Box>
}

export const call: LocalJSXCommandCall = onDone => Promise.resolve(<Connect onDone={onDone} />)
