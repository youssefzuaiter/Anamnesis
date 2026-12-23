import { headers } from "next/headers";
import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Lora, Geist_Mono } from "next/font/google";
import { ThemeScript } from "@/components/theme-script";
import "./globals.css";

// The interface face. Chosen for dense productivity screens: open apertures
// and tabular figures that stay legible at 12–14px.
const ui = Plus_Jakarta_Sans({
  variable: "--font-ui",
  subsets: ["latin"],
});

// The reading face, used only for the body of a note, where you read for
// longer than you scan.
const reading = Lora({
  variable: "--font-reading",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Anamnesis",
  description: "An AI-native personal knowledge and productivity workspace.",
  appleWebApp: { capable: true, title: "Anamnesis", statusBarStyle: "default" },
  icons: { icon: "/brand/anamnesis-icon-512.png", apple: "/brand/anamnesis-icon-512.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1117" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The per-request nonce from src/proxy.ts. Reading it makes every page render per request, which a nonce needs.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${ui.variable} ${reading.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="font-sans min-h-full flex flex-col">
        <ThemeScript nonce={nonce} />
        {children}
      </body>
    </html>
  );
}
