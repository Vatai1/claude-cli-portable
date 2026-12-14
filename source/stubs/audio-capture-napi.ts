// Заглушка внутреннего нативного аудиомодуля (VOICE_MODE выключен, не вызывается).
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => '' : anyStub),
  apply: () => anyStub,
});
export default anyStub;
