// Заглушка: шаблонные джобы не входят в публичный дамп (флаг TEMPLATES выключен).
export async function templatesMain(_args: string[]): Promise<never> {
  throw new Error('шаблоны (new/list/reply) отсутствуют в OSS-сборке (флаг TEMPLATES выключен)');
}
