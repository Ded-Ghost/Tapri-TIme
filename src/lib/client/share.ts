import { Capacitor, registerPlugin } from "@capacitor/core";
import { copyText } from "@/components/copy-button";

// Android's WebView has no navigator.share, so the app's own plugin opens the share sheet there.
const ExternalLinks = registerPlugin<{ share(o: { text: string; title?: string }): Promise<void> }>("ExternalLinks");

/**
 * Opens the phone's share sheet (WhatsApp, SMS, …) with this text.
 * Where there is none, copies it so it can be pasted instead.
 */
export async function shareText(text: string, title: string): Promise<"shared" | "cancelled" | "copied" | "failed"> {
  if (Capacitor.isNativePlatform()) {
    try {
      await ExternalLinks.share({ text, title });
      return "shared";
    } catch {
      // fall back to copying
    }
  } else if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
    }
  }
  return (await copyText(text)) ? "copied" : "failed";
}
