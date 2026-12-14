// Автозаглушка (scripts/stub_missing.py): файл отсутствует в публичном дампе,
// импортируется из tools/AgentTool/runAgent.ts за выключенным фича-флагом.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;

// Дописано scripts/fix_stubs_exports.py: именованные импорты из соседних модулей.
export const MonitorMcpTaskState = anyStub;
