import React from "react";

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#050508] text-white/80 p-6 md:p-16 relative overflow-hidden">
      <div className="ambient-aurora" aria-hidden="true" />
      <div className="max-w-3xl mx-auto space-y-8 relative z-10 p-6 md:p-10 rounded-3xl doc-fog-panel">
        <div>
          <h1 className="text-3xl md:text-4xl font-bold text-white mb-2 font-sync-ai">{'>>'} Privacy Policy</h1>
          <p className="text-lg text-white/60">Your privacy matters to us. Here is exactly what we collect and why.</p>
          <p className="text-sm text-white/40 mt-1">Effective Date: December 9, 2026 | sync-ai.live</p>
        </div>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Account and preferences</h2>
          <p>Google sign-in gives Sync AI your account identifier, email address, display name, and profile photo. We use these to identify your conversations and display your profile. Authentication cookies keep you signed in. Your browser stores interface preferences, and your account stores your preferred read-aloud voice. If you upload a profile picture, Cloudinary hosts it. Resend delivers the welcome email.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Conversations and documents</h2>
          <p>We save your messages and replies so you can reopen a conversation. When you upload a PDF, we extract text and store passages, the filename, available page numbers, and numerical representations of the passages in our database. These records support search and let you open citations in a saved answer.</p>
          <p>Google Gemini processes passage text and retrieval queries to create embeddings for search. OpenRouter and the models it routes requests to process the question, relevant conversation history, and selected passages to find and generate an answer. When web search is used, Serper receives a search query and returns public results that may be included in the model request.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Voice and feedback</h2>
          <p>When you use the microphone, we send the recording through OpenRouter for transcription. You can edit the transcript before sending it as a chat message. When you play a reply aloud, OpenRouter processes the reply text to generate audio.</p>
          <p>When you submit feedback on a reply, Resend delivers your display name, written suggestion, original question, and the selected answer to the Sync AI team by email. A selected answer can include material from an uploaded document.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Operational data</h2>
          <p>Service logs may include request timestamps, identifiers, filenames, excerpts of messages, and error information. We use these records to diagnose failures. The service also uses account or network identifiers to limit excessive requests.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Other disclosures</h2>
          <p>We do not sell or rent personal data or share it for marketing. Hosting and infrastructure providers help us operate the service. We may disclose information when legally required or during a merger, acquisition, or sale. We will notify you in advance of a business transfer that affects your information.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Retention and your choices</h2>
          <p>You can delete a conversation from the sidebar. The service removes its saved messages, indexed passages, and embeddings, and marks the conversation and document records as deleted. Feedback already delivered by email is a separate copy.</p>
          <p>We retain profile information while your account is active. You can request access, corrections, or deletion of account data, including feedback, by emailing <a href="mailto:privacy@sync-ai.live" className="text-blue-400 hover:underline">privacy@sync-ai.live</a>. You can also disconnect Sync AI in your Google account settings.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Children’s privacy</h2>
          <p>Sync AI is intended for people aged 13 and older. If you believe a child under 13 has provided personal information, contact us so we can remove it.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Changes to this policy</h2>
          <p>We may update this Privacy Policy from time to time. We will notify you of material changes by posting a notice on our platform or by email. Continued use of the service after changes constitutes acceptance of the updated policy.</p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">Contact us</h2>
          <p>If you have any questions about this Privacy Policy, please contact us at:</p>
          <p>Email:{" "}<a href="mailto:contact@sync-ai.live" className="text-blue-400 hover:underline">contact@sync-ai.live</a><br />Website:{" "}<a href="https://sync-ai.live" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline"> https://sync-ai.live</a></p>
        </section>
      </div>
    </div>
  );
}
