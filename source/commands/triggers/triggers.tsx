import * as React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { getSessionCronTasks } from '../../bootstrap/state.js'
import { useExitOnCtrlCDWithKeybindings } from '../../hooks/useExitOnCtrlCDWithKeybindings.js'
import { Box, Text, useInput } from '../../ink.js'
import type { LocalJSXCommandCall, LocalJSXCommandOnDone } from '../../types/command.js'
import { isKairosCronEnabled } from '../../tools/ScheduleCronTool/prompt.js'
import {
  type CronTask,
  getCronFilePath,
  readCronTasks,
  removeCronTasks,
} from '../../utils/cronTasks.js'
import { isHotkey } from '../../utils/hotkey.js'
import { cronToHumanRu } from '../../utils/cron.js'
import { formatTableRow } from '../../utils/tableRow.js'
import { feature } from 'cc-oss-features'
import {
  getFeaturesFilePath,
  hasFlag,
  persistFeatures,
  readPersistedFeatures,
  toggleFlag,
  TRIGGERS_FLAG,
} from './features.js'

type Props = {
  onDone: LocalJSXCommandOnDone
}

// Умолчание из source/scripts/ccOssFeatures.ts: AGENT_TRIGGERS включён.
const DEFAULT_FEATURES = 'AGENT_TRIGGERS'

// Колонки таблицы заданий: маркер 2 + 26 + 8 + 24.
const TASK_COLUMNS = [
  { header: 'Расписание', width: 26 },
  { header: 'Тип', width: 8 },
  { header: 'Задание', width: 24 },
] as const

function schedulerStatus(): string {
  if (!feature('AGENT_TRIGGERS')) return '— (флаг AGENT_TRIGGERS выключен)'
  if (isKairosCronEnabled()) return 'активен'
  return 'выключен (CLAUDE_CODE_DISABLE_CRON или kill-switch tengu_kairos_cron)'
}

