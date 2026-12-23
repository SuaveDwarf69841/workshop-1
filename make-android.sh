#!/usr/bin/env bash
# Builds the Workshop Android app from index.html.
# GitHub Actions runs this for you. You don't need to run it yourself.
set -euo pipefail

ROOT="$(pwd)"
RUN="${BUILD_NO:-${GITHUB_RUN_NUMBER:-1}}"
# Android only installs an update whose version code is higher than the installed one. GitHub's run number
# can start again from 1 (for example when the workflow file is replaced), so the code comes from the clock instead:
# minutes since Nov 2023. It always goes up and is far above any earlier run number.
VCODE=$(( ( $(date +%s) - 1700000000 ) / 60 ))
B="$ROOT/android-build"
rm -rf "$B"
mkdir -p "$B/app/src/main/assets" "$B/app/src/main/java/au/workshop/app" \
         "$B/app/src/main/res/values" "$B/app/src/main/res/drawable" "$B/app/src/main/res/mipmap-anydpi-v26"

# ---------- signing key: made once, then kept in the repository so updates install over the top ----------
# If an earlier build already saved a key, use that one.
if [ ! -f "$ROOT/workshop.keystore" ] && [ -n "${GITHUB_ACTIONS:-}" ]; then
  git fetch -q origin main && git checkout origin/main -- workshop.keystore 2>/dev/null || true
fi
if [ ! -f "$ROOT/workshop.keystore" ]; then
  echo "Making the app's signing key (first build only)"
  keytool -genkeypair -keystore "$ROOT/workshop.keystore" -storetype PKCS12 -alias workshop \
    -keyalg RSA -keysize 2048 -validity 10000 -storepass workshop-key -keypass workshop-key \
    -dname "CN=Workshop, O=Workshop, C=AU"
  NEW_KEY=1
else
  NEW_KEY=0
fi
cp "$ROOT/workshop.keystore" "$B/app/workshop.keystore"
cp "$ROOT/index.html" "$B/app/src/main/assets/index.html"

# ---------- Seedling: Leaf's reader door (only Leaf can open it) ----------
cp "$ROOT/seedling/SeedlingProvider.java" "$ROOT/seedling/SeedlingNative.java" "$B/app/src/main/java/au/workshop/app/"
cp "$ROOT/seedling/seedling.xml" "$B/app/src/main/res/values/seedling.xml"
# the shared sync server address (one line), if this copy has one
if [ -f "$ROOT/sync-server.txt" ]; then cp "$ROOT/sync-server.txt" "$B/app/src/main/assets/sync-server.txt"; fi

# ---------- bundle the PDF and QR-code libraries and the fonts, so they work offline ----------
ASSETS="$B/app/src/main/assets" python3 - <<'PY' || echo "Offline bundling skipped; the app will download these when online"
import os, re, urllib.request
A = os.environ["ASSETS"]; L = os.path.join(A, "lib"); os.makedirs(L, exist_ok=True)
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return r.read()
libs = {"jspdf.umd.min.js": ["https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js", "https://unpkg.com/jspdf@4.2.1/dist/jspdf.umd.min.js"],
        "qrcode.min.js": ["https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js", "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"],
        "pdf.min.js": ["https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/pdf.min.mjs", "https://unpkg.com/pdfjs-dist@6.2.108/legacy/build/pdf.min.mjs"],
        "pdf.worker.min.js": ["https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/pdf.worker.min.mjs", "https://unpkg.com/pdfjs-dist@6.2.108/legacy/build/pdf.worker.min.mjs"],
        "jsQR.js": ["https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js", "https://unpkg.com/jsqr@1.4.0/dist/jsQR.js"]}
for name, urls in libs.items():
    for u in urls:
        try:
            data = get(u)
            if len(data) > 1000:
                open(os.path.join(L, name), "wb").write(data); print("Bundled", name); break
        except Exception as e:
            print("Couldn't fetch", u, e)
# text reading from pictures (receipts that are only a picture): bundled so it works offline; if anything is missing the app downloads it when online
try:
    import json, shutil
    tv = json.loads(get("https://data.jsdelivr.com/v1/packages/npm/tesseract.js/resolved?specifier=5"))["version"]
    dep = json.loads(get("https://cdn.jsdelivr.net/npm/tesseract.js@%s/package.json" % tv))["dependencies"]["tesseract.js-core"]
    cv = re.sub(r"[^0-9.]", "", dep)
    T = os.path.join(L, "tess"); os.makedirs(T, exist_ok=True)
    files = {"tesseract.min.js": "https://cdn.jsdelivr.net/npm/tesseract.js@%s/dist/tesseract.min.js" % tv,
             "worker.min.js": "https://cdn.jsdelivr.net/npm/tesseract.js@%s/dist/worker.min.js" % tv,
             "tesseract-core-simd-lstm.wasm.js": "https://cdn.jsdelivr.net/npm/tesseract.js-core@%s/tesseract-core-simd-lstm.wasm.js" % cv,
             "tesseract-core-lstm.wasm.js": "https://cdn.jsdelivr.net/npm/tesseract.js-core@%s/tesseract-core-lstm.wasm.js" % cv,
             "eng.traineddata.gz": "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz"}
    import gzip
    for name, u in files.items():
        data = get(u)
        if len(data) < 1000: raise Exception("too small: " + name)
        if name.endswith(".gz"):
            # Android's build unpacks .gz files and renames them, so store it unpacked under its plain name
            data = gzip.decompress(data); name = name[:-3]
        open(os.path.join(T, name), "wb").write(data)
    print("Bundled picture reading (tesseract.js %s)" % tv)
except Exception as e:
    print("Picture reading not bundled; the app will download it when online:", e)
    shutil.rmtree(os.path.join(L, "tess"), ignore_errors=True)
