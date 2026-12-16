import * as React from 'react'
import { useCallback, useEffect, useState } from 'react'
import {
  getOriginalCwd,
  getProjectRoot,
  getSessionCronTasks,
  getSessionId,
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
import { computeNextCronRun, cronToHumanRu, parseCronExpression } from '../../utils/cron.js'
import {
  addCronTask,
  type CronTask,
  listAllCronTasks,
  nextCronRunMs,
  readCronTasks,
  removeCronTasks,
  updateCronTask,
} from '../../utils/cronTasks.js'
import { SCHEDULE_KINDS, type ScheduleKind, scheduleToCron } from './scheduleInput.js'
import {
  currentSlashWord,
  completeSlashWord,
  matchCommands,
} from './commandHint.js'
import {
  applyTextFieldKey,
  EMPTY_TEXT_FIELD,
  makeTextField,
  type TextFieldState,
} from './textField.js'
import { isHotkey } from '../../utils/hotkey.js'
import { sessionsForTaskPrompt } from './taskSessions.js'
import { formatTableRow } from '../../utils/tableRow.js'
import { LogSelector } from '../../components/LogSelector.js'
import { filterResumableSessions } from '../resume/resume.js'
import type { LogOption } from '../../types/logs.js'
import type { LocalJSXCommandContext } from '../../types/command.js'
import { validateUuid } from '../../utils/uuid.js'
import {
  getSessionIdFromLog,
  isLiteLog,
  loadFullLog,
  loadSameRepoMessageLogs,
} from '../../utils/sessionStorage.js'
import { getWorktreePaths } from '../../utils/getWorktreePaths.js'

type Props = {
  onDone: LocalJSXCommandOnDone
  context?: Pick<LocalJSXCommandContext, 'resume'>
}

type Row = {
  kind: 'file' | 'session'
  task: CronTask | SessionCronTask
}

type Mode = 'list' | 'detail' | 'create' | 'edit'

type CreateStep = 'type' | 'schedule' | 'prompt' | 'name' | 'confirm'

type EditStep = 'schedule' | 'prompt' | 'name' | 'confirm'

type Plan = {
  cron: string
  recurring: boolean
}

const NAME_MAX = 80
// Совпадает с лимитом CronCreateTool (tools/ScheduleCronTool/CronCreateTool.ts).
const MAX_JOBS = 50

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
  // Только человекочитаемое описание; сырой cron остаётся вводом в мастере.
  return cronToHumanRu(cron)
}

/** Имя задания, если задано: показывается в списках вместо обрезка промпта. */
function taskName(task: CronTask | SessionCronTask): string | undefined {
  const name = task.name?.trim()
  return name !== '' && name !== undefined ? name : undefined
}

/** Однострочный текст для ячейки таблицы. */
function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

// Колонки таблицы заданий (80-колоночный терминал): маркер 2 + 26 + 28 + 14.
const TASK_COLUMNS = [
  { header: 'Задание', width: 26 },
  { header: 'Расписание', width: 28 },
  { header: 'Тип', width: 14 },
] as const

function taskRowCells(row: Row): Array<{ text: string; width: number }> {
  return TASK_COLUMNS.map((column, index) => ({
    width: column.width,
    text:
      index === 0
        ? collapse(taskName(row.task) ?? row.task.prompt)
        : index === 1
          ? collapse(scheduleLabel(row.task.cron))
          : typeLabel(row),
  }))
}

function typeLabel(row: Row): string {
  const parts = [row.task.recurring ? 'повт.' : 'разовая']
  if (row.kind === 'session') parts.push('сессия')
  if (row.kind === 'file' && (row.task as CronTask).permanent) parts.push('пост.')
  return parts.join(' · ')
}

/** Поле с видимой кареткой: символ под кареткой — инверсный блок. */
function TextFieldView({
  label,
  field,
}: {
  label: string
  field: TextFieldState
}): React.ReactNode {
  const at = field.value[field.cursor] ?? ' '
  return (
    <Box>
      <Text>
        {label}: {field.value.slice(0, field.cursor)}
        <Text inverse>{at}</Text>
        {field.value.slice(field.cursor + 1)}
      </Text>
    </Box>
  )
}

