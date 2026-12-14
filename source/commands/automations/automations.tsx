import * as React from 'react'
import { useCallback, useEffect, useState } from 'react'
import {
  getSessionCronTasks,
  setScheduledTasksEnabled,
  type SessionCronTask,
} from '../../bootstrap/state.js'
import { useExitOnCtrlCDWithKeybindings } from '../../hooks/useExitOnCtrlCDWithKeybindings.js'
import { Box, Text, useInput } from '../../ink.js'
import type { LocalJSXCommandCall, LocalJSXCommandOnDone } from '../../types/command.js'
import {
  isDurableCronEnabled,
  isKairosCronEnabled,
} from '../../tools/ScheduleCronTool/prompt.js'
import { computeNextCronRun, cronToHuman, parseCronExpression } from '../../utils/cron.js'
import {
  addCronTask,
  type CronTask,
  listAllCronTasks,
  nextCronRunMs,
  readCronTasks,
} from '../../utils/cronTasks.js'
import { SCHEDULE_KINDS, type ScheduleKind, scheduleToCron } from './scheduleInput.js'

type Props = {
  onDone: LocalJSXCommandOnDone
}

type Row = {
  kind: 'file' | 'session'
  task: CronTask | SessionCronTask
}

type Mode = 'list' | 'detail' | 'create'

type CreateStep = 'type' | 'schedule' | 'prompt' | 'confirm'

type Plan = {
  cron: string
  recurring: boolean
}

const CRON_HUMAN_MAX = 28
const PROMPT_PREVIEW_LEN = 44
// Совпадает с лимитом CronCreateTool (tools/ScheduleCronTool/CronCreateTool.ts).
const MAX_JOBS = 50

type TextFieldKey = {
  return: boolean
  escape: boolean
  backspace: boolean
  delete: boolean
  ctrl: boolean
  meta: boolean
  tab: boolean
}

function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleString()
}

/** Next fire computed from the scheduler's anchor: lastFiredAt ?? createdAt. */
function nextFireAt(task: CronTask | SessionCronTask): Date | null {
  const fields = parseCronExpression(task.cron)
  if (!fields) return null
  const anchor = new Date((task as CronTask).lastFiredAt ?? task.createdAt)
  return computeNextCronRun(fields, anchor)
}

function scheduleLabel(cron: string): string {
  const human = cronToHuman(cron)
  return human ? `${cron} (${truncate(human, CRON_HUMAN_MAX)})` : cron
}

function typeLabel(row: Row): string {
  const parts = [row.task.recurring ? 'повт.' : 'разовая']
  if (row.kind === 'session') parts.push('сессия')
  if (row.kind === 'file' && (row.task as CronTask).permanent) parts.push('пост.')
  return parts.join(' · ')
}

/** Текстовое поле в стиле /connect: символы, вставка, backspace; Enter — далее, Esc — назад. */
function applyTextFieldKey(
  input: string,
  key: TextFieldKey,
  draft: string,
  setDraft: React.Dispatch<React.SetStateAction<string>>,
  submit: (value: string) => void,
): 'cancel' | 'done' | 'idle' {
  if (key.escape) return 'cancel'
  if (key.return) {
    submit(draft)
    return 'done'
  }
  if (key.backspace || key.delete) {
    setDraft(d => d.slice(0, -1))
    return 'done'
  }
  if (key.ctrl || key.meta || key.tab) return 'idle'
  if (input) {
    // Вставка может прийти одним событием, возможно с переводом строки —
    // считаем это Enter, как в connect.tsx.
    const containsReturn = /[\r\n]/.test(input)
    const cleaned = input.replace(/[\x00-\x1f\x7f]/g, '')
    if (containsReturn) {
      submit(draft + cleaned)
      return 'done'
    }
    if (cleaned) {
      setDraft(d => d + cleaned)
      return 'done'
    }
  }
  return 'idle'
}

