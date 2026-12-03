import { BadRequestException } from '@nestjs/common';
import { inflateRawSync } from 'node:zlib';

const MAX_FILES = 5_000;
const MAX_EXPANDED = 100 * 1024 * 1024;
const MAX_FILE = 25 * 1024 * 1024;

export type ScormPackageFile = { path: string; mimeType: string; sizeBytes: number; buffer: Buffer };
export type ScormPackage = { launchPath: string; files: ScormPackageFile[] };

const fail = (message: string): never => { throw new BadRequestException(message); };
const u16 = (buffer: Buffer, offset: number) => buffer.readUInt16LE(offset);
const u32 = (buffer: Buffer, offset: number) => buffer.readUInt32LE(offset);

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function normalizePath(input: string) {
  if (!input || input.includes('\\') || input.startsWith('/') || /^[a-z]:/i.test(input) || /[\u0000-\u001f]/.test(input)) fail('SCORM package contains an unsafe file path');
  const parts = input.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) fail('SCORM package contains an unsafe file path');
  return parts.join('/');
}

function xmlEntity(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_match, entity: string) => {
    if (entity === 'amp') return '&'; if (entity === 'lt') return '<'; if (entity === 'gt') return '>'; if (entity === 'quot') return '"'; if (entity === 'apos') return "'";
    const code = entity[1]?.toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
    if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) fail('SCORM manifest contains an invalid XML entity');
    return String.fromCodePoint(code);
  }).replace(/&[^;\s]+;/g, () => fail('SCORM manifest contains an unsupported XML entity'));
}

function parseManifest(xml: string, paths: Set<string>) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail('SCORM manifest may not declare DTDs or entities');
  const tokens = xml.match(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g);
  if (!tokens) return fail('SCORM manifest is malformed');
  const stack: string[] = [];
  let root = '', schemaVersion = '';
  const resources: Array<{ id: string; type: string; sco: string; href: string }> = [];
  for (const token of tokens) {
    if (token.startsWith('<!--') || token.startsWith('<?') || token.startsWith('<![CDATA[')) continue;
    if (token.startsWith('</')) {
      const match = token.match(/^<\/\s*([\w:.-]+)\s*>$/);
      if (!match || stack.pop() !== match[1]) fail('SCORM manifest has mismatched XML tags');
      continue;
    }
    if (token.startsWith('<!')) fail('SCORM manifest contains unsupported XML declarations');
    if (token.startsWith('<')) {
      const match = token.match(/^<\s*([\w:.-]+)([\s\S]*?)\s*(\/?)>$/);
      if (!match) return fail('SCORM manifest is malformed');
      const [, qualifiedName, attrText, selfClosing] = match;
      const name = qualifiedName.split(':').pop()!.toLowerCase();
      const attributes = new Map<string, string>();
      const attrPattern = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let attr: RegExpExecArray | null;
      while ((attr = attrPattern.exec(attrText))) {
        const key = attr[1].toLowerCase();
        if (attributes.has(key)) fail('SCORM manifest has duplicate attributes');
        attributes.set(key, xmlEntity(attr[2] ?? attr[3] ?? ''));
      }
      if (attrText.replace(attrPattern, '').trim()) fail('SCORM manifest has malformed attributes');
      const attribute = (localName: string) => [...attributes].find(([key]) => key.split(':').pop() === localName)?.[1] ?? '';
      if (!stack.length) { if (root) fail('SCORM manifest has multiple XML roots'); root = name; }
      if (name === 'schemaversion') schemaVersion = '';
      if (name === 'resource' && stack.at(-1)?.split(':').pop()?.toLowerCase() === 'resources') {
        const href = attribute('href');
        resources.push({ id: attribute('identifier'), type: attribute('type'), sco: attribute('scormtype'), href });
      }
      if (!selfClosing) stack.push(qualifiedName);
      continue;
    }
    const text = xmlEntity(token).trim();
    if (stack.at(-1)?.split(':').pop()?.toLowerCase() === 'schemaversion' && text) schemaVersion = text;
  }
  if (stack.length || root !== 'manifest') fail('SCORM manifest is malformed');
  if (schemaVersion !== '1.2') fail('Only SCORM 1.2 packages are supported');
  const sco = resources.filter(resource => resource.type.toLowerCase() === 'webcontent' && resource.sco.toLowerCase() === 'sco');
  if (sco.length !== 1 || !sco[0].href) fail('SCORM package must contain exactly one SCO launch resource');
  let launchPath: string;
  try { launchPath = normalizePath(decodeURIComponent(sco[0].href)); } catch { return fail('SCORM launch path is invalid'); }
  if (!paths.has(launchPath)) fail('SCORM launch resource is missing from the package');
  return launchPath;
}

