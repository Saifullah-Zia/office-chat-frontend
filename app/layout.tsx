import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import InstallPrompt from "@/components/InstallPrompt";

// Self-hosted at build time (no request to Google from users' browsers).
const sans = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "JCAT Connect",
  description: "Secure Real-time Enterprise Workspace Chat Application",
  applicationName: "JCAT Connect",
  appleWebApp: { capable: true, title: "JCAT Connect", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/jcat-icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/jcat-apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#07150f" },
    { media: "(prefers-color-scheme: dark)", color: "#030a07" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={sans.variable} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var theme = localStorage.getItem('office-chat-theme');
                  if (theme === 'dark') {
                    document.documentElement.setAttribute('data-theme', 'dark');
                  }
                  var fontSize = localStorage.getItem('office-chat-font-size');
                  if (fontSize) document.documentElement.setAttribute('data-font-size', fontSize);
                  var wallpaper = localStorage.getItem('office-chat-wallpaper');
                  if (wallpaper) document.documentElement.setAttribute('data-wallpaper', wallpaper);
                } catch(e) {}
                // Keep Chrome's install event if it fires before the app loads (see InstallPrompt).
                window.addEventListener('beforeinstallprompt', function(e) { e.preventDefault(); window.__installPrompt = e; });
              })();
            `,
          }}
        />
      </head>
      <body>
        {children}
        <InstallPrompt />
      </body>
    </html>
  );
}