try:
    page = os.path.join(A, "index.html"); html = open(page, encoding="utf-8").read()
    m = re.search(r'<link href="(https://fonts\.googleapis\.com/css2[^"]+)" rel="stylesheet">', html)
    if m:
        css = get(m.group(1).replace("&amp;", "&")).decode("utf-8")
        fonts = os.path.join(L, "fonts"); os.makedirs(fonts, exist_ok=True)
        def swap(mm):
            u = mm.group(1); fn = re.sub(r"[^A-Za-z0-9._-]", "_", u.split("/")[-1])
            open(os.path.join(fonts, fn), "wb").write(get(u)); return "url(fonts/" + fn + ")"
        css = re.sub(r"url\((https://fonts\.gstatic\.com/[^)]+)\)", swap, css)
        open(os.path.join(L, "fonts.css"), "w", encoding="utf-8").write(css)
        html = html.replace(m.group(0), '<link href="lib/fonts.css" rel="stylesheet">').replace('<link rel="preconnect" href="https://fonts.googleapis.com">', "")
        open(page, "w", encoding="utf-8").write(html); print("Bundled fonts")
except Exception as e:
    print("Fonts not bundled:", e)
PY

# ---------- app name under the icon: put a name in app-name.txt to change it ----------
APP_NAME="Workshop"
# version shown in the phone's app settings: the version from the newest What's new entry, plus the build number
APP_VER="$(grep -o "{v:'[0-9][0-9.]*'" "$ROOT/index.html" | head -n1 | grep -o "[0-9][0-9.]*" || true)"
APP_VER="${APP_VER:-1.0} ($RUN)"
if [ -f "$ROOT/app-name.txt" ]; then
  N="$(head -n1 "$ROOT/app-name.txt" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | cut -c1-30)"
  [ -n "$N" ] && APP_NAME="$N"
fi
APP_NAME_XML="$(printf '%s' "$APP_NAME" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e "s/'/\\\\'/g" -e 's/"/\\"/g')"
echo "App name: $APP_NAME"

# ---------- project files ----------
cat > "$B/settings.gradle" <<'EOF'
pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "Workshop"
include ':app'
EOF

cat > "$B/build.gradle" <<'EOF'
plugins {
    id 'com.android.application' version '8.7.3' apply false
}
EOF

cat > "$B/gradle.properties" <<'EOF'
org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
EOF

echo "sdk.dir=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}" > "$B/local.properties"

cat > "$B/app/build.gradle" <<EOF
plugins {
    id 'com.android.application'
}
android {
    namespace 'au.workshop.app'
    compileSdk 35
    defaultConfig {
        applicationId 'au.workshop.app'
        minSdk 26
        targetSdk 34
        versionCode $VCODE
        versionName "$APP_VER"
    }
    signingConfigs {
        release {
            storeFile file('workshop.keystore')
            storePassword 'workshop-key'
            keyAlias 'workshop'
            keyPassword 'workshop-key'
        }
    }
    buildTypes {
        release {
            minifyEnabled false
            signingConfig signingConfigs.release
        }
    }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
    lint {
        abortOnError false
        checkReleaseBuilds false
    }
}
dependencies {
    implementation 'androidx.webkit:webkit:1.12.1'
    implementation 'androidx.core:core:1.13.1'
}
EOF

cat > "$B/app/src/main/AndroidManifest.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.USE_BIOMETRIC" />
    <uses-permission android:name="android.permission.USE_FINGERPRINT" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <queries>
        <package android:name="com.squareup" />
        <intent>
            <action android:name="com.squareup.pos.action.CHARGE" />
        </intent>
    </queries>
    <!-- Only an app signed with Leaf's key can open the Seedling door. -->
    <permission android:name="au.workshop.app.permission.SEEDLING" android:protectionLevel="signature|knownSigner"
        android:knownCerts="@array/seedling_known_certs" />
    <application
        android:label="@string/app_name"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher"
        android:allowBackup="true"
        android:theme="@style/WorkshopTheme">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|uiMode|density"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <!-- MainActivity is singleTop, not singleTask, so opening the app from its icon part-way through a Square payment goes
             back to Square's screen. singleTask closed that screen, and Square's answer was lost with it.
             Shared files and reminders come in through Door, so there is still only ever one Workshop open. -->
        <activity
            android:name=".Door"
            android:exported="true"
            android:taskAffinity=""
            android:excludeFromRecents="true"
            android:theme="@android:style/Theme.NoDisplay">
            <!-- Share a receipt (PDF or picture) to Workshop to add it as an order -->
            <intent-filter android:label="Add order">
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="image/*" />
            </intent-filter>
        </activity>
        <receiver
            android:name=".Reminders"
            android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="au.workshop.app.files"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
        <provider android:name=".SeedlingProvider" android:authorities="au.workshop.app.seedling"
            android:exported="true" android:permission="au.workshop.app.permission.SEEDLING" />
    </application>
</manifest>
EOF

cat > "$B/app/src/main/res/values/strings.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">$APP_NAME_XML</string>
</resources>
EOF

mkdir -p "$B/app/src/main/res/xml"
cat > "$B/app/src/main/res/xml/file_paths.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="share" path="share/" />
</paths>
EOF

cat > "$B/app/src/main/res/values/styles.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="splash">#F6F5F9</color>
    <color name="icon_bg">#0B0A0D</color>
    <style name="WorkshopTheme" parent="@android:style/Theme.Material.Light.NoActionBar">
        <item name="android:statusBarColor">#2B1740</item>
        <item name="android:navigationBarColor">#F6F5F9</item>
        <item name="android:windowBackground">@color/splash</item>
        <item name="android:colorPrimary">#5B2D8F</item>
        <item name="android:colorAccent">#5B2D8F</item>
    </style>
</resources>
EOF

cat > "$B/app/src/main/res/drawable/ic_fg.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <group android:translateX="23.1" android:translateY="25.7" android:scaleX="1.6" android:scaleY="1.6">
        <group android:translateY="2.5">
            <path android:fillColor="#A57BD6" android:pathData="M5,17.2C9.5,17.2 11.5,15.2 15,15.2H33.5V19.6H29.2C27.4,19.6 26.4,20.8 26.4,22.6V24.6H29L30.6,29.4H11.4L13,24.6H15.6V22.6C15.6,20.9 14.7,20 13.1,19.8C9.6,19.4 7,18.6 5,17.2Z" />
            <path android:fillColor="#E3D2F5" android:fillAlpha="0.55" android:pathData="M15,15.2H33.5V16.6H15C11.6,16.6 9.6,18.2 6.4,18.1C5.9,17.8 5.4,17.5 5,17.2C9.5,17.2 11.5,15.2 15,15.2Z" />
            <path android:fillColor="#6A3D9C" android:pathData="M10.6,29.4H31.4V31.8H10.6Z" />
            <group android:rotation="32" android:pivotX="23" android:pivotY="11">
                <path android:fillColor="#9A6ACC" android:pathData="M21.7,0H24.3V11H21.7Z" />
                <path android:fillColor="#D9C3F3" android:pathData="M17.5,9H28.5V14H17.5Z" />
            </group>
            <path android:strokeColor="#E3D2F5" android:strokeWidth="1.1" android:strokeLineCap="round" android:pathData="M15.6,12.6L13.2,11M17,10.9L16,8.3M14.6,14.4L11.8,14.2" />
        </group>
    </group>
</vector>
EOF

cat > "$B/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/icon_bg" />
    <foreground android:drawable="@drawable/ic_fg" />
</adaptive-icon>
EOF

cat > "$B/app/src/main/java/au/workshop/app/Reminders.java" <<'EOF'
package au.workshop.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/** Calendar reminders: the app hands over a list of times and messages, and Android shows each one when it's due, even if the app is closed. */
public class Reminders extends BroadcastReceiver {
    static final String CHANNEL = "reminders";
    static final String PREFS = "reminders";
    static final String ACTION = "au.workshop.app.REMIND";

    static void channel(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Calendar reminders", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("Markets, jobs, deadlines and reminders from your calendar");
        nm.createNotificationChannel(ch);
    }

    static PendingIntent alarm(Context c, int id, String title, String body) {
        Intent i = new Intent(c, Reminders.class);
        i.setAction(ACTION);
        i.putExtra("id", id);
        i.putExtra("title", title);
        i.putExtra("body", body);
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Replaces every scheduled reminder with the list given (JSON: [{id, at, title, body}]). */
    static void schedule(Context c, String json) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            JSONArray old = new JSONArray(p.getString("list", "[]"));
            for (int k = 0; k < old.length(); k++) {
                JSONObject o = old.getJSONObject(k);
                am.cancel(alarm(c, o.getInt("id"), "", ""));
            }
        } catch (Exception e) {
            // nothing was scheduled before
        }
        JSONArray keep = new JSONArray();
        long now = System.currentTimeMillis();
        try {
            JSONArray a = new JSONArray(json);
            for (int k = 0; k < a.length() && keep.length() < 200; k++) {
                JSONObject o = a.getJSONObject(k);
                long at = o.getLong("at");
                if (at <= now) continue;
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(c, o.getInt("id"), o.optString("title"), o.optString("body")));
                keep.put(o);
            }
        } catch (Exception e) {
            // a bad list schedules nothing
        }
        p.edit().putString("list", keep.toString()).apply();
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        return nm != null && nm.areNotificationsEnabled();
    }

    @Override
    public void onReceive(Context c, Intent in) {
        String a = in.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || "android.intent.action.MY_PACKAGE_REPLACED".equals(a)) {
            schedule(c, c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("list", "[]"));
            return;
        }
        if (!ACTION.equals(a) || !allowed(c)) return;
        channel(c);
        int id = in.getIntExtra("id", 0);
        String title = in.getStringExtra("title"), body = in.getStringExtra("body");
        Intent open = new Intent(c, Door.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        open.putExtra("open", "calendar");
        PendingIntent tap = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle(title == null || title.isEmpty() ? "Workshop" : title)
                .setContentText(body == null ? "" : body)
                .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
                .setAutoCancel(true)
                .setContentIntent(tap)
                .setColor(0xFF5B2D8F)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(new Notification.Builder(c, CHANNEL)
                        .setSmallIcon(android.R.drawable.ic_popup_reminder)
                        .setColor(0xFF5B2D8F)
                        .setContentTitle("Workshop")
                        .setContentText("You have a calendar reminder")
                        .build())
                .build();
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(id, n);
    }
}
EOF

