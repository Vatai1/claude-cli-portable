// Заглушка: подсистема daemon не входит в публичный дамп исходников (флаг DAEMON выключен).
export async function daemonMain(_args: string[]): Promise<never> {
  throw new Error('режим daemon отсутствует в OSS-сборке (флаг DAEMON выключен)');
}
