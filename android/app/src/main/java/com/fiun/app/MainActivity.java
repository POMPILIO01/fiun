package com.fiun.app;

import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FiunAlertsPlugin.class);
        registerPlugin(FiunUpdaterPlugin.class);

        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Fiun nunca debe aparecer encima del bloqueo ni encenderse solo.
        // Los avisos se quedan en la notificación superior.
        disableLockScreenPresentation();

        // Android back button / edge-swipe gesture:
        // navigate through the app's internal history before leaving the app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = bridge != null ? bridge.getWebView() : null;

                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }

                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        disableLockScreenPresentation();
        FiunAppState.setForeground(true);
    }

    @Override
    public void onPause() {
        FiunAppState.setForeground(false);
        super.onPause();
    }

    private void disableLockScreenPresentation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(false);
            setTurnScreenOn(false);
        }
    }
}
