// isHotkey: буква-хоткей работает в обеих раскладках — латинская или
// кириллическая на той же физической клавише (QWERTY ↔ ЙЦУКЕН).

import { describe, expect, it } from 'bun:test'
import { isHotkey } from './hotkey.js'

describe('isHotkey', () => {
  it('латиница матчится напрямую', () => {
    expect(isHotkey('e', 'e')).toBe(true)
    expect(isHotkey('r', 'r')).toBe(true)
    expect(isHotkey('c', 'c')).toBe(true)
    expect(isHotkey('q', 'q')).toBe(true)
    expect(isHotkey('s', 's')).toBe(true)
  })

  it('кириллица с той же физической клавиши матчится', () => {
    // физическая E в русской раскладке печатает «у»
    expect(isHotkey('у', 'e')).toBe(true)
    expect(isHotkey('к', 'r')).toBe(true)
    expect(isHotkey('с', 'c')).toBe(true)
    expect(isHotkey('й', 'q')).toBe(true)
    expect(isHotkey('ы', 's')).toBe(true)
    expect(isHotkey('в', 'd')).toBe(true)
    expect(isHotkey('н', 'y')).toBe(true)
    expect(isHotkey('т', 'n')).toBe(true)
  })

  it('регистр не важен', () => {
    expect(isHotkey('У', 'e')).toBe(true)
    expect(isHotkey('E', 'e')).toBe(true)
  })

  it('чужие буквы и пустая строка не матчатся', () => {
    expect(isHotkey('ф', 'e')).toBe(false)
    expect(isHotkey('е', 'e')).toBe(false) // кириллическая «е» — это физическая T
    expect(isHotkey('e', 'r')).toBe(false)
    expect(isHotkey('', 'e')).toBe(false)
    expect(isHotkey('у', 'r')).toBe(false)
  })
})
