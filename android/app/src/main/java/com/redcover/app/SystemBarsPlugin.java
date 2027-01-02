package com.redcover.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {
    private static volatile String pendingPushRoute = null;

    public static void setPendingPushRoute(String route) {
        if (route != null && route.startsWith("/")) {
            pendingPushRoute = route;
        }
    }

    @PluginMethod
    public void consumePendingPushRoute(PluginCall call) {
        String route = pendingPushRoute;
        pendingPushRoute = null;
        JSObject ret = new JSObject();
        ret.put("route", route != null ? route : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void setTheme(PluginCall call) {
        final boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", true));
        final String statusColorStr = call.getString("statusBarColor", isDark ? "#0A0A0D" : "#FFFFFF");
        final String navColorStr = call.getString("navigationBarColor", isDark ? "#0A0A0D" : "#FFFFFF");

        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
                window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);

                int statusColor = Color.parseColor(statusColorStr);
                int navColor = Color.parseColor(navColorStr);

                window.setStatusBarColor(statusColor);
                window.setNavigationBarColor(navColor);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    window.setNavigationBarContrastEnforced(false);
                }

                WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, window.getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(!isDark);
                    controller.setAppearanceLightNavigationBars(!isDark);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Failed to update system bars: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            call.reject("Invalid URL");
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                Uri uri = Uri.parse(url);
                Intent chromeIntent = new Intent(Intent.ACTION_VIEW, uri);
                chromeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                chromeIntent.setPackage("com.android.chrome");
                try {
                    getContext().startActivity(chromeIntent);
                    call.resolve();
                } catch (ActivityNotFoundException notFound) {
                    Intent fallbackIntent = new Intent(Intent.ACTION_VIEW, uri);
                    fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(fallbackIntent);
                    call.resolve();
                }
            } catch (Exception e) {
                call.reject("Failed to open browser: " + e.getMessage());
            }
        });
    }
}
