// Разбор человекочитаемого ввода мастера создания заданий (/automations)
// в cron-выражение. Чистые функции — покрыты scheduleInput.test.ts.

import { parseCronExpression } from '../../utils/cron.js'

export type ScheduleKind = 'interval' | 'daily' | 'cron' | 'once'

export type SchedulePlan = {
  /** Готовое cron-выражение (локальное время), если ввод корректен. */
  cron?: string
  /** Повторяющаяся (true) или однократная (false) задача. */
  recurring: boolean
  /** Текст ошибки для показа в мастере (когда cron не построен). */
  error?: string
}

export const SCHEDULE_KINDS: Array<{
  id: ScheduleKind
  label: string
  hint: string
}> = [
  {
    id: 'interval',
    label: 'интервал',
    hint: 'каждые N минут/часов — например 30m или 2h',
  },
  { id: 'daily', label: 'ежедневно', hint: 'время HH:MM — например 9:00' },
  {
    id: 'cron',
    label: 'свой cron',
    hint: '5 полей M H DoM Mon DoW — например */10 * * * *',
  },
  {
    id: 'once',
    label: 'однократно',
    hint: 'дата и время ГГГГ-ММ-ДД ЧЧ:ММ — например 2026-12-16 09:00',
  },
]

/** Гарантирует, что построенный cron парсится; иначе — ошибка. */
function finish(cron: string, recurring: boolean): SchedulePlan {
  return parseCronExpression(cron)
    ? { cron, recurring }
    : { recurring, error: 'Не удалось построить cron — проверьте значение' }
}

/** «30m»/«2h» → интервал; «9:00» → ежедневно; сырой cron; «ГГГГ-ММ-ДД ЧЧ:ММ» → разовая. */
export function scheduleToCron(
  kind: ScheduleKind,
  value: string,
  now: number = Date.now(),
): SchedulePlan {
  const trimmed = value.trim()
  switch (kind) {
    case 'interval': {
      const m = /^(\d+)([mh])$/.exec(trimmed)
      if (!m) {
        return { recurring: true, error: 'Формат: Nm или Nh — например 30m, 2h' }
      }
      const n = Number(m[1])
      if (m[2] === 'm') {
        if (n < 1 || n > 59) return { recurring: true, error: 'Минуты: 1–59' }
        return finish(`*/${n} * * * *`, true)
      }
      if (n < 1 || n > 23) return { recurring: true, error: 'Часы: 1–23' }
      return finish(`0 */${n} * * *`, true)
    }
    case 'daily': {
      const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed)
      if (!m) return { recurring: true, error: 'Формат: HH:MM — например 9:00' }
      const hour = Number(m[1])
      const minute = Number(m[2])
      if (hour > 23 || minute > 59) {
        return { recurring: true, error: 'Часы 0–23, минуты 0–59' }
      }
      return finish(`${minute} ${hour} * * *`, true)
    }
    case 'cron': {
      const cron = trimmed.replace(/\s+/g, ' ')
      if (!parseCronExpression(cron)) {
        return {
          recurring: true,
          error: 'Не похоже на cron из 5 полей: M H DoM Mon DoW',
        }
      }
      return { cron, recurring: true }
    }
    case 'once': {
      const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(trimmed)
      if (!m) {
        return {
          recurring: false,
          error: 'Формат: ГГГГ-ММ-ДД ЧЧ:ММ — например 2026-12-16 09:00',
        }
      }
      const year = Number(m[1])
      const month = Number(m[2])
      const day = Number(m[3])
      const hour = Number(m[4])
      const minute = Number(m[5])
      const date = new Date(year, month - 1, day, hour, minute)
      if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day ||
        date.getHours() !== hour ||
        date.getMinutes() !== minute
      ) {
        return { recurring: false, error: 'Такой даты не существует' }
      }
      if (date.getTime() <= now) {
        return { recurring: false, error: 'Время уже прошло' }
      }
      return finish(`${minute} ${hour} ${day} ${month} *`, false)
    }
  }
}
