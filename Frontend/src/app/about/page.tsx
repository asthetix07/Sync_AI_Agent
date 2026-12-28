import PublicInfoPage from "@/components/public-info/PublicInfoPage";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About — Sync AI",
  description:
    "Learn about Sync AI, the intelligent assistant powered by RAG, persistent memory, PDF ingestion, and web search capabilities.",
};

export default function AboutPage() {
  return (
    <PublicInfoPage
      path="/about"
      title="Sync AI"
      description="Your intelligent AI companion — built for clarity, speed, and depth."
    >
      <section>
        <h2>What is Sync AI?</h2>
        <p>
          Sync AI is an AI-powered assistant designed to help you search the web, write code,
          analyze data, and get answers — all in one place. With persistent memory across
          conversations, Sync AI remembers your context and preferences, making every
          interaction smarter than the last.
        </p>
      </section>

      <section>
        <h2>Core Capabilities</h2>
        <ul>
          <li>
            <strong>RAG (Retrieval-Augmented Generation)</strong>{" "}
            — Upload your PDFs and documents, and Sync AI will intelligently retrieve relevant
            information to answer your questions with grounded, accurate responses.
          </li>
          <li>
            <strong>Web Search</strong>{" "}
            — Get real-time information from the internet without leaving the conversation.
            Sync AI searches, summarizes, and cites sources for you.
          </li>
          <li>
            <strong>Persistent Memory</strong>{" "}
            — Unlike traditional chatbots, Sync AI maintains context across your sessions.
            Your preferences, past conversations, and uploaded documents are always accessible.
          </li>
          <li>
            <strong>PDF Ingestion</strong>{" "}
            — Simply upload a PDF file and ask questions about its content. Sync AI parses,
            indexes, and retrieves answers from your documents instantly.
          </li>
          <li>
            <strong>Code Generation</strong>{" "}
            — From Python scripts to SQL queries, Sync AI writes, explains, and debugs code
            to help you build faster.
          </li>
        </ul>
      </section>

      <section>
        <h2>Our Mission</h2>
        <p>
          We believe AI should be accessible, transparent, and genuinely useful. Sync AI is
          built to be more than a chatbot — it is a thoughtful assistant that understands your
          needs and grows with you. We are committed to building AI that respects your privacy,
          keeps your data secure, and delivers real value in every conversation.
        </p>
      </section>

      <section>
        <h2>Privacy First</h2>
        <p>
          Your data belongs to you. We collect only the minimum information required for
          authentication (via Google OAuth) and never sell, share, or use your data for
          advertising. All conversations are encrypted and stored securely. You can delete
          your account and all associated data at any time.
        </p>
      </section>

      <section>
        <h2>Technology</h2>
        <p>
          Sync AI is built on a modern stack combining a Next.js frontend with a FastAPI
          backend, leveraging advanced language models, vector databases for document retrieval,
          and real-time web search integration. Every component is designed for speed,
          reliability, and seamless user experience.
        </p>
      </section>

      <section>
        <h2>Get in Touch</h2>
        <p>
          Have questions, feedback, or ideas? We would love to hear from you.
        </p>
        <p>
          Email:{" "}
          <a
            href="mailto:contact@sync-ai.live"
          >
            contact@sync-ai.live
          </a>
          <br />
          Website:{" "}
          <a
            href="https://sync-ai.live"
            target="_blank"
            rel="noopener noreferrer"
          >
            https://sync-ai.live
          </a>
        </p>
      </section>
    </PublicInfoPage>
  );
}
