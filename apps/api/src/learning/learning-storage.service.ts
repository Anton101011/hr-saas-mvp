import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

type StorageConfig = { endpoint: URL; bucket: string; region: string; accessKey: string; secretKey: string };
const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: Buffer | string, value: string) => createHmac('sha256', key).update(value).digest();
const awsEncode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const timestamp = (date: Date) => date.toISOString().replace(/[:-]|\.\d{3}/g, '');

@Injectable()
export class LearningStorageService {
  private config(): StorageConfig | null {
    const endpoint = process.env.LEARNING_S3_ENDPOINT?.trim();
    const bucket = process.env.LEARNING_S3_BUCKET?.trim();
    const region = process.env.LEARNING_S3_REGION?.trim();
    const accessKey = process.env.LEARNING_S3_ACCESS_KEY_ID?.trim();
    const secretKey = process.env.LEARNING_S3_SECRET_ACCESS_KEY;
    if (![endpoint, bucket, region, accessKey, secretKey].some(Boolean)) return null;
    if (!endpoint || !bucket || !region || !accessKey || !secretKey) throw new ServiceUnavailableException('Learning S3 storage requires endpoint, bucket, region, access key, and secret key');
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') throw new ServiceUnavailableException('Learning S3 endpoint must use HTTPS');
    return { endpoint: parsed, bucket, region, accessKey, secretKey };
  }
  private localRoot() { return resolve(process.env.LEARNING_STORAGE_PATH ?? join(process.cwd(), '.local', 'learning')); }
  private objectUrl(config: StorageConfig, key: string) {
    const url = new URL(config.endpoint.toString());
    const prefix = url.pathname.replace(/\/$/, '');
    const objectPath = key.split('/').map(segment => awsEncode(segment)).join('/');
    url.pathname = `${prefix}/${awsEncode(config.bucket)}/${objectPath}`;
    url.search = '';
    return url;
  }
  private signingKey(config: StorageConfig, date: string) {
    const dateKey = hmac(`AWS4${config.secretKey}`, date);
    const regionKey = hmac(dateKey, config.region);
    const serviceKey = hmac(regionKey, 's3');
    return hmac(serviceKey, 'aws4_request');
  }
  async write(key: string, buffer: Buffer, mimeType: string) {
    const config = this.config();
    if (!config) {
      const destination = join(this.localRoot(), key);
      await mkdir(join(destination, '..'), { recursive: true });
      await writeFile(destination, buffer, { flag: 'wx', mode: 0o600 });
      return;
    }
    const url = this.objectUrl(config, key), now = new Date(), dateTime = timestamp(now), date = dateTime.slice(0, 8), payloadHash = sha256(buffer);
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
    const canonicalHeaders = `content-type:${mimeType}\nhost:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${dateTime}\n`;
    const canonicalRequest = `PUT\n${url.pathname}\n\n${canonicalHeaders}${signedHeaders}\n${payloadHash}`;
    const scope = `${date}/${config.region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${dateTime}\n${scope}\n${sha256(Buffer.from(canonicalRequest))}`;
    const signature = createHmac('sha256', this.signingKey(config, date)).update(stringToSign).digest('hex');
    const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    const response = await fetch(url, { method: 'PUT', headers: { authorization, 'content-type': mimeType, 'x-amz-content-sha256': payloadHash, 'x-amz-date': dateTime }, body: new Uint8Array(buffer) });
    if (!response.ok) throw new ServiceUnavailableException('Learning object storage rejected the upload');
  }
  async read(key: string) {
    const config = this.config();
    if (!config) return readFile(join(this.localRoot(), key));
    const response = await fetch(this.presignedReadUrl(config, key, 300));
    if (!response.ok) throw new ServiceUnavailableException('Learning object storage could not read the file');
    return Buffer.from(await response.arrayBuffer());
  }
  async readRange(key: string, start: number, end: number) {
    const length = end - start + 1;
    const config = this.config();
    if (!config) {
      const file = await open(join(this.localRoot(), key), 'r');
      try {
        const buffer = Buffer.alloc(length);
        const result = await file.read(buffer, 0, length, start);
        if (result.bytesRead !== length) throw new ServiceUnavailableException('Learning object storage could not read the requested range');
        return buffer;
      } finally {
        await file.close();
      }
    }
    const response = await fetch(this.presignedReadUrl(config, key, 300), { headers: { range: `bytes=${start}-${end}` } });
    if (!response.ok) throw new ServiceUnavailableException('Learning object storage could not read the requested range');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (response.status === 206) {
      if (buffer.length !== length) throw new ServiceUnavailableException('Learning object storage returned an invalid byte range');
      return buffer;
    }
    if (start + length > buffer.length) throw new ServiceUnavailableException('Learning object storage could not read the requested range');
    return buffer.subarray(start, start + length);
  }
  signedReadUrl(key: string, expiresSeconds = 300) {
    const config = this.config();
    if (!config) return null;
    return this.presignedReadUrl(config, key, expiresSeconds);
  }
  private presignedReadUrl(config: StorageConfig, key: string, expiresSeconds: number) {
    const url = this.objectUrl(config, key), now = new Date(), dateTime = timestamp(now), date = dateTime.slice(0, 8);
    const scope = `${date}/${config.region}/s3/aws4_request`;
    const query = new Map<string, string>([
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${config.accessKey}/${scope}`],
      ['X-Amz-Date', dateTime],
      ['X-Amz-Expires', String(Math.min(Math.max(expiresSeconds, 1), 3600))],
      ['X-Amz-SignedHeaders', 'host'],
    ]);
    const canonicalQuery = [...query].sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) => `${awsEncode(name)}=${awsEncode(value)}`).join('&');
    const canonicalRequest = `GET\n${url.pathname}\n${canonicalQuery}\nhost:${url.host}\nhost\nUNSIGNED-PAYLOAD`;
    const stringToSign = `AWS4-HMAC-SHA256\n${dateTime}\n${scope}\n${sha256(Buffer.from(canonicalRequest))}`;
    const signature = createHmac('sha256', this.signingKey(config, date)).update(stringToSign).digest('hex');
    url.search = `${canonicalQuery}&X-Amz-Signature=${signature}`;
    return url.toString();
  }
}
