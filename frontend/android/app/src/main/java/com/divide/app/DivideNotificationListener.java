package com.divide.app;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

public class DivideNotificationListener extends NotificationListenerService {

    private static final String TAG = "DivideNotifListener";
    public static final String PREFS_NAME = "divide_native_prefs";
    public static final String KEY_API_URL = "transaction_api_url";
    public static final String KEY_AUTH_TOKEN = "auth_token";

    private static final Pattern OTP_PATTERN = Pattern.compile(
            "\\b(otp|one time password|verification code|do not share|login code|cvv)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern DEBIT_PATTERN = Pattern.compile(
            "\\b(debited|spent|paid|charged|sent|withdrawn|purchase|payment|upi)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern AMOUNT_PATTERN = Pattern.compile(
            "(?:₹|rs\\.?|inr|\\$|usd|€|eur|£|gbp)?\\s*\\d[\\d,]*(?:\\.\\d{1,2})?",
            Pattern.CASE_INSENSITIVE
    );

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private String lastText = "";
    private long lastSentAtMs = 0L;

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

        // Pre-filter locally: only debit-like alerts with an amount, never OTPs
        if (OTP_PATTERN.matcher(combined).find()) return;
        if (!DEBIT_PATTERN.matcher(combined).find()) return;
        if (!AMOUNT_PATTERN.matcher(combined).find()) return;

        long now = System.currentTimeMillis();
        if (combined.equals(lastText) && (now - lastSentAtMs) < 5000L) {
            return;
        }
        lastText = combined;
        lastSentAtMs = now;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String apiBase = prefs.getString(KEY_API_URL, "");
        String token = prefs.getString(KEY_AUTH_TOKEN, "");
        if (apiBase == null || apiBase.isBlank() || token == null || token.isBlank()) {
            return;
        }

        final String endpoint = apiBase.replaceAll("/+$", "") + "/api/transactions/ingest";
        final String pkgSource = sbn.getPackageName() != null
                ? "ANDROID:" + sbn.getPackageName().toUpperCase(Locale.ROOT)
                : "ANDROID_NOTIFICATION";

        executor.execute(() -> postTransaction(endpoint, token, combined, pkgSource));
    }

    private void postTransaction(String endpoint, String token, String rawText, String source) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + token);

            JSONObject payload = new JSONObject();
            payload.put("rawText", rawText);
            payload.put("source", source);

            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }

            int code = conn.getResponseCode();
            Log.d(TAG, "Ingested debit notification -> HTTP " + code);
        } catch (Exception ex) {
            Log.w(TAG, "Failed to post detected notification: " + ex.getMessage());
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }
}
