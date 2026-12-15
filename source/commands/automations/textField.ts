// Однострочный редактор для полей мастера /automations: каретка внутри
// текста, стрелки/Home/End, Backspace/Delete в позиции каретки, вставка в
// позицию. Чистые функции — покрыты textField.test.ts.

export type TextFieldKey = {
  return: boolean
  escape: boolean
  backspace: boolean
  delete: boolean
  ctrl: boolean
  meta: boolean
  tab: boolean
  leftArrow?: boolean
  rightArrow?: boolean
  home?: boolean
  end?: boolean
}

export type TextFieldState = {
  value: string
  /** Позиция каретки: 0..value.length. Совпадает с длиной — каретка в конце. */
  cursor: number
}

export type TextFieldResult =
  | { kind: 'idle' }
  | { kind: 'edit'; state: TextFieldState }
  | { kind: 'submit'; value: string }
  | { kind: 'cancel' }

export const EMPTY_TEXT_FIELD: TextFieldState = { value: '', cursor: 0 }

/** Поле с текстом и кареткой в конце. */
export function makeTextField(value: string): TextFieldState {
  return { value, cursor: value.length }
}

/** Движение каретки: без изменения позиции — idle. */
function move(state: TextFieldState, cursor: number): TextFieldResult {
  return cursor === state.cursor
    ? { kind: 'idle' }
    : { kind: 'edit', state: { ...state, cursor } }
}

/**
 * Одно нажатие по полю. Возвращает новое состояние, сабмит (Enter или
 * вставка с переводом строки — как в терминале) либо отмену (Esc).
 *
 * Поддержка: ←/→, Home/End (+ Ctrl+A/Ctrl+E), Backspace до каретки,
 * Delete после каретки, Ctrl+U — очистить, Ctrl+K — удалить до конца,
 * вставка в позицию каретки; Ctrl+Enter-подобный мусор игнорируется.
 */
export function applyTextFieldKey(
  state: TextFieldState,
  input: string,
  key: TextFieldKey,
): TextFieldResult {
  if (key.escape) return { kind: 'cancel' }
  if (key.return) return { kind: 'submit', value: state.value }

  if (key.leftArrow || (key.ctrl && input === 'b')) {
    return move(state, Math.max(0, state.cursor - 1))
  }
  if (key.rightArrow || (key.ctrl && input === 'f')) {
    return move(state, Math.min(state.value.length, state.cursor + 1))
  }
  if (key.home || (key.ctrl && input === 'a')) {
    return move(state, 0)
  }
  if (key.end || (key.ctrl && input === 'e')) {
    return move(state, state.value.length)
  }

  if (key.backspace) {
    if (state.cursor === 0) return { kind: 'idle' }
    const value =
      state.value.slice(0, state.cursor - 1) + state.value.slice(state.cursor)
    return { kind: 'edit', state: { value, cursor: state.cursor - 1 } }
  }
  if (key.delete) {
    if (state.cursor >= state.value.length) return { kind: 'idle' }
    const value =
      state.value.slice(0, state.cursor) + state.value.slice(state.cursor + 1)
    return { kind: 'edit', state: { value, cursor: state.cursor } }
  }

  if (key.ctrl && (input === 'u' || input === 'U')) {
    return { kind: 'edit', state: { value: '', cursor: 0 } }
  }
  if (key.ctrl && (input === 'k' || input === 'K')) {
    return {
      kind: 'edit',
      state: { value: state.value.slice(0, state.cursor), cursor: state.cursor },
    }
  }

  if (key.ctrl || key.meta || key.tab) return { kind: 'idle' }
  if (input) {
    // Вставка может прийти одним событием, возможно с переводом строки —
    // считаем это Enter, как в connect.tsx.
    const containsReturn = /[\r\n]/.test(input)
    const cleaned = input.replace(/[\x00-\x1f\x7f]/g, '')
    if (containsReturn) {
      return {
        kind: 'submit',
        value:
          state.value.slice(0, state.cursor) +
          cleaned +
          state.value.slice(state.cursor),
      }
    }
    if (cleaned) {
      return {
        kind: 'edit',
        state: {
          value:
            state.value.slice(0, state.cursor) +
            cleaned +
            state.value.slice(state.cursor),
          cursor: state.cursor + cleaned.length,
        },
      }
    }
  }
  return { kind: 'idle' }
}
