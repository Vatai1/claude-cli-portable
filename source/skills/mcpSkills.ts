// Заглушка: MCP-скиллы не входят в публичный дамп (флаг MCP_SKILLS выключен).
export async function fetchMcpSkillsForClient(_client?: unknown): Promise<never[]> {
  return [];
}
