// S3-compatible object storage (Cloudflare R2 in production, MinIO/moto locally).
// The client is built lazily from env so importing this module never needs S3 config.
import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Presigned URLs live for 5 minutes. */
export const PRESIGN_EXPIRES_SECONDS = 300;

/** Prefix of the upload staging area. Clients PUT here; confirm copies to the final key. */
export const STAGING_PREFIX = "staging/";

/** Where the client uploads the bytes of attachment `attachmentId`. */
export const stagingKey = (attachmentId: string): string => `${STAGING_PREFIX}${attachmentId}`;

const g = globalThis as unknown as { __followupS3?: S3Client };

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

function s3(): S3Client {
  if (!g.__followupS3) {
    g.__followupS3 = new S3Client({
      endpoint: process.env.S3_ENDPOINT || undefined,
      region: process.env.S3_REGION || "auto",
      forcePathStyle: true,
      credentials: {
        accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
        secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
      },
      // Newer SDKs add CRC32 checksum params to presigned PUT URLs by default, which
      // breaks browser uploads to R2/MinIO. Only send checksums when an API requires them.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  return g.__followupS3;
}

const bucket = () => requireEnv("S3_BUCKET");

function isNotFound(e: unknown): boolean {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err?.name === "NotFound" || err?.name === "NoSuchKey" || err?.name === "NoSuchBucket"
    || err?.$metadata?.httpStatusCode === 404;
}

/** RFC 5987 encoding for `filename*=UTF-8''…`. */
function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Presigned PUT URL (5 min). `Content-Type` is part of the signature, so the client
 * must send exactly `mime` as its Content-Type header. `size` is the size the client
 * declared; it is not signed (the real size is checked with `headSize` on confirm).
 */
export async function presignPut(key: string, mime: string, size: number): Promise<string> {
  void size;
  return getSignedUrl(s3(), new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: mime }), {
    expiresIn: PRESIGN_EXPIRES_SECONDS,
  });
}

/** Presigned GET URL (5 min) that always downloads as an attachment named `filename`. */
export async function presignGet(key: string, filename: string): Promise<string> {
  return getSignedUrl(
    s3(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeRfc5987(filename)}`,
    }),
    { expiresIn: PRESIGN_EXPIRES_SECONDS },
  );
}

/** Real size of the stored object in bytes, or null if it doesn't exist. */
export async function headSize(key: string): Promise<number | null> {
  try {
    const r = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return r.ContentLength ?? 0;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

/** Delete an object. Deleting a missing key is not an error. */
export async function remove(key: string): Promise<void> {
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

/**
 * Server-side copy of `fromKey` to `toKey` (overwrites `toKey`).
 * Returns false if `fromKey` doesn't exist.
 */
export async function copyObject(fromKey: string, toKey: string): Promise<boolean> {
  const Bucket = bucket();
  try {
    await s3().send(
      new CopyObjectCommand({
        Bucket,
        Key: toKey,
        // Bucket and key, each segment URL-encoded (slashes kept as separators).
        CopySource: `${encodeURIComponent(Bucket)}/${fromKey.split("/").map(encodeURIComponent).join("/")}`,
      }),
    );
    return true;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

/** Keys under `prefix` last modified strictly before `olderThan` (all pages). */
export async function listKeys(prefix: string, olderThan: Date): Promise<string[]> {
  const keys: string[] = [];
  let ContinuationToken: string | undefined;
  do {
    const r = await s3().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken }));
    for (const o of r.Contents ?? []) {
      if (o.Key && o.LastModified && o.LastModified.getTime() < olderThan.getTime()) keys.push(o.Key);
    }
    ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return keys;
}

/** Create the configured bucket if it doesn't exist (dev/test only). */
export async function ensureBucket(): Promise<void> {
  const Bucket = bucket();
  try {
    await s3().send(new HeadBucketCommand({ Bucket }));
  } catch (e) {
    if (!isNotFound(e)) throw e;
    try {
      await s3().send(new CreateBucketCommand({ Bucket }));
    } catch (err) {
      const name = (err as { name?: string })?.name;
      // Lost a race with another process creating it: fine.
      if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists") throw err;
    }
  }
}