const mimeFor = (path: string) => ({
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.woff': 'font/woff', '.woff2': 'font/woff2', '.pdf': 'application/pdf',
}[path.slice(path.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream');

export function parseScorm12Package(archive: Buffer): ScormPackage {
  if (archive.length < 22 || archive.readUInt32LE(0) !== 0x04034b50) fail('Upload a valid SCORM 1.2 ZIP package');
  const eocdMin = Math.max(0, archive.length - 22 - 65_535);
  let eocd = -1;
  for (let i = archive.length - 22; i >= eocdMin; i--) if (archive.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0 || u16(archive, eocd + 4) !== 0 || u16(archive, eocd + 6) !== 0) fail('SCORM ZIP package has an unsupported directory format');
  const count = u16(archive, eocd + 10), centralSize = u32(archive, eocd + 12), centralOffset = u32(archive, eocd + 16);
  if (!count || count > MAX_FILES || u16(archive, eocd + 8) !== count || u16(archive, eocd + 20) !== 0) fail('SCORM package must contain between 1 and 5,000 files and may not use ZIP64');
  if (centralOffset + centralSize > eocd || centralOffset + centralSize < centralOffset) fail('SCORM ZIP package directory is invalid');
  const entries: Array<{ path: string; compressed: number; expanded: number; method: number; crc: number; offset: number; directory: boolean }> = [];
  const pathSet = new Set<string>();
  let cursor = centralOffset, total = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > archive.length || u32(archive, cursor) !== 0x02014b50) fail('SCORM ZIP package directory is malformed');
    const flags = u16(archive, cursor + 8), method = u16(archive, cursor + 10), crc = u32(archive, cursor + 16), compressed = u32(archive, cursor + 20), expanded = u32(archive, cursor + 24);
    const nameLength = u16(archive, cursor + 28), extraLength = u16(archive, cursor + 30), commentLength = u16(archive, cursor + 32), disk = u16(archive, cursor + 34), external = u32(archive, cursor + 38), offset = u32(archive, cursor + 42);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > archive.length || disk !== 0 || flags & 1 || (method !== 0 && method !== 8)) fail('SCORM ZIP uses encryption or an unsupported compression format');
    const rawName = archive.subarray(cursor + 46, cursor + 46 + nameLength).toString(flags & 0x800 ? 'utf8' : 'utf8');
    const directory = rawName.endsWith('/');
    const path = normalizePath(directory ? rawName.slice(0, -1) : rawName);
    const unixMode = external >>> 16;
    if (path.length > 1_000 || path.includes('\ufffd') || ((unixMode & 0xf000) === 0xa000) || pathSet.has(path)) fail('SCORM ZIP contains a symbolic link, invalid, or duplicate path');
    pathSet.add(path);
    if (!directory) {
      if (expanded > MAX_FILE || total + expanded > MAX_EXPANDED) fail('SCORM package exceeds the 25 MB per-file or 100 MB total expanded limit');
      total += expanded;
    }
    entries.push({ path, compressed, expanded, method, crc, offset, directory });
    cursor = end;
  }
  if (cursor !== centralOffset + centralSize) fail('SCORM ZIP package directory size is invalid');
  const files: ScormPackageFile[] = [];
  for (const entry of entries) {
    if (entry.directory) continue;
    const start = entry.offset;
    if (start + 30 > centralOffset || u32(archive, start) !== 0x04034b50) fail('SCORM ZIP contains an invalid local file header');
    const flags = u16(archive, start + 6), method = u16(archive, start + 8), nameLength = u16(archive, start + 26), extraLength = u16(archive, start + 28), dataStart = start + 30 + nameLength + extraLength, dataEnd = dataStart + entry.compressed;
    const localName = archive.subarray(start + 30, start + 30 + nameLength).toString('utf8');
    if (flags & 1 || method !== entry.method || normalizePath(localName) !== entry.path || dataEnd > centralOffset) fail('SCORM ZIP local file header is invalid');
    const data = archive.subarray(dataStart, dataEnd);
    let buffer: Buffer;
    try { buffer = method === 0 ? Buffer.from(data) : inflateRawSync(data, { maxOutputLength: MAX_FILE }); } catch { return fail('SCORM ZIP contains a damaged or oversized file'); }
    if (buffer.length !== entry.expanded || crc32(buffer) !== entry.crc) fail('SCORM ZIP file size or checksum is invalid');
    files.push({ path: entry.path, mimeType: mimeFor(entry.path), sizeBytes: buffer.length, buffer });
  }
  const manifest = files.find(file => file.path.toLowerCase() === 'imsmanifest.xml');
  if (!manifest) return fail('SCORM package is missing imsmanifest.xml at the package root');
  const launchPath = parseManifest(manifest.buffer.toString('utf8'), new Set(files.map(file => file.path)));
  return { launchPath, files };
}
