// Замена виртуального модуля 'bun:bundle' (compile-time фича-флаги официальной сборки).
// Все флаги по умолчанию выключены, кроме AGENT_TRIGGERS (плановые агенты:
// CronCreate/CronList/CronDelete, скилл /loop, .claude/scheduled_tasks.json) —
// включён по умолчанию по решению владельца репозитория.
// Управление: CLAUDE_OSS_FEATURES задаёт полный список флагов через запятую
// (пустое значение — явное выключение всех); переменная не задана — умолчание.
// Файл ~/.local/share/claude-cli-portable/features (команда /triggers, клавиша e)
// подставляется launcher'ом в переменную при запуске, если она не задана в окружении.
const DEFAULT_FEATURES = 'AGENT_TRIGGERS'

const enabled = new Set(
  (process.env.CLAUDE_OSS_FEATURES ?? DEFAULT_FEATURES)
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
)

export function feature(name: string): boolean {
  return enabled.has(String(name).toUpperCase())
}

export const features: Set<string> = enabled
