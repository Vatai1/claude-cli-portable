// Заглушка (автогенерация scripts/gen_stubs.py): внутренний пакет Anthropic,
// отсутствующий в публичном npm: @ant/computer-use-mcp/types. Вызовы из-под фича-флагов — см. CLAUDE_OSS_FEATURES.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;
export const ComputerUseHostAdapter = anyStub;
export const CoordinateMode = anyStub;
export const CuPermissionRequest = anyStub;
export const CuPermissionResponse = anyStub;
export const CuSubGates = anyStub;
export const DEFAULT_GRANT_FLAGS = anyStub;
export const Logger = anyStub;
