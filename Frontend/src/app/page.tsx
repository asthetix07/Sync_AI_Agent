import LandingPage from "@/components/chat/LandingPage";
import { publicMetadata, publicPages, siteName, siteOrigin } from "@/lib/seo";

export const metadata = publicMetadata("/");

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: siteName,
  url: `${siteOrigin}/`,
  description: publicPages["/"].description,
  inLanguage: "en",
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(website).replace(/</g, "\\u003c") }}
      />
      <LandingPage />
    </>
  );
}
