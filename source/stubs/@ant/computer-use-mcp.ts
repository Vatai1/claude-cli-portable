// Заглушка (автогенерация scripts/gen_stubs.py): внутренний пакет Anthropic,
// отсутствующий в публичном npm: @ant/computer-use-mcp. Вызовы из-под фича-флагов — см. CLAUDE_OSS_FEATURES.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;
export const API_RESIZE_PARAMS = anyStub;
export const ComputerExecutor = anyStub;
export const DEFAULT_GRANT_FLAGS = anyStub;
export const DisplayGeometry = anyStub;
export const FrontmostApp = anyStub;
export const InstalledApp = anyStub;
export const ResolvePrepareCaptureResult = anyStub;
export const RunningApp = anyStub;
export const ScreenshotResult = anyStub;
export const bindSessionContext = anyStub;
export const buildComputerUseTools = anyStub;
export const createComputerUseMcpServer = anyStub;
export const targetImageSize = anyStub;
