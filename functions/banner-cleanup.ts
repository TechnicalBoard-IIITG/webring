import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { attachDatabasePool } from "@neon/functions";
import { parseTriggerDelivery } from "@neon/functions/triggers";
import { Pool } from "pg";

const bucket = "uploads";
const minimumAgeMs = 5 * 24 * 60 * 60 * 1000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
attachDatabasePool(pool);
pool.on("error", () => console.error({ event: "banner_cleanup_db_pool_error" }));

const storage = new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
});

function bannerKey(value: string): string | null {
  try {
    const path = new URL(value).pathname;
    const prefix = `/${bucket}/`;
    const offset = path.indexOf(prefix);
    if (offset < 0) return null;
    const key = path.slice(offset + prefix.length);
    return key.startsWith("banners/") ? key : null;
  } catch {
    return null;
  }
}

export async function cleanupBanners(dryRun = false) {
  // Revisions keep history URLs, but only current profiles keep banner files alive.
  const { rows } = await pool.query<{ banner: string }>(
    'SELECT banner FROM "MemberProfile" WHERE banner IS NOT NULL',
  );
  const active = new Set(rows.map(({ banner }) => bannerKey(banner)).filter(Boolean));
  const cutoff = Date.now() - minimumAgeMs;
  let scanned = 0;
  let skippedCurrent = 0;
  let skippedRecent = 0;
  let deleted = 0;
  let deletedBytes = 0;
  let continuationToken: string | undefined;

  do {
    const page = await storage.send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: "banners/",
      ContinuationToken: continuationToken,
    }));

    for (const object of page.Contents ?? []) {
      if (!object.Key) continue;
      scanned++;
      if (active.has(object.Key)) {
        skippedCurrent++;
        continue;
      }
      if (!object.LastModified || object.LastModified.getTime() >= cutoff) {
        skippedRecent++;
        continue;
      }
      if (!dryRun) {
        await storage.send(new DeleteObjectCommand({ Bucket: bucket, Key: object.Key }));
      }
      deleted++;
      deletedBytes += object.Size ?? 0;
    }

    continuationToken = page.NextContinuationToken;
  } while (continuationToken);

  return { scanned, skippedCurrent, skippedRecent, deleted, deletedBytes, dryRun };
}

export default {
  async fetch(request: Request): Promise<Response> {
    const parsed = await parseTriggerDelivery(request);
    if (!parsed.ok) {
      return new Response(parsed.error, { status: parsed.error === "invalid_body" ? 400 : 401 });
    }
    if (parsed.invocation.type !== "schedule") {
      return new Response("Expected a schedule trigger", { status: 400 });
    }

    try {
      const summary = await cleanupBanners();
      console.info({ event: "banner_cleanup_completed", ...summary });
      return Response.json(summary);
    } catch (error) {
      console.error({
        event: "banner_cleanup_failed",
        error: error instanceof Error ? error.message : "unknown",
      });
      return new Response("Banner cleanup failed", { status: 500 });
    }
  },
};
