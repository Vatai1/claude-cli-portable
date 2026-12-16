// sessionsForTaskPrompt: сессии, в которых выполнялось задание.

import { describe, expect, it } from 'bun:test'
import type { LogOption } from '../../types/logs.js'
import { sessionsForTaskPrompt, userMessageText } from './taskSessions.js'

const log = (patch: Partial<LogOption>): LogOption => ({
  date: 'd',
  messages: [],
  value: 0,
  created: new Date(0),
  modified: new Date(0),
  firstPrompt: '',
  messageCount: 0,
  isSidechain: false,
  ...patch,
})

describe('userMessageText', () => {
  it('строка из пользовательского сообщения', () => {
    expect(userMessageText({ message: { role: 'user', content: 'привет' } })).toBe('привет')
    expect(userMessageText({ type: 'user', message: { content: 'привет' } })).toBe('привет')
  })

  it('text-блоки склеиваются', () => {
    expect(
      userMessageText({
        message: { role: 'user', content: [{ type: 'text', text: 'а' }, { type: 'text', text: 'б' }] },
      }),
    ).toBe('а\nб')
  })

  it('не-пользовательские и пустые — undefined', () => {
    expect(userMessageText({ message: { role: 'assistant', content: 'x' } })).toBeUndefined()
    expect(userMessageText({ message: { role: 'user', content: [] } })).toBeUndefined()
    expect(userMessageText({ message: { role: 'user', content: 42 } })).toBeUndefined()
  })
})

describe('sessionsForTaskPrompt', () => {
  const P = 'сделай газету'

  it('матчится по первому промпту (lite-логи) и по сообщению в середине', () => {
    const lite = log({ firstPrompt: '  сделай газету ' })
    const mid = log({
      messages: [
        { message: { role: 'user', content: 'другое' } } as never,
        { message: { role: 'user', content: 'сделай газету' } } as never,
      ],
    })
    const none = log({ firstPrompt: 'иное' })
    const found = sessionsForTaskPrompt([none, lite, mid], P)
    expect(found).toHaveLength(2)
    expect(found).toContain(lite)
    expect(found).toContain(mid)
  })

  it('свежие сессии первыми', () => {
    const old = log({ firstPrompt: P, modified: new Date(100) })
    const fresh = log({ firstPrompt: P, modified: new Date(200) })
    expect(sessionsForTaskPrompt([old, fresh], P)[0]).toBe(fresh)
  })

  it('пустой промпт и промпт с пробелами', () => {
    expect(sessionsForTaskPrompt([log({})], '')).toEqual([])
    expect(sessionsForTaskPrompt([log({ firstPrompt: P })], '  сделай газету  ')).toHaveLength(1)
  })
})