cat > "$B/app/src/main/java/au/workshop/app/Door.java" <<'EOF'
package au.workshop.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

/** The way in for shared receipts and tapped reminders. Hands them to the one open Workshop screen, unless a Square payment is still open on top of it. */
public class Door extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent in = getIntent();
        try {
            if (MainActivity.squareOpen) {
                // Closing Square's screen now would lose its answer, so show the payment instead.
                Intent back = getPackageManager().getLaunchIntentForPackage(getPackageName());
                if (back != null) startActivity(back);
                boolean share = in != null && Intent.ACTION_SEND.equals(in.getAction());
                Toast.makeText(getApplicationContext(), share ? "Finish the Square payment first, then share it again" : "Finish the Square payment first", Toast.LENGTH_LONG).show();
            } else {
                Intent out = in == null ? new Intent() : new Intent(in);
                out.setPackage(null);
                out.setClass(this, MainActivity.class);
                // Only these flags: whatever the other app asked for doesn't apply to this app's own screen.
                out.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(out);
            }
        } catch (Exception e) {
            // e.g. the other app didn't really give permission to read the file: just open Workshop
            Intent plain = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (plain != null) startActivity(plain);
        }
        finish();
    }
}
EOF

cat > "$B/app/src/main/java/au/workshop/app/MainActivity.java" <<'EOF'
package au.workshop.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Workshop: runs the app page stored inside the APK.
 * Records are kept in the app's own storage on the phone.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/index.html";
    private static final int PICK_FILE = 42;
    private static final int CAMERA_PERM = 43;
    private static final int SQ_CHARGE = 44;
    private static final int NOTIF_PERM = 45;
    /** Last answer from Square, kept until the page collects it (survives the screen being rebuilt). */
    private static String squareAnswer = null;
    /** True from opening Square until it answers. Door checks it before closing anything on top of this screen. */
    static volatile boolean squareOpen = false;
    private PermissionRequest pendingCamera;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Opened from the icon while already running (some launchers start a second copy): step aside, so what was open shows, such as a Square payment.
        Intent start = getIntent();
        if (!isTaskRoot() && start != null && start.hasCategory(Intent.CATEGORY_LAUNCHER) && Intent.ACTION_MAIN.equals(start.getAction())) {
            finish();
            return;
        }

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);

        web.addJavascriptInterface(new SeedlingNative(this), "SeedlingNative");
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equals(uri.getHost())) return false;
                // Supplier links, email and phone links open in the phone's own apps.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean camera = false;
                    for (String r : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) camera = true;
                    }
                    if (!camera) {
                        request.deny();
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    } else {
                        pendingCamera = request;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERM);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                // Work out which kinds of file to offer. A picker that takes PDFs and photos must show both.
                java.util.LinkedHashSet<String> mimes = new java.util.LinkedHashSet<>();
                boolean loose = false;
                String[] accept = params.getAcceptTypes();
                if (accept != null) {
                    for (String group : accept) {
                        if (group == null) continue;
                        for (String a : group.split(",")) {
                            a = a.trim().toLowerCase(java.util.Locale.ROOT);
                            if (a.isEmpty()) continue;
                            if (a.contains("/")) mimes.add(a);
                            else if (a.equals(".pdf")) mimes.add("application/pdf");
                            else if (a.equals(".jpg") || a.equals(".jpeg") || a.equals(".png")) mimes.add("image/*");
                            else loose = true; // e.g. .csv or .json: phones label these inconsistently, so show every file
                        }
                    }
                }
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                if (loose || mimes.isEmpty()) {
                    pick.setType("*/*");
                } else if (mimes.size() == 1) {
                    pick.setType(mimes.iterator().next());
                } else {
                    pick.setType("*/*");
                    pick.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
                }
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(pick, "Choose a file"), PICK_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (state != null) {
            web.restoreState(state);
        } else {
            takeShare(getIntent());
            boolean cal = getIntent() != null && "calendar".equals(getIntent().getStringExtra("open"));
            web.loadUrl(cal ? START + "#calendar" : START);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && "calendar".equals(intent.getStringExtra("open")) && web != null) {
            web.evaluateJavascript("location.hash='calendar'", null);
        }
        if (takeShare(intent) && web != null) web.evaluateJavascript("window.onShared&&window.onShared()", null);
    }

    /* A receipt shared to the app is copied here until the page asks for it. */
    private File sharedFile;
    private String sharedName = "", sharedMime = "";

    private boolean takeShare(Intent in) {
        if (in == null || !Intent.ACTION_SEND.equals(in.getAction())) return false;
        Uri u = null;
        try {
            if (Build.VERSION.SDK_INT >= 33) u = in.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            else u = in.getParcelableExtra(Intent.EXTRA_STREAM);
        } catch (Exception e) {
            // no file attached
        }
        if (u == null && in.getClipData() != null && in.getClipData().getItemCount() > 0) u = in.getClipData().getItemAt(0).getUri();
        if (u == null) return false;
        // Only files handed over by another app; never a direct path into this app's own storage.
        if (!"content".equals(u.getScheme())) return false;
        try {
            String name = "receipt";
            try (android.database.Cursor c = getContentResolver().query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
            } catch (Exception e) {
                // keep the plain name
            }
            String mime = getContentResolver().getType(u);
            if (mime == null) mime = in.getType() == null ? "" : in.getType();
            File dir = new File(getCacheDir(), "shared");
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            File f = new File(dir, "in.bin");
            try (InputStream i = getContentResolver().openInputStream(u); OutputStream o = new FileOutputStream(f)) {
                if (i == null) return false;
                byte[] buf = new byte[65536];
                int n;
                long total = 0;
                while ((n = i.read(buf)) > 0) {
                    total += n;
                    if (total > 40L * 1024 * 1024) return false; // far too big for a receipt
                    o.write(buf, 0, n);
                }
            }
            sharedFile = f;
            sharedName = name;
            sharedMime = mime;
            in.setAction(Intent.ACTION_MAIN); // so turning the phone doesn't add it twice
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SQ_CHARGE) {
            squareOpen = false;
            org.json.JSONObject o = new org.json.JSONObject();
            try {
                if (data == null) {
                    o.put("ok", false);
                    o.put("code", "NO_RESULT");
                } else if (resultCode == RESULT_OK) {
                    o.put("ok", true);
                    o.put("client", data.getStringExtra("com.squareup.pos.CLIENT_TRANSACTION_ID"));
                    o.put("server", data.getStringExtra("com.squareup.pos.SERVER_TRANSACTION_ID"));
                    o.put("meta", data.getStringExtra("com.squareup.pos.REQUEST_METADATA"));
                } else {
                    o.put("ok", false);
                    o.put("code", data.getStringExtra("com.squareup.pos.ERROR_CODE"));
                    o.put("msg", data.getStringExtra("com.squareup.pos.ERROR_DESCRIPTION"));
                    o.put("meta", data.getStringExtra("com.squareup.pos.REQUEST_METADATA"));
                }
            } catch (Exception e) {
                // fall through with whatever was filled in
            }
            synchronized (MainActivity.class) { squareAnswer = o.toString(); }
            if (web != null) web.evaluateJavascript("window.squareResult&&window.squareResult()", null);
            return;
        }
        if (requestCode != PICK_FILE || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                result = new Uri[n];
                for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == NOTIF_PERM) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (web != null) web.evaluateJavascript("window.notifResult&&window.notifResult('" + (ok ? "granted" : "denied") + "')", null);
            return;
        }
        if (requestCode != CAMERA_PERM || pendingCamera == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pendingCamera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            pendingCamera.deny();
        }
        pendingCamera = null;
    }

    @Override
    public void onBackPressed() {
        // Back closes an open window first, then steps back through screens, then leaves the app.
        web.evaluateJavascript(
                "(function(){if(window.appBack)return window.appBack();var d=document.getElementById('dlg');if(d&&d.open){d.close();return 1}return 0})()",
                value -> {
                    if ("1".equals(value)) return;
                    if ("2".equals(value)) { moveTaskToBack(true); return; } // locked: leave the app, don't reveal anything
                    if (web.canGoBack()) {
                        web.goBack();
                    } else {
                        finish();
                    }
                });
    }

    @Override
    protected void onPause() {
        // Make sure the last change is written before the app goes to the background.
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('pagehide'))", null);
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            if (isFinishing()) squareOpen = false; // closed for good, e.g. swiped away: no answer is coming
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Called from the page to save backups, invoices, labels and exports. */
    class Bridge {
        /** Opens email, text message, phone and web links in the phone's own apps. */
        /** Opens Square Point of Sale to take a card payment. The answer is collected with squareTakeResult(). */
        @JavascriptInterface
        public String squareCharge(String clientId, int cents, String note, String meta) {
            try {
                PackageManager pm = getPackageManager();
                String best = null;
                long bestV = -1;
                for (android.content.pm.ResolveInfo r : pm.queryIntentActivities(new Intent("com.squareup.pos.action.CHARGE"), 0)) {
                    String p = r.activityInfo.packageName;
                    if (!p.startsWith("com.squareup")) continue;
                    long v;
                    try {
                        android.content.pm.PackageInfo pi = pm.getPackageInfo(p, 0);
                        v = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
                    } catch (Exception e) {
                        continue;
                    }
                    if (v > bestV) { bestV = v; best = p; }
                }
                if (best == null) return "notinstalled";
                final Intent i = new Intent("com.squareup.pos.action.CHARGE");
                i.setPackage(best);
                i.putExtra("com.squareup.pos.CLIENT_ID", clientId);
                i.putExtra("com.squareup.pos.TOTAL_AMOUNT", cents);
                i.putExtra("com.squareup.pos.CURRENCY_CODE", "AUD");
                i.putExtra("com.squareup.pos.NOTE", note);
                i.putExtra("com.squareup.pos.API_VERSION", "v2.0");
                i.putExtra("com.squareup.pos.SDK_VERSION", "point-of-sale-sdk-2.1");
                i.putExtra("com.squareup.pos.REQUEST_METADATA", meta);
                java.util.ArrayList<String> tenders = new java.util.ArrayList<>();
                tenders.add("com.squareup.pos.TENDER_CARD");
                i.putExtra("com.squareup.pos.TENDER_TYPES", tenders);
                i.putExtra("com.squareup.pos.AUTO_RETURN_TIMEOUT_MS", 4000L);
                synchronized (MainActivity.class) { squareAnswer = null; }
                runOnUiThread(() -> {
                    try {
                        squareOpen = true;
                        startActivityForResult(i, SQ_CHARGE);
                    } catch (Exception e) {
                        squareOpen = false;
                        synchronized (MainActivity.class) { squareAnswer = "{\"ok\":false,\"code\":\"UNEXPECTED\",\"meta\":" + org.json.JSONObject.quote(meta) + "}"; }
                        web.evaluateJavascript("window.squareResult&&window.squareResult()", null);
                    }
                });
                return "ok";
            } catch (Exception e) {
                return "error";
            }
        }

        /** Hands over Square's last answer once, then forgets it. */
        @JavascriptInterface
        public String squareTakeResult() {
            synchronized (MainActivity.class) {
                String r = squareAnswer;
                squareAnswer = null;
                return r == null ? "" : r;
            }
        }

        /** Package name and SHA-1 fingerprint, which Square asks for when registering the app. */
        @JavascriptInterface
        public String appSigning() {
            org.json.JSONObject o = new org.json.JSONObject();
            try {
                o.put("pkg", getPackageName());
                PackageManager pm = getPackageManager();
                android.content.pm.Signature[] sigs;
                if (Build.VERSION.SDK_INT >= 28) {
                    android.content.pm.PackageInfo pi = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                    sigs = pi.signingInfo.getApkContentsSigners();
                } else {
                    sigs = pm.getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES).signatures;
                }
                byte[] d = java.security.MessageDigest.getInstance("SHA-1").digest(sigs[0].toByteArray());
                StringBuilder b = new StringBuilder();
                for (int k = 0; k < d.length; k++) {
                    if (k > 0) b.append(':');
                    b.append(String.format("%02X", d[k]));
                }
                o.put("sha1", b.toString());
            } catch (Exception e) {
                // leave sha1 out
            }
            return o.toString();
        }

        /** A light tap you can feel: "tick", "ok" or "no". It's the phone's own touch feedback, so it follows the phone's vibration settings and needs no permission. */
        @JavascriptInterface
        public void haptic(String kind) {
            final int c;
            if ("ok".equals(kind)) c = Build.VERSION.SDK_INT >= 30 ? android.view.HapticFeedbackConstants.CONFIRM : android.view.HapticFeedbackConstants.VIRTUAL_KEY;
            else if ("no".equals(kind)) c = Build.VERSION.SDK_INT >= 30 ? android.view.HapticFeedbackConstants.REJECT : android.view.HapticFeedbackConstants.LONG_PRESS;
            else c = android.view.HapticFeedbackConstants.CLOCK_TICK;
            runOnUiThread(() -> { if (web != null) web.performHapticFeedback(c); });
        }

        /** "yes" if the phone can unlock the app with a fingerprint or face. */
        @JavascriptInterface
        public String canBiometric() {
            try {
                if (Build.VERSION.SDK_INT >= 30) {
                    android.hardware.biometrics.BiometricManager bm = getSystemService(android.hardware.biometrics.BiometricManager.class);
                    return bm != null && bm.canAuthenticate(android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_WEAK) == android.hardware.biometrics.BiometricManager.BIOMETRIC_SUCCESS ? "yes" : "no";
                }
                if (Build.VERSION.SDK_INT == 29) {
                    android.hardware.biometrics.BiometricManager bm = getSystemService(android.hardware.biometrics.BiometricManager.class);
                    return bm != null && bm.canAuthenticate() == android.hardware.biometrics.BiometricManager.BIOMETRIC_SUCCESS ? "yes" : "no";
                }
                if (Build.VERSION.SDK_INT == 28) {
                    return getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT) ? "yes" : "no";
                }
            } catch (Exception e) {
                return "no";
            }
            return "no";
        }

        /** Shows the phone's fingerprint / face prompt. The result comes back through window.bioResult(...). */
        @JavascriptInterface
        public void biometric(final String title) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 28) { bioResult("unavailable"); return; }
                try {
                    java.util.concurrent.Executor ex = getMainExecutor();
                    android.hardware.biometrics.BiometricPrompt.Builder b = new android.hardware.biometrics.BiometricPrompt.Builder(MainActivity.this)
                        .setTitle(title == null || title.isEmpty() ? "Unlock" : title)
                        .setSubtitle("Use your fingerprint or face")
                        .setNegativeButton("Use PIN", ex, (d, w) -> bioResult("cancel"));
                    b.build().authenticate(new android.os.CancellationSignal(), ex, new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
                        @Override public void onAuthenticationSucceeded(android.hardware.biometrics.BiometricPrompt.AuthenticationResult r) { bioResult("ok"); }
                        @Override public void onAuthenticationError(int code, CharSequence msg) { bioResult("cancel"); }
                    });
                } catch (Exception e) {
                    bioResult("unavailable");
                }
            });
        }

        private void bioResult(String r) {
            runOnUiThread(() -> web.evaluateJavascript("window.bioResult&&window.bioResult('" + r + "')", null));
        }

        @JavascriptInterface
        public String openLink(String url) {
            try {
                Intent i;
                if (url.startsWith("mailto:") || url.startsWith("sms:")) {
                    boolean mail = url.startsWith("mailto:");
                    String rest = url.substring(mail ? 7 : 4);
                    int q = rest.indexOf('?');
                    String to = Uri.decode(q >= 0 ? rest.substring(0, q) : rest);
                    String subject = null, body = null;
                    if (q >= 0) {
                        for (String part : rest.substring(q + 1).split("&")) {
                            int e = part.indexOf('=');
                            if (e < 0) continue;
                            String k = part.substring(0, e).toLowerCase();
                            String v = Uri.decode(part.substring(e + 1));
                            if (k.equals("subject")) subject = v;
                            else if (k.equals("body")) body = v;
                        }
                    }
                    if (mail) {
                        i = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"));
                        if (to.length() > 0) i.putExtra(Intent.EXTRA_EMAIL, to.split("\\s*,\\s*"));
                        if (subject != null) i.putExtra(Intent.EXTRA_SUBJECT, subject);
                        if (body != null) i.putExtra(Intent.EXTRA_TEXT, body);
                    } else {
                        i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(to, "+")));
                        if (body != null) i.putExtra("sms_body", body);
                    }
                } else {
                    i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                }
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return "ok";
            } catch (ActivityNotFoundException e) {
                return "none";
            } catch (Exception e) {
                return "error";
            }
        }

        /** Sends a file (such as a receipt PDF) through email, messages or any app, with the recipient and message filled in. */
        @JavascriptInterface
        public String shareTo(String name, String base64, String mime, String app, String to, String subject, String text) {
            try {
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "-");
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                // keep recent files: an email app may still be reading one that was shared a moment ago
                long cutoff = System.currentTimeMillis() - 24L * 60 * 60 * 1000;
                if (old != null) for (File f : old) if (f.lastModified() < cutoff) f.delete();
                File f = new File(dir, safe);
                try (FileOutputStream o = new FileOutputStream(f)) {
                    o.write(bytes);
                }
                Uri uri = androidx.core.content.FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(android.content.ClipData.newRawUri(safe, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                if (subject != null && subject.length() > 0) send.putExtra(Intent.EXTRA_SUBJECT, subject);
                if (text != null && text.length() > 0) send.putExtra(Intent.EXTRA_TEXT, text);
                if ("email".equals(app)) {
                    if (to != null && to.length() > 0) send.putExtra(Intent.EXTRA_EMAIL, to.split("\\s*,\\s*"));
                    Intent mail = new Intent(send);
                    mail.setSelector(new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")));
                    try {
                        startActivity(mail);
                        return "email";
                    } catch (ActivityNotFoundException e) {
                        // no email app answers the selector: fall back to the share menu
                    }
                } else if ("sms".equals(app)) {
                    if (to != null && to.length() > 0) send.putExtra("address", to);
                    if (text != null) send.putExtra("sms_body", text);
                }
                Intent chooser = Intent.createChooser(send, "Send with");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(chooser);
                return "share";
            } catch (Exception e) {
                return "error";
            }
        }

        /** Saves a copy to Downloads/Workshop, then hands the file to Google Drive (or the share menu if Drive isn't installed). */
        @JavascriptInterface
        public String shareFile(String name, String base64, String mime, String target) {
            try {
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "-");
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                saveFile(name, base64, mime);
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File f = new File(dir, safe);
                try (FileOutputStream o = new FileOutputStream(f)) {
                    o.write(bytes);
                }
                Uri uri = androidx.core.content.FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_TITLE, safe);
                send.putExtra(Intent.EXTRA_SUBJECT, safe);
                send.setClipData(android.content.ClipData.newRawUri(safe, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                if ("drive".equals(target)) {
                    Intent drive = new Intent(send);
                    drive.setPackage("com.google.android.apps.docs");
                    try {
                        startActivity(drive);
                        return "drive";
                    } catch (ActivityNotFoundException e) {
                        // Google Drive isn't installed: use the share menu instead
                    }
                }
                Intent chooser = Intent.createChooser(send, "Save backup to");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(chooser);
                return "share";
            } catch (Exception e) {
                return "error";
            }
        }

        /** The phone's text size setting (1 = normal), so the app can start at the same size. */
        @JavascriptInterface
        public String fontScale() {
            try {
                return String.valueOf(getResources().getConfiguration().fontScale);
            } catch (Exception e) {
                return "1";
            }
        }

        /** A receipt shared to the app: {"name","mime","size"}, or "" when there isn't one. */
        @JavascriptInterface
        public String sharedInfo() {
            if (sharedFile == null || !sharedFile.exists()) return "";
            try {
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("name", sharedName);
                o.put("mime", sharedMime);
                o.put("size", sharedFile.length());
                return o.toString();
            } catch (Exception e) {
                return "";
            }
        }

        /** The shared file in pieces, as base64. */
        @JavascriptInterface
        public String sharedChunk(long offset, int length) {
            if (sharedFile == null) return "";
            try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(sharedFile, "r")) {
                long left = r.length() - offset;
                if (left <= 0) return "";
                byte[] b = new byte[(int) Math.min(length, left)];
                r.seek(offset);
                r.readFully(b);
                return Base64.encodeToString(b, Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        /** Sync: sends a request to the sync script from the phone itself, so the web view's
         *  cross-site rules can't block it. The answer is collected with httpTake(). */
        private final java.util.concurrent.ConcurrentHashMap<String, String> httpOut = new java.util.concurrent.ConcurrentHashMap<>();

        @JavascriptInterface
        public void httpPost(final String id, final String url, final String body) {
            if (url == null || !url.startsWith("https://")) {
                httpOut.put(id, "only https addresses");
                runOnUiThread(() -> {
                    if (web != null) web.evaluateJavascript("window.httpDone&&window.httpDone('" + id.replaceAll("[^A-Za-z0-9]", "") + "',-1)", null);
                });
                return;
            }
            new Thread(() -> {
                int code = 0;
                String text = "";
                try {
                    String u = url;
                    for (int hop = 0; hop < 8; hop++) {
                        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(u).openConnection();
                        c.setInstanceFollowRedirects(false);
                        c.setConnectTimeout(30000);
                        c.setReadTimeout(120000);
                        if (hop == 0) {
                            byte[] b = body.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                            c.setRequestMethod("POST");
                            c.setDoOutput(true);
                            c.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
                            c.setFixedLengthStreamingMode(b.length);
                            try (OutputStream o = c.getOutputStream()) {
                                o.write(b);
                            }
                        }
                        code = c.getResponseCode();
                        String loc = c.getHeaderField("Location");
                        if (code >= 300 && code < 400 && loc != null) {
                            u = new java.net.URL(new java.net.URL(u), loc).toString();
                            c.disconnect();
                            continue;
                        }
                        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                        if (in != null) {
                            java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
                            byte[] chunk = new byte[16384];
                            int n;
                            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
                            in.close();
                            text = new String(buf.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
                        }
                        c.disconnect();
                        break;
                    }
                } catch (Exception e) {
                    code = -1;
                    text = e.getClass().getSimpleName() + ": " + e.getMessage();
                }
                httpOut.put(id, text);
                final int fc = code;
                runOnUiThread(() -> {
                    if (web != null) web.evaluateJavascript("window.httpDone&&window.httpDone('" + id.replaceAll("[^A-Za-z0-9]", "") + "'," + fc + ")", null);
                });
            }).start();
        }

        @JavascriptInterface
        public String httpTake(String id, int offset, int length) {
            String t = httpOut.get(id);
            if (t == null || offset >= t.length()) return "";
            return t.substring(offset, Math.min(t.length(), offset + length));
        }

        @JavascriptInterface
        public void httpForget(String id) {
            httpOut.remove(id);
        }

        @JavascriptInterface
        public void sharedDone() {
            if (sharedFile != null) sharedFile.delete();
            sharedFile = null;
        }

        /** Calendar reminders: replaces the phone's scheduled reminders with this list. */
        @JavascriptInterface
        public String remindersSet(String json) {
            try {
                Reminders.channel(MainActivity.this);
                Reminders.schedule(MainActivity.this, json);
                return "ok";
            } catch (Exception e) {
                return "error";
            }
        }

        /** "granted", "asked" (the permission prompt is showing) or "blocked" (turned off in the phone's settings). */
        @JavascriptInterface
        public String remindersPermission() {
            if (Reminders.allowed(MainActivity.this)) return "granted";
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIF_PERM));
                return "asked";
            }
            return "blocked";
        }

        @JavascriptInterface
        public String remindersAllowed() {
            return Reminders.allowed(MainActivity.this) ? "yes" : "no";
        }

        /** Opens this app's notification settings, for when notifications have been turned off. */
        @JavascriptInterface
        public void remindersSettings() {
            try {
                Intent i = new Intent("android.settings.APP_NOTIFICATION_SETTINGS");
                i.putExtra("android.provider.extra.APP_PACKAGE", getPackageName());
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                // no settings screen on this phone
            }
        }

        /* Large files (backups with photos) arrive in pieces, so a big backup can't run the phone out of memory. */
        private File bigFile;

        @JavascriptInterface
        public String fileStart(String name) {
            try {
                File dir = new File(getCacheDir(), "big");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                bigFile = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "-"));
                new FileOutputStream(bigFile).close();
                return "ok";
            } catch (Exception e) {
                return "error";
            }
        }

        @JavascriptInterface
        public String fileAppend(String base64) {
            if (bigFile == null) return "error";
            try (FileOutputStream o = new FileOutputStream(bigFile, true)) {
                o.write(Base64.decode(base64, Base64.DEFAULT));
                return "ok";
            } catch (Exception e) {
                return "error";
            }
        }

        private void copyStream(InputStream in, OutputStream out) throws java.io.IOException {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }

        /** Weekly backups, and the phone's copy of a Google Drive backup, go in their own folder.
            Full ones: the newest from each of the last two days that have one. Small ones without photos: the last eight. */
        private static final String AUTO_DIR = "/Workshop/Automatic backups";
        private static final int AUTO_KEEP = 2;
        private static final int RECORDS_KEEP = 8;

        private void pruneAuto() {
            pruneAuto("%backup %", AUTO_KEEP);
            pruneAuto("%auto-records %", RECORDS_KEEP);
        }

        private void pruneAuto(String like, int keep) {
            if (Build.VERSION.SDK_INT < 29) return;
            String rel = Environment.DIRECTORY_DOWNLOADS + AUTO_DIR + "/";
            try (android.database.Cursor c = getContentResolver().query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{MediaStore.Downloads._ID, MediaStore.Downloads.DISPLAY_NAME},
                    MediaStore.Downloads.RELATIVE_PATH + "=? AND " + MediaStore.Downloads.DISPLAY_NAME + " LIKE ?",
                    new String[]{rel, like}, MediaStore.Downloads.DATE_ADDED + " DESC, " + MediaStore.Downloads._ID + " DESC")) {
                if (c == null) return;
                java.util.Set<String> days = new java.util.HashSet<>();
                while (c.moveToNext()) {
                    // two backups made on one day count once, so tapping Back up twice can't push out last week's
                    java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\d{4}-\\d{2}-\\d{2}").matcher(String.valueOf(c.getString(1)));
                    if (days.size() < keep && days.add(m.find() ? m.group() : "id" + c.getLong(0))) continue;
                    Uri old = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(0));
                    try { getContentResolver().delete(old, null, null); } catch (Exception e) { /* not ours any more: leave it */ }
                }
            } catch (Exception e) {
                // pruning is only tidying up
            }
        }

        /** Finishes a file sent in pieces: saves it to Downloads/Workshop, and for "drive" or "share" also opens Google Drive or the share menu.
            "auto" and "drive" save to Downloads/Workshop/Automatic backups, where only the newest few are kept. */
        @JavascriptInterface
        public String fileFinish(String mime, String target) {
            if (bigFile == null || !bigFile.exists()) return "error";
            String safe = bigFile.getName();
            boolean auto = "auto".equals(target), kept = auto || "drive".equals(target);
            String where;
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(MediaStore.Downloads.MIME_TYPE, mime);
                    v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + (kept ? AUTO_DIR : "/Workshop"));
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) return "error";
                    try (OutputStream o = getContentResolver().openOutputStream(uri); InputStream in = new FileInputStream(bigFile)) {
                        if (o == null) return "error";
                        copyStream(in, o);
                    }
                    where = kept ? "Downloads" + AUTO_DIR : "Downloads/Workshop";
                    if (kept) pruneAuto();
                    if (auto) { bigFile.delete(); return where; }
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) return "error";
                    if (!dir.exists()) dir.mkdirs();
                    try (OutputStream o = new FileOutputStream(new File(dir, safe)); InputStream in = new FileInputStream(bigFile)) {
                        copyStream(in, o);
                    }
                    where = "Android/data/au.workshop.app/files/Download";
                }
                if (!"drive".equals(target) && !"share".equals(target)) return where;
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File f = new File(dir, safe);
                if (!bigFile.renameTo(f)) {
                    try (OutputStream o = new FileOutputStream(f); InputStream in = new FileInputStream(bigFile)) {
                        copyStream(in, o);
                    }
                }
                Uri uri = androidx.core.content.FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_TITLE, safe);
                send.putExtra(Intent.EXTRA_SUBJECT, safe);
                send.setClipData(android.content.ClipData.newRawUri(safe, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                if ("drive".equals(target)) {
                    Intent drive = new Intent(send);
                    drive.setPackage("com.google.android.apps.docs");
                    try {
                        startActivity(drive);
                        return "drive";
                    } catch (ActivityNotFoundException e) {
                        // Google Drive isn't installed: use the share menu instead
                    }
                }
                Intent chooser = Intent.createChooser(send, "Save backup to");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(chooser);
                return "share";
            } catch (Exception e) {
                return "error";
            }
        }

        @JavascriptInterface
        public String saveFile(String name, String base64, String mime) {
            try {
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "-");
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(MediaStore.Downloads.MIME_TYPE, mime);
                    v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Workshop");
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) return "error";
                    try (OutputStream o = getContentResolver().openOutputStream(uri)) {
                        if (o == null) return "error";
                        o.write(bytes);
                    }
                    return "Downloads/Workshop";
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) return "error";
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, safe);
                    try (FileOutputStream o = new FileOutputStream(f)) {
                        o.write(bytes);
                    }
                    return "Android/data/au.workshop.app/files/Download";
                }
            } catch (Exception e) {
                return "error";
            }
        }
    }
}
EOF

# ---------- build ----------
GV=8.11.1
if [ ! -x "$ROOT/.gradle-dist/gradle-$GV/bin/gradle" ]; then
  mkdir -p "$ROOT/.gradle-dist"
  curl -sSL -o "$ROOT/.gradle-dist/g.zip" "https://services.gradle.org/distributions/gradle-$GV-bin.zip"
  (cd "$ROOT/.gradle-dist" && unzip -q g.zip)
fi
(cd "$B" && "$ROOT/.gradle-dist/gradle-$GV/bin/gradle" assembleRelease --no-daemon --stacktrace)
cp "$B/app/build/outputs/apk/release/app-release.apk" "$ROOT/Workshop-$RUN.apk"
echo "Built Workshop-$RUN.apk"

# ---------- keep the signing key (first build only) ----------
if [ "$NEW_KEY" = "1" ] && [ -n "${GITHUB_ACTIONS:-}" ]; then
  git config user.name "Workshop builder"
  git config user.email "actions@users.noreply.github.com"
  git add workshop.keystore
  git commit -m "Save the app's signing key (keep this file)"
  git push
fi
