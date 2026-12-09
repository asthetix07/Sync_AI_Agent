import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import GoogleAuthProvider from "@/components/providers/GoogleAuthProvider";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import "katex/dist/katex.min.css";
import "./globals.css";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sync AI — Intelligent Assistant",
  description:
    "AI-powered chatbot with RAG, persistent memory, PDF ingestion, and web search capabilities.",
  icons: {
    icon: "/icons8-ai.svg",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark" className={`dark ${jetbrainsMono.variable}`}>
      <body className={`${jetbrainsMono.className} antialiased`}>
        <ThemeProvider>
          <GoogleAuthProvider>{children}</GoogleAuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
