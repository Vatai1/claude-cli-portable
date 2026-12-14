// Заглушка (автогенерация scripts/gen_stubs.py): внутренний пакет Anthropic,
// отсутствующий в публичном npm: @ant/claude-for-chrome-mcp. Вызовы из-под фича-флагов — см. CLAUDE_OSS_FEATURES.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;
export const BROWSER_TOOLS = anyStub;
export const createClaudeForChromeMcpServer = anyStub;
