#!/usr/bin/env python3
"""Генерирует заглушки для внутренних пакетов Anthropic (@ant/*, color-diff-napi),
которых нет в публичном npm. Собирает все именованные импорты по исходникам
и создаёт .ts-модули, экспортирующие ровно эти имена (плюс default).
Запускать из корня репозитория исходников."""
import collections
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STUBS = os.path.join(ROOT, 'stubs')

SPEC_RE = re.compile(
    r"""(?:import|export)\s+(?:type\s+)?(?:\*\s+as\s+\w+|(\{[^}]*\}))\s*from\s*['"](@ant/[A-Za-z0-9_./-]+|color-diff-napi)['"]""",
    re.S,
)
SIDECAR_RE = re.compile(r"""import\s+['"](@ant/[A-Za-z0-9_./-]+|color-diff-napi)['"]""")

names_by_spec: dict[str, set[str]] = collections.defaultdict(set)
specs: set[str] = set()

for dirpath, dirnames, filenames in os.walk(ROOT):
    dirnames[:] = [d for d in dirnames if d not in ('node_modules', '.git', 'stubs')]
    for fn in filenames:
        if not fn.endswith(('.ts', '.tsx')):
            continue
        path = os.path.join(dirpath, fn)
        try:
            text = open(path, encoding='utf-8', errors='ignore').read()
        except OSError:
            continue
        for m in SPEC_RE.finditer(text):
            spec = m.group(2)
            specs.add(spec)
            names_by_spec[spec].add('__stubDefault')
            if m.group(1):
                for item in m.group(1).strip('{}').split(','):
                    item = item.strip()
                    if not item:
                        continue
                    name = item.split(' as ')[0].strip().split(':')[0].strip()
                    if name.startswith('type '):
                        continue  # type-only имена стираются на этапе сборки
                    if name:
                        names_by_spec[spec].add(name)
        for m in SIDECAR_RE.finditer(text):
            specs.add(m.group(1))
            names_by_spec[m.group(1)].add('__stubDefault')

def stub_path(spec: str) -> str:
    if spec == 'color-diff-napi':
        return os.path.join(STUBS, 'color-diff-napi.ts')
    return os.path.join(STUBS, *spec.split('/')) + '.ts'

written = []
for spec in sorted(specs):
    path = stub_path(spec)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    names = sorted(names_by_spec[spec] - {'__stubDefault'})
    lines = [
        '// Заглушка (автогенерация scripts/gen_stubs.py): внутренний пакет Anthropic,',
        f'// отсутствующий в публичном npm: {spec}. Вызовы из-под фича-флагов — см. CLAUDE_OSS_FEATURES.',
        'const anyStub: any = new Proxy(function () {}, {',
        '  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),',
        '  apply: () => anyStub,',
        '});',
        'export default anyStub;',
    ]
    for name in names:
        lines.append(f'export const {name} = anyStub;')
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    written.append((spec, len(names)))

for spec, n in written:
    print(f'{spec}: {n} имен')
print(f'Итого заглушек: {len(written)}')
