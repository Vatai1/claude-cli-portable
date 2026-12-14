// Заглушка (автогенерация scripts/gen_stubs.py): внутренний пакет Anthropic,
// отсутствующий в публичном npm: @ant/computer-use-input. Вызовы из-под фича-флагов — см. CLAUDE_OSS_FEATURES.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;
export const ComputerUseInput = anyStub;
export const ComputerUseInputAPI = anyStub;
