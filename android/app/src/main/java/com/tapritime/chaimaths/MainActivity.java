package com.tapritime.chaimaths;

import android.os.Bundle;
import android.webkit.WebBackForwardList;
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

        // Android back = back one page inside Chai Maths. When the only thing
        // behind is the local launcher (which would just reconnect), send the
        // app to the background instead, like any other app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    WebBackForwardList history = webView.copyBackForwardList();
                    int index = history.getCurrentIndex();
                    String previous = index > 0 ? history.getItemAtIndex(index - 1).getUrl() : null;
                    String local = getBridge().getLocalUrl();
                    boolean previousIsLauncher = previous != null && local != null && previous.startsWith(local);
                    if (!previousIsLauncher) {
                        webView.goBack();
                        return;
                    }
                }
                moveTaskToBack(true);
            }
        });
    }
}
