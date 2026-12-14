// Заглушка (автогенерация scripts/gen_stubs.py): внутренний пакет Anthropic,
// отсутствующий в публичном npm: color-diff-napi. Вызовы из-под фича-флагов — см. CLAUDE_OSS_FEATURES.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;
export const ColorDiff = anyStub;
export const ColorFile = anyStub;
export const getSyntaxTheme = anyStub;
