// Обрезка и паддинг табличных ячеек по отображаемой ширине (кириллица,
// стрелки, многоточие). Чистые функции — покрыты tableRow.test.ts.

import { stringWidth } from '../ink/stringWidth.js'

/**
 * Обрезает text до отображаемой ширины displayWidth; если пришлось резать,
 * добавляет «…» (1 колонка). Ширина 0 — пустая строка, 1 — «…».
 */
export function truncateToWidth(text: string, displayWidth: number): string {
  if (displayWidth <= 0) return ''
  if (stringWidth(text) <= displayWidth) return text
  if (displayWidth === 1) return '…'
  let out = ''
  let used = 0
  for (const ch of text) {
    const w = stringWidth(ch)
    if (used + w > displayWidth - 1) break
    out += ch
    used += w
  }
  // Висящий пробел перед «…» некрасив: подрезаем его.
  return out.trimEnd() + '…'
}

/** Ячейка фиксированной ширины: обрезка + добивка пробелами. */
export function padCell(text: string, displayWidth: number): string {
  const truncated = truncateToWidth(text, displayWidth)
  const pad = Math.max(0, displayWidth - stringWidth(truncated))
  return truncated + ' '.repeat(pad)
}

/**
 * Строка таблицы из ячеек фиксированных ширин, разделённых одним пробелом.
  * ANSI-подсветка накладывается поверх готовой строки целиком.
 */
export function formatTableRow(
  cells: ReadonlyArray<{ text: string; width: number }>,
): string {
  return cells.map(cell => padCell(cell.text, cell.width)).join(' ')
}
