package com.fiun.app;

import android.content.Context;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Descarga la actualización en segundo plano con progreso y abre el instalador
 * de Android. La descarga usa primero un espejo de Supabase y, si falla, el
 * enlace directo de GitHub. La firma y el paquete no cambian, así que Android
 * conserva todos los permisos concedidos al instalar encima.
 */
@CapacitorPlugin(name = "FiunUpdater")
public class FiunUpdaterPlugin extends Plugin {

    private static final String PREFS = "fiun_update";
    private static final String KEY_STATUS = "status";
    private static final String KEY_PROGRESS = "progress";
    private static final String KEY_BYTES = "bytes";
    private static final String KEY_TOTAL = "total";
    private static final String KEY_ERROR = "error";
    private static final String KEY_PATH = "path";
    private static final String KEY_VERSION = "version";
    private static final String KEY_HEARTBEAT = "heartbeat";
    private static final long STALE_DOWNLOAD_MS = 45_000L;

    private volatile boolean downloading = false;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private void setState(
        String status,
        int progress,
        long bytes,
        long total,
        String error,
        String path,
        String version
    ) {
        prefs()
            .edit()
            .putString(KEY_STATUS, status)
            .putInt(KEY_PROGRESS, progress)
            .putLong(KEY_BYTES, bytes)
            .putLong(KEY_TOTAL, total)
            .putString(KEY_ERROR, error == null ? "" : error)
            .putString(KEY_PATH, path == null ? "" : path)
            .putString(KEY_VERSION, version == null ? "" : version)
            .putLong(KEY_HEARTBEAT, System.currentTimeMillis())
            .apply();
    }

    private boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;

