// Заглушка: фоновые сессии (ps/logs/attach/kill/--bg) не входят в публичный дамп (флаг BG_SESSIONS выключен).
const unavailable = async () => {
  throw new Error('фоновые сессии отсутствуют в OSS-сборке (флаг BG_SESSIONS выключен)');
};
export const psHandler = unavailable;
export const logsHandler = unavailable;
export const attachHandler = unavailable;
export const killHandler = unavailable;
export const handleBgFlag = unavailable;
