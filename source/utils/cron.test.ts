// cronToHumanRu: русские человекочитаемые описания cron-расписаний.

import { describe, expect, it } from 'bun:test'
import { cronToHumanRu } from './cron.js'

describe('cronToHumanRu', () => {
  it('интервалы в минутах', () => {
    expect(cronToHumanRu('*/1 * * * *')).toBe('каждую минуту')
    expect(cronToHumanRu('*/5 * * * *')).toBe('каждые 5 минут')
    expect(cronToHumanRu('*/15 * * * *')).toBe('каждые 15 минут')
    expect(cronToHumanRu('*/21 * * * *')).toBe('каждые 21 минуту')
  })

  it('ежечасные', () => {
    expect(cronToHumanRu('0 * * * *')).toBe('каждый час')
    expect(cronToHumanRu('30 * * * *')).toBe('каждый час в :30')
    expect(cronToHumanRu('0 */2 * * *')).toBe('каждые 2 часа')
    expect(cronToHumanRu('15 */3 * * *')).toBe('каждые 3 часа в :15')
    expect(cronToHumanRu('0 */5 * * *')).toBe('каждые 5 часов')
  })

  it('ежедневные', () => {
    expect(cronToHumanRu('30 12 * * *')).toBe('каждый день в 12:30')
    expect(cronToHumanRu('0 9 * * *')).toBe('каждый день в 9:00')
  })

  it('по дням недели', () => {
    expect(cronToHumanRu('45 8 * * 1')).toBe('каждый понедельник в 8:45')
    expect(cronToHumanRu('0 9 * * 0')).toBe('каждое воскресенье в 9:00')
    expect(cronToHumanRu('0 10 * * 3')).toBe('каждая среда в 10:00')
  })

  it('будни и выходные', () => {
    expect(cronToHumanRu('30 14 * * 1-5')).toBe('по будням в 14:30')
    expect(cronToHumanRu('0 11 * * 0,6')).toBe('по выходным в 11:00')
    expect(cronToHumanRu('0 11 * * 6,0')).toBe('по выходным в 11:00')
  })

  it('закреплённая дата (однократные)', () => {
    expect(cronToHumanRu('0 9 16 12 *')).toBe('16 декабря в 9:00')
    expect(cronToHumanRu('30 20 1 1 *')).toBe('1 января в 20:30')
  })

  it('непонятное выражение возвращает как есть', () => {
    expect(cronToHumanRu('5 5 5 5 5')).toBe('5 5 5 5 5')
    expect(cronToHumanRu('garbage')).toBe('garbage')
  })
})
