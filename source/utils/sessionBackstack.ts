// Стек возврата между сессиями: /back возвращает в сессию, из которой
// провалились в текущую. REPL-колбэк resume пушит источник перед прыжком
// (сам возврат — нет); /back снимает. Чистый модуль — покрыт тестами.

const stack: string[] = []

/** Запомнить сессию, из которой уходим (вызывается перед сменой сессии). */
export function pushReturnSession(sessionId: string): void {
  stack.push(sessionId)
}

/**
 * Сессия для возврата: верхушка стека, не совпадающая с текущей.
 * Совпадающие снимаются по пути — так повторные прыжки не копят мусор.
 */
export function popReturnableSession(currentSessionId: string): string | undefined {
  while (stack.length > 0) {
    const id = stack.pop()!
    if (id !== currentSessionId) return id
  }
  return undefined
}

/** Есть ли куда возвращаться (для подсказок). */
export function hasReturnPath(): boolean {
  return stack.length > 0
}

/** Только для тестов: очистить стек. */
export function resetReturnStackForTest(): void {
  stack.length = 0
}
