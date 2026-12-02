// Ticket attachments: JPEG/PNG pictures and PDF documents.
import type { TicketAttachment } from '../types';

export const ATTACHMENT_ACCEPT = 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf';

export function isPdfAttachment(att: Pick<TicketAttachment, 'fileName' | 'fileType' | 'dataUrl'>): boolean {
  return /pdf/i.test(att.fileType || '') || /\.pdf$/i.test(att.fileName || '') || /^data:application\/pdf/i.test(att.dataUrl || '');
}

/** Reads the first bytes of a picked file: JPEG, PNG or PDF (by content, not by name). */
export async function sniffAttachmentType(file: File): Promise<'image/jpeg' | 'image/png' | 'application/pdf' | null> {
  const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'application/pdf';
  return null;
}

/** Opens a PDF attachment in a new tab (a data: URL is turned into a blob, which browsers allow). */
export function openPdfAttachment(att: Pick<TicketAttachment, 'dataUrl'>): void {
  const url = att.dataUrl || '';
  if (!url) return;
  if (url.startsWith('data:')) {
    const [meta, b64] = url.split(',');
    const bin = atob(b64 || '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: /pdf/.test(meta) ? 'application/pdf' : 'application/octet-stream' }));
    window.open(blobUrl, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } else {
    window.open(url, '_blank', 'noopener');
  }
}