export function Triggers({ onDone }: Props): React.ReactNode {
  const [tasks, setTasks] = useState<CronTask[]>([])
  const [sessionTaskCount, setSessionTaskCount] = useState(0)
  const [persisted, setPersisted] = useState<string | undefined>(undefined)
  const [selected, setSelected] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [notice, setNotice] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  const envFeatures = process.env.CLAUDE_OSS_FEATURES
  // Переменная окружения приоритетнее файла. Если её значение совпадает с файлом
  // features, её почти наверняка экспортировал launcher из этого же файла — тогда
  // клавиша e работает. Если env задан пользователем и отличается — только сообщаем.
  const envFromUser =
    envFeatures !== undefined &&
    (persisted === undefined || envFeatures !== persisted)
  const inSession = feature(TRIGGERS_FLAG)
  const persistedOn =
    persisted === undefined ? true : hasFlag(persisted, TRIGGERS_FLAG)

  const close = useCallback(() => {
    onDone('Triggers закрыт', { display: 'system' })
  }, [onDone])

  useExitOnCtrlCDWithKeybindings(close)

  const refresh = useCallback(async () => {
    setBusy(true)
    setNotice(undefined)
    try {
      const fileTasks = await readCronTasks()
      setTasks(fileTasks)
      setSessionTaskCount(getSessionCronTasks().length)
      setPersisted(readPersistedFeatures())
      setSelected(prev => Math.min(prev, Math.max(fileTasks.length - 1, 0)))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const deleteSelected = useCallback(async () => {
    const task = tasks[selected]
    if (!task) return
    setConfirmDelete(false)
    setBusy(true)
    try {
      await removeCronTasks([task.id])
      setNotice(`Задача ${task.id} удалена`)
    } catch (error) {
      setNotice(`Не удалось удалить задачу: ${(error as Error).message}`)
    } finally {
      setBusy(false)
      await refresh()
    }
  }, [tasks, selected, refresh])

  const togglePersistence = useCallback(() => {
    if (envFromUser) {
      setNotice(
        `CLAUDE_OSS_FEATURES задан в окружении (${envFeatures || 'пусто'}) — он приоритетнее файла features`,
      )
      return
    }
    const base = persisted ?? DEFAULT_FEATURES
    const next = toggleFlag(base, TRIGGERS_FLAG)
    const error = persistFeatures(next)
    if (error) {
      setNotice(`Флаг не сохранён: ${error}`)
      return
    }
    setPersisted(next)
    let message = hasFlag(next, TRIGGERS_FLAG)
      ? 'AGENT_TRIGGERS включён для будущих запусков'
      : 'AGENT_TRIGGERS выключен для будущих запусков'
    message += ' — применяется со следующего запуска ./claude-portable'
    if (envFeatures !== undefined && envFeatures !== next) {
      message += ` · но окружение CLAUDE_OSS_FEATURES=${envFeatures || 'пусто'} приоритетнее`
    }
    setNotice(message)
  }, [envFromUser, envFeatures, persisted])

  useInput((input, key) => {
    if (confirmDelete) {
      if (isHotkey(input, 'y')) {
        void deleteSelected()
      } else if (isHotkey(input, 'n') || key.escape) {
        setConfirmDelete(false)
      }
      return
    }
    if (key.escape || isHotkey(input, 'q')) {
      close()
      return
    }
    if (isHotkey(input, 'r')) {
      void refresh()
      return
    }
    if (isHotkey(input, 'e')) {
      togglePersistence()
      return
    }
    if (isHotkey(input, 'd')) {
      if (tasks.length > 0) {
        setConfirmDelete(true)
      }
      return
    }
    if (key.upArrow && tasks.length > 0) {
      setSelected(prev => Math.max(prev - 1, 0))
      return
    }
    if (key.downArrow && tasks.length > 0) {
      setSelected(prev => Math.min(prev + 1, tasks.length - 1))
    }
  })

  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1}>
      <Text bold>/triggers — агенты по расписанию и событиям</Text>

      <Box flexDirection="column" marginTop={1}>
        <Text color={inSession ? 'green' : 'red'}>
          Подсистема в этой сессии: {inSession ? 'включена' : 'выключена'}
        </Text>
        <Text color={persistedOn ? 'green' : 'yellow'}>
          Постоянно (features-файл):{' '}
          {persisted === undefined
            ? 'по умолчанию — включён (файла нет)'
            : persistedOn
              ? 'AGENT_TRIGGERS включён'
              : 'выключен (явно)'}
        </Text>
        <Text>Планировщик runtime: {schedulerStatus()}</Text>
        <Text dimColor>Файл флагов: {getFeaturesFilePath()}</Text>
        <Text dimColor>Файл задач: {getCronFilePath()}</Text>
      </Box>

      <Box flexDirection="column" marginTop={1}>
        <Text bold>
          Задачи ({tasks.length} в файле{sessionTaskCount > 0 ? `, ${sessionTaskCount} сессионных` : ''}):
        </Text>
        {tasks.length === 0 ? (
          <Text dimColor>
            Задач нет. Создайте через /loop &lt;интервал&gt; &lt;промпт&gt; или попросите модель —
            CronCreate доступен, AGENT_TRIGGERS по умолчанию включён. Детали — /automations.
          </Text>
        ) : (
          <Box flexDirection="column">
            <Text dimColor>
              {'  '}
              {formatTableRow(TASK_COLUMNS.map(c => ({ text: c.header, width: c.width })))}
            </Text>
            {tasks.map((task, index) => (
              <Text key={task.id} color={index === selected ? 'cyan' : undefined}>
                {index === selected ? '❯ ' : '  '}
                {formatTableRow([
                  { text: cronToHumanRu(task.cron), width: 26 },
                  { text: task.recurring ? 'повт.' : 'разовая', width: 8 },
                  {
                    text: (task.name?.trim() || task.prompt).replace(/\s+/g, ' ').trim(),
                    width: 24,
                  },
                ])}
              </Text>
            ))}
          </Box>
        )}
      </Box>

      {confirmDelete && (
        <Text color="yellow">
          Удалить выбранную задачу ({tasks[selected]?.id})? y — да, n — нет
        </Text>
      )}
      {notice && <Text color="green">{notice}</Text>}

      <Box marginTop={1}>
        <Text dimColor>
          e — вкл/выкл · r — обновить · ↑/↓ — выбор · d — удалить · изменение — /automations · q — выход
          {busy ? ' · обновляется…' : ''}
        </Text>
      </Box>
    </Box>
  )
}

export const call: LocalJSXCommandCall = onDone =>
  Promise.resolve(<Triggers onDone={onDone} />)
