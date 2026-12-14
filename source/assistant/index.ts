// Заглушка: assistant-режим KAIROS (флаг выключен), файлов нет в дампе.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => '' : anyStub),
  apply: () => anyStub,
});
export default anyStub;
