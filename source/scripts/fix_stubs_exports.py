#!/usr/bin/env python3
"""Добавляет в автозаглушки недостающие именованные экспорты.
Сканирует все статические import {…} from и require-деструктуризации репо,
сопоставляет с автозаглушками (маркер stub_missing) и дописывает экспорты.
Предикаты is/has/can/should получают честные boolean-функции (не Proxy)."""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MARKER = 'Автозаглушка (scripts/stub_missing.py)'
SPEC_RE = re.compile(
    r"""(?:import|export)\s+(?:type\s+)?\{([^{}]*)\}\s*from\s*['"](\.[^'"]+)['"]"""
    r"""|\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:require|import)\(\s*['"](\.[^'"]+)['"]\s*\)""",
    re.S,
)
PRED_RE = re.compile(r'^(?:is|has|can|should)[A-Z]')

# 1. собрать все автозаглушки
stubs = {}
for dirpath, dirnames, filenames in os.walk(ROOT):
    dirnames[:] = [d for d in dirnames if d not in ('node_modules', '.git', 'stubs')]
    for fn in filenames:
        if not fn.endswith('.ts'):
            continue
        p = os.path.join(dirpath, fn)
        try:
            head = open(p, encoding='utf-8', errors='ignore').read(600)
        except OSError:
            continue
        if MARKER in head:
            stubs[os.path.normpath(p)] = set()

# 2. собрать все именованные импорты по репо и сопоставить путям
def resolve(importer_dir, spec):
    t = os.path.normpath(os.path.join(importer_dir, spec))
    base, _ext = os.path.splitext(t)
    for cand in (t, base + '.ts', base + '.tsx'):
        if cand in stubs:
            return cand
    return None

for dirpath, dirnames, filenames in os.walk(ROOT):
    dirnames[:] = [d for d in dirnames if d not in ('node_modules', '.git', 'stubs')]
    for fn in filenames:
        if not fn.endswith(('.ts', '.tsx')):
            continue
        p = os.path.join(dirpath, fn)
        try:
            src = open(p, encoding='utf-8', errors='ignore').read()
        except OSError:
            continue
        for m in SPEC_RE.finditer(src):
            names_raw = m.group(1) or m.group(3)
            spec = m.group(2) or m.group(4)
            target = resolve(dirpath, spec)
            if not target:
                continue
            for item in names_raw.split(','):
                item = item.strip()
                if not item:
                    continue
                name = item.split(' as ')[0].strip().split(':')[0].strip()
                if name.startswith('type '):
                    continue
                if name:
                    stubs[target].add(name)

# 3. дописать недостающие экспорты
added = 0
for target, names in sorted(stubs.items()):
    body = open(target, encoding='utf-8').read()
    missing = [n for n in sorted(names) if not re.search(rf'export (?:const|function|class|let|var) {re.escape(n)}\b', body)]
    if not missing:
        continue
    lines = ['', '// Дописано scripts/fix_stubs_exports.py: именованные импорты из соседних модулей.']
    for n in missing:
        if PRED_RE.match(n):
            lines.append(f'export function {n}(..._args: any[]): boolean {{ return false; }}')
        else:
            lines.append(f'export const {n} = anyStub;')
        added += 1
    with open(target, 'a', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    print(f'{os.path.relpath(target, ROOT)}: +{len(missing)} ({", ".join(missing[:8])})')

print(f'Всего дописано экспортов: {added}')
