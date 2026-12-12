import { useId } from "react";
import type { BuddyId } from "./avatars";

// Same portrait geometry in the picker and on stage. Each SVG instance owns its paint IDs.
// The IDE panel ports these paths in apps/vscode/buddy.js — keep the two in sync.
export const coats = {
  pip:   { light: "#ffcb86", fur: "#ff995b", shade: "#eb6446", trim: "#994536", accent: "#84f2d4" },
  nori:  { light: "#c4ffdf", fur: "#79d9bc", shade: "#41a69f", trim: "#2a7778", accent: "#ffb28d" },
  mochi: { light: "#ffe6af", fur: "#dda16c", shade: "#b6714e", trim: "#704039", accent: "#c5b6ff" },
  dot:   { light: "#f3ebff", fur: "#d3c2fc", shade: "#9885d5", trim: "#655490", accent: "#ffc49a" },
};

function Ear({ id }: { id: BuddyId }) {
  const { fur, trim, shade } = coats[id];
  if (id === "dot" || id === "mochi") {
    return (
      <g>
        <circle cx="235" cy="82" r="46" fill={id === "dot" ? trim : fur} />
        <circle cx="235" cy="82" r="30" fill={id === "dot" ? shade : trim} />
        <circle cx="239" cy="88" r="22" fill="#ffafa2" />
      </g>
    );
  }
  return (
    <g transform={id === "nori" ? "translate(-6 13) rotate(-7 235 96)" : undefined}>
      <path d="M210 131Q187 85 202 30Q206 14 224 21Q264 37 282 78Z" fill={fur} />
      <path d="M208 90Q202 57 211 30Q242 37 265 68Z" fill={trim} />
      <path d="M219 105Q208 72 216 44Q241 51 257 84Z" fill="#ffafa2" />
      <path d="M217 91L213 69L224 77L228 61L244 84Z" fill="#fff0cf" />
    </g>
  );
}

function Eye({ id }: { id: BuddyId }) {
  return (
    <g>
      {id === "dot" && (
        <ellipse cx="263" cy="162" rx="34" ry="41" transform="rotate(28 263 162)" fill={coats.dot.trim} />
      )}
      <path className="buddy-brow" d="M248 126Q258 118 270 122" stroke={coats[id].trim} strokeWidth="6" fill="none" />
      <g className="buddy-blink">
        <g className="buddy-gaze">
          <ellipse cx="263" cy="161" rx="16" ry="21" fill="#201f35" />
          <path d="M251 169Q264 179 275 167Q264 190 251 169" fill="#975a4b" />
          <circle cx="257" cy="152" r="6" fill="#fff" />
          <circle cx="269" cy="164" r="2.8" fill="#fff5d9" />
        </g>
      </g>
    </g>
  );
}

const mouthShapes = [
  "M303 205Q320 219 337 205",
  "M305 205Q320 211 335 205C334 220 306 220 305 205Z",
  "M309 210C309 198 331 198 331 210C331 225 309 225 309 210Z",
  "M301 204Q320 208 339 204C338 229 303 229 301 204Z",
  "M303 206C303 199 337 199 337 206C337 236 303 236 303 206Z",
];

function Mouth({ viseme }: { viseme: number }) {
  return (
    <g data-viseme={viseme}>
      <path d={mouthShapes[viseme]} stroke="#472738" strokeWidth="4.5" fill={viseme ? "#55283a" : "none"} />
      {viseme >= 2 && (
        <ellipse cx="320" cy={viseme === 4 ? 221 : 216} rx={viseme === 2 ? 7 : 11} ry="4" fill="#ff8b93" />
      )}
      {viseme === 3 && <path d="M306 207Q320 209 334 207Q320 218 306 207" fill="#fffaf0" />}
    </g>
  );
}

export function BuddyHead({ id, viseme = 0 }: { id: BuddyId; viseme?: number }) {
  const paint = useId();
  const coat = coats[id];
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <radialGradient id={paint} cx=".42" cy=".08" r=".93">
          <stop stopColor={coat.light} />
          <stop offset=".68" stopColor={coat.fur} />
          <stop offset="1" stopColor={coat.shade} />
        </radialGradient>
      </defs>
      {[false, true].map((right) => (
        <g key={String(right)} transform={right ? "translate(640 0) scale(-1 1)" : undefined}>
          <g className="buddy-ear">
            <Ear id={id} />
          </g>
        </g>
      ))}
      <path d="M190 160C190 4 450 4 450 160" stroke="#15213b" strokeWidth="22" fill="none" />
      <path d="M184 155C190 5 450 5 456 155" stroke={coat.accent} strokeWidth="6" fill="none" />
      <path
        fill={`url(#${paint})`}
        d="M199 154C199 91 249 58 320 58S441 91 441 154Q455 161 456 174L448 173Q457 184 456 193L448 190C439 240 375 254 320 254S201 240 192 190L184 193Q183 184 192 173L184 174Q185 161 199 154"
      />
      {id === "pip" && (
        <>
          <path d="M284 75Q286 41 327 41Q319 48 317 56Q333 41 357 54L336 74Z" fill={coat.light} />
          <path d="M303 83Q310 92 319 84M325 84Q333 92 339 82" stroke="#fff0c7" strokeWidth="5" fill="none" />
        </>
      )}
      {id === "nori" && (
        <path d="M287 61Q300 57 303 60L301 85Q292 104 287 61M311 59H329Q320 136 311 59M337 60L353 61Q348 104 339 85Z" fill={coat.trim} />
      )}
      {id === "pip" || id === "nori" ? (
        <path
          fill="#fff1d9"
          d="M194 164Q208 147 231 154Q245 125 278 146Q306 174 320 176Q334 174 362 146Q395 125 409 154Q432 147 446 164L438 172L451 182L441 184Q435 243 320 248Q205 243 199 184L189 182L202 172Z"
        />
      ) : (
        <ellipse cx="320" cy="205" rx="56" ry="38" fill="#fff1d9" />
      )}
      {[false, true].map((right) => (
        <g key={String(right)} transform={right ? "translate(640 0) scale(-1 1)" : undefined}>
          <ellipse cx="239" cy="191" rx="17" ry="9" fill="#ff9083" opacity=".74" />
          <path d="M234 188L231 193M244 188L241 193" stroke="#ffdfbd" strokeWidth="3" />
          {id === "nori" && (
            <path d="M228 195L188 190M229 202L190 209" stroke={coat.trim} strokeWidth="3" />
          )}
          <g transform="rotate(-8 194 160)">
            <rect x="171" y="118" width="48" height="86" rx="21" fill="#12203a" />
            <rect x="166" y="124" width="36" height="74" rx="16" fill={coat.accent} />
            <rect x="163" y="129" width="31" height="64" rx="15" fill="#33496a" />
            <path d="M171 147Q171 136 181 136" stroke="#6984a3" strokeWidth="4" fill="none" />
            <path d="M171 160V165M178 155V170M185 159V166" stroke={coat.accent} strokeWidth="3" />
          </g>
        </g>
      ))}
      <g className="buddy-expression">
        <Eye id={id} />
        <g transform="translate(114 0)">
          <Eye id={id} />
        </g>
        <path d="M307 185C307 177 333 177 333 185Q332 193 320 196Q308 193 307 185" fill="#38283a" />
        <path d="M313 184L318 183" stroke="#b57b79" strokeWidth="3" />
        <Mouth viseme={viseme} />
      </g>
    </g>
  );
}
