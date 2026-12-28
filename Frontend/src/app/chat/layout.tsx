import type { Metadata } from "next";
import ChatLayout from "@/components/chat/ChatLayout";

export const metadata: Metadata = {
  title: "Chat | Sync AI",
  robots: { index: false, follow: false },
};

export default function ChatSharedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // ChatLayout reads the sessionId from the URL via useParams(),
  // so we render it here in the shared layout to keep it mounted
  // across /chat and /chat/[sessionId] navigations.
  // Passing {children} ensures Next.js App Router properly reconciles
  // the page segment without triggering hard reload loops.
  return <ChatLayout>{children}</ChatLayout>;
}

