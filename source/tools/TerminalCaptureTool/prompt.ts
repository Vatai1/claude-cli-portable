// Автозаглушка (scripts/stub_missing.py): файл отсутствует в публичном дампе,
// импортируется из utils/permissions/classifierDecision.ts за выключенным фича-флагом.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;
