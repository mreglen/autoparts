import { API_BASE_URL } from "@sg/shared/config/env";

// База статики: nginx отдаёт /uploads с корня сайта (как на вебе — origin).
const MEDIA_BASE = API_BASE_URL.replace(/\/server\/api\/?$/, "");

const MEDIA_SUBPATH_PREFIXES = ["/pictures/", "/videos/", "/vehicle_pictures/"];

/** Убирает /server/uploads → /uploads (nginx отдаёт файлы с корня сайта). */
function fixServerUploadsPath(url: string): string {
  return url.replace("/server/uploads/", "/uploads/");
}

/** Относительный или абсолютный путь из API → рабочий абсолютный URL картинки. */
export function mediaUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const url = raw.trim();
  if (!url) return null;
  if (url.startsWith("blob:") || url.startsWith("data:")) return url;
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return fixServerUploadsPath(url);
  }
  if (url.startsWith("/temp/")) {
    return fixServerUploadsPath(`${MEDIA_BASE}/uploads${url}`);
  }
  if (MEDIA_SUBPATH_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    return fixServerUploadsPath(`${MEDIA_BASE}/uploads${url}`);
  }
  if (url.startsWith("/")) {
    return fixServerUploadsPath(`${MEDIA_BASE}${url}`);
  }
  return mediaUrl(`/${url}`);
}

export interface PhotoLike {
  photo_url?: string | null;
  thumb_url?: string | null;
  list_photo_url?: string | null;
  full_url?: string | null;
  url?: string | null;
  image_url?: string | null;
}

function isVideoUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    /\.(mp4|avi|mov|wmv|flv|mkv|webm)(\?|$)/.test(lower) ||
    lower.includes("/uploads/videos/")
  );
}

/** Цепочка fallback для списков: thumb → list → full → photo (меньше трафика). */
export function listImageChain(photo?: PhotoLike | string | null): string[] {
  if (!photo) return [];
  if (typeof photo === "string") {
    const one = mediaUrl(photo);
    return one && !isVideoUrl(one) ? [one] : [];
  }
  const raw = [
    photo.thumb_url,
    photo.list_photo_url,
    photo.full_url,
    photo.photo_url,
    photo.url,
    photo.image_url,
  ];
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const item of raw) {
    const normalized = mediaUrl(item);
    if (!normalized || isVideoUrl(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    chain.push(normalized);
  }
  return chain;
}

/** Цепочка fallback для детальной карточки: full → thumb → list → photo. */
export function fullImageChain(photo?: PhotoLike | string | null): string[] {
  if (!photo) return [];
  if (typeof photo === "string") {
    const one = mediaUrl(photo);
    return one && !isVideoUrl(one) ? [one] : [];
  }
  const raw = [
    photo.full_url,
    photo.photo_url,
    photo.thumb_url,
    photo.list_photo_url,
    photo.url,
    photo.image_url,
  ];
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const item of raw) {
    const normalized = mediaUrl(item);
    if (!normalized || isVideoUrl(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    chain.push(normalized);
  }
  return chain;
}
