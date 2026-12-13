"use strict";

/**
 * Muse-style still companions for the IDE Call panel.
 * Art lives in media/avatars/<id>/ (owl, bear, fox, otter, capy, bot).
 * Safe to inline in the webview: no Node built-ins. Node tests require() it.
 */
(function (factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window === "object" && window) window.YooBuddy = api;
})(function () {
  const BUDDIES = [
    { id: "owl", name: "Owl", description: "Speckled owl" },
    { id: "bear", name: "Bear", description: "Chubby bear" },
    { id: "fox", name: "Fox", description: "Desk fox" },
    { id: "otter", name: "Otter", description: "River otter" },
    { id: "capy", name: "Capy", description: "Capybara" },
    { id: "bot", name: "Bot", description: "Desk bot" },
  ];

  const DEFAULT_ID = "bear";

  /** Pose name → file in media/avatars/<id>/. Thinking shares the typing still. */
  const POSE_FILES = {
    desk_idle: "desk-idle.jpg",
    desk_typing: "desk-typing.jpg",
    desk_thinking: "desk-typing.jpg",
    facing_camera: "facing-camera.jpg",
  };

  const GENERATE_NOTE =
    "Yoo has no local image model. Upload a PNG, JPEG, or WebP, or pick Owl, Bear, Fox, Otter, Capy, or Bot. Prompts stay on this machine and are not sent anywhere.";

  function buddyById(id) {
    return BUDDIES.find((buddy) => buddy.id === id) || BUDDIES.find((buddy) => buddy.id === DEFAULT_ID);
  }

  /** Three stills: desk while idle or listening, typing while working, camera while speaking. */
  function poseForState(state) {
    if (state === "speaking" || state === "asking") return "facing_camera";
    if (state === "typing" || state === "mousing" || state === "thinking") return "desk_typing";
    return "desk_idle";
  }

  function buddyMatchingPrompt(prompt) {
    const text = String(prompt || "").toLowerCase();
    const rules = [
      ["owl", /\bowl\b|\bkiwi\b|\bspeckled\b/],
      ["bear", /\bbear\b|\bchubby\b/],
      ["fox", /\bfox\b/],
      ["otter", /\botter\b/],
      ["capy", /\bcapy\b|\bcapybara\b/],
      ["bot", /\bbot\b|\brobot\b/],
    ];
    const hits = rules.filter(([, re]) => re.test(text));
    return hits.length === 1 ? hits[0][0] : undefined;
  }

  function rasterType(bytes) {
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) return "image/png";
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
    const header = String.fromCharCode(...bytes);
    if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";
  }

  function isRasterUrl(url) {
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

  async function readStill(file) {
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

  function choiceButtons(previews) {
    const src = previews || {};
    return BUDDIES.map((buddy) => {
      const preview = src[buddy.id] || "";
      const pressed = buddy.id === DEFAULT_ID ? "true" : "false";
      return `<button type="button" class="buddy-choice" data-buddy="${buddy.id}" aria-label="${buddy.name}, ${buddy.description}" aria-pressed="${pressed}"><img class="still-thumb" src="${preview}" alt="" draggable="false"/><span>${buddy.name}</span></button>`;
    }).join("");
  }

  return {
    BUDDIES,
    DEFAULT_ID,
    POSE_FILES,
    GENERATE_NOTE,
    buddyById,
    poseForState,
    buddyMatchingPrompt,
    isRasterUrl,
    readStill,
    choiceButtons,
  };
});
