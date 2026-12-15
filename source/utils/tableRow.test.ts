// truncateToWidth / padCell / formatTableRow: ширина по символам, не байтам.

import { describe, expect, it } from 'bun:test'
import { formatTableRow, padCell, truncateToWidth } from './tableRow.js'

describe('truncateToWidth', () => {
  it('короткий текст не трогает', () => {
    expect(truncateToWidth('abc', 10)).toBe('abc')
    expect(truncateToWidth('сводка', 6)).toBe('сводка')
  })

  it('режет по отображаемой ширине с многоточием', () => {
    expect(truncateToWidth('abcdef', 4)).toBe('abc…')
    // кириллица: 6 видимых колонок
    expect(truncateToWidth('сводка', 4)).toBe('сво…')
  })

  it('ровно влезающее — без многоточия', () => {
    expect(truncateToWidth('abcd', 4)).toBe('abcd')
  })

  it('вырожденные ширины', () => {
    expect(truncateToWidth('abc', 1)).toBe('…')
    expect(truncateToWidth('abc', 0)).toBe('')
  })
})

describe('padCell', () => {
  it('добивает пробелами до ширины', () => {
    expect(padCell('ab', 5)).toBe('ab   ')
    expect(padCell('сводка', 8)).toBe('сводка  ')
  })

  it('обрезает длинное', () => {
    expect(padCell('abcdef', 4)).toBe('abc…')
  })
})

describe('formatTableRow', () => {
  it('склеивает ячейки фиксированной ширины одним пробелом', () => {
    const row = formatTableRow([
      { text: 'Утренняя сводка', width: 10 },
      { text: '0 9 * * *', width: 12 },
      { text: 'повт.', width: 6 },
    ])
    // 10 + 1 + 12 + 1 + 6 = 30 колонок
    expect(row.length).toBe(30)
    expect(row.startsWith('Утренняя…')).toBe(true)
    expect(row.endsWith('повт. ')).toBe(true)
  })
})
