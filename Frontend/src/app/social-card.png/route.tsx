import { ImageResponse } from "next/og";
import { siteName } from "@/lib/seo";

export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 96px",
        backgroundImage: "linear-gradient(120deg, #090919 25%, #242753 75%, #154e63)",
        color: "white",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 108, fontWeight: 700, letterSpacing: "-5px" }}>{siteName}</div>
        <div style={{ marginTop: 30, fontSize: 52 }}>Chat with PDFs and</div>
        <div style={{ fontSize: 52 }}>search the web.</div>
      </div>
      <svg width="390" height="410" viewBox="0 0 390 410">
        <rect x="102" y="34" width="260" height="310" rx="26" fill="#7778ef" transform="rotate(9 232 189)" />
        <rect x="55" y="32" width="260" height="310" rx="26" fill="#f1f5ff" />
        <path d="M100 96H215 M100 142H267 M100 188H229" stroke="#5556bb" strokeWidth="16" strokeLinecap="round" />
        <path d="M38 238H207Q235 238 235 266V319Q235 347 207 347H102L44 391V347H38Q10 347 10 319V266Q10 238 38 238" fill="#67e8f9" />
        <path d="M74 292H75 M122 292H123 M170 292H171" stroke="#141936" strokeWidth="22" strokeLinecap="round" />
      </svg>
    </div>,
    { width: 1200, height: 630 },
  );
}
