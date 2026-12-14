// Точка входа Claude Code из исходников.
// До загрузки модульного дерева подставляет build-time константы MACRO,
// которые в официальной сборке инлайтит бандлер.
const g = globalThis as unknown as Record<string, unknown>;

g.MACRO = {
  VERSION: '2.1.340-oss',
  PACKAGE_URL: 'https://registry.npmjs.org/@anthropic-ai/claude-code',
  NATIVE_PACKAGE_URL: '',
  FEEDBACK_CHANNEL: 'oss-build',
  BUILD_TIME: new Date().toISOString(),
  VERSION_CHANGELOG: '',
  ISSUES_EXPLAINER: 'https://code.claude.com/docs',
};

await import('./entrypoints/cli.tsx');
export {};

