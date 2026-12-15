import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Montserrat, Playfair_Display } from "next/font/google";
import { Toaster } from "@/components/ui/toast";
import { ServiceWorkerRegister } from "@/components/sw-register";
import "./globals.css";

// Certificates only, so they are not preloaded on every page.
const montserrat = Montserrat({
  variable: "--nf-montserrat",
  weight: ["500", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});
const playfair = Playfair_Display({
  variable: "--nf-playfair",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
  preload: false,
});
const vietnam = Be_Vietnam_Pro({
  variable: "--nf-vietnam",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "TravelXM Agents Hub",
    template: "%s · TravelXM Agents Hub",
  },
  description:
    "The TravelXM hub for travel advisors who sell Costa Rica: training and certification, masterclasses, FAM trips, current offers, books and marketing assets.",
  applicationName: "TravelXM Agents Hub",
  appleWebApp: { capable: true, title: "TravelXM Agents Hub", statusBarStyle: "default" },
  // Listed by hand: setting `icons` here stops Next from adding app/icon.png by itself.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${montserrat.variable} ${playfair.variable} ${vietnam.variable}`}
    >
      <body>
        {children}
        <Toaster />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
