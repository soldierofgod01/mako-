"use client";
// The user's avatar: their uploaded photo (stored by Clerk), or else their
// initial on a dark disc tinted with a colour picked from their account id
// (random per user, the same on every device). Used in the nav rail and Settings.

const COLOURS = [
  "#9CCBFF", "#B9A7FF", "#FFA3BF", "#E8D3AE", "#7FE0C2", "#F5B97A",
  "#8FD3FF", "#D7A8FF", "#FF9E8A", "#C8E38A", "#7FB8FF", "#F0C4E8",
];

/** Stable colour for a user id (FNV-1a hash → palette). */
export function avatarColour(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return COLOURS[(h >>> 0) % COLOURS.length];
}

export function Avatar({ seed, initial, size = 32, imageUrl }: { seed: string; initial: string; size?: number; imageUrl?: string | null }) {
  if (imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Clerk-hosted, already sized
      <img src={imageUrl} alt="" width={size} height={size} style={{ width: size, height: size }} className="rounded-full object-cover shrink-0 select-none ring-1 ring-white/[0.1] bg-[#101014]" draggable={false} />
    );
  }
  const c = avatarColour(seed);
  return (
    <span
      style={{
        width: size, height: size, color: c,
        background: `radial-gradient(120% 120% at 30% 20%, ${c}2E 0%, #101014 62%)`,
        boxShadow: `inset 0 0 0 1px ${c}40`,
      }}
      className="rounded-full flex items-center justify-center shrink-0 select-none"
    >
      <span style={{ fontSize: Math.round(size * 0.42) }} className="font-semibold leading-none">{initial || "?"}</span>
    </span>
  );
}

/**
 * Prepare a picked image for upload: centre-cropped to a square and resized
 * to 400px (WebP). Animated GIFs go up as they are so they keep moving.
 */
export async function preparePfp(file: File): Promise<Blob> {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) throw new Error("Use a PNG, JPG, WebP or GIF");
  if (file.type === "image/gif") {
    if (file.size > 4_000_000) throw new Error("GIFs must be under 4 MB");
    return file;
  }
  if (file.size > 15_000_000) throw new Error("Images must be under 15 MB");
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const out = Math.min(400, side);
  const cv = document.createElement("canvas");
  cv.width = out; cv.height = out;
  const ctx = cv.getContext("2d");
  if (!ctx) throw new Error("Couldn't read the image");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/webp", 0.9));
  if (!blob) throw new Error("Couldn't read the image");
  return blob;
}
