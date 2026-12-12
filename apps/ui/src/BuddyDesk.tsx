// Night desk, keyboard, plant, and mug. The IDE panel ports these paths in apps/vscode/buddy.js.
import { memo, useId } from "react";

export const Studio = memo(function Studio() {
  const sky = useId();
  const wall = useId();
  return (
    <>
      <defs>
        <radialGradient id={wall} cx=".5" cy=".6" r=".67">
          <stop stopColor="#51617c" />
          <stop offset="1" stopColor="#19263f" />
        </radialGradient>
        <linearGradient id={sky} x2="0" y2="1">
          <stop stopColor="#192d59" />
          <stop offset="1" stopColor="#816ca4" />
        </linearGradient>
      </defs>
      <rect width="640" height="416" fill={`url(#${wall})`} />
      <g transform="translate(20 39)">
        <rect width="118" height="199" rx="58" fill={`url(#${sky})`} stroke="#41526d" strokeWidth="8" />
        <path d="M0 130V108H21V120H36V83H58V129H72V98H103V133H118V157Q59 226 0 157Z" fill="#364978" />
        <path d="M42 92H49M42 106H49M80 111H87M80 120H87M9 116H15" stroke="#f7bb86" strokeWidth="4" />
        <path d="M0 129H28V147H64V121H90V142H117C110 213 8 212 0 145Z" fill="#22365b" />
        <path d="M63 27A23 23 0 1 0 85 60A26 26 0 0 1 63 27" fill="#ffe3a1" />
        <path d="M20 58L22 64L28 66L22 68L20 74L18 68L12 66L18 64ZM91 28L93 33L98 35L93 37L91 42L89 37L84 35L89 33Z" fill="#fff6d0" />
        <circle cx="76" cy="84" r="2" fill="#c1e7ff" />
        <circle cx="29" cy="33" r="2" fill="#c1e7ff" />
      </g>
      <g transform="translate(506 99)">
        <rect width="150" height="13" rx="6" fill="#54657d" />
        <rect x="14" y="-46" width="14" height="46" rx="3" fill="#799dae" />
        <rect x="29" y="-54" width="10" height="54" rx="2" fill="#a77a78" />
        <rect x="41" y="-43" width="17" height="43" rx="2" fill="#939ad0" />
        <rect x="68" y="-47" width="12" height="47" rx="2" fill="#4d9996" transform="rotate(-15 80 0)" />
        <path d="M14 -34H28M41 -12H58M41 -18H58" stroke="#c6cede" strokeWidth="3" />
        <circle cx="108" cy="-21" r="21" fill="#ffca91" />
        <path d="M89 -9H127V0H89Z" fill="#956561" />
      </g>
      <path d="M143 248Q145 261 157 263Q145 265 143 278Q141 265 129 263Q141 261 143 248M521 171Q523 181 533 183Q523 185 521 195Q519 185 509 183Q519 181 521 171" fill="#ffdea0" />
      <path d="M577 222Q579 230 587 232Q579 234 577 242Q575 234 567 232Q575 230 577 222" fill="#87dacc" />
      <rect x="170" y="201" width="300" height="151" rx="60" fill="#19233c" stroke="#546481" strokeWidth="5" />
      <rect x="184" y="215" width="272" height="126" rx="47" fill="#283752" />
    </>
  );
});

function Keyboard() {
  return (
    <g transform="translate(144 338)">
      <path d="M18 7H288L307 47Q310 61 297 61H5Q-6 61 -4 47Z" fill="#1b2841" />
      <path d="M12 4Q15 0 22 0H282Q290 0 293 5L307 46Q309 54 299 54H4Q-5 54 -4 46Z" fill="#a9c3d9" />
      {[0, 1, 2].map((row) => (
        <g key={row} transform={`translate(${16 - row * 5} ${4 + row * 12})`}>
          {Array.from({ length: 14 }, (_, col) => (
            <rect
              key={col}
              x={col * (19.7 + row * 0.74)}
              width={17 + row * 0.74}
              height="9"
              rx="2.5"
              className={row === 1 && (col === 4 || col === 10) ? `buddy-key buddy-key-${col}` : undefined}
              fill={col === 0 || col === 13 ? "#78efd5" : "#f3f4fa"}
            />
          ))}
        </g>
      ))}
      <path d="M12 45H40M51 45H74M85 45H100M112 45H207M219 45H243M255 45H269M281 45H294" stroke="#f3f4fa" strokeWidth="8" strokeLinecap="round" />
    </g>
  );
}

export const Desk = memo(function Desk() {
  const desk = useId();
  return (
    <>
      <defs>
        <linearGradient id={desk} x2="0" y2="1">
          <stop stopColor="#647691" />
          <stop offset="1" stopColor="#394d6d" />
        </linearGradient>
      </defs>
      <rect y="314" width="640" height="102" fill={`url(#${desk})`} />
      <path d="M0 315H640" stroke="#8598b1" strokeWidth="3" />
      <path d="M128 333Q131 326 144 326H506Q519 326 522 334L548 397Q552 408 535 408H107Q91 408 96 397Z" fill="#283950" stroke="#8aa4ba" strokeWidth="2" />
      <Keyboard />
      <g transform="translate(65 286)">
        <ellipse cy="65" rx="49" ry="8" fill="#19243f" opacity=".5" />
        <path d="M-1 15Q-16 -45 27 -86Q53 -30 -1 15" fill="#68d3ac" />
        <path d="M-1 13Q-60 -2 -50 -62Q2 -47 -1 13" fill="#3ca995" />
        <path d="M4 18Q9 -36 59 -34Q53 13 4 18" fill="#52bda3" />
        <path d="M1 15L14 -54M-2 11L-37 -40M5 14L40 -19" fill="none" stroke="#297b78" strokeWidth="4" />
        <path d="M-35 11H35L26 54Q24 69 -21 62Q-26 61 -28 54Z" fill="#d1d0ed" />
        <rect x="-39" y="5" width="78" height="15" rx="6" fill="#f2edff" />
        <path d="M-12 36V39M12 36V39M-5 43Q0 49 5 43" stroke="#424466" fill="none" strokeWidth="4" strokeLinecap="round" />
      </g>
      <g transform="translate(575 300)">
        <ellipse cy="66" rx="45" ry="9" fill="#182540" opacity=".5" />
        <path d="M26 21C63 9 58 55 26 50" stroke="#e58570" strokeWidth="12" fill="none" />
        <path d="M-33 9H33V47Q33 68 0 68Q-33 68 -33 47Z" fill="#ffac89" />
        <ellipse cy="9" rx="33" ry="10" fill="#ffddbb" />
        <ellipse cy="10" rx="26" ry="6" fill="#7a453f" />
        <path d="M0 52C-27 36 -9 23 0 34C9 23 27 36 0 52" fill="#fff1d9" />
      </g>
    </>
  );
});
