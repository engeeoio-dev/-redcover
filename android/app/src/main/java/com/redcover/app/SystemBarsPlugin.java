package com.redcover.app;

import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {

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
}
