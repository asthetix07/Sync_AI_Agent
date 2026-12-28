import type { Metadata } from "next";

export const siteOrigin = "https://sync-ai.live";
export const siteName = "Sync AI";

export const publicPages = {
  "/": {
    title: "Sync AI | Chat with PDFs and Search the Web",
    description: "Ask questions about a PDF, check the cited passages and compare them with current web sources. Save your chat and pick up where you left off.",
  },
  "/about": {
    title: "About Sync AI | How PDF Chat and Web Search Work",
    description: "Learn how to upload a PDF, ask follow-up questions, open citations and choose when Sync AI should include web results in an answer.",
  },
  "/privacypolicy": {
    title: "Privacy Policy | Sync AI",
    description: "Learn how Sync AI handles your Google account details, chats, uploaded PDFs and voice recordings, and how to request access or deletion.",
  },
  "/termsofservice": {
    title: "Terms of Service | Sync AI",
    description: "Read the terms for using Sync AI, including account responsibilities, acceptable use, ownership of content and limitations of AI responses.",
  },
};

export function publicMetadata(path: keyof typeof publicPages): Metadata {
  const { title, description } = publicPages[path];
  const image = {
    url: "/social-card.png",
    width: 1200,
    height: 630,
    alt: "Sync AI — Chat with PDFs and search the web",
  };

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName,
      url: path,
      title,
      description,
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
