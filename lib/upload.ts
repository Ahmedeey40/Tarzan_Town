"use client";
import { supabaseBrowser } from "./supabase/client";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

/**
 * Uploads a picture to Supabase Storage and returns its public address.
 * media: admin pictures; uploads: a person's own folder (avatars, takes).
 */
export async function uploadImage(file: File, bucket: "media" | "uploads", folder: string, maxMb = bucket === "media" ? 5 : 3) {
  const ext = TYPES[file.type];
  if (!ext || (bucket === "uploads" && ext === "gif")) throw new Error("type");
  if (file.size > maxMb * 1024 * 1024) throw new Error("size");
  const db = supabaseBrowser();
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db.storage.from(bucket).upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
