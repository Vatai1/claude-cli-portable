// Заглушка: proactive-подсистема (флаги PROACTIVE/KAIROS выключены).
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => '' : anyStub),
  apply: () => anyStub,
});
export default anyStub;
