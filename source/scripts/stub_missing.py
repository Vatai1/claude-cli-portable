#!/usr/bin/env python3
"""Автостаббер: гоняет bun build, парсит ошибки 'Could not resolve',
вытаскивает из файла-импортёра имена деструктуризации и создаёт .ts-заглушки.
Цикл до чистой сборки по резолюции. Парс-ошибки не чинит — печатает и стоп."""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAX_ITER = 25

ERR_RE = re.compile(r'Could not resolve: "([^"]+)"\s*\n\s*at ([^\s:]+(?:/[^\s:]+)):(\d+):(\d+)')
DESTRUCT_RE_TPL = (
    r'(?:import|export)\s+(?:type\s+)?\{([^{}]*)\}\s*from\s*[\'"]@SPEC@[\'"]'
    r'|\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:require|import)\(\s*[\'"]@SPEC@[\'"]\s*\)'
)

def make_stub(spec: str, importer: str):
    target = os.path.normpath(os.path.join(os.path.dirname(importer), spec))
    if not target.startswith(ROOT):
        return None, 'вне репо'
    base, ext = os.path.splitext(target)
    stub_path = base + '.ts'
    if os.path.exists(stub_path):
        return None, 'уже есть'
    names = []
    src = open(importer, encoding='utf-8', errors='ignore').read()
    m = re.search(DESTRUCT_RE_TPL.replace('@SPEC@', re.escape(spec)), src, re.S)
    if m:
        group = m.group(1) or m.group(2) or ''
        for item in group.split(','):
            item = item.strip()
            if not item:
                continue
            name = item.split(' as ')[0].strip().split(':')[0].strip()
            if name and not name.startswith('type '):
                names.append(name)
    os.makedirs(os.path.dirname(stub_path), exist_ok=True)
    lines = ['// Автозаглушка (scripts/stub_missing.py): файл отсутствует в публичном дампе,',
             f'// импортируется из {os.path.relpath(importer, ROOT)} за выключенным фича-флагом.',
             'const anyStub: any = new Proxy(function () {}, {',
             '  get: (_t, prop) => (prop === Symbol.toPrimitive ? () => "" : anyStub),',
             '  apply: () => anyStub,',
             '});',
             'export default anyStub;']
    for name in sorted(set(names)):
        lines.append(f'export const {name} = anyStub;')
    with open(stub_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    return stub_path, ', '.join(sorted(set(names))) or 'default only'

created_total = []
for i in range(MAX_ITER):
    proc = subprocess.run(
        ['bun', 'build', './claude-oss.tsx', '--outdir', '/tmp/cc-build', '--target', 'bun'],
        cwd=ROOT, capture_output=True, text=True, timeout=280)
    out = proc.stdout + proc.stderr
    errs = ERR_RE.findall(out)
    if not errs:
        other = [l for l in out.splitlines() if 'error' in l.lower() and 'Could not resolve' not in l]
        print(f'Итерация {i+1}: ошибок резолюции нет.')
        if other:
            print('Прочие ошибки:')
            print('\n'.join(other[:15]))
        break
    created_now = []
    for spec, importer, _l, _c in errs:
        importer = importer.strip()
        path, names = make_stub(spec, importer)
        if path:
            created_now.append(f'{os.path.relpath(path, ROOT)}  [{names}]')
    if not created_now:
        print('Ни одной заглушки создать не удалось, но ошибки есть:')
        for spec, importer, l, c in errs[:10]:
            print(f'  {spec}  <- {importer}:{l}')
        break
    created_total.extend(created_now)
    print(f'Итерация {i+1}: +{len(created_now)} заглушек')
else:
    print(f'Достигнут лимит итераций ({MAX_ITER})')

print(f'\nВсего создано заглушек: {len(created_total)}')
for p in created_total:
    print(' ', p)
