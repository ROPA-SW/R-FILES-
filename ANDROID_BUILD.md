# R-FILES — Android APK Build Guide (Capacitor + GitHub Actions)

## Compatibility Matrix

| Layer | Version / Setting |
|-------|-------------------|
| Web App | React `^18.3.1`, Vite `^6.0.3`, TypeScript `^5.6.3` |
| Capacitor | `^6.2.0` (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`) + `@capacitor/app@^6.0.2` |
| Node.js | `20.x` (LTS) |
| Java / JDK | `17` (Eclipse Temurin) |
| Android SDK | `minSdkVersion 22`, `compileSdkVersion 34`, `targetSdkVersion 34` |
| Gradle | `8.5` (AGP `8.2.2`) |
| Application ID | `com.ropa.rfiles` |
| App Name | `R-FILES` |

---

## Important: Sync `package-lock.json` Once Before First CI Run

Two lockfile facts found during audit:
1. The original uploaded `package-lock.json` was missing `tsx` (`^4.19.2`), even though `package.json` listed it in `devDependencies`.
2. Capacitor packages (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/app`) were added in an offline sandbox without internet access, so their real npm SHA-512 integrity hashes could **not** be written to `package-lock.json`.

Before pushing to GitHub for your first `npm ci` build, run once on a machine with internet access:

```bash
npm install
git add package.json package-lock.json
git commit -m "chore: sync package-lock.json with tsx and Capacitor 6"
git push origin main
```

Once committed, `.github/workflows/android-build.yml` uses `npm ci` cleanly for reproducible builds.

---

## GitHub Actions Setup & Manual Build

The workflow file is located at `.github/workflows/android-build.yml`.

1. Push the repository (including the synced `package-lock.json`) to GitHub.
2. Open your repository on GitHub and click the **Actions** tab.
3. Select **Build Android Debug APK** from the left sidebar.
4. Click **Run workflow** → choose `main` → click **Run workflow**.
   *(Builds also run automatically on pushes to `main` that modify non-markdown files.)*
5. When the run completes, open the run page and download the artifact under **Artifacts**:
   - **Artifact name:** `rfiles-android-debug-apk`
   - **APK path inside workspace:** `android/app/build/outputs/apk/debug/app-debug.apk`
6. Transfer `app-debug.apk` to your Android phone and install it (you may need to allow **Install unknown apps** for your browser/file manager).

---

## Android Permissions, Storage & WebView Behaviour

- **No unrestricted raw filesystem access:** Android WebView does **not** grant unrestricted access to `/sdcard` or other apps' private directories. R-FILES continues to manage its local IndexedDB workspace (`rfiles`) and isolated encrypted Safe Folder (`rfiles-vault`) inside WebView's HTTPS secure context (`androidScheme: 'https'`).
- **Persistent storage request:** On startup, `src/ui/utils/android.ts` calls `navigator.storage.persist()` so Android WebView is less likely to evict IndexedDB data under storage pressure.
- **Service Worker skipped on native:** `src/main.tsx` checks `!isNativePlatform()` before registering `/sw.js` so bundled APK assets never get stuck behind a stale service worker cache across updates. Web/PWA builds keep full service worker offline support unchanged.
- **Hardware Back button:** `src/App.tsx` wires `@capacitor/app`'s `backButton` listener to close overlays (`Inspector`, `QuickPeek`, `WorkspaceMenu`, mobile `Sidebar` drawer, `Compare`, `BatchRename`), clear selection, step back through folder history, return to `Home`, and only exit at the `Home` root.
- **Permissions declared (`android/app/src/main/AndroidManifest.xml`):**
  - `INTERNET` (local WebView origin / share intents)
  - `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO` (Android 13+ scoped media access)
  - `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`), `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion="29"`)
  - `android:allowBackup="false"` so the encrypted Safe Folder vault is excluded from cloud ADB backups.
- **Direct native device file browsing (future work):** If you later want R-FILES to browse raw Android device storage (like Downloads/DCIM outside WebView IndexedDB), add `@capacitor/filesystem` with Android's Storage Access Framework (SAF) picker or explicitly justify `MANAGE_EXTERNAL_STORAGE` (restricted on Google Play).
