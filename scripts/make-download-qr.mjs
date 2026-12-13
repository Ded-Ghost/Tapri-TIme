// Writes docs/android-download-qr.png: a QR code for the newest APK.
// GitHub's /releases/latest/download/<file> always points at the latest release,
// so this one QR keeps working for every future build.
//   node scripts/make-download-qr.mjs [owner/repo]
import QRCode from "qrcode";

const repo = process.argv[2] ?? "Ded-Ghost/Tapri-TIme";
const url = `https://github.com/${repo}/releases/latest/download/chai-maths.apk`;
await QRCode.toFile("docs/android-download-qr.png", url, {
  errorCorrectionLevel: "M",
  margin: 3,
  width: 360,
  color: { dark: "#3a2a1dff", light: "#ffffffff" },
});
console.log(`docs/android-download-qr.png -> ${url}`);
