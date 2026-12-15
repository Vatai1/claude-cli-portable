// applyTextFieldKey: кареточный ввод полей мастера /automations.

import { describe, expect, it } from 'bun:test'
import { applyTextFieldKey, makeTextField, type TextFieldKey } from './textField.js'

const K = (patch: Partial<TextFieldKey> = {}): TextFieldKey => ({
  return: false,
  escape: false,
  backspace: false,
  delete: false,
  ctrl: false,
  meta: false,
  tab: false,
  ...patch,
})

const key = (input: string, patch: Partial<TextFieldKey> = {}) =>
  ({ input, key: K(patch) }) as const

describe('applyTextFieldKey: каретка и навигация', () => {
  it('стрелки двигают каретку и клампятся', () => {
    const s = makeTextField('abc') // каретка в конце
    const left = applyTextFieldKey(s, '', K({ leftArrow: true }))
    expect(left).toEqual({ kind: 'edit', state: { value: 'abc', cursor: 2 } })
    const leftEdge = applyTextFieldKey(
      { value: 'abc', cursor: 0 },
      '',
      K({ leftArrow: true }),
    )
    expect(leftEdge).toEqual({ kind: 'idle' })
    const right = applyTextFieldKey(
      { value: 'abc', cursor: 2 },
      '',
      K({ rightArrow: true }),
    )
    expect(right).toEqual({ kind: 'edit', state: { value: 'abc', cursor: 3 } })
    const rightEdge = applyTextFieldKey(
      { value: 'abc', cursor: 3 },
      '',
      K({ rightArrow: true }),
    )
    expect(rightEdge).toEqual({ kind: 'idle' })
  })

  it('Home/End и Ctrl+A/Ctrl+E прыгают к краям', () => {
    const s = { value: 'abc', cursor: 1 }
    expect(applyTextFieldKey(s, '', K({ home: true }))).toEqual({
      kind: 'edit',
      state: { value: 'abc', cursor: 0 },
    })
    expect(applyTextFieldKey(s, '', K({ end: true }))).toEqual({
      kind: 'edit',
      state: { value: 'abc', cursor: 3 },
    })
    expect(applyTextFieldKey(s, 'a', K({ ctrl: true }))).toEqual({
      kind: 'edit',
      state: { value: 'abc', cursor: 0 },
    })
    expect(applyTextFieldKey(s, 'e', K({ ctrl: true }))).toEqual({
      kind: 'edit',
      state: { value: 'abc', cursor: 3 },
    })
  })

  it('Backspace удаляет до каретки, Delete — после', () => {
    const s = { value: 'abc', cursor: 2 }
    expect(applyTextFieldKey(s, '', K({ backspace: true }))).toEqual({
      kind: 'edit',
      state: { value: 'ac', cursor: 1 },
    })
    expect(
      applyTextFieldKey({ value: 'abc', cursor: 0 }, '', K({ backspace: true })),
    ).toEqual({ kind: 'idle' })
    expect(applyTextFieldKey({ value: 'abc', cursor: 1 }, '', K({ delete: true }))).toEqual({
      kind: 'edit',
      state: { value: 'ac', cursor: 1 },
    })
    expect(
      applyTextFieldKey({ value: 'abc', cursor: 3 }, '', K({ delete: true })),
    ).toEqual({ kind: 'idle' })
  })

  it('вставка символов попадает в позицию каретки', () => {
    const s = { value: 'ac', cursor: 1 }
    expect(applyTextFieldKey(s, 'b', K())).toEqual({
      kind: 'edit',
      state: { value: 'abc', cursor: 2 },
    })
    // многосимвольная вставка — тоже в позицию
    expect(applyTextFieldKey({ value: 'ad', cursor: 1 }, 'bc', K())).toEqual({
      kind: 'edit',
      state: { value: 'abcd', cursor: 3 },
    })
  })

  it('Ctrl+U очищает поле, Ctrl+K удаляет до конца строки', () => {
    expect(applyTextFieldKey({ value: 'abc', cursor: 2 }, 'u', K({ ctrl: true }))).toEqual({
      kind: 'edit',
      state: { value: '', cursor: 0 },
    })
    expect(applyTextFieldKey({ value: 'abcd', cursor: 2 }, 'k', K({ ctrl: true }))).toEqual({
      kind: 'edit',
      state: { value: 'ab', cursor: 2 },
    })
  })

  it('Enter сабмитит значение, вставка с переводом строки — тоже', () => {
    expect(applyTextFieldKey({ value: 'abc', cursor: 1 }, '', K({ return: true }))).toEqual({
      kind: 'submit',
      value: 'abc',
    })
    // вставка с \r в середине поля: текст вставляется, сабмит с полным значением
    expect(applyTextFieldKey({ value: 'ad', cursor: 1 }, 'bc\r', K())).toEqual({
      kind: 'submit',
      value: 'abcd',
    })
  })

  it('Esc отменяет, прочий мусор игнорируется', () => {
    expect(applyTextFieldKey({ value: 'abc', cursor: 1 }, '', K({ escape: true }))).toEqual({
      kind: 'cancel',
    })
    expect(applyTextFieldKey({ value: 'abc', cursor: 1 }, '', K({ ctrl: true }))).toEqual({
      kind: 'idle',
    })
    expect(applyTextFieldKey({ value: 'abc', cursor: 1 }, '', K({ tab: true }))).toEqual({
      kind: 'idle',
    })
    expect(
      applyTextFieldKey({ value: 'abc', cursor: 1 }, '', K({ upArrow: true })),
    ).toEqual({ kind: 'idle' })
  })
})
