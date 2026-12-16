// Стек возврата сессий: push перед прыжком, pop в /back.

import { afterEach, describe, expect, it } from 'bun:test'
import {
  hasReturnPath,
  popReturnableSession,
  pushReturnSession,
  resetReturnStackForTest,
} from './sessionBackstack.js'

afterEach(() => {
  resetReturnStackForTest()
})

describe('стек возврата', () => {
  it('LIFO: последний уход — первый возврат', () => {
    pushReturnSession('aaa')
    pushReturnSession('bbb')
    expect(popReturnableSession('zzz')).toBe('bbb')
    expect(popReturnableSession('zzz')).toBe('aaa')
  })

  it('пустой стек — undefined, hasReturnPath это отражает', () => {
    expect(popReturnableSession('zzz')).toBeUndefined()
    expect(hasReturnPath()).toBe(false)
    pushReturnSession('aaa')
    expect(hasReturnPath()).toBe(true)
  })

  it('записи, совпадающие с текущей сессией, снимаются без возврата', () => {
    pushReturnSession('zzz') // туда-обратно оставило хвост
    pushReturnSession('bbb')
    expect(popReturnableSession('zzz')).toBe('bbb')
    expect(popReturnableSession('zzz')).toBeUndefined()
  })
})
