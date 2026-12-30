// Uploading and opening supporting documents (atestados) through the authenticated session.

/** Base64 payload of an uploaded document (atestado), or null when no file was chosen. */
export async function documentPayload(value: FormDataEntryValue | undefined): Promise<{ mime: string; data: string } | null> {
  if (!(value instanceof Blob) || !value.size) return null;
  if (!['image/jpeg', 'image/png', 'application/pdf'].includes(value.type) || value.size > 2_000_000) throw Error('DOCUMENT_INVALID');
  const bytes = new Uint8Array(await value.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return { mime: value.type, data: btoa(binary) };
}

/** Opens a protected document (fetched with the session token) in a new tab. */
export async function openDocument(file: (path: string) => Promise<Blob>, path: string): Promise<void> {
  const url = URL.createObjectURL(await file(path));
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
