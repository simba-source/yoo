"use strict";

/**
 * Desk companions for the IDE Call panel.
 * Paths are ported from apps/ui/src/BuddyHead.tsx, BuddyDesk.tsx, and YooAvatar.tsx.
 * Keep those files and this module in sync — tests compare signature paths.
 *
 * Safe to inline in the webview: no Node built-ins. Node tests require() it.
 */
(function (factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window === "object" && window) window.YooBuddy = api;
})(function () {
  const BUDDIES = [
    { id: "pip", name: "Pip", description: "Peach fox" },
    { id: "nori", name: "Nori", description: "Mint cat" },
    { id: "mochi", name: "Mochi", description: "Honey bear" },
    { id: "dot", name: "Dot", description: "Lilac panda" },
  ];

  const COATS = {
    pip:   { light: "#ffcb86", fur: "#ff995b", shade: "#eb6446", trim: "#994536", accent: "#84f2d4" },
    nori:  { light: "#c4ffdf", fur: "#79d9bc", shade: "#41a69f", trim: "#2a7778", accent: "#ffb28d" },
    mochi: { light: "#ffe6af", fur: "#dda16c", shade: "#b6714e", trim: "#704039", accent: "#c5b6ff" },
    dot:   { light: "#f3ebff", fur: "#d3c2fc", shade: "#9885d5", trim: "#655490", accent: "#ffc49a" },
  };

  const GENERATE_NOTE =
    "Yoo has no local image model. Upload a PNG, JPEG, or WebP, or pick Pip, Nori, Mochi, or Dot. Prompts stay on this machine and are not sent anywhere.";

  const mouthShapes = [
    "M303 205Q320 219 337 205",
    "M305 205Q320 211 335 205C334 220 306 220 305 205Z",
    "M309 210C309 198 331 198 331 210C331 225 309 225 309 210Z",
    "M301 204Q320 208 339 204C338 229 303 229 301 204Z",
    "M303 206C303 199 337 199 337 206C337 236 303 236 303 206Z",
  ];

  function buddyById(id) {
    return BUDDIES.find((buddy) => buddy.id === id) || BUDDIES[0];
  }

  function poseForState(state) {
    if (state === "typing" || state === "mousing") return "desk_typing";
    if (state === "thinking") return "desk_thinking";
    if (state === "speaking" || state === "asking") return "facing_camera";
    return "desk_idle";
  }

  function buddyMatchingPrompt(prompt) {
    const text = String(prompt || "").toLowerCase();
    const rules = [
      ["pip", /\bpip\b|\bfox\b|\bpeach\b/],
      ["nori", /\bnori\b|\bmint\b|\bcat\b/],
      ["mochi", /\bmochi\b|\bhoney\b|\bbear\b/],
      ["dot", /\bdot\b|\blilac\b|\bpanda\b/],
    ];
    const hits = rules.filter(([, re]) => re.test(text));
    return hits.length === 1 ? hits[0][0] : undefined;
  }

  function uidFor(uid) {
    const safe = String(uid || "yoo").replace(/[^a-zA-Z0-9_-]/g, "");
    return safe || "yoo";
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

  function mirrored(inner) {
    return [false, true].map((right) =>
      `<g${right ? ' transform="translate(640 0) scale(-1 1)"' : ""}>${inner}</g>`,
    ).join("");
  }

  function ear(id) {
    const { fur, trim, shade } = COATS[id];
    if (id === "dot" || id === "mochi") {
      return `<g>
        <circle cx="235" cy="82" r="46" fill="${id === "dot" ? trim : fur}"/>
        <circle cx="235" cy="82" r="30" fill="${id === "dot" ? shade : trim}"/>
        <circle cx="239" cy="88" r="22" fill="#ffafa2"/>
      </g>`;
    }
    const tilt = id === "nori" ? ' transform="translate(-6 13) rotate(-7 235 96)"' : "";
    return `<g${tilt}>
      <path d="M210 131Q187 85 202 30Q206 14 224 21Q264 37 282 78Z" fill="${fur}"/>
      <path d="M208 90Q202 57 211 30Q242 37 265 68Z" fill="${trim}"/>
      <path d="M219 105Q208 72 216 44Q241 51 257 84Z" fill="#ffafa2"/>
      <path d="M217 91L213 69L224 77L228 61L244 84Z" fill="#fff0cf"/>
    </g>`;
  }

  function eye(id) {
    const patch = id === "dot"
      ? `<ellipse cx="263" cy="162" rx="34" ry="41" transform="rotate(28 263 162)" fill="${COATS.dot.trim}"/>`
      : "";
    return `<g>
      ${patch}
      <path class="buddy-brow" d="M248 126Q258 118 270 122" stroke="${COATS[id].trim}" stroke-width="6" fill="none"/>
      <g class="buddy-blink">
        <g class="buddy-gaze">
          <ellipse cx="263" cy="161" rx="16" ry="21" fill="#201f35"/>
          <path d="M251 169Q264 179 275 167Q264 190 251 169" fill="#975a4b"/>
          <circle cx="257" cy="152" r="6" fill="#fff"/>
          <circle cx="269" cy="164" r="2.8" fill="#fff5d9"/>
        </g>
      </g>
    </g>`;
  }

  function mouthShape(viseme, cls) {
    const tongue = viseme >= 2
      ? `<ellipse cx="320" cy="${viseme === 4 ? 221 : 216}" rx="${viseme === 2 ? 7 : 11}" ry="4" fill="#ff8b93"/>`
      : "";
    const teeth = viseme === 3
      ? `<path d="M306 207Q320 209 334 207Q320 218 306 207" fill="#fffaf0"/>`
      : "";
    const klass = cls ? ` class="${cls}"` : "";
    return `<g${klass}><path d="${mouthShapes[viseme]}" stroke="#472738" stroke-width="4.5" fill="${viseme ? "#55283a" : "none"}"/>${tongue}${teeth}</g>`;
  }

  function head(id, uid, allMouths) {
    const coat = COATS[id];
    const paint = `${uid}-paint`;
    const tuft = id === "pip"
      ? `<path d="M284 75Q286 41 327 41Q319 48 317 56Q333 41 357 54L336 74Z" fill="${coat.light}"/>
         <path d="M303 83Q310 92 319 84M325 84Q333 92 339 82" stroke="#fff0c7" stroke-width="5" fill="none"/>`
      : "";
    const stripes = id === "nori"
      ? `<path d="M287 61Q300 57 303 60L301 85Q292 104 287 61M311 59H329Q320 136 311 59M337 60L353 61Q348 104 339 85Z" fill="${coat.trim}"/>`
      : "";
    const muzzle = id === "pip" || id === "nori"
      ? `<path fill="#fff1d9" d="M194 164Q208 147 231 154Q245 125 278 146Q306 174 320 176Q334 174 362 146Q395 125 409 154Q432 147 446 164L438 172L451 182L441 184Q435 243 320 248Q205 243 199 184L189 182L202 172Z"/>`
      : `<ellipse cx="320" cy="205" rx="56" ry="38" fill="#fff1d9"/>`;
    const whiskers = id === "nori"
      ? `<path d="M228 195L188 190M229 202L190 209" stroke="${coat.trim}" stroke-width="3"/>`
      : "";
    const side = `<ellipse cx="239" cy="191" rx="17" ry="9" fill="#ff9083" opacity=".74"/>
      <path d="M234 188L231 193M244 188L241 193" stroke="#ffdfbd" stroke-width="3"/>
      ${whiskers}
      <g transform="rotate(-8 194 160)">
        <rect x="171" y="118" width="48" height="86" rx="21" fill="#12203a"/>
        <rect x="166" y="124" width="36" height="74" rx="16" fill="${coat.accent}"/>
        <rect x="163" y="129" width="31" height="64" rx="15" fill="#33496a"/>
        <path d="M171 147Q171 136 181 136" stroke="#6984a3" stroke-width="4" fill="none"/>
        <path d="M171 160V165M178 155V170M185 159V166" stroke="${coat.accent}" stroke-width="3"/>
      </g>`;
    const mouths = allMouths
      ? `<g class="buddy-mouth" data-viseme="0">${[0, 1, 2, 3, 4].map((v) => mouthShape(v, `mouth-v mouth-v${v}`)).join("")}</g>`
      : mouthShape(0);
    return `<g stroke-linecap="round" stroke-linejoin="round">
      <defs>
        <radialGradient id="${paint}" cx=".42" cy=".08" r=".93">
          <stop stop-color="${coat.light}"/>
          <stop offset=".68" stop-color="${coat.fur}"/>
          <stop offset="1" stop-color="${coat.shade}"/>
        </radialGradient>
      </defs>
      ${mirrored(`<g class="buddy-ear">${ear(id)}</g>`)}
      <path d="M190 160C190 4 450 4 450 160" stroke="#15213b" stroke-width="22" fill="none"/>
      <path d="M184 155C190 5 450 5 456 155" stroke="${coat.accent}" stroke-width="6" fill="none"/>
      <path fill="url(#${paint})" d="M199 154C199 91 249 58 320 58S441 91 441 154Q455 161 456 174L448 173Q457 184 456 193L448 190C439 240 375 254 320 254S201 240 192 190L184 193Q183 184 192 173L184 174Q185 161 199 154"/>
      ${tuft}${stripes}${muzzle}
      ${mirrored(side)}
      <g class="buddy-expression">
        ${eye(id)}
        <g transform="translate(114 0)">${eye(id)}</g>
        <path d="M307 185C307 177 333 177 333 185Q332 193 320 196Q308 193 307 185" fill="#38283a"/>
        <path d="M313 184L318 183" stroke="#b57b79" stroke-width="3"/>
        ${mouths}
      </g>
    </g>`;
  }

  function hoodie(id) {
    const accent = COATS[id].accent;
    return `<g stroke-linecap="round">
      <path d="M207 316Q201 224 320 223Q439 224 433 316" fill="#316780"/>
      <path d="M237 231Q203 244 240 270L320 297L400 270Q437 244 403 231" fill="#1c455f"/>
      <path d="M240 234Q239 262 320 282Q401 262 400 234" fill="none" stroke="${accent}" stroke-width="12"/>
      <path d="M292 278L289 302M348 278L351 302" stroke="#ebfff7" stroke-width="5"/>
      <path d="M289 302V305M351 302V305" stroke="#fdbb85" stroke-width="6"/>
      <path d="M320 290L324 298L333 301L324 304L320 312L316 304L307 301L316 298Z" fill="${accent}"/>
    </g>`;
  }

  function mouse() {
    return `<g transform="translate(479 333)">
      <ellipse cy="34" rx="33" ry="24" fill="#111b2f"/>
      <rect x="-30" y="2" width="60" height="50" rx="24" fill="#8caec7"/>
      <rect x="-30" width="60" height="47" rx="24" fill="#e7edf7"/>
      <path d="M-29 28Q0 33 29 28M0 31V47" fill="none" stroke="#8297b4" stroke-width="2.5"/>
      <rect x="-4" y="29" width="8" height="11" rx="4" fill="#38526d"/>
    </g>`;
  }

  function arm(side, id, mouseOn, extra) {
    const { accent, fur, shade } = COATS[id];
    const left = side === "left";
    const x = left ? 234 : mouseOn ? 479 : 366;
    const sleeve = left
      ? "M232 283Q192 312 234 324"
      : mouseOn
        ? "M411 283Q443 282 479 324"
        : "M407 283Q433 320 366 324";
    const fingers = [-20, 0, 20].map((dx, index) => `
      <g transform="translate(${dx} ${index === 1 ? 1 : -2})">
        <g class="buddy-finger buddy-finger-${index}">
          <rect x="-11" y="6" width="22" height="25" rx="11" fill="${shade}"/>
          <rect x="-10" y="3" width="20" height="25" rx="10" fill="#fff0d5"/>
        </g>
      </g>`).join("");
    return `<g class="buddy-arm buddy-arm-${side}${extra ? ` ${extra}` : ""}">
      ${mouseOn ? mouse() : ""}
      <path d="${sleeve}" stroke="#17344e" stroke-width="65" stroke-linecap="round" fill="none"/>
      <path d="${sleeve}" stroke="#35768c" stroke-width="56" stroke-linecap="round" fill="none"/>
      <g transform="translate(${x} 330)">
        <rect x="-35" y="-29" width="70" height="32" rx="15" fill="#1c475d"/>
        <rect x="-34" y="-28" width="68" height="26" rx="12" fill="${accent}"/>
        <g class="buddy-paw">
          <rect x="-35" y="-13" width="70" height="39" rx="20" fill="${shade}"/>
          <rect x="-34" y="-16" width="68" height="38" rx="19" fill="${fur}"/>
          ${fingers}
        </g>
      </g>
    </g>`;
  }

  function studio(uid) {
    const wall = `${uid}-wall`;
    const sky = `${uid}-sky`;
    return `<defs>
      <radialGradient id="${wall}" cx=".5" cy=".6" r=".67">
        <stop stop-color="#51617c"/>
        <stop offset="1" stop-color="#19263f"/>
      </radialGradient>
      <linearGradient id="${sky}" x2="0" y2="1">
        <stop stop-color="#192d59"/>
        <stop offset="1" stop-color="#816ca4"/>
      </linearGradient>
    </defs>
    <rect width="640" height="416" fill="url(#${wall})"/>
    <g transform="translate(20 39)">
      <rect width="118" height="199" rx="58" fill="url(#${sky})" stroke="#41526d" stroke-width="8"/>
      <path d="M0 130V108H21V120H36V83H58V129H72V98H103V133H118V157Q59 226 0 157Z" fill="#364978"/>
      <path d="M42 92H49M42 106H49M80 111H87M80 120H87M9 116H15" stroke="#f7bb86" stroke-width="4"/>
      <path d="M0 129H28V147H64V121H90V142H117C110 213 8 212 0 145Z" fill="#22365b"/>
      <path d="M63 27A23 23 0 1 0 85 60A26 26 0 0 1 63 27" fill="#ffe3a1"/>
      <path d="M20 58L22 64L28 66L22 68L20 74L18 68L12 66L18 64ZM91 28L93 33L98 35L93 37L91 42L89 37L84 35L89 33Z" fill="#fff6d0"/>
      <circle cx="76" cy="84" r="2" fill="#c1e7ff"/>
      <circle cx="29" cy="33" r="2" fill="#c1e7ff"/>
    </g>
    <g transform="translate(506 99)">
      <rect width="150" height="13" rx="6" fill="#54657d"/>
      <rect x="14" y="-46" width="14" height="46" rx="3" fill="#799dae"/>
      <rect x="29" y="-54" width="10" height="54" rx="2" fill="#a77a78"/>
      <rect x="41" y="-43" width="17" height="43" rx="2" fill="#939ad0"/>
      <rect x="68" y="-47" width="12" height="47" rx="2" fill="#4d9996" transform="rotate(-15 80 0)"/>
      <path d="M14 -34H28M41 -12H58M41 -18H58" stroke="#c6cede" stroke-width="3"/>
      <circle cx="108" cy="-21" r="21" fill="#ffca91"/>
      <path d="M89 -9H127V0H89Z" fill="#956561"/>
    </g>
    <path d="M143 248Q145 261 157 263Q145 265 143 278Q141 265 129 263Q141 261 143 248M521 171Q523 181 533 183Q523 185 521 195Q519 185 509 183Q519 181 521 171" fill="#ffdea0"/>
    <path d="M577 222Q579 230 587 232Q579 234 577 242Q575 234 567 232Q575 230 577 222" fill="#87dacc"/>
    <rect x="170" y="201" width="300" height="151" rx="60" fill="#19233c" stroke="#546481" stroke-width="5"/>
    <rect x="184" y="215" width="272" height="126" rx="47" fill="#283752"/>`;
  }

  function keyboard() {
    const rows = [0, 1, 2].map((row) => {
      const keys = Array.from({ length: 14 }, (_, col) => {
        const cls = row === 1 && (col === 4 || col === 10) ? ` class="buddy-key buddy-key-${col}"` : "";
        const fill = col === 0 || col === 13 ? "#78efd5" : "#f3f4fa";
        return `<rect x="${col * (19.7 + row * 0.74)}" width="${17 + row * 0.74}" height="9" rx="2.5"${cls} fill="${fill}"/>`;
      }).join("");
      return `<g transform="translate(${16 - row * 5} ${4 + row * 12})">${keys}</g>`;
    }).join("");
    return `<g transform="translate(144 338)">
      <path d="M18 7H288L307 47Q310 61 297 61H5Q-6 61 -4 47Z" fill="#1b2841"/>
      <path d="M12 4Q15 0 22 0H282Q290 0 293 5L307 46Q309 54 299 54H4Q-5 54 -4 46Z" fill="#a9c3d9"/>
      ${rows}
      <path d="M12 45H40M51 45H74M85 45H100M112 45H207M219 45H243M255 45H269M281 45H294" stroke="#f3f4fa" stroke-width="8" stroke-linecap="round"/>
    </g>`;
  }

  function desk(uid) {
    const deskId = `${uid}-desk`;
    return `<defs>
      <linearGradient id="${deskId}" x2="0" y2="1">
        <stop stop-color="#647691"/>
        <stop offset="1" stop-color="#394d6d"/>
      </linearGradient>
    </defs>
    <rect y="314" width="640" height="102" fill="url(#${deskId})"/>
    <path d="M0 315H640" stroke="#8598b1" stroke-width="3"/>
    <path d="M128 333Q131 326 144 326H506Q519 326 522 334L548 397Q552 408 535 408H107Q91 408 96 397Z" fill="#283950" stroke="#8aa4ba" stroke-width="2"/>
    ${keyboard()}
    <g transform="translate(65 286)">
      <ellipse cy="65" rx="49" ry="8" fill="#19243f" opacity=".5"/>
      <path d="M-1 15Q-16 -45 27 -86Q53 -30 -1 15" fill="#68d3ac"/>
      <path d="M-1 13Q-60 -2 -50 -62Q2 -47 -1 13" fill="#3ca995"/>
      <path d="M4 18Q9 -36 59 -34Q53 13 4 18" fill="#52bda3"/>
      <path d="M1 15L14 -54M-2 11L-37 -40M5 14L40 -19" fill="none" stroke="#297b78" stroke-width="4"/>
      <path d="M-35 11H35L26 54Q24 69 -21 62Q-26 61 -28 54Z" fill="#d1d0ed"/>
      <rect x="-39" y="5" width="78" height="15" rx="6" fill="#f2edff"/>
      <path d="M-12 36V39M12 36V39M-5 43Q0 49 5 43" stroke="#424466" fill="none" stroke-width="4" stroke-linecap="round"/>
    </g>
    <g transform="translate(575 300)">
      <ellipse cy="66" rx="45" ry="9" fill="#182540" opacity=".5"/>
      <path d="M26 21C63 9 58 55 26 50" stroke="#e58570" stroke-width="12" fill="none"/>
      <path d="M-33 9H33V47Q33 68 0 68Q-33 68 -33 47Z" fill="#ffac89"/>
      <ellipse cy="9" rx="33" ry="10" fill="#ffddbb"/>
      <ellipse cy="10" rx="26" ry="6" fill="#7a453f"/>
      <path d="M0 52C-27 36 -9 23 0 34C9 23 27 36 0 52" fill="#fff1d9"/>
    </g>`;
  }

  function think() {
    return `<g class="buddy-think" fill="#e3fff5">
      <circle cx="457" cy="99" r="4"/>
      <circle cx="466" cy="86" r="6"/>
      <rect x="461" y="36" width="64" height="40" rx="20"/>
      <g fill="#316780">
        <circle cx="479" cy="56" r="4"/>
        <circle cx="493" cy="56" r="4"/>
        <circle cx="507" cy="56" r="4"/>
      </g>
    </g>`;
  }

  function stageSvg(id, uid) {
    const buddy = buddyById(id);
    const u = uidFor(uid || "stage");
    return `<svg viewBox="0 0 640 416" role="img" aria-label="${buddy.name} at the desk">
      ${studio(u)}
      ${hoodie(buddy.id)}
      <g class="buddy-hold"><g class="buddy-head">${head(buddy.id, u, true)}</g></g>
      ${desk(u)}
      <g class="desk-mouse">${mouse()}</g>
      ${arm("left", buddy.id, false)}
      ${arm("right", buddy.id, false, "buddy-arm-keys")}
      ${arm("right", buddy.id, true, "buddy-arm-mouse")}
      ${think()}
    </svg>`;
  }

  function thumbSvg(id, uid) {
    const buddy = buddyById(id);
    const u = uidFor(uid || `thumb-${buddy.id}`);
    return `<svg viewBox="150 8 340 260" aria-hidden="true">${head(buddy.id, u, false)}</svg>`;
  }

  function choiceButtons() {
    return BUDDIES.map((buddy) =>
      `<button type="button" class="buddy-choice" data-buddy="${buddy.id}" aria-label="${buddy.name}, ${buddy.description}" aria-pressed="${buddy.id === "pip" ? "true" : "false"}">${thumbSvg(buddy.id, `thumb-${buddy.id}`)}<span>${buddy.name}</span></button>`,
    ).join("");
  }

  return {
    BUDDIES,
    COATS,
    GENERATE_NOTE,
    buddyById,
    poseForState,
    buddyMatchingPrompt,
    isRasterUrl,
    readStill,
    stageSvg,
    thumbSvg,
    choiceButtons,
  };
});
