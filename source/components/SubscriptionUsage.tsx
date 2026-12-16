import React, { useEffect, useState } from 'react'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { useTerminalSize } from '../hooks/useTerminalSize.js'
import { Text } from '../ink.js'
import { canUseLegacyZaiKey, readProviderRegistry } from '../utils/model/providerRegistry.js'

type Provider = 'GPT' | 'GLM'
type WindowUsage = { percent: number; reset: number }
type Usage = { five?: WindowUsage; week?: WindowUsage }

async function request(url: string, headers: Record<string, string>, proxy?: string) {
  const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}`)
  if (lines.some(line => /[\r\n]/.test(line))) throw new Error('Некорректный заголовок')
  // При NO_PROXY=* отдельный прокси GPT требует явного сброса исключений.
  const args = ['-q', '-fs', '--max-time', '8', '-H', '@-', url]
  if (proxy) args.push('--proxy', proxy, '--noproxy', '')
  const body = await new Promise<string>((resolve, reject) => {
    const child = execFile('curl', args, { encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error('Нет данных'))
      else resolve(stdout)
    })
    child.stdin?.on('error', reject)
    child.stdin?.end(lines.join('\n') + '\n')
  })
  return JSON.parse(body)
}

export async function fetchUsage(provider: Provider): Promise<Usage> {
  const usage: Usage = {}
  function add(seconds: number, percent: number, reset: number) {
    if (!Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isFinite(reset)) return
    const value = { percent: Math.round(percent), reset }
    if (seconds === 18000) usage.five = value
    if (seconds === 604800) usage.week = value
  }
  if (provider === 'GPT') {
    const path = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'auth.json')
    const { tokens } = JSON.parse(await readFile(path, 'utf8'))
    if (!tokens?.access_token) throw new Error('Нет входа')
    const headers: Record<string, string> = { Authorization: `Bearer ${tokens.access_token}` }
    if (tokens.account_id) headers['ChatGPT-Account-Id'] = tokens.account_id
    const { rate_limit } = await request('https://chatgpt.com/backend-api/wham/usage', headers, process.env.CLAUDE_GPT_QUOTA_PROXY)
    for (const w of [rate_limit.primary_window, rate_limit.secondary_window]) {
      if (w) add(w.limit_window_seconds, w.used_percent, w.reset_at * 1000)
    }
  } else {
    let key = readProviderRegistry().providers.find(p => p.id === 'zai')?.secret
    const file = process.env.CLAUDE_CODE_LOCAL_PROVIDER_ENV_FILE
    if (!key && file && canUseLegacyZaiKey()) key = (await readFile(file, 'utf8')).match(/^GLM_ZAI_CODING_PLAN_KEY=(.+)$/m)?.[1].trim()
    if (!key) throw new Error('Нет ключа')
    const { data } = await request('https://api.z.ai/api/monitor/usage/quota/limit', { Authorization: key })
    for (const w of data.limits) {
      if (!['CREDIT_LIMIT', 'TOKENS_LIMIT'].includes(w.type)) continue
      if (w.unit === 3 && w.number === 5) add(18000, w.percentage, w.nextResetTime)
      if (w.unit === 6 && w.number === 1) add(604800, w.percentage, w.nextResetTime)
    }
  }
  if (!usage.five && !usage.week) throw new Error('Нет квот')
  return usage
}

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit' })

function meter(label: string, value: WindowUsage | undefined, width: number) {
  const weekly = label === '7д'
  const valid = value && value.reset > Date.now()
  const percent = valid ? value.percent : 0
  const filled = Math.round(percent / 10)
  const bar = !valid ? '░'.repeat(10) : '█'.repeat(filled) + '░'.repeat(10 - filled)
  const showTime = width >= (weekly ? 44 : 33)
  const showClock = weekly && width >= 50
  const showPercent = valid && width >= 22
  const stamp = !valid ? '—' : weekly ? date.format(value.reset) + (showClock ? ` ${clock.format(value.reset)}` : '') : clock.format(value.reset)
  return <Text>{label} {`${bar} ${showPercent ? `${percent}%` : ''}`.padEnd(16)}{showTime ? ` │ ↻ ${stamp.padEnd(showClock ? 11 : 5)}` : ''}</Text>
}

export type QuotaProvider = {
  id: Provider
  label: string
  envKey: string
}

export const QUOTA_PROVIDERS: QuotaProvider[] = [
  { id: 'GPT', label: 'Codex gateway (GPT)', envKey: 'CLAUDE_GPT_QUOTA' },
  { id: 'GLM', label: 'Z.ai (GLM)', envKey: 'CLAUDE_GLM_QUOTA' },
]

const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function quotaEnabled(key: string) {
  return !['0', 'off', 'false', 'no'].includes((process.env[key] ?? '').trim().toLowerCase())
}

function providerQuotaEnabled(provider: Provider) {
  try {
    const id = provider === 'GPT' ? 'codex' : 'zai'
    const settings = readProviderRegistry().providers.find(p => p.id === id)
    return !!settings && settings.enabled && settings.quotaEnabled
  } catch {
    // Do not poll when the provider configuration cannot be read safely.
    return false
  }
}

let usageRevision = 0
export function notifyUsageChange() {
  usageRevision++
  for (const listener of listeners) listener()
}

export function SubscriptionUsage({ id: provider }: QuotaProvider) {
  const { columns } = useTerminalSize()
  const [usage, setUsage] = useState<Usage | null>()
  const revision = React.useSyncExternalStore(subscribe, () => usageRevision)
  const enabled = providerQuotaEnabled(provider)
  useEffect(() => {
    if (!enabled) { setUsage(null); return }
    let active = true
    let sequence = 0
    setUsage(undefined)
    async function refresh() {
      const current = ++sequence
      const next = await fetchUsage(provider).catch(() => null)
      if (active && current === sequence) setUsage(next)
    }
    void refresh()
    const timer = setInterval(refresh, 60000)
    return () => { active = false; clearInterval(timer) }
  }, [provider, enabled, revision])
  if (!enabled) return null
  const width = columns - 6
  if (usage === null) return null
  return <Text dimColor wrap="truncate">{provider.padStart(width >= 34 ? 4 : 3)} │ {usage ? <>{meter('5ч', usage.five, width)} │ {meter('7д', usage.week, width)}</> : '…'}</Text>
}