        return getContext()
            .getPackageManager()
            .canRequestPackageInstalls();
    }

    private JSObject statusObject() {
        SharedPreferences preferences = prefs();
        String status = preferences.getString(KEY_STATUS, "idle");
        String version = preferences.getString(KEY_VERSION, "");
        long heartbeat = preferences.getLong(KEY_HEARTBEAT, 0);

        // Si la app se reinició en mitad de una descarga, el hilo ya no existe.
        if (
            "downloading".equals(status) &&
            System.currentTimeMillis() - heartbeat > STALE_DOWNLOAD_MS
        ) {
            setState(
                "failed",
                0,
                0,
                0,
                "La descarga se interrumpió. Puedes reintentarla.",
                "",
                version
            );
            status = "failed";
        }

        JSObject result = new JSObject();
        result.put("status", status);
        result.put("progress", preferences.getInt(KEY_PROGRESS, 0));
        result.put("bytes", preferences.getLong(KEY_BYTES, 0));
        result.put("total", preferences.getLong(KEY_TOTAL, 0));
        result.put("error", preferences.getString(KEY_ERROR, ""));
        result.put("path", preferences.getString(KEY_PATH, ""));
        result.put("version", version);
        result.put("canInstall", canInstallPackages());
        result.put("downloading", downloading);

        return result;
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = String.valueOf(call.getString("url", "")).trim();
        String fallbackUrl = String.valueOf(
            call.getString("fallbackUrl", "")
        ).trim();
        String version = String.valueOf(call.getString("version", "")).trim();

        if (url.isEmpty()) {
            call.reject("No hay una URL de actualización.");
            return;
        }

        if (version.isEmpty()) version = "latest";

        SharedPreferences preferences = prefs();
        String currentStatus = preferences.getString(KEY_STATUS, "idle");
        String currentVersion = preferences.getString(KEY_VERSION, "");
        String currentPath = preferences.getString(KEY_PATH, "");
        long heartbeat = preferences.getLong(KEY_HEARTBEAT, 0);

        File existing = new File(currentPath);

        if (
            "ready".equals(currentStatus) &&
            version.equals(currentVersion) &&
            existing.exists()
        ) {
            JSObject result = statusObject();
            result.put("started", true);
            result.put("ready", true);
            call.resolve(result);
            return;
        }

        boolean stillDownloading =
            "downloading".equals(currentStatus) &&
            System.currentTimeMillis() - heartbeat <= STALE_DOWNLOAD_MS;

        if (downloading || stillDownloading) {
            JSObject result = statusObject();
            result.put("started", true);
            call.resolve(result);
            return;
        }

        startDownload(url, fallbackUrl, version);

        JSObject result = statusObject();
        result.put("started", true);
        call.resolve(result);
    }

    private synchronized void startDownload(
        String url,
        String fallbackUrl,
        String version
    ) {
        if (downloading) return;

        downloading = true;
        setState("downloading", 0, 0, 0, "", "", version);

        final Context context = getContext().getApplicationContext();

        Thread worker = new Thread(
            () -> {
                try {
                    File apk = null;

                    try {
                        apk = downloadFile(context, url, version);
                    } catch (Exception primaryError) {
                        if (
                            fallbackUrl.isEmpty() ||
                            fallbackUrl.equals(url)
                        ) {
                            throw primaryError;
                        }

                        setState(
                            "downloading",
                            0,
                            0,
                            0,
                            "",
                            "",
                            version
                        );
                        apk = downloadFile(context, fallbackUrl, version);
                    }

                    if (apk == null) {
                        throw new IOException(
                            "No se pudo descargar la actualización."
                        );
                    }

                    validateApk(context, apk);

                    setState(
                        "ready",
                        100,
                        apk.length(),
                        apk.length(),
                        "",
                        apk.getAbsolutePath(),
                        version
                    );
                } catch (Exception error) {
                    String message = error.getMessage();
                    setState(
                        "failed",
                        0,
                        0,
                        0,
                        message == null || message.isEmpty()
                            ? "No se pudo descargar la actualización."
                            : message,
                        "",
                        version
                    );
                } finally {
                    downloading = false;
                }
            },
            "FiunUpdateDownload"
        );

        worker.start();
    }

    private File downloadFile(
        Context context,
        String url,
        String version
    ) throws IOException {
        if (url == null || url.trim().isEmpty()) return null;

        File directory = context.getCacheDir();
        if (directory == null) {
            throw new IOException("No hay espacio para la actualización.");
        }

        String safeVersion = version.replaceAll("[^0-9A-Za-z._-]", "_");
        File partial = new File(
            directory,
            "fiun-update-" + safeVersion + ".part"
        );
        File target = new File(directory, "fiun-update-" + safeVersion + ".apk");

        if (partial.exists()) partial.delete();
        if (target.exists()) target.delete();

        HttpURLConnection connection = openConnection(url);
        long total = connection.getContentLengthLong();
        long downloaded = 0;
        long lastUpdate = 0;
        byte[] buffer = new byte[64 * 1024];

        try (
            InputStream input = connection.getInputStream();
            FileOutputStream output = new FileOutputStream(partial)
        ) {
            int read;

            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
                downloaded += read;

                long now = System.currentTimeMillis();
                if (now - lastUpdate > 220) {
                    lastUpdate = now;
                    int progress = total > 0
                        ? (int) Math.min(99, (downloaded * 100) / total)
                        : 0;
                    setState(
                        "downloading",
                        progress,
                        downloaded,
                        total,
                        "",
                        "",
                        version
                    );
                }
            }

            output.flush();
        } finally {
            connection.disconnect();
        }

        if (downloaded <= 0 || !partial.exists() || partial.length() <= 0) {
            partial.delete();
            throw new IOException("La descarga quedó vacía.");
        }

        if (total > 0 && partial.length() != total) {
            partial.delete();
            throw new IOException("La descarga se cortó antes de terminar.");
        }

        if (!partial.renameTo(target)) {
            partial.delete();
            throw new IOException("No se pudo preparar el APK descargado.");
        }

        return target;
    }

    private HttpURLConnection openConnection(String rawUrl) throws IOException {
        String currentUrl = rawUrl;

        for (int attempt = 0; attempt < 6; attempt += 1) {
            URL url = new URL(currentUrl);
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();

            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(45_000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 14; SM-G998B) AppleWebKit/537.36 " +
                    "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 FiunUpdater/1.0"
            );
            connection.setRequestProperty(
                "Accept",
                "application/vnd.android.package-archive,application/octet-stream,*/*"
            );

            int code = connection.getResponseCode();

            if (
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();

                if (location == null || location.isEmpty()) {
                    throw new IOException("La descarga redirigió a una URL vacía.");
                }

                currentUrl = new URL(url, location).toString();
                continue;
            }

            if (code != HttpURLConnection.HTTP_OK) {
                connection.disconnect();
                throw new IOException("El servidor respondió HTTP " + code + ".");
            }

            return connection;
        }

        throw new IOException("Demasiadas redirecciones al descargar.");
    }

    private void validateApk(Context context, File apk) throws IOException {
        PackageManager manager = context.getPackageManager();
        PackageInfo info = manager.getPackageArchiveInfo(apk.getAbsolutePath(), 0);

        if (info == null) {
            throw new IOException("El archivo descargado no es un APK válido.");
        }

        if (!context.getPackageName().equals(info.packageName)) {
            throw new IOException("El APK descargado no pertenece a Fiun.");
        }
    }

    @PluginMethod
    public void getDownloadStatus(PluginCall call) {
        call.resolve(statusObject());
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        SharedPreferences preferences = prefs();
        String status = preferences.getString(KEY_STATUS, "idle");
        String path = preferences.getString(KEY_PATH, "");
        File apk = new File(path);

        if (!"ready".equals(status) || !apk.exists()) {
            JSObject result = statusObject();
            result.put("installed", false);
            result.put("needInstallPermission", false);
            result.put("reason", "La actualización todavía no está descargada.");
            call.resolve(result);
            return;
        }

        if (!canInstallPackages()) {
            openInstallPermissionSettings(getContext());
            JSObject result = statusObject();
            result.put("installed", false);
            result.put("needInstallPermission", true);
            result.put(
                "reason",
                "Permite que Fiun instale actualizaciones y vuelve a intentarlo."
            );
            call.resolve(result);
            return;
        }

        boolean opened = openInstaller(getContext(), apk);

        JSObject result = statusObject();
        result.put("installed", opened);
        result.put("needInstallPermission", false);

        if (!opened) {
            result.put(
                "reason",
                "Android no pudo abrir el instalador. Busca la notificación de descarga."
            );
        }

        call.resolve(result);
    }

    @PluginMethod
    public void requestInstallPermission(PluginCall call) {
        openInstallPermissionSettings(getContext());
        call.resolve(statusObject());
    }

    private boolean openInstaller(Context context, File apk) {
        try {
            Uri uri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apk
            );

            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(
                uri,
                "application/vnd.android.package-archive"
            );
            install.setClipData(ClipData.newRawUri("Fiun update", uri));
            install.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION |
                    Intent.FLAG_ACTIVITY_NEW_TASK
            );
            context.startActivity(install);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void openInstallPermissionSettings(Context context) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (Exception ignored) {
            // Si el fabricante no expone esta pantalla, el usuario puede
            // habilitarlo manualmente en Ajustes.
        }
    }
}
