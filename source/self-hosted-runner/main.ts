// Заглушка: self-hosted runner не входит в публичный дамп (флаг SELF_HOSTED_RUNNER выключен).
export async function selfHostedRunnerMain(_args: string[]): Promise<never> {
  throw new Error('self-hosted-runner отсутствует в OSS-сборке (флаг SELF_HOSTED_RUNNER выключен)');
}
