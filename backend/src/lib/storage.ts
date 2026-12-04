import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

// Storage problems are the caller's problem, not a bug: map them to an actionable 503.
export class BannerStorageError extends Error {
 constructor(message: string, readonly detail?: string, options?: ErrorOptions) {
  super(message, options);
  this.name = 'BannerStorageError';
 }
}

const s3Required = ['S3_BUCKET','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'] as const;
const describe = (error: unknown) => error instanceof Error ? error.message : String(error);

export function imageType(bytes: Buffer): { extension: string; mime: string } | null {
 if (bytes.length >= 6 && ['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii'))) return {extension:'gif',mime:'image/gif'};
 if (bytes.length >= 8 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return {extension:'png',mime:'image/png'};
 if (bytes.length >= 12 && bytes.subarray(0,4).toString()==='RIFF' && bytes.subarray(8,12).toString()==='WEBP') return {extension:'webp',mime:'image/webp'};
 if (bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return {extension:'jpg',mime:'image/jpeg'};
 return null;
}

export async function storeBanner(ownerId: string, bytes: Buffer, mime: string) {
 const type = imageType(bytes);
 if (!type || type.mime !== mime || bytes.length > 5 * 1024 * 1024) throw Error('Invalid image');
 if (process.env.BANNER_STORAGE === 'disabled') throw new BannerStorageError('Banner uploads are temporarily unavailable', 'Set BANNER_STORAGE=s3 when persistent storage is ready');
 const key = `banners/${encodeURIComponent(ownerId)}/${randomUUID()}.${type.extension}`;
 if (process.env.BANNER_STORAGE === 's3') {
  const missing = s3Required.filter(name => !process.env[name]);
  if (missing.length) throw new BannerStorageError('Banner storage is not configured', `Missing ${missing.join(', ')}`);
  let origin: URL;
  let s3: S3Client;
  try {
   const endpoint = process.env.S3_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3;
   const region = process.env.S3_REGION || process.env.AWS_REGION;
   if (!region) throw Error('S3_REGION or AWS_REGION is required');
   origin = new URL(process.env.S3_PUBLIC_URL || `${endpoint?.replace(/\/$/,'')}/${process.env.S3_BUCKET}`);
   if (origin.protocol !== 'https:') throw Error('S3_PUBLIC_URL must use HTTPS');
   s3 = new S3Client({region, endpoint, forcePathStyle:process.env.AWS_ENDPOINT_URL_S3 ? true : process.env.S3_FORCE_PATH_STYLE === 'true'});
  } catch (error) {
   throw new BannerStorageError('Banner storage is not configured', describe(error), {cause:error});
  }
  try {
   await s3.send(new PutObjectCommand({Bucket:process.env.S3_BUCKET, Key:key, Body:bytes, ContentType:mime, CacheControl:'public, max-age=31536000, immutable'}));
  } catch (error) {
   throw new BannerStorageError('Banner storage is unavailable', describe(error), {cause:error});
  }
  return {url:`${origin.toString().replace(/\/$/,'')}/${key}`, remove:()=>s3.send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET, Key:key}))};
 }
 if (process.env.NODE_ENV === 'production' && process.env.ALLOW_EPHEMERAL_BANNER_STORAGE !== 'true') throw new BannerStorageError('Persistent object storage is required in production', 'Set BANNER_STORAGE=s3 with S3/R2 credentials. For a temporary preview only, set ALLOW_EPHEMERAL_BANNER_STORAGE=true; local uploads can disappear.');
 const path = resolve('uploads', key);
 try {
  await mkdir(resolve(path, '..'), {recursive:true});
  await writeFile(path, bytes, {flag:'wx'});
 } catch (error) {
  throw new BannerStorageError('Banner storage is unavailable', describe(error), {cause:error});
 }
 return {url:`${(process.env.PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/,'')}/uploads/${key}`, remove:()=>unlink(path)};
}
