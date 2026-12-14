// Автозаглушка (scripts/stub_missing.py): файл отсутствует в публичном дампе,
// импортируется из utils/filePersistence/filePersistence.ts за выключенным фича-флагом.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;

// Дописано scripts/fix_stubs_exports.py: именованные импорты из соседних модулей.
export const DEFAULT_UPLOAD_CONCURRENCY = anyStub;
export const FILE_COUNT_LIMIT = anyStub;
export const OUTPUTS_SUBDIR = anyStub;
export const TurnStartTime = anyStub;
