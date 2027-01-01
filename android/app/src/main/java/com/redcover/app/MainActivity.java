package com.redcover.app;

import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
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
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
        }

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content), (v, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return windowInsets;
        });
    }

    @Override
    public void onStart() {
        super.onStart();
        SharedPreferences prefs = getSharedPreferences(LoginActivity.PREF_NAME, MODE_PRIVATE);
        if (!prefs.getBoolean(LoginActivity.KEY_IS_LOGGED_IN, false)) {
            Intent intent = new Intent(this, LoginActivity.class);
            startActivity(intent);
            finish();
            return;
        }

        syncUserSessionToWebView(prefs);
    }

    private void syncUserSessionToWebView(SharedPreferences prefs) {
        String idToken = prefs.getString(LoginActivity.KEY_ID_TOKEN, "");
        String email = prefs.getString(LoginActivity.KEY_USER_EMAIL, "");
        String name = prefs.getString(LoginActivity.KEY_USER_NAME, "");

        if (bridge != null && bridge.getWebView() != null) {
            String js = String.format(
                "try { " +
                "  localStorage.setItem('google_id_token', '%s'); " +
                "  localStorage.setItem('user_email', '%s'); " +
                "  localStorage.setItem('user_name', '%s'); " +
                "  if (window.onNativeGoogleLogin) { window.onNativeGoogleLogin({idToken: '%s', email: '%s', name: '%s'}); } " +
                "} catch(e) { console.error(e); }",
                idToken, email, name, idToken, email, name
            );
            bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(js, null));
        }
    }
}
