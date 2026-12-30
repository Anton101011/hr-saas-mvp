import * as DocumentPicker from 'expo-document-picker';

export type PickedDocument = { name: string; mime: string; data: string };
const TYPES = ['image/jpeg', 'image/png', 'application/pdf'];

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** Lets the employee pick a photo or PDF of the atestado; null when cancelled. Throws DOCUMENT_INVALID for other files. */
export async function pickDocument(): Promise<PickedDocument | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true, multiple: false, base64: true });
  if (result.canceled || !result.assets.length) return null;
  const asset = result.assets[0], mime = asset.mimeType ?? asset.file?.type ?? '';
  if (!TYPES.includes(mime) || (asset.size ?? 0) > 2_000_000) throw Error('DOCUMENT_INVALID');
  const data = asset.base64 ?? (asset.file ? await blobBase64(asset.file) : asset.uri.startsWith('data:') ? asset.uri.slice(asset.uri.indexOf(',') + 1) : '');
  if (!data) throw Error('DOCUMENT_INVALID');
  return { name: asset.name, mime, data };
}
