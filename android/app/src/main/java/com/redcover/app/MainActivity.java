package com.redcover.app;

import android.content.Intent;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;

import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(SystemBarsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        Window window = getWindow();
        if (window != null) {
            int customColor = androidx.core.content.ContextCompat.getColor(this, R.color.custom_bar_color);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(customColor);
            window.setNavigationBarColor(customColor);

            androidx.core.view.WindowInsetsControllerCompat controller =
                    new androidx.core.view.WindowInsetsControllerCompat(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content), (v, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setBackgroundColor(androidx.core.content.ContextCompat.getColor(this, R.color.custom_bar_color));
            v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return windowInsets;
        });

        capturePushRouteFromIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        capturePushRouteFromIntent(intent);
    }

    private void capturePushRouteFromIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra("rc_push_route");
        if (route == null || !route.startsWith("/")) {
            String link = intent.getStringExtra("link");
            if (link != null && link.startsWith("/")) {
                route = link;
            } else {
                String chatId = intent.getStringExtra("chatId");
                String groupId = intent.getStringExtra("groupId");
                if (chatId != null && !chatId.trim().isEmpty()) {
                    route = "/hub/chats?chatId=" + android.net.Uri.encode(chatId.trim());
                } else if (groupId != null && !groupId.trim().isEmpty()) {
                    route = "/hub/groups?groupId=" + android.net.Uri.encode(groupId.trim());
                }
            }
        }
        if (route == null || !route.startsWith("/")) return;

        intent.removeExtra("rc_push_route");
        SystemBarsPlugin.setPendingPushRoute(route);
        if (bridge != null && bridge.getWebView() != null) {
            final String escapedRoute = org.json.JSONObject.quote(route);
            final String js = "try { window.dispatchEvent(new CustomEvent('redcover:push-route', { detail: { route: " + escapedRoute + " } })); } catch(e) {}";
            bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(js, null));
        }
    }
}
