package com.divide.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TransactionListener")
public class TransactionListenerPlugin extends Plugin {

    @PluginMethod
    public void configure(PluginCall call) {
        String apiUrl = call.getString("transactionApiUrl", "");
        String authToken = call.getString("authToken", "");

        SharedPreferences prefs = getContext().getSharedPreferences(
                DivideNotificationListener.PREFS_NAME,
                Context.MODE_PRIVATE
        );
        prefs.edit()
                .putString(DivideNotificationListener.KEY_API_URL, apiUrl)
                .putString(DivideNotificationListener.KEY_AUTH_TOKEN, authToken)
                .putBoolean(DivideNotificationListener.KEY_ENABLED, !apiUrl.isEmpty() && !authToken.isEmpty())
                .apply();

        call.resolve();
    }

    @PluginMethod
    public void isPermissionGranted(PluginCall call) {
        boolean granted = NotificationManagerCompat
                .getEnabledListenerPackages(getContext())
                .contains(getContext().getPackageName());

        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
