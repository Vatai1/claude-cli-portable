// Замена виртуального модуля 'bun:bundle' (compile-time фича-флаги официальной сборки).
// Все флаги по умолчанию выключены (стабильное ядро без экспериментальных подсистем).
// Включить выборочно: CLAUDE_OSS_FEATURES="BUDDY,VOICE_MODE" bun ...
const enabled = new Set(
  (process.env.CLAUDE_OSS_FEATURES ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean),
);

export function feature(name: string): boolean {
  return enabled.has(String(name).toUpperCase());
}

export const features: Set<string> = enabled;
