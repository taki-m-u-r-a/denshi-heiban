#!/bin/bash
# Android Studio なしで APK を作る（Ubuntu の aapt / dalvik-exchange / zipalign / apksigner / libandroid-23-java を使用）
set -euo pipefail
cd "$(dirname "$0")"
# 署名鍵はリポジトリに入れない。KEYSTORE に鍵の場所、KEYSTORE_PASS にパスワードを渡す
: "${KEYSTORE:?署名鍵の場所を KEYSTORE に指定してください}" "${KEYSTORE_PASS:?KEYSTORE_PASS を指定してください}"
SDK=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
OUT=build; SRC=app/src/main
rm -rf $OUT; mkdir -p $OUT/classes
javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath "$SDK" -d $OUT/classes $(find $SRC/java -name '*.java')
dalvik-exchange --dex --min-sdk-version=24 --output=$OUT/classes.dex $OUT/classes
aapt package -f -M $SRC/AndroidManifest.xml -S $SRC/res -A $SRC/assets -I "$SDK" -F $OUT/raw.apk
(cd $OUT && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 $OUT/raw.apk $OUT/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --min-sdk-version 24 --out $OUT/denshi-heiban.apk $OUT/aligned.apk
apksigner verify --min-sdk-version 24 --verbose $OUT/denshi-heiban.apk | head -5
