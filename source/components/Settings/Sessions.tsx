// Вкладка «Chats» меню настроек (/config): список сохранённых сессий текущего
// проекта; Enter проваливается в выбранный чат через context.resume — тот же
// механизм, что у /resume.

import * as React from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { UUID } from 'crypto'
import { getOriginalCwd, getSessionId } from '../../bootstrap/state.js'
import type { CommandResultDisplay, LocalJSXCommandContext } from '../../commands.js'
import { filterResumableSessions } from '../../commands/resume/resume.js'
import { LogSelector } from '../LogSelector.js'
import { Spinner } from '../Spinner.js'
import { Box, Text } from '../../ink.js'
import type { LogOption } from '../../types/logs.js'
import { logError } from '../../utils/log.js'
import {
  getSessionIdFromLog,
  isLiteLog,
  loadFullLog,
  loadSameRepoMessageLogs,
} from '../../utils/sessionStorage.js'
import { getWorktreePaths } from '../../utils/getWorktreePaths.js'
import { validateUuid } from '../../utils/uuid.js'

type Props = {
  context: LocalJSXCommandContext
  onClose: (result?: string, options?: { display?: CommandResultDisplay }) => void
  /** Высота контента вкладки — список вписывается в прокрутку диалога. */
  maxHeight: number
}

export function Sessions({ context, onClose, maxHeight }: Props): React.ReactNode {
  const [logs, setLogs] = useState<LogOption[] | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [resuming, setResuming] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const paths = await getWorktreePaths(getOriginalCwd())
        const all = await loadSameRepoMessageLogs(paths)
        if (!cancelled) setLogs(filterResumableSessions(all, getSessionId()))
      } catch (e) {
        logError(e as Error)
        if (!cancelled) setError('Не удалось загрузить список чатов')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const handleSelect = useCallback(
    async (log: LogOption) => {
      const sessionId = validateUuid(getSessionIdFromLog(log)) as UUID | null
      if (!sessionId) {
        onClose('Не удалось открыть чат', { display: 'system' })
        return
      }
      const fullLog = isLiteLog(log) ? await loadFullLog(log) : log
      setResuming(true)
      try {
        // Тот же путь, что у /resume: REPL подменяет состояние на выбранную сессию.
        await context.resume?.(sessionId, fullLog, 'slash_command_picker')
        onClose(undefined, { display: 'skip' })
      } catch (e) {
        logError(e as Error)
        onClose(`Не удалось открыть чат: ${(e as Error).message}`, {
          display: 'system',
        })
      }
    },
    [context, onClose],
  )

  if (error) {
    return <Text color="red">{error}</Text>
  }
  if (resuming) {
    return (
      <Box>
        <Spinner />
        <Text> Открываем чат…</Text>
      </Box>
    )
  }
  if (logs === undefined) {
    return (
      <Box>
        <Spinner />
        <Text> Загрузка чатов…</Text>
      </Box>
    )
  }
  if (logs.length === 0) {
    return (
      <Text dimColor>
        В этом каталоге ещё нет сохранённых чатов — история появится после первого
        разговора.
      </Text>
    )
  }
  return (
    <LogSelector
      logs={logs}
      maxHeight={Math.max(5, maxHeight - 4)}
      onSelect={handleSelect}
      onCancel={() => onClose('Настройки закрыты', { display: 'system' })}
    />
  )
}
