"use client";

import { useEffect, useRef, useState } from "react";
import { getPdfPassage, type PdfPassage } from "@/lib/api";

export default function PdfCitationDialog({ sessionId, passageId, onClose }: {
  sessionId: string;
  passageId: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [passage, setPassage] = useState<PdfPassage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    getPdfPassage(sessionId, passageId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPassage(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [sessionId, passageId]);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="pdf-citation-title"
      className="m-auto w-[min(32rem,90vw)] max-h-[80dvh] overflow-auto rounded-xl p-5 shadow-xl backdrop:bg-black/50"
      style={{ background: "var(--color-bg-primary)", color: "var(--color-text-primary)" }}>
      <div className="flex items-start justify-between gap-4">
        <h2 id="pdf-citation-title" className="font-semibold break-words min-w-0">
          {passage?.filename ?? "PDF citation"}{passage?.page != null && ` · Page ${passage.page}`}
        </h2>
        <button type="button" onClick={() => dialog.current?.close()} className="underline">Close</button>
      </div>
      <p aria-live="polite" className="mt-3 whitespace-pre-wrap break-words">
        {passage ? passage.excerpt : failed ? "This passage could not be loaded." : "Loading passage…"}
      </p>
    </dialog>
  );
}