export function Automations({ onDone }: Props): React.ReactNode {
  const [rows, setRows] = useState<Row[]>([])
  const [selected, setSelected] = useState(0)
  const [mode, setMode] = useState<Mode>('list')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | undefined>()
  const [createStep, setCreateStep] = useState<CreateStep>('type')
  const [kindIndex, setKindIndex] = useState(0)
  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>('interval')
  const [scheduleDraft, setScheduleDraft] = useState('')
  const [promptDraft, setPromptDraft] = useState('')
  const [plan, setPlan] = useState<Plan | undefined>(undefined)
  const [durable, setDurable] = useState(true)
  const [createError, setCreateError] = useState<string | undefined>()

  const close = useCallback(() => {
    onDone('Automations закрыт', { display: 'system' })
  }, [onDone])

  useExitOnCtrlCDWithKeybindings(close)

  const refresh = useCallback(async (): Promise<Row[]> => {
    setBusy(true)
    try {
      const fileTasks = await readCronTasks()
      const sessionTasks = getSessionCronTasks()
      const next: Row[] = [
        ...fileTasks.map(task => ({ kind: 'file' as const, task })),
        ...sessionTasks.map(task => ({ kind: 'session' as const, task })),
      ]
      setRows(next)
      setSelected(prev => Math.min(prev, Math.max(next.length - 1, 0)))
      return next
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const startCreate = useCallback(() => {
    setMode('create')
    setCreateStep('type')
    setKindIndex(0)
    setScheduleKind(SCHEDULE_KINDS[0].id)
    setScheduleDraft('')
    setPromptDraft('')
    setPlan(undefined)
    setDurable(true)
    setCreateError(undefined)
    setNotice(undefined)
  }, [])

  const createTask = useCallback(async () => {
    if (!plan) return
    setBusy(true)
    setCreateError(undefined)
    try {
      const all = await listAllCronTasks()
      if (all.length >= MAX_JOBS) {
        setCreateError(
          `Слишком много заданий (максимум ${MAX_JOBS}) — удалите лишние в /triggers (клавиша d)`,
        )
        return
      }
      if (nextCronRunMs(plan.cron, Date.now()) === null) {
        setCreateError('Расписание не срабатывает в ближайший год — проверьте значение')
        return
      }
      // Kill-switch durable-задач понижает до сессионной — как в CronCreateTool.call.
      const effectiveDurable = durable && isDurableCronEnabled()
      const id = await addCronTask(plan.cron, promptDraft, plan.recurring, effectiveDurable)
      // Включаем планировщик, чтобы задача стреляла уже в этой сессии.
      setScheduledTasksEnabled(true)
      const next = await refresh()
      const index = next.findIndex(r => r.task.id === id)
      if (index >= 0) setSelected(index)
      setMode('list')
      setNotice(
        `Задание ${id} создано · хранение: ${effectiveDurable ? 'файл' : 'сессия'}` +
          (isKairosCronEnabled()
            ? ''
            : ' · внимание: планировщик выключен в этой сессии — см. /triggers'),
      )
    } catch (error) {
      setCreateError(`Не удалось создать задание: ${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }, [plan, durable, promptDraft, refresh])

  useInput((input, key) => {
    if (mode === 'create') {
      if (createStep === 'type') {
        if (key.escape) {
          setMode('list')
          return
        }
        if (key.upArrow) {
          setKindIndex(i => Math.max(i - 1, 0))
          return
        }
        if (key.downArrow) {
          setKindIndex(i => Math.min(i + 1, SCHEDULE_KINDS.length - 1))
          return
        }
        if (key.return) {
          setScheduleKind(SCHEDULE_KINDS[kindIndex].id)
          setScheduleDraft('')
          setCreateError(undefined)
          setCreateStep('schedule')
        }
        return
      }
      if (createStep === 'schedule') {
        const result = applyTextFieldKey(
          input,
          key,
          scheduleDraft,
          setScheduleDraft,
          value => {
            const parsed = scheduleToCron(scheduleKind, value)
            if (!parsed.cron) {
              setCreateError(parsed.error)
              return
            }
            setPlan({ cron: parsed.cron, recurring: parsed.recurring })
            setCreateError(undefined)
            setCreateStep('prompt')
          },
        )
        if (result === 'cancel') {
          setCreateStep('type')
          setCreateError(undefined)
        }
        return
      }
      if (createStep === 'prompt') {
        const result = applyTextFieldKey(
          input,
          key,
          promptDraft,
          setPromptDraft,
          value => {
            const trimmed = value.trim()
            if (!trimmed) {
              setCreateError('Промпт не может быть пустым')
              return
            }
            setPromptDraft(trimmed)
            setCreateError(undefined)
            setCreateStep('confirm')
          },
        )
        if (result === 'cancel') {
          setCreateStep('schedule')
          setCreateError(undefined)
        }
        return
      }
      // createStep === 'confirm'
      if (key.escape) {
        setCreateStep('prompt')
        return
      }
      if (input === 's') {
        setDurable(d => !d)
        return
      }
      if (key.return) {
        void createTask()
      }
      return
    }
    if (mode === 'detail') {
      if (key.escape || key.return) {
        setMode('list')
      } else if (input === 'q') {
        close()
      }
      return
    }
    if (key.escape || input === 'q') {
      close()
      return
    }
    if (input === 'r') {
      void refresh()
      return
    }
    if (input === 'c') {
      startCreate()
      return
    }
    if (key.return && rows.length > 0) {
      setMode('detail')
      return
    }
    if (key.upArrow && rows.length > 0) {
      setSelected(prev => Math.max(prev - 1, 0))
      return
    }
    if (key.downArrow && rows.length > 0) {
      setSelected(prev => Math.min(prev + 1, rows.length - 1))
    }
  })

  const fileCount = rows.filter(r => r.kind === 'file').length
  const sessionCount = rows.length - fileCount
  const current = rows[selected]

  if (mode === 'create') {
    const kind = SCHEDULE_KINDS[kindIndex]
    const activeKind = SCHEDULE_KINDS.find(k => k.id === scheduleKind) ?? SCHEDULE_KINDS[0]
    if (createStep === 'type') {
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — новое задание · тип расписания</Text>
          <Box flexDirection="column" marginTop={1}>
            {SCHEDULE_KINDS.map((k, index) => (
              <Box key={k.id} paddingLeft={1}>
                <Text color={index === kindIndex ? 'cyan' : undefined}>
                  {index === kindIndex ? '❯ ' : '  '}
                  {k.label}
                </Text>
              </Box>
            ))}
          </Box>
          <Box marginTop={1}>
            <Text dimColor>{kind.hint}</Text>
          </Box>
          <Box marginTop={1}>
            <Text dimColor>↑/↓ — выбор · Enter — далее · Esc — к списку</Text>
          </Box>
        </Box>
      )
    }
    if (createStep === 'schedule') {
      const live = scheduleToCron(scheduleKind, scheduleDraft)
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>
            /automations — новое задание · расписание ({activeKind.label})
          </Text>
          <Box marginTop={1}>
            <Text>Значение: {scheduleDraft}</Text>
          </Box>
          <Box>
            <Text dimColor>{activeKind.hint}</Text>
          </Box>
          {live.cron && (
            <Box>
              <Text dimColor>
                → {live.cron} ({truncate(cronToHuman(live.cron), CRON_HUMAN_MAX)})
              </Text>
            </Box>
          )}
          {createError && <Text color="red">{createError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад</Text>
          </Box>
        </Box>
      )
    }
    if (createStep === 'prompt') {
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — новое задание · промпт</Text>
          <Box marginTop={1}>
            <Text>Промпт: {promptDraft}</Text>
          </Box>
          <Box>
            <Text dimColor>
              Что делать при каждом срабатывании — получатель не увидит этот диалог.
            </Text>
          </Box>
          {createError && <Text color="red">{createError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад</Text>
          </Box>
        </Box>
      )
    }
    // createStep === 'confirm'
    const next = plan
      ? (() => {
          const fields = parseCronExpression(plan.cron)
          return fields ? computeNextCronRun(fields, new Date()) : null
        })()
      : null
    return (
      <Box flexDirection="column" borderStyle="round" paddingX={1}>
        <Text bold>/automations — новое задание · проверка</Text>
        <Box flexDirection="column" marginTop={1}>
          <Text>Расписание: {plan ? scheduleLabel(plan.cron) : '—'}</Text>
          <Text>Тип: {plan?.recurring ? 'повторяющаяся' : 'однократная'}</Text>
          <Text>
            Хранение:{' '}
            {durable ? 'файл — переживает перезапуск CLI' : 'сессия — исчезнет при выходе'}
          </Text>
          <Text>Следующее срабатывание: {next ? formatTime(next.getTime()) : '—'}</Text>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Промпт:</Text>
          <Text>{promptDraft}</Text>
        </Box>
        {createError && <Text color="red">{createError}</Text>}
        <Box marginTop={1}>
          <Text dimColor>
            Enter — создать · s — хранение файл/сессия · Esc — назад · срабатывает только в работающем CLI
          </Text>
        </Box>
      </Box>
    )
  }

  if (mode === 'detail' && current) {
    const task = current.task
    const next = nextFireAt(task)
    const lastFiredAt =
      current.kind === 'file' ? (task as CronTask).lastFiredAt : undefined
    return (
      <Box flexDirection="column" borderStyle="round" paddingX={1}>
        <Text bold>Задание {task.id}</Text>
        <Box flexDirection="column" marginTop={1}>
          <Text>Расписание: {scheduleLabel(task.cron)}</Text>
          <Text>Тип: {typeLabel(current)}</Text>
          <Text>Создана: {formatTime(task.createdAt)}</Text>
          <Text>Последнее срабатывание: {lastFiredAt ? formatTime(lastFiredAt) : '—'}</Text>
          <Text>Следующее срабатывание: {next ? formatTime(next.getTime()) : 'не вычислено'}</Text>
          <Text dimColor>
            Источник:{' '}
            {current.kind === 'file'
              ? 'файл .claude/scheduled_tasks.json'
              : (task as SessionCronTask).agentId
                ? `сессионная · агент ${(task as SessionCronTask).agentId}`
                : 'сессионная — исчезнет при выходе из CLI'}
          </Text>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Промпт:</Text>
          <Text>{task.prompt}</Text>
        </Box>
        <Box marginTop={1}>
          <Text dimColor>
            Esc — к списку · q — выход · время примерное: джиттер планировщика, стреляет только в работающем CLI
          </Text>
        </Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="column" borderStyle="round" paddingX={1}>
      <Text bold>
        /automations — плановые задания ({fileCount} в файле
        {sessionCount > 0 ? `, ${sessionCount} сессионных` : ''})
      </Text>
      <Box flexDirection="column" marginTop={1}>
        {rows.length === 0 ? (
          <Text dimColor>
            Заданий нет. Нажмите c — создать, используйте /loop &lt;интервал&gt; &lt;промпт&gt;
            или попросите модель (CronCreate). Настройки — /triggers.
          </Text>
        ) : (
          rows.map((row, index) => (
            <Box key={row.task.id} paddingLeft={1}>
              <Text color={index === selected ? 'cyan' : undefined}>
                {index === selected ? '❯ ' : '  '}
                {scheduleLabel(row.task.cron)} · {typeLabel(row)} ·{' '}
                {truncate(row.task.prompt, PROMPT_PREVIEW_LEN)}
              </Text>
            </Box>
          ))
        )}
      </Box>
      {notice && <Text color="green">{notice}</Text>}
      <Box marginTop={1}>
        <Text dimColor>
          ↑/↓ — выбор · Enter — детали · c — создать · r — обновить · q — выход
          {busy ? ' · обновляется…' : ''}
        </Text>
      </Box>
    </Box>
  )
}

export const call: LocalJSXCommandCall = onDone =>
  Promise.resolve(<Automations onDone={onDone} />)
