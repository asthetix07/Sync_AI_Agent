export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export function pdfUploadError(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".pdf")) return "Only PDF files are supported.";
  if (!file.size) return "The selected PDF is empty.";
  if (file.size > MAX_PDF_BYTES) return "Choose a PDF of 10 MB or less.";
  return null;
}
