// Заглушка: BYOC environment-runner не входит в публичный дамп (флаг BYOC_ENVIRONMENT_RUNNER выключен).
export async function environmentRunnerMain(_args: string[]): Promise<never> {
  throw new Error('environment-runner отсутствует в OSS-сборке (флаг BYOC_ENVIRONMENT_RUNNER выключен)');
}
