import Link from "next/link";
import PublicInfoPage from "@/components/public-info/PublicInfoPage";
import { publicMetadata } from "@/lib/seo";

export const metadata = publicMetadata("/about");

export default function AboutPage() {
  return (
    <PublicInfoPage
      path="/about"
      title="About Sync AI"
      description="Ask questions about a PDF and compare its claims with current web sources."
    >
      <section>
        <h2>How to chat with a PDF</h2>
        <p>
          <Link href="/">Sign in to Sync AI</Link> with Google. Start a chat and
          attach a PDF of up to 10 MB or drop it into the chat. Once the file
          is ready, ask a question about a specific section, table or claim.
        </p>
        <p>
          For example, if you upload an annual report, try &ldquo;Using only the PDF,
          what reasons does the company give for the drop in sales?&rdquo; You can
          then ask &ldquo;Which regions were affected most?&rdquo; in the same chat.
        </p>
      </section>

      <section>
        <h2>When to include web search</h2>
        <p>
          Ask for an answer based only on the PDF to stay within the document.
          To see what has changed since publication, try &ldquo;Compare the sales
          forecast in this report with the latest published results. Cite both
          the report and the web sources.&rdquo;
        </p>
        <p>
          You can also search the web without uploading a file, get help with
          code or ask Sync AI to explain a data analysis step.
        </p>
      </section>

      <section>
        <h2>How to check an answer</h2>
        <p>
          Open a PDF citation to read the excerpt and see the filename and page
          number when available. A web citation opens the original site. Check
          important details against these sources, especially dates and figures.
        </p>
      </section>

      <section>
        <h2>Saved chats and privacy</h2>
        <p>
          Reopen a saved chat from the sidebar to continue working with the
          same PDFs and review earlier answers. Start a new chat to work with
          a different set of documents.
        </p>
        <p>
          Read the <Link href="/privacypolicy">Privacy Policy</Link> for details
          about stored conversations, document processing and deletion requests.
          For questions or feedback, email{" "}
          <a href="mailto:contact@sync-ai.live">contact@sync-ai.live</a>.
        </p>
      </section>
    </PublicInfoPage>
  );
}
