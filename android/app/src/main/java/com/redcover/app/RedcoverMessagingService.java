package com.redcover.app;

import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Map;

public class RedcoverMessagingService extends MessagingService {

    private static final String CHANNEL_ID = "redcover_alerts";
    private static final String CALL_CHANNEL_ID = "redcover_calls";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        String msgType = data.get("type");
        if ("call_cancelled".equals(msgType)) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            String chatId = data.get("chatId");
            if (manager != null && chatId != null && !chatId.isEmpty()) {
                manager.cancel(("call_" + chatId).hashCode());
            }
            return;
        }

        // When app is in foreground, Capacitor's JS listener renders the Instagram-style top banner.
        if (isAppInForeground()) {
            return;
        }
        String title = data.get("title");
        String body = data.get("body");
        if ((title == null || title.isEmpty()) && remoteMessage.getNotification() != null) {
            title = remoteMessage.getNotification().getTitle();
            body = remoteMessage.getNotification().getBody();
        }
        if (title == null || title.isEmpty()) {
            title = "Redcover";
        }
        if (body == null) {
            body = "";
        }

        showCircularAvatarNotification(title, body, data);
    }

    private void showCircularAvatarNotification(String title, String body, Map<String, String> data) {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        boolean isIncomingCall = "incoming_call".equals(data.get("type"));
        String channelId = isIncomingCall ? CALL_CHANNEL_ID : CHANNEL_ID;
        Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (isIncomingCall) {
                NotificationChannel callChannel = new NotificationChannel(
                        CALL_CHANNEL_ID,
                        "Incoming Voice Calls",
                        NotificationManager.IMPORTANCE_HIGH
                );
                callChannel.setDescription("Incoming Redcover voice calls with ringtone");
                callChannel.enableVibration(true);
                callChannel.setVibrationPattern(new long[]{0, 600, 400, 600, 400});
                if (ringtoneUri != null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                    callChannel.setSound(ringtoneUri, attrs);
                }
                manager.createNotificationChannel(callChannel);
            } else {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        "Redcover Alerts",
                        NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Messages, likes, comments and updates");
                channel.enableVibration(true);
                manager.createNotificationChannel(channel);
            }
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        for (Map.Entry<String, String> entry : data.entrySet()) {
            launchIntent.putExtra(entry.getKey(), entry.getValue());
        }
        String resolvedRoute = resolveRoute(data);
        if (resolvedRoute != null && !resolvedRoute.isEmpty()) {
            launchIntent.putExtra("rc_push_route", resolvedRoute);
        }
        String messageId = data.get("chatId");
        if (messageId == null || messageId.isEmpty()) {
            messageId = data.get("groupId");
        }
        if (messageId == null || messageId.isEmpty()) {
            messageId = String.valueOf(System.currentTimeMillis());
        }
        launchIntent.putExtra("google.message_id", messageId);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        int notifId = isIncomingCall ? ("call_" + messageId).hashCode() : messageId.hashCode();
        PendingIntent pendingIntent = PendingIntent.getActivity(this, notifId, launchIntent, flags);

        Bitmap circularAvatar = fetchCircularBitmap(data.get("avatar"));

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(pendingIntent);

        if (isIncomingCall) {
            builder.setCategory(NotificationCompat.CATEGORY_CALL)
                    .setFullScreenIntent(pendingIntent, true)
                    .setTimeoutAfter(35000)
                    .setVibrate(new long[]{0, 600, 400, 600, 400})
                    .addAction(android.R.drawable.ic_menu_call, "Answer", pendingIntent);
            if (ringtoneUri != null) {
                builder.setSound(ringtoneUri);
            }
        } else {
            builder.setDefaults(NotificationCompat.DEFAULT_ALL);
        }

        if (circularAvatar != null) {
            builder.setLargeIcon(circularAvatar);
        }

        manager.notify(notifId, builder.build());
    }

    private String resolveRoute(Map<String, String> data) {
        String link = data.get("link");
        if (link != null && link.startsWith("/")) {
            return link;
        }
        String route = data.get("route");
        if (route != null && route.startsWith("/")) {
            return route;
        }
        String chatId = data.get("chatId");
        if (chatId != null && !chatId.trim().isEmpty()) {
            return "/hub/chats?chatId=" + android.net.Uri.encode(chatId.trim());
        }
        String groupId = data.get("groupId");
        if (groupId != null && !groupId.trim().isEmpty()) {
            return "/hub/groups?groupId=" + android.net.Uri.encode(groupId.trim());
        }
        return null;
    }

    private Bitmap fetchCircularBitmap(String rawUrl) {
        if (rawUrl == null || !rawUrl.startsWith("https://")) {
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(rawUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(2500);
            conn.setReadTimeout(2500);
            conn.setDoInput(true);
            conn.connect();
            try (InputStream is = conn.getInputStream()) {
                Bitmap src = BitmapFactory.decodeStream(is);
                if (src == null) return null;
                return toCircularBitmap(src);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private Bitmap toCircularBitmap(Bitmap bitmap) {
        int size = Math.min(bitmap.getWidth(), bitmap.getHeight());
        int x = (bitmap.getWidth() - size) / 2;
        int y = (bitmap.getHeight() - size) / 2;
        Bitmap squared = Bitmap.createBitmap(bitmap, x, y, size, size);
        int targetSize = 128;
        Bitmap scaled = Bitmap.createScaledBitmap(squared, targetSize, targetSize, true);

        Bitmap output = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Rect rect = new Rect(0, 0, targetSize, targetSize);
        canvas.drawARGB(0, 0, 0, 0);
        canvas.drawCircle(targetSize / 2f, targetSize / 2f, targetSize / 2f, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(scaled, rect, rect, paint);
        return output;
    }

    private boolean isAppInForeground() {
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null) return false;
        List<ActivityManager.RunningAppProcessInfo> processes = am.getRunningAppProcesses();
        if (processes == null) return false;
        String pkg = getPackageName();
        for (ActivityManager.RunningAppProcessInfo proc : processes) {
            if (proc.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
                    && pkg.equals(proc.processName)) {
                return true;
            }
        }
        return false;
    }
}
