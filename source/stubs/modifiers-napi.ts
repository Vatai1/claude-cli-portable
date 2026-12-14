// Заглушка: нативный модуль Anthropic для детекта клавиш-модификаторов, в npm отсутствует.
export function prewarm(): void {}
export function isModifierPressed(_modifier: string): boolean {
  return false;
}
