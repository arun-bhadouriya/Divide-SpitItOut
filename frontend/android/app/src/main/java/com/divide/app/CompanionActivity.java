package com.divide.app;

import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.SwitchCompat;
import androidx.core.app.NotificationManagerCompat;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class CompanionActivity extends AppCompatActivity {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private TextView tvPairingStatus;
    private TextView tvPairingDetails;
    private TextView tvPermissionStatus;
    private TextView tvTelemetry;
    private TextView tvHealthResult;
    private Button btnToggleManual;
    private Button btnUnpair;
    private Button btnGrantPermission;
    private Button btnCheckConnection;
    private LinearLayout manualPairContainer;
    private EditText etApiUrl;
    private EditText etIngestKey;
    private SwitchCompat switchEnabled;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_companion);

        tvPairingStatus = findViewById(R.id.tvPairingStatus);
        tvPairingDetails = findViewById(R.id.tvPairingDetails);
        tvPermissionStatus = findViewById(R.id.tvPermissionStatus);
        tvTelemetry = findViewById(R.id.tvTelemetry);
        tvHealthResult = findViewById(R.id.tvHealthResult);
        btnToggleManual = findViewById(R.id.btnToggleManual);
        btnUnpair = findViewById(R.id.btnUnpair);
        btnGrantPermission = findViewById(R.id.btnGrantPermission);
        btnCheckConnection = findViewById(R.id.btnCheckConnection);
        manualPairContainer = findViewById(R.id.manualPairContainer);
        etApiUrl = findViewById(R.id.etApiUrl);
        etIngestKey = findViewById(R.id.etIngestKey);
        switchEnabled = findViewById(R.id.switchEnabled);

        Button btnSaveManual = findViewById(R.id.btnSaveManual);
        Button btnOpenWeb = findViewById(R.id.btnOpenWeb);

        btnToggleManual.setOnClickListener(v -> {
            boolean showing = manualPairContainer.getVisibility() == View.VISIBLE;
            manualPairContainer.setVisibility(showing ? View.GONE : View.VISIBLE);
        });

        btnSaveManual.setOnClickListener(v -> {
            String apiUrl = etApiUrl.getText().toString().trim();
            String key = etIngestKey.getText().toString().trim();
            if (apiUrl.startsWith("divide://")) {
                if (applyPairingUri(Uri.parse(apiUrl))) {
                    manualPairContainer.setVisibility(View.GONE);
                }
                return;
            }
            if (!isValidHttpUrl(apiUrl)) {
                Toast.makeText(this, "Enter a valid http:// or https:// API URL", Toast.LENGTH_SHORT).show();
                return;
            }
            if (key.isEmpty()) {
                Toast.makeText(this, "Enter your scoped ingest key", Toast.LENGTH_SHORT).show();
                return;
            }
            savePairing(apiUrl, key, null, null);
            manualPairContainer.setVisibility(View.GONE);
            Toast.makeText(this, "Transaction service paired", Toast.LENGTH_SHORT).show();
            refreshUi();
        });

        btnUnpair.setOnClickListener(v -> {
            getPrefs().edit()
                    .remove(DivideNotificationListener.KEY_API_URL)
                    .remove(DivideNotificationListener.KEY_AUTH_TOKEN)
                    .remove(DivideNotificationListener.KEY_USER_LABEL)
                    .apply();
            Toast.makeText(this, "Unpaired from Divide", Toast.LENGTH_SHORT).show();
            refreshUi();
        });

        btnGrantPermission.setOnClickListener(v -> {
            Intent settingsIntent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            startActivity(settingsIntent);
        });

        switchEnabled.setOnCheckedChangeListener((buttonView, isChecked) -> {
            getPrefs().edit().putBoolean(DivideNotificationListener.KEY_ENABLED, isChecked).apply();
            refreshUi();
        });

        btnCheckConnection.setOnClickListener(v -> runHealthAndFlush());

        btnOpenWeb.setOnClickListener(v -> {
            String webUrl = getPrefs().getString(DivideNotificationListener.KEY_WEB_URL, "");
            if (webUrl != null && isValidHttpUrl(webUrl)) {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl)));
            } else {
                startActivity(new Intent(this, MainActivity.class));
            }
        });

        handleIntent(getIntent());
        refreshUi();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
        refreshUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshUi();
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }

    private SharedPreferences getPrefs() {
        return getSharedPreferences(DivideNotificationListener.PREFS_NAME, MODE_PRIVATE);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data != null && "divide".equalsIgnoreCase(data.getScheme())) {
            applyPairingUri(data);
        }
    }

    private boolean applyPairingUri(Uri uri) {
        String apiUrl = uri.getQueryParameter("apiUrl");
        String ingestKey = uri.getQueryParameter("ingestKey");
        String webUrl = uri.getQueryParameter("webUrl");
        String userLabel = uri.getQueryParameter("user");

        if (!isValidHttpUrl(apiUrl) || ingestKey == null || ingestKey.isBlank()) {
            Toast.makeText(this, "Invalid pairing link", Toast.LENGTH_SHORT).show();
            return false;
        }

        savePairing(apiUrl.trim(), ingestKey.trim(), webUrl, userLabel);
        Toast.makeText(this, "Paired with Divide!", Toast.LENGTH_SHORT).show();
        return true;
    }

    private void savePairing(String apiUrl, String ingestKey, String webUrl, String userLabel) {
        SharedPreferences.Editor editor = getPrefs().edit()
                .putString(DivideNotificationListener.KEY_API_URL, apiUrl.replaceAll("/+$", ""))
                .putString(DivideNotificationListener.KEY_AUTH_TOKEN, ingestKey)
                .putBoolean(DivideNotificationListener.KEY_ENABLED, true);

        if (webUrl != null && isValidHttpUrl(webUrl.trim())) {
            editor.putString(DivideNotificationListener.KEY_WEB_URL, webUrl.trim());
        }
        if (userLabel != null && !userLabel.isBlank()) {
            editor.putString(DivideNotificationListener.KEY_USER_LABEL, userLabel.trim());
        }
        editor.apply();
    }

    private void refreshUi() {
        SharedPreferences prefs = getPrefs();
        String apiUrl = prefs.getString(DivideNotificationListener.KEY_API_URL, "");
        String token = prefs.getString(DivideNotificationListener.KEY_AUTH_TOKEN, "");
        String userLabel = prefs.getString(DivideNotificationListener.KEY_USER_LABEL, "");
        boolean enabled = prefs.getBoolean(DivideNotificationListener.KEY_ENABLED, true);
        int sentCount = prefs.getInt(DivideNotificationListener.KEY_SENT_COUNT, 0);
        String lastStatus = prefs.getString(DivideNotificationListener.KEY_LAST_STATUS, "Ready");
        String lastSeen = prefs.getString(DivideNotificationListener.KEY_LAST_SEEN, "No notifications seen yet");
        boolean serviceBound = prefs.getBoolean(DivideNotificationListener.KEY_SERVICE_BOUND, false);
        int retryCount = DivideNotificationListener.getRetryQueueCount(this);

        boolean paired = isValidHttpUrl(apiUrl) && token != null && !token.isBlank();
        if (paired) {
            tvPairingStatus.setText(userLabel != null && !userLabel.isBlank()
                    ? "Paired (" + userLabel + ")"
                    : "Paired & Connected");
            tvPairingStatus.setTextColor(Color.parseColor("#047857"));
            String maskedKey = token.length() > 12
                    ? token.substring(0, 10) + "••••" + token.substring(token.length() - 4)
                    : "••••";
            String localhostWarn = (apiUrl.contains("localhost") || apiUrl.contains("127.0.0.1"))
                    ? "\n⚠ Warning: localhost points to your phone itself. Set VITE_TRANSACTION_API_URL to your Render/LAN URL."
                    : "";
            tvPairingDetails.setText("Endpoint: " + apiUrl + "\nKey: " + maskedKey + localhostWarn);
            btnUnpair.setVisibility(View.VISIBLE);
            etApiUrl.setText(apiUrl);
            etIngestKey.setText(token);
        } else {
            tvPairingStatus.setText("Not paired yet");
            tvPairingStatus.setTextColor(Color.parseColor("#B45309"));
            tvPairingDetails.setText("Open Divide in your browser and tap Enable Auto-Detect to pair automatically.");
            btnUnpair.setVisibility(View.GONE);
        }

        boolean permissionGranted = NotificationManagerCompat
                .getEnabledListenerPackages(this)
                .contains(getPackageName());

        if (permissionGranted) {
            tvPermissionStatus.setText(serviceBound
                    ? "Notification Access Granted (Service Connected)"
                    : "Notification Access Granted (Waiting for Android bind — toggle off/on if needed)");
            tvPermissionStatus.setTextColor(Color.parseColor("#047857"));
            btnGrantPermission.setText("Notification Settings");
        } else {
            tvPermissionStatus.setText("Permission Required");
            tvPermissionStatus.setTextColor(Color.parseColor("#B45309"));
            btnGrantPermission.setText("Enable Notification Access");
        }

        switchEnabled.setChecked(enabled);
        tvTelemetry.setText(
                "Delivered: " + sentCount + " · Pending retry: " + retryCount
                        + "\nStatus: " + lastStatus
                        + "\nLast seen: " + lastSeen
        );
    }

    private void runHealthAndFlush() {
        SharedPreferences prefs = getPrefs();
        String apiUrl = prefs.getString(DivideNotificationListener.KEY_API_URL, "");
        String token = prefs.getString(DivideNotificationListener.KEY_AUTH_TOKEN, "");
        if (!isValidHttpUrl(apiUrl) || token == null || token.isBlank()) {
            tvHealthResult.setVisibility(View.VISIBLE);
            tvHealthResult.setTextColor(Color.parseColor("#B45309"));
            tvHealthResult.setText("Pair your account first before testing.");
            return;
        }

        btnCheckConnection.setEnabled(false);
        tvHealthResult.setVisibility(View.VISIBLE);
        tvHealthResult.setTextColor(Color.parseColor("#475569"));
        tvHealthResult.setText("Checking transaction service...");

        executor.execute(() -> {
            int healthCode = checkHealth(apiUrl.replaceAll("/+$", "") + "/health");
            int flushCode = DivideNotificationListener.flushQueue(this, apiUrl, token);
            runOnUiThread(() -> {
                btnCheckConnection.setEnabled(true);
                if (healthCode >= 200 && healthCode < 300) {
                    tvHealthResult.setTextColor(Color.parseColor("#047857"));
                    tvHealthResult.setText("Service reachable (HTTP " + healthCode + ")."
                            + (flushCode > 0 ? " Queue check HTTP " + flushCode + "." : ""));
                } else {
                    tvHealthResult.setTextColor(Color.parseColor("#DC2626"));
                    tvHealthResult.setText("Unable to reach " + apiUrl + "/health (HTTP " + healthCode + ").");
                }
                refreshUi();
            });
        });
    }

    private static int checkHealth(String healthUrl) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(healthUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            // Allow up to 45s for Render free-tier cold starts
            conn.setConnectTimeout(45000);
            conn.setReadTimeout(45000);
            return conn.getResponseCode();
        } catch (Exception ex) {
            return -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static boolean isValidHttpUrl(String value) {
        if (value == null) return false;
        String lower = value.trim().toLowerCase();
        return lower.startsWith("http://") || lower.startsWith("https://");
    }
}
