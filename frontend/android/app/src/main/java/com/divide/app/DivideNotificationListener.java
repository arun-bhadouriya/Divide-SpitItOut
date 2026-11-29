package com.divide.app;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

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

        CharSequence titleSeq = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textSeq = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (textSeq == null || textSeq.length() == 0) {
            textSeq = extras.getCharSequence(Notification.EXTRA_TEXT);
        }

        String title = titleSeq != null ? titleSeq.toString().trim() : "";
        String body = textSeq != null ? textSeq.toString().trim() : "";
        String combined = (title.isEmpty() ? body : (title + " - " + body)).trim();
        if (combined.isEmpty()) return;

        // Pre-filter locally: only debit-like alerts with an amount, never OTPs or credits
        if (OTP_OR_IGNORED_PATTERN.matcher(combined).find()) return;
        if (!DEBIT_PATTERN.matcher(combined).find()) return;
        if (!AMOUNT_PATTERN.matcher(combined).find()) return;

        long now = System.currentTimeMillis();
        synchronized (recentNotifications) {
            Long previous = recentNotifications.get(combined);
            if (previous != null && (now - previous) < DEDUP_WINDOW_MS) {
                return;
            }
            recentNotifications.put(combined, now);
        }

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, true)) {
            return;
        }
        String apiBase = prefs.getString(KEY_API_URL, "");
        String token = prefs.getString(KEY_AUTH_TOKEN, "");
        if (apiBase == null || apiBase.isBlank() || token == null || token.isBlank()) {
            return;
        }

        final String endpoint = apiBase.replaceAll("/+$", "") + "/api/transactions/ingest";
        final String pkgSource = sbn.getPackageName() != null
                ? "ANDROID:" + sbn.getPackageName().toUpperCase(Locale.ROOT)
                : "ANDROID_NOTIFICATION";

        executor.execute(() -> processWithRetryQueue(this, endpoint, token, combined, pkgSource));
    }

    public static int getRetryQueueCount(android.content.Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        try {
            return new JSONArray(prefs.getString(KEY_RETRY_QUEUE, "[]")).length();
        } catch (Exception ignored) {
            return 0;
        }
    }

    public static int flushQueue(android.content.Context context, String apiBase, String token) {
        if (apiBase == null || apiBase.isBlank() || token == null || token.isBlank()) {
            return -1;
        }
        String endpoint = apiBase.replaceAll("/+$", "") + "/api/transactions/ingest";
        return processWithRetryQueue(context, endpoint, token, null, null);
    }

    private static synchronized int processWithRetryQueue(
            android.content.Context context,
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
        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.optJSONObject(i);
            if (item == null) continue;
            if (authRejected) {
                if (remaining.length() < MAX_RETRY_QUEUE) remaining.put(item);
                continue;
            }
            int code = postPayload(endpoint, token, item);
            lastCode = code;
            if (code == 401 || code == 403) {
                authRejected = true;
                if (remaining.length() < MAX_RETRY_QUEUE) remaining.put(item);
            } else if (code < 200 || code >= 300) {
                if (remaining.length() < MAX_RETRY_QUEUE) remaining.put(item);
            } else {
                sentNow++;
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

    public static int postPayload(String endpoint, String token, JSONObject payload) {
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
            Log.d(TAG, "Ingested debit notification -> HTTP " + code);
            return code;
        } catch (Exception ex) {
            Log.w(TAG, "Failed to post detected notification: " + ex.getMessage());
            return -1;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }
}
