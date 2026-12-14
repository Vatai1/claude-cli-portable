// Автозаглушка (scripts/stub_missing.py): файл отсутствует в публичном дампе,
// импортируется из entrypoints/agentSdkTypes.ts за выключенным фича-флагом.
const anyStub: any = new Proxy(function () {}, {
  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),
  apply: () => anyStub,
});
export default anyStub;

// Дописано scripts/fix_stubs_exports.py: именованные импорты из соседних модулей.
export const AnyZodRawShape = anyStub;
export const ForkSessionOptions = anyStub;
export const ForkSessionResult = anyStub;
export const GetSessionInfoOptions = anyStub;
export const GetSessionMessagesOptions = anyStub;
export const InferShape = anyStub;
export const InternalOptions = anyStub;
export const InternalQuery = anyStub;
export const ListSessionsOptions = anyStub;
export const McpSdkServerConfigWithInstance = anyStub;
export const Options = anyStub;
export const Query = anyStub;
export const SDKSession = anyStub;
export const SDKSessionOptions = anyStub;
export const SdkMcpToolDefinition = anyStub;
export const SessionMessage = anyStub;
export const SessionMutationOptions = anyStub;
