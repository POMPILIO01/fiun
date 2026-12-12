package com.fiun.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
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

        handleNudgeIntent(getIntent());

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
        FiunAppState.setForeground(true);
    }

    @Override
    public void onPause() {
        FiunAppState.setForeground(false);
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNudgeIntent(intent);
    }

    private void handleNudgeIntent(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("fiun_nudge", false)) {
            return;
        }

        // Permite que el zumbido encienda la pantalla y se muestre sobre el
        // bloqueo, sin dejar la app permanentemente en ese modo.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON |
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                    WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            );
        }
    }
}
