package com.divide.app;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

public class DivideNotificationListener extends NotificationListenerService {

    private static final String TAG = "DivideNotifListener";
    public static final String PREFS_NAME = "divide_native_prefs";
    public static final String KEY_API_URL = "transaction_api_url";
    public static final String KEY_AUTH_TOKEN = "auth_token";
    public static final String KEY_ENABLED = "listener_enabled";
    public static final String KEY_WEB_URL = "web_app_url";
    public static final String KEY_USER_LABEL = "user_label";
    public static final String KEY_SENT_COUNT = "sent_count";
    public static final String KEY_LAST_STATUS = "last_status";
    public static final String KEY_LAST_EVENT_AT = "last_event_at";
    public static final String KEY_SERVICE_BOUND = "service_bound";
    public static final String KEY_LAST_SEEN = "last_seen_info";
    private static final String KEY_RETRY_QUEUE = "retry_queue_json";
    private static final int MAX_RECENT_DEDUP = 20;
    private static final long DEDUP_WINDOW_MS = 30_000L;
    private static final int MAX_RETRY_QUEUE = 25;

    private static final Pattern OTP_OR_IGNORED_PATTERN = Pattern.compile(
            "\\b(otp|one time password|verification code|do not share|login code|cvv|credited|refunded|cashback|is due|minimum due|payment due|bill generated)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern DEBIT_PATTERN = Pattern.compile(
            "\\b(debited|spent|paid|charged|sent|withdrawn|purchase|payment of|txn of)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern AMOUNT_PATTERN = Pattern.compile(
            "(?:₹|rs\\.?|inr|\\$|usd|€|eur|£|gbp)?\\s*\\d[\\d,]*(?:\\.\\d{1,2})?",
            Pattern.CASE_INSENSITIVE
    );

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<String, Long> recentNotifications = new LinkedHashMap<>(MAX_RECENT_DEDUP + 1, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
            return size() > MAX_RECENT_DEDUP;
        }
    };

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_SERVICE_BOUND, true)
                .apply();
        Log.d(TAG, "NotificationListenerService connected");
    }

    @Override
    public void onListenerDisconnected() {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_SERVICE_BOUND, false)
                .apply();
        Log.d(TAG, "NotificationListenerService disconnected");
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        if (getPackageName().equals(sbn.getPackageName())) return;

        Notification notification = sbn.getNotification();
        if (notification == null) return;
        if ((notification.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;

        Bundle extras = notification.extras;
        if (extras == null) return;

        String combined = extractNotificationText(extras);
        if (combined.isEmpty()) return;

        String pkg = sbn.getPackageName() != null ? sbn.getPackageName() : "unknown";
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        // Pre-filter locally: only debit-like alerts with an amount, never OTPs or credits
        if (OTP_OR_IGNORED_PATTERN.matcher(combined).find()) {
            prefs.edit().putString(KEY_LAST_SEEN, pkg + ": ignored (OTP/credit keyword)").apply();
            return;
        }
        if (!DEBIT_PATTERN.matcher(combined).find()) {
            prefs.edit().putString(KEY_LAST_SEEN, pkg + ": ignored (no debit keyword)").apply();
            return;
        }
        if (!AMOUNT_PATTERN.matcher(combined).find()) {
            prefs.edit().putString(KEY_LAST_SEEN, pkg + ": ignored (no amount)").apply();
            return;
        }

        long now = System.currentTimeMillis();
        synchronized (recentNotifications) {
            Long previous = recentNotifications.get(combined);
            if (previous != null && (now - previous) < DEDUP_WINDOW_MS) {
                return;
            }
            recentNotifications.put(combined, now);
        }

        if (!prefs.getBoolean(KEY_ENABLED, true)) {
            prefs.edit().putString(KEY_LAST_SEEN, pkg + ": matched debit (listener paused)").apply();
            return;
        }
        String apiBase = prefs.getString(KEY_API_URL, "");
        String token = prefs.getString(KEY_AUTH_TOKEN, "");
        if (apiBase == null || apiBase.isBlank() || token == null || token.isBlank()) {
            prefs.edit()
                    .putString(KEY_LAST_SEEN, pkg + ": matched debit")
                    .putString(KEY_LAST_STATUS, "Matched debit alert, but app is not paired yet")
                    .putLong(KEY_LAST_EVENT_AT, now)
                    .apply();
            return;
        }

        prefs.edit().putString(KEY_LAST_SEEN, pkg + ": matched debit -> sending").apply();

        final String endpoint = apiBase.replaceAll("/+$", "") + "/api/transactions/ingest";
        final String pkgSource = "ANDROID:" + pkg.toUpperCase(Locale.ROOT);

        executor.execute(() -> processWithRetryQueue(this, endpoint, token, combined, pkgSource));
    }

    private static String extractNotificationText(Bundle extras) {
        CharSequence titleSeq = extras.getCharSequence(Notification.EXTRA_TITLE);
        String title = titleSeq != null ? titleSeq.toString().trim() : "";

        StringBuilder bodyBuilder = new StringBuilder();
        CharSequence bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence text = extras.getCharSequence(Notification.EXTRA_TEXT);
        if (bigText != null && bigText.length() > 0) {
            bodyBuilder.append(bigText.toString().trim());
        } else if (text != null && text.length() > 0) {
            bodyBuilder.append(text.toString().trim());
        }

        // MessagingStyle notifications (Google Messages, WhatsApp, RCS) store the latest message here
        Parcelable[] messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (messages != null && messages.length > 0) {
            Parcelable last = messages[messages.length - 1];
            if (last instanceof Bundle msgBundle) {
                CharSequence msgText = msgBundle.getCharSequence("text");
                if (msgText != null && msgText.length() > 0) {
                    String msgStr = msgText.toString().trim();
                    if (!msgStr.isEmpty() && !bodyBuilder.toString().contains(msgStr)) {
                        if (bodyBuilder.length() > 0) bodyBuilder.append(' ');
                        bodyBuilder.append(msgStr);
                    }
                }
            }
        }

        CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null && lines.length > 0 && bodyBuilder.length() == 0) {
            CharSequence lastLine = lines[lines.length - 1];
            if (lastLine != null) {
                bodyBuilder.append(lastLine.toString().trim());
            }
        }

        String body = bodyBuilder.toString().trim();
        return (title.isEmpty() ? body : (title + " - " + body)).trim();
    }

    public static int getRetryQueueCount(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        try {
            return new JSONArray(prefs.getString(KEY_RETRY_QUEUE, "[]")).length();
        } catch (Exception ignored) {
            return 0;
        }
    }

    public static int flushQueue(Context context, String apiBase, String token) {
        if (apiBase == null || apiBase.isBlank() || token == null || token.isBlank()) {
            return -1;
        }
        String endpoint = apiBase.replaceAll("/+$", "") + "/api/transactions/ingest";
        return processWithRetryQueue(context, endpoint, token, null, null);
    }

    private static synchronized int processWithRetryQueue(
            Context context,
            String endpoint,
            String token,
            String rawText,
            String source
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        JSONArray queue = new JSONArray();
        try {
            queue = new JSONArray(prefs.getString(KEY_RETRY_QUEUE, "[]"));
        } catch (Exception ignored) {
        }

        if (rawText != null && !rawText.isBlank()) {
            try {
                JSONObject current = new JSONObject();
                current.put("rawText", rawText);
                current.put("source", source != null ? source : "ANDROID_NOTIFICATION");
                queue.put(current);
            } catch (Exception ignored) {
                return -1;
            }
        }

        JSONArray remaining = new JSONArray();
        boolean authRejected = false;
        int sentNow = 0;
        int lastCode = 200;
        String serverIgnoredReason = null;

        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.optJSONObject(i);
            if (item == null) continue;
            if (authRejected) {
                if (remaining.length() < MAX_RETRY_QUEUE) remaining.put(item);
                continue;
            }
            PostResult result = postPayload(endpoint, token, item);
            lastCode = result.statusCode;
            if (lastCode == 401 || lastCode == 403) {
                authRejected = true;
                if (remaining.length() < MAX_RETRY_QUEUE) remaining.put(item);
            } else if (lastCode < 200 || lastCode >= 300) {
                if (remaining.length() < MAX_RETRY_QUEUE) remaining.put(item);
            } else {
                if (result.ignored) {
                    serverIgnoredReason = result.reason;
                } else {
                    sentNow++;
                }
            }
        }

        int totalSent = prefs.getInt(KEY_SENT_COUNT, 0) + sentNow;
        String statusMsg;
        if (authRejected) {
            statusMsg = "Auth rejected (HTTP " + lastCode + ") — re-pair with a fresh ingest key";
        } else if (remaining.length() > 0) {
            statusMsg = "Queued " + remaining.length() + " item(s) for retry (HTTP " + lastCode + ")";
        } else if (sentNow > 0) {
            statusMsg = "Delivered " + sentNow + " debit alert(s) (HTTP " + lastCode + ")";
        } else if (serverIgnoredReason != null) {
            statusMsg = "Server ignored: " + serverIgnoredReason;
        } else {
            statusMsg = prefs.getString(KEY_LAST_STATUS, "Ready");
        }

        prefs.edit()
                .putString(KEY_RETRY_QUEUE, remaining.toString())
                .putInt(KEY_SENT_COUNT, totalSent)
                .putString(KEY_LAST_STATUS, statusMsg)
                .putLong(KEY_LAST_EVENT_AT, System.currentTimeMillis())
                .apply();
        return lastCode;
    }

    private record PostResult(int statusCode, boolean ignored, String reason) {}

    private static PostResult postPayload(String endpoint, String token, JSONObject payload) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            // Allow up to 45s for Render free-tier cold starts on first wake-up
            conn.setConnectTimeout(45000);
            conn.setReadTimeout(45000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            if (token.startsWith("div_ing_")) {
                conn.setRequestProperty("X-Ingest-Key", token);
            } else {
                conn.setRequestProperty("Authorization", "Bearer " + token);
            }

            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }

            int code = conn.getResponseCode();
            String body = readStream(code >= 200 && code < 400 ? conn.getInputStream() : conn.getErrorStream());
            boolean ignored = false;
            String reason = null;
            if (body != null && !body.isBlank()) {
                try {
                    JSONObject json = new JSONObject(body);
                    ignored = json.optBoolean("ignored", false);
                    if (ignored) {
                        reason = json.optString("reason", "Not recognized as debit");
                    }
                } catch (Exception ignoredEx) {
                }
            }
            Log.d(TAG, "Ingested debit notification -> HTTP " + code + (ignored ? " (ignored: " + reason + ")" : ""));
            return new PostResult(code, ignored, reason);
        } catch (Exception ex) {
            Log.w(TAG, "Failed to post detected notification: " + ex.getMessage());
            return new PostResult(-1, false, ex.getMessage());
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String readStream(InputStream is) {
        if (is == null) return "";
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            return sb.toString();
        } catch (Exception ex) {
            return "";
        }
    }
}
