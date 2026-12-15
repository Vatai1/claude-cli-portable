// Подсказка команд в промпте мастера заданий: когда набираемое слово
// начинается с «/», показываем подходящие команды; Tab дополняет выбранную.
// Чистые функции — покрыты commandHint.test.ts.

/** Границы слова, в котором стоит каретка (эксклюзивный end). */
export function wordBounds(
  value: string,
  cursor: number,
): { start: number; end: number } {
  let start = cursor
  while (start > 0 && !/\s/.test(value[start - 1] ?? '')) start--
  let end = cursor
  while (end < value.length && !/\s/.test(value[end] ?? '')) end++
  return { start, end }
}

/**
 * Набираемое слово с «/» в позиции каретки, либо undefined. Слово закрыто
 * пробелом справа от каретки — подсказка не нужна: команда уже введена.
 */
export function currentSlashWord(
  value: string,
  cursor: number,
): string | undefined {
  const { start, end } = wordBounds(value, cursor)
  if (start === end) return undefined
  const word = value.slice(start, end)
  return word.length > 1 && word.startsWith('/') ? word : undefined
}

/** Команды, начинающиеся с текста после «/» (без учёта регистра). */
export function matchCommands(
  token: string,
  names: ReadonlyArray<string>,
  limit = 5,
): string[] {
  const query = token.slice(1).toLowerCase()
  return [...names]
    .filter(name => name.length > 0 && name.toLowerCase().startsWith(query))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, limit)
}

/**
 * Заменяет набираемое слово на выбранную команду с пробелом после неё
 * (как в шелле) и ставит каретку за пробел. Команда передаётся без «/» —
 * префикс восстанавливается здесь.
 */
export function completeSlashWord(
  value: string,
  cursor: number,
  command: string,
): { value: string; cursor: number } {
  const { start, end } = wordBounds(value, cursor)
  const next = `${value.slice(0, start)}/${command} ${value.slice(end)}`
  return { value: next, cursor: start + command.length + 2 }
}
