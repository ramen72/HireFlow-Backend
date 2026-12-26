import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import WordExtractor from "word-extractor";
import { detectResumeFileType } from "../../utils/file-signature.js";
import type { ResumeTextExtractor } from "./types.js";

export class ResumeTextExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeTextExtractionError";
  }
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const result = await extractText(pdf, { mergePages: true });
  return result.text;
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

async function extractDocText(buffer: Buffer): Promise<string> {
  const extractor = new WordExtractor();
  const document = await extractor.extract(buffer);
  return document.getBody();
}

export const defaultResumeTextExtractor: ResumeTextExtractor = {
  async extract(buffer: Buffer, mimeType: string): Promise<string> {
    const detected = detectResumeFileType(buffer);
    if (!detected) {
      throw new ResumeTextExtractionError("Unsupported resume file type");
    }

    try {
      const raw =
        detected.extension === "pdf"
          ? await extractPdfText(buffer)
          : detected.extension === "docx"
            ? await extractDocxText(buffer)
            : mimeType === "application/msword"
              ? await extractDocText(buffer)
              : "";
      return normalizeText(raw);
    } catch (error) {
      if (error instanceof ResumeTextExtractionError) throw error;
      throw new ResumeTextExtractionError("Unable to extract text from resume");
    }
  }
};