export function Automations({ onDone, context }: Props): React.ReactNode {
  const [rows, setRows] = useState<Row[]>([])
  const [selected, setSelected] = useState(0)
  const [mode, setMode] = useState<Mode>('list')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | undefined>()
  const [createStep, setCreateStep] = useState<CreateStep>('type')
  const [kindIndex, setKindIndex] = useState(0)
  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>('interval')
  const [scheduleField, setScheduleField] = useState<TextFieldState>(EMPTY_TEXT_FIELD)
  const [promptField, setPromptField] = useState<TextFieldState>(EMPTY_TEXT_FIELD)
  const [nameField, setNameField] = useState<TextFieldState>(EMPTY_TEXT_FIELD)
  const [plan, setPlan] = useState<Plan | undefined>(undefined)
  const [durable, setDurable] = useState(true)
  const [createError, setCreateError] = useState<string | undefined>()
  const [editStep, setEditStep] = useState<EditStep>('schedule')
  const [editId, setEditId] = useState<string | undefined>(undefined)
  const [editCronField, setEditCronField] = useState<TextFieldState>(EMPTY_TEXT_FIELD)
  const [editPromptField, setEditPromptField] = useState<TextFieldState>(EMPTY_TEXT_FIELD)
  const [editNameField, setEditNameField] = useState<TextFieldState>(EMPTY_TEXT_FIELD)
  const [editRecurring, setEditRecurring] = useState(true)
  const [editOriginalCron, setEditOriginalCron] = useState('')
  const [editError, setEditError] = useState<string | undefined>()
  const [commandNames, setCommandNames] = useState<string[]>([])
  const [hintIndex, setHintIndex] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [sessionLogs, setSessionLogs] = useState<LogOption[] | null>(null)

  // Имена команд для подсказки в промпте («/…»). Динамический импорт —
  // commands.ts уже загружен (он загрузил эту команду), цикл исключён.
  useEffect(() => {
    void (async () => {
      try {
        const { getCommands } = await import('../../commands.js')
        const commands = await getCommands(getProjectRoot())
        setCommandNames(
          commands
            .filter(cmd => !cmd.isHidden && cmd.name.length > 0)
            .map(cmd => cmd.name),
        )
      } catch {
        // подсказка необязательна — молча живём без неё
      }
    })()
  }, [])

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
    setScheduleField(EMPTY_TEXT_FIELD)
    setPromptField(EMPTY_TEXT_FIELD)
    setNameField(EMPTY_TEXT_FIELD)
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
          `Слишком много заданий (максимум ${MAX_JOBS}) — удалите лишние: клавиша d в списке`,
        )
        return
      }
      if (nextCronRunMs(plan.cron, Date.now()) === null) {
        setCreateError('Расписание не срабатывает в ближайший год — проверьте значение')
        return
      }
      // Kill-switch durable-задач понижает до сессионной — как в CronCreateTool.call.
      const effectiveDurable = durable && isDurableCronEnabled()
      const id = await addCronTask(
        plan.cron,
        promptField.value,
        plan.recurring,
        effectiveDurable,
        undefined,
        nameField.value.trim() || undefined,
      )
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
  }, [plan, durable, promptField, nameField, refresh])

  const startEdit = useCallback(() => {
    const row = rows[selected]
    if (!row) return
    if (row.kind === 'session') {
      setNotice(
        'Сессионные задания не изменяются — они исчезнут при выходе; пересоздайте через c',
      )
      return
    }
    setEditId(row.task.id)
    setEditCronField(makeTextField(row.task.cron))
    setEditPromptField(makeTextField(row.task.prompt))
    setEditNameField(makeTextField(row.task.name ?? ''))
    setEditRecurring(Boolean(row.task.recurring))
    setEditOriginalCron(row.task.cron)
    setEditStep('schedule')
    setEditError(undefined)
    setNotice(undefined)
    setMode('edit')
  }, [rows, selected])

  const saveEdit = useCallback(async () => {
    if (!editId) return
    setBusy(true)
    setEditError(undefined)
    try {
      const cron = editCronField.value.trim().replace(/\s+/g, ' ')
      const prompt = editPromptField.value.trim()
      if (!parseCronExpression(cron)) {
        setEditError('Не похоже на cron из 5 полей: M H DoM Mon DoW')
        return
      }
      if (nextCronRunMs(cron, Date.now()) === null) {
        setEditError('Расписание не срабатывает в ближайший год — проверьте значение')
        return
      }
      if (!prompt) {
        setEditError('Промпт не может быть пустым')
        return
      }
      const name = editNameField.value.trim()
      if (name.length > NAME_MAX) {
        setEditError(`Название: не больше ${NAME_MAX} символов`)
        return
      }
      const updated = await updateCronTask(editId, {
        cron,
        prompt,
        recurring: editRecurring,
        name,
      })
      if (!updated) {
        setEditError('Задание не найдено — возможно, удалено в другой сессии')
        return
      }
      const next = await refresh()
      const index = next.findIndex(r => r.task.id === editId)
      if (index >= 0) setSelected(index)
      setMode('list')
      setNotice(
        `Задание ${editId} изменено` +
          (cron !== editOriginalCron
            ? ' · якорь расписания сброшен — сработает в ближайшее новое время'
            : ''),
      )
    } catch (error) {
      setEditError(`Не удалось изменить задание: ${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }, [
    editId,
    editCronField,
    editPromptField,
    editNameField,
    editRecurring,
    editOriginalCron,
    refresh,
  ])

  const deleteSelected = useCallback(async () => {
    const row = rows[selected]
    if (!row) return
    setConfirmDelete(false)
    setBusy(true)
    try {
      // removeCronTasks с dir undefined выметает и сессионные задачи —
      // удалять можно любые, не только файловые.
      await removeCronTasks([row.task.id])
      setMode('list')
      setNotice(`Задание ${row.task.id} удалено`)
    } catch (error) {
      setNotice(`Не удалось удалить задание: ${(error as Error).message}`)
    } finally {
      setBusy(false)
      await refresh()
    }
  }, [rows, selected, refresh])

  /** Сессии, где задание выполнялось: s в деталях открывает выбор, Enter — проваливается. */
  const openTaskSessions = useCallback(async () => {
    const row = rows[selected]
    if (!row) return
    setBusy(true)
    setNotice(undefined)
    try {
      const paths = await getWorktreePaths(getOriginalCwd())
      const all = await loadSameRepoMessageLogs(paths)
      const resumable = filterResumableSessions(all, getSessionId())
      const matches = sessionsForTaskPrompt(resumable, row.task.prompt)
      if (matches.length === 0) {
        setNotice(
          'Сессий с этим заданием не найдено — оно ещё не срабатывало (или выполнялось в текущем чате)',
        )
        return
      }
      setSessionLogs(matches)
    } catch (error) {
      setNotice(`Не удалось загрузить сессии: ${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }, [rows, selected])

  const handleSessionSelect = useCallback(
    async (log: LogOption) => {
      const sessionId = validateUuid(getSessionIdFromLog(log))
      if (!sessionId) {
        setNotice('Не удалось открыть сессию')
        setSessionLogs(null)
        return
      }
      const fullLog = isLiteLog(log) ? await loadFullLog(log) : log
      setBusy(true)
      try {
        await context?.resume?.(sessionId, fullLog, 'slash_command_picker')
        onDone(undefined, { display: 'skip' })
      } catch (error) {
        setNotice(`Не удалось открыть сессию: ${(error as Error).message}`)
        setSessionLogs(null)
      } finally {
        setBusy(false)
      }
    },
    [context, onDone],
  )

  useInput((input, key) => {
    // Выбор сессии: LogSelector сам владеет вводом (стрелки, поиск, Enter, Esc).
    if (sessionLogs !== null) {
      return
    }
    if (mode === 'edit') {
      if (editStep === 'schedule') {
        const result = applyTextFieldKey(editCronField, input, key)
        if (result.kind === 'cancel') {
          setMode('list')
          setEditError(undefined)
          return
        }
        if (result.kind === 'edit') {
          setEditCronField(result.state)
          return
        }
        if (result.kind === 'submit') {
          const cron = result.value.trim().replace(/\s+/g, ' ')
          setEditCronField(makeTextField(cron))
          if (!parseCronExpression(cron)) {
            setEditError('Не похоже на cron из 5 полей: M H DoM Mon DoW')
            return
          }
          if (nextCronRunMs(cron, Date.now()) === null) {
            setEditError(
              'Расписание не срабатывает в ближайший год — проверьте значение',
            )
            return
          }
          setEditError(undefined)
          setEditStep('prompt')
        }
        return
      }
      if (editStep === 'prompt') {
        // Подсказка команд «/…»: ↑/↓ — выбор, Tab — дополнить.
        const token = currentSlashWord(editPromptField.value, editPromptField.cursor)
        const matches = token ? matchCommands(token, commandNames) : []
        if (matches.length > 0 && key.upArrow) {
          setHintIndex(i => (i - 1 + matches.length) % matches.length)
          return
        }
        if (matches.length > 0 && key.downArrow) {
          setHintIndex(i => (i + 1) % matches.length)
          return
        }
        if (matches.length > 0 && key.tab) {
          const command = matches[Math.min(hintIndex, matches.length - 1)]
          setEditPromptField(
            completeSlashWord(editPromptField.value, editPromptField.cursor, command),
          )
          setHintIndex(0)
          return
        }
        const result = applyTextFieldKey(editPromptField, input, key)
        if (result.kind === 'cancel') {
          setEditStep('schedule')
          setEditError(undefined)
          return
        }
        if (result.kind === 'edit') {
          setEditPromptField(result.state)
          setHintIndex(0)
          return
        }
        if (result.kind === 'submit') {
          const trimmed = result.value.trim()
          setEditPromptField(makeTextField(trimmed))
          if (!trimmed) {
            setEditError('Промпт не может быть пустым')
            return
          }
          setEditError(undefined)
          setEditStep('name')
        }
        return
      }
      if (editStep === 'name') {
        const result = applyTextFieldKey(editNameField, input, key)
        if (result.kind === 'cancel') {
          setEditStep('prompt')
          setEditError(undefined)
          return
        }
        if (result.kind === 'edit') {
          setEditNameField(result.state)
          return
        }
        if (result.kind === 'submit') {
          const trimmed = result.value.trim()
          setEditNameField(makeTextField(trimmed))
          if (trimmed.length > NAME_MAX) {
            setEditError(`Название: не больше ${NAME_MAX} символов`)
            return
          }
          setEditError(undefined)
          setEditStep('confirm')
        }
        return
      }
      // editStep === 'confirm'
      if (key.escape) {
        setEditStep('name')
        return
      }
      if (isHotkey(input, 's')) {
        setEditRecurring(r => !r)
        return
      }
      if (key.return) {
        void saveEdit()
      }
      return
    }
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
          setScheduleField(EMPTY_TEXT_FIELD)
          setCreateError(undefined)
          setCreateStep('schedule')
        }
        return
      }
      if (createStep === 'schedule') {
        const result = applyTextFieldKey(scheduleField, input, key)
        if (result.kind === 'cancel') {
          setCreateStep('type')
          setCreateError(undefined)
          return
        }
        if (result.kind === 'edit') {
          setScheduleField(result.state)
          return
        }
        if (result.kind === 'submit') {
          setScheduleField(makeTextField(result.value))
          const parsed = scheduleToCron(scheduleKind, result.value)
          if (!parsed.cron) {
            setCreateError(parsed.error)
            return
          }
          setPlan({ cron: parsed.cron, recurring: parsed.recurring })
          setCreateError(undefined)
          setCreateStep('prompt')
        }
        return
      }
      if (createStep === 'prompt') {
        // Подсказка команд «/…»: ↑/↓ — выбор, Tab — дополнить.
        const token = currentSlashWord(promptField.value, promptField.cursor)
        const matches = token ? matchCommands(token, commandNames) : []
        if (matches.length > 0 && key.upArrow) {
          setHintIndex(i => (i - 1 + matches.length) % matches.length)
          return
        }
        if (matches.length > 0 && key.downArrow) {
          setHintIndex(i => (i + 1) % matches.length)
          return
        }
        if (matches.length > 0 && key.tab) {
          const command = matches[Math.min(hintIndex, matches.length - 1)]
          setPromptField(
            completeSlashWord(promptField.value, promptField.cursor, command),
          )
          setHintIndex(0)
          return
        }
        const result = applyTextFieldKey(promptField, input, key)
        if (result.kind === 'cancel') {
          setCreateStep('schedule')
          setCreateError(undefined)
          return
        }
        if (result.kind === 'edit') {
          setPromptField(result.state)
          setHintIndex(0)
          return
        }
        if (result.kind === 'submit') {
          const trimmed = result.value.trim()
          setPromptField(makeTextField(trimmed))
          if (!trimmed) {
            setCreateError('Промпт не может быть пустым')
            return
          }
          setCreateError(undefined)
          setCreateStep('name')
        }
        return
      }
      if (createStep === 'name') {
        const result = applyTextFieldKey(nameField, input, key)
        if (result.kind === 'cancel') {
          setCreateStep('prompt')
          setCreateError(undefined)
          return
        }
        if (result.kind === 'edit') {
          setNameField(result.state)
          return
        }
        if (result.kind === 'submit') {
          const trimmed = result.value.trim()
          setNameField(makeTextField(trimmed))
          if (trimmed.length > NAME_MAX) {
            setCreateError(`Название: не больше ${NAME_MAX} символов`)
            return
          }
          setCreateError(undefined)
          setCreateStep('confirm')
        }
        return
      }
      // createStep === 'confirm'
      if (key.escape) {
        setCreateStep('name')
        return
      }
      if (isHotkey(input, 's')) {
        setDurable(d => !d)
        return
      }
      if (key.return) {
        void createTask()
      }
      return
    }
    if (mode === 'detail') {
      if (confirmDelete) {
        if (isHotkey(input, 'y')) {
          void deleteSelected()
        } else if (isHotkey(input, 'n') || key.escape) {
          setConfirmDelete(false)
        }
        return
      }
      if (key.escape || key.return) {
        setMode('list')
      } else if (isHotkey(input, 'e')) {
        startEdit()
      } else if (isHotkey(input, 'd')) {
        setConfirmDelete(true)
      } else if (isHotkey(input, 's')) {
        void openTaskSessions()
      } else if (isHotkey(input, 'q')) {
        close()
      }
      return
    }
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
    if (isHotkey(input, 'c')) {
      startCreate()
      return
    }
    if (isHotkey(input, 'e')) {
      startEdit()
      return
    }
    if (isHotkey(input, 'd')) {
      if (rows.length > 0) setConfirmDelete(true)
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
      const live = scheduleToCron(scheduleKind, scheduleField.value)
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>
            /automations — новое задание · расписание ({activeKind.label})
          </Text>
          <TextFieldView label="Значение" field={scheduleField} />
          <Box>
            <Text dimColor>{activeKind.hint}</Text>
          </Box>
          {live.cron && (
            <Box>
              <Text dimColor>→ {cronToHumanRu(live.cron)}</Text>
            </Box>
          )}
          {createError && <Text color="red">{createError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад · ←/→/Home/End · Ctrl+U — очистить</Text>
          </Box>
        </Box>
      )
    }
    if (createStep === 'prompt') {
      const token = currentSlashWord(promptField.value, promptField.cursor)
      const matches = token ? matchCommands(token, commandNames) : []
      const activeHint =
        matches.length > 0 ? Math.min(hintIndex, matches.length - 1) : -1
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — новое задание · промпт</Text>
          <TextFieldView label="Промпт" field={promptField} />
          <Box>
            <Text dimColor>
              Что делать при каждом срабатывании — получатель не увидит этот диалог.
            </Text>
          </Box>
          {matches.length > 0 && (
            <Box>
              <Text dimColor>
                Команды:{' '}
                {matches
                  .map((name, i) => (i === activeHint ? `❯/${name}` : `/${name}`))
                  .join('  ')}
                {'  '}· Tab — дополнить · ↑/↓ — выбор
              </Text>
            </Box>
          )}
          {createError && <Text color="red">{createError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад · ←/→/Home/End · Ctrl+U — очистить</Text>
          </Box>
        </Box>
      )
    }
    if (createStep === 'name') {
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — новое задание · название</Text>
          <TextFieldView label="Название" field={nameField} />
          <Box>
            <Text dimColor>
              Необязательно: как задание отображается в списках. Пустое поле — без названия.
            </Text>
          </Box>
          {createError && <Text color="red">{createError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад · ←/→/Home/End · Ctrl+U — очистить</Text>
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
          <Text>Название: {nameField.value.trim() || '—'}</Text>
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
          <Text>{promptField.value}</Text>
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

  if (mode === 'edit') {
    if (editStep === 'schedule') {
      const draftCron = editCronField.value.trim().replace(/\s+/g, ' ')
      const draftFields = parseCronExpression(draftCron)
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — изменение задания {editId} · расписание</Text>
          <Box marginTop={1}>
            <Text dimColor>Текущее: {scheduleLabel(editOriginalCron)}</Text>
          </Box>
          <TextFieldView label="Новое" field={editCronField} />
          <Box>
            <Text dimColor>5 полей cron M H DoM Mon DoW — например 30 12 * * *</Text>
          </Box>
          {draftFields && (
            <Box>
              <Text dimColor>→ {scheduleLabel(draftCron)}</Text>
            </Box>
          )}
          {editError && <Text color="red">{editError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — к списку · ←/→/Home/End · Ctrl+U — очистить</Text>
          </Box>
        </Box>
      )
    }
    if (editStep === 'prompt') {
      const token = currentSlashWord(editPromptField.value, editPromptField.cursor)
      const matches = token ? matchCommands(token, commandNames) : []
      const activeHint =
        matches.length > 0 ? Math.min(hintIndex, matches.length - 1) : -1
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — изменение задания {editId} · промпт</Text>
          <TextFieldView label="Промпт" field={editPromptField} />
          <Box>
            <Text dimColor>
              Что делать при каждом срабатывании — получатель не увидит этот диалог.
            </Text>
          </Box>
          {matches.length > 0 && (
            <Box>
              <Text dimColor>
                Команды:{' '}
                {matches
                  .map((name, i) => (i === activeHint ? `❯/${name}` : `/${name}`))
                  .join('  ')}
                {'  '}· Tab — дополнить · ↑/↓ — выбор
              </Text>
            </Box>
          )}
          {editError && <Text color="red">{editError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад · ←/→/Home/End · Ctrl+U — очистить</Text>
          </Box>
        </Box>
      )
    }
    if (editStep === 'name') {
      return (
        <Box flexDirection="column" borderStyle="round" paddingX={1}>
          <Text bold>/automations — изменение задания {editId} · название</Text>
          <TextFieldView label="Название" field={editNameField} />
          <Box>
            <Text dimColor>
              Пустое поле уберёт название — в списках снова показывается промпт.
            </Text>
          </Box>
          {editError && <Text color="red">{editError}</Text>}
          <Box marginTop={1}>
            <Text dimColor>Enter — далее · Esc — назад · ←/→/Home/End · Ctrl+U — очистить</Text>
          </Box>
        </Box>
      )
    }
    // editStep === 'confirm'
    const newCron = editCronField.value.trim().replace(/\s+/g, ' ')
    const newFields = parseCronExpression(newCron)
    const next = newFields ? computeNextCronRun(newFields, new Date()) : null
    const cronChanged = newCron !== editOriginalCron
    return (
      <Box flexDirection="column" borderStyle="round" paddingX={1}>
        <Text bold>/automations — изменение задания {editId} · проверка</Text>
        <Box flexDirection="column" marginTop={1}>
          <Text>Название: {editNameField.value.trim() || '—'}</Text>
          <Text>
            Расписание: {cronChanged ? `${editOriginalCron} → ${scheduleLabel(newCron)}` : scheduleLabel(newCron)}
          </Text>
          <Text>Тип: {editRecurring ? 'повторяющаяся' : 'однократная'}</Text>
          <Text>Следующее срабатывание: {next ? formatTime(next.getTime()) : '—'}</Text>
          {cronChanged && (
            <Text dimColor>Якорь расписания сброшен — сработает в ближайшее новое время</Text>
          )}
        </Box>
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Промпт:</Text>
          <Text>{editPromptField.value}</Text>
        </Box>
        {editError && <Text color="red">{editError}</Text>}
        <Box marginTop={1}>
          <Text dimColor>
            Enter — сохранить · s — повтор/однократно · Esc — назад · срабатывает только в работающем CLI
          </Text>
        </Box>
      </Box>
    )
  }

  if (sessionLogs !== null) {
    return (
      <LogSelector
        logs={sessionLogs}
        onSelect={handleSessionSelect}
        onCancel={() => setSessionLogs(null)}
      />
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
          {taskName(task) && <Text>Название: {taskName(task)}</Text>}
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
        {confirmDelete && (
          <Text color="yellow">
            Удалить это задание ({task.id})? y — да, n — нет
          </Text>
        )}
        <Box marginTop={1}>
          <Text dimColor>
            Esc — к списку · e — изменить · d — удалить · s — сессия задания · q — выход · время примерное: джиттер планировщика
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
          <Box flexDirection="column">
            <Text dimColor>
              {'  '}
              {formatTableRow(TASK_COLUMNS.map(c => ({ text: c.header, width: c.width })))}
            </Text>
            {rows.map((row, index) => (
              <Text key={row.task.id} color={index === selected ? 'cyan' : undefined}>
                {index === selected ? '❯ ' : '  '}
                {formatTableRow(taskRowCells(row))}
              </Text>
            ))}
          </Box>
        )}
      </Box>
      {confirmDelete && (
        <Text color="yellow">
          Удалить выбранное задание ({rows[selected]?.task.id})? y — да, n — нет
        </Text>
      )}
      {notice && <Text color="green">{notice}</Text>}
      <Box marginTop={1}>
        <Text dimColor>
          ↑/↓ — выбор · Enter — детали · e — изменить · d — удалить · c — создать · r — обновить · q — выход
          {busy ? ' · обновляется…' : ''}
        </Text>
      </Box>
    </Box>
  )
}

export const call: LocalJSXCommandCall = (onDone, context) =>
  Promise.resolve(<Automations onDone={onDone} context={context} />)
