package com.fiun.app;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Descarga el APK de la última release de GitHub y abre el instalador de
 * Android. La firma de todas las builds es la misma para que se instale encima.
 */
@CapacitorPlugin(name = "FiunUpdater")
public class FiunUpdaterPlugin extends Plugin {

    private long downloadId = -1;
    private BroadcastReceiver downloadReceiver;

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");

        if (url == null || url.trim().isEmpty()) {
            call.reject("No hay una URL de actualización.");
            return;
        }

        Context context = getContext();

        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.getPackageManager().canRequestPackageInstalls()
        ) {
            openInstallPermissionSettings(context);
            call.reject(
                "Permite que Fiun instale actualizaciones y vuelve a intentarlo."
            );
            return;
        }

        File directory = context.getExternalFilesDir(
            Environment.DIRECTORY_DOWNLOADS
        );

        if (directory == null) {
            directory = context.getCacheDir();
        }

        if (!directory.exists() && !directory.mkdirs()) {
            call.reject("No se pudo preparar la carpeta de descargas.");
            return;
        }

        File target = new File(
            directory,
            "fiun-update-" + System.currentTimeMillis() + ".apk"
        );

        try {
            DownloadManager manager = (DownloadManager) context.getSystemService(
                Context.DOWNLOAD_SERVICE
            );

            if (manager == null) {
                call.reject("El gestor de descargas no está disponible.");
                return;
            }

            DownloadManager.Request request = new DownloadManager.Request(
                Uri.parse(url)
            )
                .setTitle("Actualización de Fiun")
                .setDescription("Descargando la nueva versión de Fiun…")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                .setDestinationUri(Uri.fromFile(target))
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(true);

            downloadId = manager.enqueue(request);
            registerDownloadReceiver();

            JSObject result = new JSObject();
            result.put("started", true);
            result.put("downloadId", downloadId);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(
                error.getMessage() != null
                    ? error.getMessage()
                    : "No se pudo iniciar la descarga."
            );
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
            // Si el fabricante no expone la pantalla, el usuario puede
            // habilitarlo manualmente en Ajustes.
        }
    }

    private void registerDownloadReceiver() {
        if (downloadReceiver != null) return;

        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (
                    !DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(
                        intent.getAction()
                    )
                ) {
                    return;
                }

                long completedId = intent.getLongExtra(
                    DownloadManager.EXTRA_DOWNLOAD_ID,
                    -1
                );

                if (completedId != downloadId) return;

                openInstaller(context, completedId);
                unregisterDownloadReceiver();
            }
        };

        IntentFilter filter = new IntentFilter(
            DownloadManager.ACTION_DOWNLOAD_COMPLETE
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.registerReceiver(
                getContext(),
                downloadReceiver,
                filter,
                ContextCompat.RECEIVER_EXPORTED
            );
        } else {
            getContext().registerReceiver(downloadReceiver, filter);
        }
    }

    private void openInstaller(Context context, long id) {
        try {
            DownloadManager manager = (DownloadManager) context.getSystemService(
                Context.DOWNLOAD_SERVICE
            );

            if (manager == null) return;

            Uri apk = manager.getUriForDownloadedFile(id);
            if (apk == null) return;

            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(
                apk,
                "application/vnd.android.package-archive"
            );
            install.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION |
                Intent.FLAG_ACTIVITY_NEW_TASK
            );
            context.startActivity(install);
        } catch (Exception ignored) {
            // El usuario puede instalar el APK desde la notificación de
            // descarga del sistema.
        }
    }

    private void unregisterDownloadReceiver() {
        if (downloadReceiver == null) return;

        try {
            getContext().unregisterReceiver(downloadReceiver);
        } catch (Exception ignored) {
            // Ya estaba desregistrado.
        }

        downloadReceiver = null;
    }

    @Override
    protected void handleOnDestroy() {
        unregisterDownloadReceiver();
        super.handleOnDestroy();
    }
}
