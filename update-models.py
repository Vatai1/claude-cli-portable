#!/usr/bin/env python3
import json
import os
import pathlib
import re
import tempfile
import urllib.request

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
with opener.open('http://127.0.0.1:18766/v1/models?provider=codex', timeout=15) as response:
    data = json.load(response)
ids = sorted({item['id'] for item in data['data'] if re.fullmatch(r'gpt-[a-z0-9.-]+', item['id'])})
if not ids:
    raise SystemExit('Mux не вернул допустимые GPT-модели; прежний каталог не изменён.')
path = pathlib.Path(os.environ.get('CODEX_MODELS_FILE', pathlib.Path.home() / '.local/share/claude-cli-portable/models.txt'))
path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.models-')
try:
    with os.fdopen(fd, 'w') as stream:
        stream.write('\n'.join(ids) + '\n')
    os.replace(tmp, path)
finally:
    if os.path.exists(tmp):
        os.unlink(tmp)
print(f'Сохранено моделей: {len(ids)}; каталог: {path}')
