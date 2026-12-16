// /back — вернуться в сессию, из которой провалились в текущую.
// Источник пушится REPL-колбэком resume при каждом переходе (кроме самого
// возврата), так что back работает после /resume, проваливания из задания
// в /automations и из вкладки Chats настроек.

import { getSessionId } from '../../bootstrap/state.js'
import type { LocalJSXCommandCall } from '../../types/command.js'
import { getLastSessionLog } from '../../utils/sessionStorage.js'
import { popReturnableSession } from '../../utils/sessionBackstack.js'

export const call: LocalJSXCommandCall = async (onDone, context) => {
  const targetId = popReturnableSession(getSessionId())
  if (!targetId) {
    onDone('Возврат: некуда — в этой сессии ещё не было переходов в другие чаты')
    return null
  }
  const log = await getLastSessionLog(targetId)
  if (!log) {
    onDone(
      `Возврат: сессия ${targetId} не найдена — возможно, её файл удалён`,
    )
    return null
  }
  try {
    // entrypoint 'back': колбэк resume не запишет текущую сессию в стек.
    await context.resume?.(targetId, log, 'back')
    onDone(undefined, { display: 'skip' })
  } catch (error) {
    onDone(`Возврат не удался: ${(error as Error).message}`)
  }
  return null
}
