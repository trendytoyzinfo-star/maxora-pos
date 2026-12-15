import type { Metadata, Viewport } from "next";
import {
  Geist,
  Geist_Mono,
  Noto_Sans_Arabic,
  Noto_Sans_Devanagari,
  Noto_Sans_Telugu,
  Noto_Nastaliq_Urdu,
} from "next/font/google";
import { AppProviders } from "@/components/providers/app-providers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Fonts for Hindi/Marathi, Arabic, Telugu and Urdu. The browser downloads one only when a
// character of that script is on screen (preload is off), so English-only users pay nothing.
const notoDeva = Noto_Sans_Devanagari({ variable: "--font-deva", subsets: ["devanagari"], display: "swap", preload: false });
const notoArabic = Noto_Sans_Arabic({ variable: "--font-arabic", subsets: ["arabic"], display: "swap", preload: false });
const notoTelugu = Noto_Sans_Telugu({ variable: "--font-telugu", subsets: ["telugu"], display: "swap", preload: false });
const notoUrdu = Noto_Nastaliq_Urdu({ variable: "--font-urdu", subsets: ["arabic"], display: "swap", preload: false });

// Runs before the first paint so an Arabic/Urdu user does not see the page flip after load.
// The real choice is applied by I18nProvider.
const EARLY_LANG_SCRIPT = `try{var l=localStorage.getItem("maxora-locale");if(l){document.documentElement.lang=l;if(l==="ar"||l==="ur")document.documentElement.dir="rtl"}}catch(e){}`;

// Registers the app service worker (makes "Install app" appear). Production only, so
// `next dev` is never affected. Failures are ignored on purpose.
const SW_SCRIPT = `if("serviceWorker"in navigator&&location.hostname!=="localhost"){window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(function(){})})}`;

export const metadata: Metadata = {
  title: "Maxora POS",
  description: "Offline-first restaurant management system",
  manifest: "/manifest.json",
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#6D4AFF",
  // Lets the bottom nav / sheets sit inside the notch + home-indicator safe areas.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      dir="ltr"
      className={`${geistSans.variable} ${geistMono.variable} ${notoDeva.variable} ${notoArabic.variable} ${notoTelugu.variable} ${notoUrdu.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: EARLY_LANG_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SW_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
