// Заглушка: подсистема daemon не входит в публичный дамп исходников (флаг DAEMON выключен).
export async function runDaemonWorker(_kind?: string): Promise<never> {
  throw new Error('daemon-воркеры отсутствуют в OSS-сборке (флаг DAEMON выключен)');
}
