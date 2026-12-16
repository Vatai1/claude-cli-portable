// Поиск сессий, в которых выполнялось задание: промпт задания встречается
// среди пользовательских сообщений сессии (для lite-логов — как первый
// промпт). Чистые функции — покрыты taskSessions.test.ts.

import type { LogOption } from '../../types/logs.js'

type AnyMessage = {
  type?: string
  role?: string
  message?: { role?: string; content?: unknown }
}

/** Текст пользовательского сообщения (строка или text-блоки), иначе undefined. */
export function userMessageText(m: AnyMessage): string | undefined {
  const role = m.type ?? m.role ?? m.message?.role
  if (role !== 'user') return undefined
  const content = m.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const text = content
      .filter(
        (b): b is { type: 'text'; text: string } =>
          Boolean(b) && (b as { type?: string }).type === 'text' && typeof (b as { text?: unknown }).text === 'string',
      )
      .map(b => b.text)
      .join('\n')
    return text === '' ? undefined : text
  }
  return undefined
}

/**
 * Сессии, где выполнялось задание с промптом prompt: он встречается среди
 * пользовательских сообщений (lite-логи сверяются по первому промпту —
 * срабатывание в только что запущенном CLI первым сообщением и становится).
 * Свежие сессии первыми.
 */
export function sessionsForTaskPrompt(
  logs: ReadonlyArray<LogOption>,
  prompt: string,
): LogOption[] {
  const needle = prompt.trim()
  if (needle === '') return []
  return logs
    .filter(
      log =>
        log.firstPrompt?.trim() === needle ||
        (log.messages ?? []).some(m => userMessageText(m)?.trim() === needle),
    )
    .sort((a, b) => b.modified.getTime() - a.modified.getTime())
}
