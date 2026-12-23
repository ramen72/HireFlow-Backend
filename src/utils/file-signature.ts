export interface DetectedFileType {
  mimeType: string;
  extension: string;
}

const PDF_SIGNATURE = Buffer.from("%PDF-");
const DOC_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

export function detectResumeFileType(buffer: Buffer): DetectedFileType | null {
  if (buffer.length === 0) return null;

  if (buffer.length >= PDF_SIGNATURE.length && buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
    return { mimeType: "application/pdf", extension: "pdf" };
  }

  if (buffer.length >= DOC_SIGNATURE.length && buffer.subarray(0, DOC_SIGNATURE.length).equals(DOC_SIGNATURE)) {
    return { mimeType: "application/msword", extension: "doc" };
  }

  if (
    buffer.length >= ZIP_SIGNATURE.length &&
    buffer.subarray(0, ZIP_SIGNATURE.length).equals(ZIP_SIGNATURE) &&
    buffer.includes(Buffer.from("word/"))
  ) {
    return {
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      extension: "docx"
    };
  }

  return null;
}
