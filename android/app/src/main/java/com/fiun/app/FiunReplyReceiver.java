package com.fiun.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import androidx.core.app.RemoteInput;

/**
 * Recibe las acciones nativas de la notificación de chat: la respuesta escrita
 * (RemoteInput) y "Marcar como leído". Las ejecuta en segundo plano con la
 * sesión nativa de Fiun.
 */
public class FiunReplyReceiver extends BroadcastReceiver {

    static final String ACTION_REPLY = "com.fiun.app.action.REPLY_MESSAGE";
    static final String ACTION_MARK_READ = "com.fiun.app.action.MARK_READ";
    static final String KEY_REPLY_TEXT = "fiun_reply_text";
    static final String EXTRA_NOTIFICATION_ID = "fiun_reply_notification_id";
    static final String EXTRA_CHANNEL_ID = "fiun_reply_channel_id";
    private static final String TAG = "FiunReply";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        FiunErrorReporter.install(context);

        String action = intent.getAction();
        boolean isReply = ACTION_REPLY.equals(action);
        boolean isMarkRead = ACTION_MARK_READ.equals(action);
        if (!isReply && !isMarkRead) return;

        final String conversationId = clean(
            intent.getStringExtra(
                FiunNotificationRouter.EXTRA_CONVERSATION_ID
            )
        );
        if (conversationId.isEmpty()) return;

        final String senderId = clean(
            intent.getStringExtra(FiunNotificationRouter.EXTRA_SENDER_ID)
        );
        final String senderName = clean(
            intent.getStringExtra(FiunNotificationRouter.EXTRA_SENDER_NAME)
        );
        final String messageId = clean(
            intent.getStringExtra(FiunNotificationRouter.EXTRA_MESSAGE_ID)
        );
        String rawType = clean(
            intent.getStringExtra(FiunNotificationRouter.EXTRA_TYPE)
        );
        final String type = rawType.isEmpty() ? "message" : rawType;
        final int notificationId = intent.getIntExtra(
            EXTRA_NOTIFICATION_ID,
            0
        );
        final Context appContext = context.getApplicationContext();

        if (isMarkRead) {
            Log.i(
                TAG,
                "Acción Marcar como leído recibida. conversación=" +
                    conversationId
            );
            // La notificación desaparece al instante, sin esperar a la red.
            FiunMessageNotifier.dismissReplyNotification(
                appContext,
                notificationId,
                conversationId,
                senderId
            );

            final PendingResult pendingResult = goAsync();
            boolean scheduled = FiunReplySender.runAsync(appContext, () -> {
                try {
                    FiunReplySender.markReadFromNotification(
                        appContext,
                        notificationId,
                        conversationId,
                        senderId,
                        senderName,
                        messageId,
                        type
                    );
                } finally {
                    try {
                        pendingResult.finish();
                    } catch (Exception ignored) {
                        // El sistema ya cerró el BroadcastReceiver.
                    }
                }
            });

            if (!scheduled) {
                FiunReplySender.queueMarkReadFromNotification(
                    appContext,
                    notificationId,
                    conversationId,
                    senderId,
                    senderName,
                    messageId,
                    type
                );
                try {
                    pendingResult.finish();
                } catch (Exception ignored) {
                    // El sistema ya cerró el BroadcastReceiver.
                }
            }
            return;
        }

        Bundle results = RemoteInput.getResultsFromIntent(intent);
        CharSequence reply = results == null
            ? null
            : results.getCharSequence(KEY_REPLY_TEXT);
        final String body = reply == null ? "" : reply.toString().trim();
        if (body.isEmpty()) return;

        final String channelId = clean(
            intent.getStringExtra(EXTRA_CHANNEL_ID)
        );

        final PendingResult pendingResult = goAsync();
        boolean scheduled = FiunReplySender.runAsync(appContext, () -> {
            try {
                FiunReplySender.sendReplyFromNotification(
                    appContext,
                    notificationId,
                    channelId,
                    conversationId,
                    senderId,
                    senderName,
                    messageId,
                    type,
                    body
                );
            } finally {
                try {
                    pendingResult.finish();
                } catch (Exception ignored) {
                    // El sistema ya cerró el BroadcastReceiver.
                }
            }
        });

        if (!scheduled) {
            try {
                pendingResult.finish();
            } catch (Exception ignored) {
                // El sistema ya cerró el BroadcastReceiver.
            }
        }
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim();
    }
}
