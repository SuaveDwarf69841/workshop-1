#!/usr/bin/env bash
# Builds the stand-in Square app, and Workshop before and after the change, with page debugging on so the test can look inside.
set -euo pipefail
ROOT="$(pwd)"; OUT="$ROOT/phone-test/out"; mkdir -p "$OUT"
BT="$(ls -d "$ANDROID_HOME"/build-tools/3[45].* | tail -1)"; J="$(ls -d "$ANDROID_HOME"/platforms/android-3[45] | tail -1)/android.jar"
S="$ROOT/phone-test/square"; W="$(mktemp -d)"
mkdir -p "$W/c"
javac -source 17 -target 17 -cp "$J" -d "$W/c" $(find "$S/src" -name '*.java')
"$BT/d8" --min-api 26 --lib "$J" --output "$W" $(find "$W/c" -name '*.class')
"$BT/aapt2" link -o "$W/a.apk" -I "$J" --manifest "$S/AndroidManifest.xml"
(cd "$W" && zip -q a.apk classes.dex)
"$BT/zipalign" -f 4 "$W/a.apk" "$W/b.apk"
keytool -genkeypair -keystore "$W/k" -storepass testtest -keypass testtest -alias t -keyalg RSA -keysize 2048 -validity 30 -dname CN=test 2>/dev/null
"$BT/apksigner" sign --ks "$W/k" --ks-pass pass:testtest --out "$OUT/square.apk" "$W/b.apk"
for v in ${1:-old new}; do
  D="$W/$v"; mkdir -p "$D"
  if [ $v = old ]; then git archive origin/main | tar -x -C "$D"; else git archive HEAD | tar -x -C "$D"; fi
  python3 "$ROOT/phone-test/open-page.py" "$D/index.html"
  python3 - "$D/make-android.sh" <<'PY'
import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read(); a='web = new WebView(this);\n'
assert s.count(a)==1
open(p,'w',encoding='utf-8').write(s.replace(a,a+'        WebView.setWebContentsDebuggingEnabled(true);\n'))
PY
  (cd "$D" && BUILD_NO=1 bash make-android.sh > "$OUT/build-$v.log" 2>&1) || { tail -60 "$OUT/build-$v.log"; exit 1; }
  cp "$D/Workshop-1.apk" "$OUT/workshop-$v.apk"
done
ls -la "$OUT"
