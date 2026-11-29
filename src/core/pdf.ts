import { extractText, getDocumentProxy } from 'unpdf';

/** Extrae el texto de un PDF, página por página. */
export async function textoPdf(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: false });
  return Array.isArray(text) ? text : [text];
}
