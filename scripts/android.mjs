// Makes the Android project from scratch, the same way every time.  Usage: node scripts/android.mjs https://server [versionName] [versionCode]
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const R = join(dirname(fileURLToPath(import.meta.url)), '..'), A = join(R, 'app/android'), M = join(A, 'app/src/main'), [url, name = '1.0.0', code = '1'] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(name) || !/^[1-9]\d*$/.test(code)) throw new Error('Version must look like 1.0.0 and the build number must be a whole number');
const run = (c) => execSync(c, { cwd: R, stdio: 'inherit' }), edit = (f, ...rs) => { let s = readFileSync(f, 'utf8'); for (const [a, b] of rs) { if (!s.includes(a)) throw new Error(`${f}: "${a}" not found (Capacitor template changed?)`); s = s.replace(a, b); } writeFileSync(f, s); };
run(`node scripts/build-web.mjs --android ${url} ${code}`); rmSync(A, { recursive: true, force: true }); run('npx cap add android');
rmSync(join(M, 'java'), { recursive: true, force: true }); cpSync(join(R, 'app/android-src/java'), join(M, 'java'), { recursive: true });
for (const d of readdirSync(join(M, 'res'))) { rmSync(join(M, 'res', d, 'splash.png'), { force: true }); if (d.startsWith('mipmap-') && !d.includes('anydpi')) rmSync(join(M, 'res', d), { recursive: true }); }
for (const f of ['drawable-v24/ic_launcher_foreground.xml', 'drawable/ic_launcher_background.xml']) rmSync(join(M, 'res', f), { force: true });
cpSync(join(R, 'app/android-src/res'), join(M, 'res'), { recursive: true });
writeFileSync(join(M, 'res/values/ic_launcher_background.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#EEF3FB</color></resources>\n');
for (const f of ['ic_launcher', 'ic_launcher_round']) writeFileSync(join(M, `res/mipmap-anydpi-v26/${f}.xml`), '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>\n');
edit(join(M, 'AndroidManifest.xml'),
  ['android:allowBackup="true"', 'android:name=".App"\n        android:allowBackup="false"\n        android:usesCleartextTraffic="false"'],
  ['    </application>', `
        <service android:name=".LocationService" android:exported="false" android:foregroundServiceType="location" />
        <service android:name=".AlertJob" android:exported="false" android:permission="android.permission.BIND_JOB_SERVICE" />
        <service android:name=".PushService" android:exported="false"><intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter></service>
        <receiver android:name=".BootReceiver" android:exported="false"><intent-filter><action android:name="android.intent.action.BOOT_COMPLETED" /><action android:name="android.intent.action.MY_PACKAGE_REPLACED" /></intent-filter></receiver>
    </application>`],
  ['    <uses-permission android:name="android.permission.INTERNET" />', ['INTERNET', 'ACCESS_NETWORK_STATE', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS', 'RECEIVE_BOOT_COMPLETED', 'VIBRATE'].map((p) => `    <uses-permission android:name="android.permission.${p}" />`).join('\n') + '\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />']);
edit(join(A, 'app/build.gradle'), ['versionCode 1', `versionCode ${code}`], ['versionName "1.0"', `versionName "${name}"`],
  ['    buildTypes {', `    def keyFile = rootProject.file("key.properties")
    def keys = new Properties()
    if (keyFile.exists()) keyFile.withInputStream { keys.load(it) }
    signingConfigs { release { if (keyFile.exists()) { storeFile file(keys.storeFile); storePassword keys.storePassword; keyAlias keys.keyAlias; keyPassword keys.keyPassword } } }
    buildTypes {`],
  ['            minifyEnabled false', '            minifyEnabled false\n            signingConfig keyFile.exists() ? signingConfigs.release : signingConfigs.debug'],
  ["    implementation project(':capacitor-android')", "    implementation project(':capacitor-android')\n    implementation 'com.google.firebase:firebase-messaging:24.1.0'"]);
console.log(`Android project ready: ${name} (${code}), server ${url}`); if (!existsSync(join(M, 'assets/public/index.html'))) throw new Error('web files missing');
