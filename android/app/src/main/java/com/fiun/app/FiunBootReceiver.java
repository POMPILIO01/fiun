package com.fiun.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;

/**
 * Vuelve a arrancar el servicio de prioridad después de reiniciar el teléfono
 * o de instalar una actualización. Los permisos concedidos por el usuario se
 * conservan porque la actualización se instala encima con la misma firma.
 */
public class FiunBootReceiver extends BroadcastReceiver {

    private static final String PREFS = "fiun_native";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        String action = intent.getAction();

        if (
            !Intent.ACTION_BOOT_COMPLETED.equals(action) &&
            !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) &&
            !"android.intent.action.QUICKBOOT_POWERON".equals(action)
        ) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(
            PREFS,
            Context.MODE_PRIVATE
        );

        if (!prefs.getBoolean("priorityService", false)) return;

        try {
            ContextCompat.startForegroundService(
                context,
                new Intent(context, FiunPriorityService.class)
            );
        } catch (Exception ignored) {
            // Android puede limitar el arranque en segundo plano; la app
            // volverá a activar el servicio la próxima vez que se abra.
        }
    }
}
