package com.tapritime.chaimaths;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Must be registered before super.onCreate, which builds the bridge.
        registerPlugin(ExternalLinksPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Android back = back one screen inside Chai Maths; from the first screen,
        // send the app to the background like any other app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }
}
