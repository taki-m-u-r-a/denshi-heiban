#!/bin/bash
# APK を作り、アプリの更新機能が見る dist/ を書き換える。使い方: ./release.sh "変更内容"
set -euo pipefail
cd "$(dirname "$0")"
./build.sh
export NOTES="${1:?変更内容を書いてください}"
python3 - <<'P'
import hashlib, json, os, re, shutil
m = open('app/src/main/AndroidManifest.xml', encoding='utf-8').read()
name = re.search(r'versionName="([^"]+)"', m).group(1)
file = 'denshi-heiban.apk'
os.makedirs('dist', exist_ok=True)
shutil.copy('build/denshi-heiban.apk', 'dist/' + file)
json.dump({'versionCode': int(re.search(r'versionCode="(\d+)"', m).group(1)), 'versionName': name, 'file': file,
           'sha256': hashlib.sha256(open('dist/' + file, 'rb').read()).hexdigest(), 'notes': os.environ['NOTES']},
          open('dist/latest.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
P
cat dist/latest.json
