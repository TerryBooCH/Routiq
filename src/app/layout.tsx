import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SwCleanup } from "@/components/sw-cleanup";

export const metadata: Metadata = {
  title: { default: "Routiq", template: "%s · Routiq" },
  description: "Plan trips day by day: where you sleep, and what you do hour by hour.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Routiq", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f3f5f8" }, { media: "(prefers-color-scheme: dark)", color: "#0e1326" }],
  width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover", // max 1: stops iPhone zooming into small inputs (pinch zoom still works)
};

// Runs before paint so there is no light/dark flash. The saved preference is mirrored to localStorage by PrefsProvider.
const themeScript = `try{var p=localStorage.getItem('routiq.theme.pref')||'system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body className="min-h-dvh antialiased">{children}<SwCleanup /></body>
    </html>
  );
}
