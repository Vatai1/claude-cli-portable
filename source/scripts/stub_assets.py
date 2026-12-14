#!/usr/bin/env python3
"""Создаёт плейсхолдерные текстовые ассеты (.md/.txt), отсутствующие в дампе.
Bun импортирует их как строки. Цикл: билд → ошибки → файлы → снова."""
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ERR_RE = re.compile(r'Could not resolve: "([^"]+\.(?:md|txt))"\s*\n\s*at ([^\s:]+(?:/[^\s:]+)):(\d+):(\d+)')
MAX_ITER = 15

SKILL_MD = """---
name: {name}
description: Содержимое недоступно в OSS-сборке (файл отсутствует в публичном дампе исходников).
---

Этот встроенный скилл не входит в публичный дамп исходников Claude Code.
"""

def content_for(path: str) -> str:
    if path.endswith('SKILL.md'):
        return SKILL_MD.format(name=os.path.basename(os.path.dirname(path)))
    return '(содержимое отсутствует в публичном дампе исходников)\n'

created = []
for i in range(MAX_ITER):
    proc = subprocess.run(
        ['bun', 'build', './claude-oss.tsx', '--outdir', '/tmp/cc-build', '--target', 'bun'],
        cwd=ROOT, capture_output=True, text=True, timeout=280)
    out = proc.stdout + proc.stderr
    errs = ERR_RE.findall(out)
    if not errs:
        left = [l for l in out.splitlines() if 'Could not resolve' in l]
        print(f'Итерация {i+1}: текстовых ассетов не хватает: {len(left)}')
        for l in left[:10]:
            print(' ', l.strip())
        break
    now = 0
    for spec, importer, _l, _c in errs:
        target = os.path.normpath(os.path.join(os.path.dirname(importer.strip()), spec))
        if not target.startswith(ROOT) or os.path.exists(target):
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, 'w', encoding='utf-8') as f:
            f.write(content_for(target))
        created.append(os.path.relpath(target, ROOT))
        now += 1
    print(f'Итерация {i+1}: +{now} ассетов')
    if now == 0:
        break

print(f'Всего ассетов создано: {len(created)}')
