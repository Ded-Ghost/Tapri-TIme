package com.tapritime.chaimaths;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.widget.Toast;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URISyntaxException;
import java.util.Locale;

/**
 * Hands links the WebView can't show (upi:, tel:, mailto:, intent: and so on) to the app that can.
 *
 * Capacitor's allowNavigation "*" (needed so the app can open any Chai Maths server) also matches
 * the "host" of upi://pay?..., so without this the WebView would try to load the payment link
 * itself and fail instead of opening GPay, PhonePe or Paytm.
 *
 * Also opens Android's share sheet, which the WebView can't do itself (it has no navigator.share).
 */
@CapacitorPlugin(name = "ExternalLinks")
public class ExternalLinksPlugin extends Plugin {

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
        switch (scheme) {
            case "http":
            case "https":
            case "data":
            case "blob":
            case "about":
            case "javascript":
                return null; // normal web navigation: Capacitor's own rules apply
            default:
                break;
        }
        try {
            Intent intent;
            if ("intent".equals(scheme)) {
                intent = Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME);
                // Same precautions as Chrome: a web page may only open browsable activities.
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, url);
            }
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException | URISyntaxException e) {
            String message = "upi".equals(scheme)
                ? "No UPI app found. Install GPay, PhonePe or Paytm."
                : "No app on this phone can open that link.";
            Toast.makeText(getContext(), message, Toast.LENGTH_LONG).show();
        }
        return true; // never let the WebView try to load it
    }

    /** Opens the share sheet (WhatsApp, SMS, …) with plain text, e.g. a friend's share of the bill. */
    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.isEmpty()) {
            call.reject("Nothing to send");
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text);
        Intent chooser = Intent.createChooser(send, call.getString("title", "Send"));
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(chooser);
                call.resolve();
            } catch (ActivityNotFoundException e) {
                call.reject("No app on this phone can send messages");
            }
        });
    }
}
