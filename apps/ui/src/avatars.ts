import type { AvatarId } from "@yoo/protocol";

export const AVATAR_OPTIONS = [
  { id: "pip", name: "Pip", description: "Peach fox" },
  { id: "nori", name: "Nori", description: "Mint cat" },
  { id: "mochi", name: "Mochi", description: "Honey bear" },
  { id: "dot", name: "Dot", description: "Lilac panda" },
] as const;

export type BuddyId = (typeof AVATAR_OPTIONS)[number]["id"];

export function buddyFor(id: AvatarId) {
  return AVATAR_OPTIONS.find((option) => option.id === id) ?? AVATAR_OPTIONS[0];
}

export type CustomAvatar = {
  id: string;
  name: string;
  imageUrl: string;
};

const ID_KEY = "yoo.avatarId";
const CUSTOM_KEY = "yoo.customAvatars";
const IMAGE_KEY = "yoo.avatarImageUrl";

function rasterType(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  const header = String.fromCharCode(...bytes);
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";
}

/** Use the same local raster checks for the main stage and saved thumbnails. */
export function isRasterUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const prefix = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(url);
  if (!prefix) return false;
  try {
    const bytes = atob(url.slice(prefix[0].length, prefix[0].length + 16));
    return rasterType(Uint8Array.from(bytes, (c) => c.charCodeAt(0))) === prefix[1];
  } catch {
    return false;
  }
}

/** Decode and flatten the first frame, keeping the local copy small. */
export async function readStill(file: File): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw new Error("Choose an image up to 8 MB.");
  const type = rasterType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!type || type !== file.type) throw new Error("Choose a PNG, JPEG or WebP image.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Couldn’t open that image. Try another one.");
  });
  try {
    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image resizing is unavailable in this browser.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/webp", 0.9);
    if (!isRasterUrl(url) || url.length > 512 * 1024) {
      throw new Error("Try a smaller or simpler image.");
    }
    return url;
  } finally {
    bitmap.close();
  }
}

export function loadAvatarId(): AvatarId {
  try {
    const raw = localStorage.getItem(ID_KEY);
    if (raw && raw.trim()) return raw;
  } catch {
    /* ignore */
  }
  return "pip";
}

export function saveAvatarId(id: AvatarId): void {
  try {
    localStorage.setItem(ID_KEY, id);
  } catch {
    /* ignore */
  }
}

export function loadAvatarImageUrl(): string | undefined {
  try {
    const url = localStorage.getItem(IMAGE_KEY);
    return isRasterUrl(url) ? url : undefined;
  } catch {
    return undefined;
  }
}

export function saveAvatarImageUrl(url: string | undefined): void {
  try {
    // Don't let a previous image override the new selection if storage is full.
    localStorage.removeItem(IMAGE_KEY);
    if (isRasterUrl(url)) localStorage.setItem(IMAGE_KEY, url);
  } catch {
    /* ignore */
  }
}

export function loadCustomAvatars(): CustomAvatar[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((a): a is CustomAvatar =>
      typeof a?.id === "string" && typeof a.name === "string" && isRasterUrl(a.imageUrl),
    );
  } catch {
    return [];
  }
}

const PROMPT_KEY = "yoo.avatarPrompt";

/** Shown when a prompt cannot become a new picture. There is no image model in this repo. */
export const GENERATE_NOTE =
  "Yoo has no local image model. Upload a PNG, JPEG, or WebP, or pick Pip, Nori, Mochi, or Dot. Prompts stay on this machine and are not sent anywhere.";

/** If a prompt names exactly one built-in buddy, select that existing character. */
export function buddyMatchingPrompt(prompt: string): BuddyId | undefined {
  const text = String(prompt || "").toLowerCase();
  const rules: [BuddyId, RegExp][] = [
    ["pip", /\bpip\b|\bfox\b|\bpeach\b/],
    ["nori", /\bnori\b|\bmint\b|\bcat\b/],
    ["mochi", /\bmochi\b|\bhoney\b|\bbear\b/],
    ["dot", /\bdot\b|\blilac\b|\bpanda\b/],
  ];
  const hits = rules.filter(([, re]) => re.test(text));
  return hits.length === 1 ? hits[0]![0] : undefined;
}

export function loadAvatarPrompt(): string {
  try {
    return localStorage.getItem(PROMPT_KEY) || "";
  } catch {
    return "";
  }
}

export function saveAvatarPrompt(text: string): void {
  try {
    const trimmed = text.trim().slice(0, 240);
    if (trimmed) localStorage.setItem(PROMPT_KEY, trimmed);
    else localStorage.removeItem(PROMPT_KEY);
  } catch {
    /* ignore */
  }
}

export function saveCustomAvatars(list: CustomAvatar[]): boolean {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
