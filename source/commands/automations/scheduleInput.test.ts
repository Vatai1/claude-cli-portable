import { describe, expect, it } from 'bun:test'

import { scheduleToCron } from './scheduleInput.js'

// Фиксированное «сейчас»: 15.12.2026 12:00 локального времени.
const NOW = new Date(2026, 11, 15, 12, 0).getTime()

describe('scheduleToCron: интервал', () => {
  it('строит cron из минутного интервала', () => {
    expect(scheduleToCron('interval', '30m', NOW)).toEqual({
      cron: '*/30 * * * *',
      recurring: true,
    })
  })

  it('строит cron из часового интервала', () => {
    expect(scheduleToCron('interval', '2h', NOW)).toEqual({
      cron: '0 */2 * * *',
      recurring: true,
    })
  })

  it('отклоняет неверный формат и диапазоны', () => {
    expect(scheduleToCron('interval', '30', NOW).error).toBeDefined()
    expect(scheduleToCron('interval', '61m', NOW).error).toBeDefined()
    expect(scheduleToCron('interval', '24h', NOW).error).toBeDefined()
    expect(scheduleToCron('interval', '0m', NOW).error).toBeDefined()
  })
})

describe('scheduleToCron: ежедневно', () => {
  it('строит cron из HH:MM', () => {
    expect(scheduleToCron('daily', '9:00', NOW)).toEqual({
      cron: '0 9 * * *',
      recurring: true,
    })
  })

  it('отклоняет неверное время', () => {
    expect(scheduleToCron('daily', '25:00', NOW).error).toBeDefined()
    expect(scheduleToCron('daily', '9:61', NOW).error).toBeDefined()
    expect(scheduleToCron('daily', '9am', NOW).error).toBeDefined()
  })
})

describe('scheduleToCron: свой cron', () => {
  it('пропускает валидное выражение и нормализует пробелы', () => {
    expect(scheduleToCron('cron', '*/10  *   * * *', NOW)).toEqual({
      cron: '*/10 * * * *',
      recurring: true,
    })
  })

  it('отклоняет мусор', () => {
    expect(scheduleToCron('cron', 'не cron', NOW).error).toBeDefined()
  })
})

describe('scheduleToCron: однократно', () => {
  it('строит закреплённый cron из будущей даты', () => {
    expect(scheduleToCron('once', '2026-12-16 09:05', NOW)).toEqual({
      cron: '5 9 16 12 *',
      recurring: false,
    })
  })

  it('принимает дату с разделителем T', () => {
    expect(scheduleToCron('once', '2026-12-16T09:05', NOW).cron).toBe('5 9 16 12 *')
  })

  it('отклоняет прошедшее время', () => {
    expect(scheduleToCron('once', '2026-12-15 11:00', NOW).error).toBeDefined()
  })

  it('отклоняет несуществующую дату', () => {
    expect(scheduleToCron('once', '2026-02-31 10:00', NOW).error).toBeDefined()
  })

  it('отклоняет неверный формат', () => {
    expect(scheduleToCron('once', 'завтра в 9', NOW).error).toBeDefined()
  })
})
