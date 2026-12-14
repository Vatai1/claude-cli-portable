// Персистентная настройка фича-флагов OSS (CLAUDE_OSS_FEATURES) для launcher.
// Файл features хранит одну строку "CLAUDE_OSS_FEATURES=FLAG1,FLAG2" — launcher
// читает её при старте, если переменная окружения не задана (окружение
// приоритетно, как с ключом GLM в env-файле). Отдельный файл, а не env:
// /connect перезаписывает env-файл целиком при сохранении ключа.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const TRIGGERS_FLAG = 'AGENT_TRIGGERS'

const FEATURES_LINE_PREFIX = 'CLAUDE_OSS_FEATURES='

/** Path to the features file read by the launcher on every start (mode 0600). */
export function getFeaturesFilePath(): string {
  return join(
    process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'),
    'claude-cli-portable',
    'features',
  )
}

/** Read the persisted flags value (undefined when the file or line is missing). */
export function readPersistedFeatures(): string | undefined {
  try {
    const raw = readFileSync(getFeaturesFilePath(), 'utf8')
    const line = raw
      .split(/\r?\n/)
      .find(l => l.startsWith(FEATURES_LINE_PREFIX))
    if (!line) return undefined
    return line.slice(FEATURES_LINE_PREFIX.length).trim()
  } catch {
    return undefined
  }
}

/** Persist the value atomically (temp file + rename), like /connect persistKey. */
export function persistFeatures(value: string): string | undefined {
  let tmp: string | undefined
  try {
    const path = getFeaturesFilePath()
    mkdirSync(dirname(path), { recursive: true })
    tmp = join(dirname(path), `.features-${process.pid}-${Date.now()}`)
    writeFileSync(tmp, `${FEATURES_LINE_PREFIX}${value}\n`, { mode: 0o600, flag: 'wx' })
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

function splitFlags(value: string): string[] {
  return value
    .split(',')
    .map(s => s.trim().toUpperCase())
    .filter(Boolean)
}

/** Toggle one flag token inside a comma-separated flags value. */
export function toggleFlag(value: string, flag: string): string {
  const target = flag.toUpperCase()
  const parts = splitFlags(value)
  const has = parts.includes(target)
  const next = has ? parts.filter(p => p !== target) : [...parts, target]
  return next.join(',')
}

/** Whether a comma-separated flags value contains the flag. */
export function hasFlag(value: string, flag: string): boolean {
  return splitFlags(value).includes(flag.toUpperCase())
}
