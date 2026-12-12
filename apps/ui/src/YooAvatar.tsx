import { useMemo } from "react";
import { poseForState, type AvatarId, type AvatarPose, type PresenceState } from "@yoo/protocol";
import { buddyFor, isRasterUrl, loadCustomAvatars, type BuddyId } from "./avatars";
import { BuddyHead, coats } from "./BuddyHead";
import { Desk, Studio } from "./BuddyDesk";
import "./buddy-rig.css";

export function poseFromSession(state: PresenceState, pose?: AvatarPose): AvatarPose {
  return pose ?? poseForState(state);
}

function Hoodie({ accent }: { accent: string }) {
  return (
    <g strokeLinecap="round">
      <path d="M207 316Q201 224 320 223Q439 224 433 316" fill="#316780" />
      <path d="M237 231Q203 244 240 270L320 297L400 270Q437 244 403 231" fill="#1c455f" />
      <path d="M240 234Q239 262 320 282Q401 262 400 234" fill="none" stroke={accent} strokeWidth="12" />
      <path d="M292 278L289 302M348 278L351 302" stroke="#ebfff7" strokeWidth="5" />
      <path d="M289 302V305M351 302V305" stroke="#fdbb85" strokeWidth="6" />
      <path d="M320 290L324 298L333 301L324 304L320 312L316 304L307 301L316 298Z" fill={accent} />
    </g>
  );
}

function Mouse() {
  return (
    <g transform="translate(479 333)">
      <ellipse cy="34" rx="33" ry="24" fill="#111b2f" />
      <rect x="-30" y="2" width="60" height="50" rx="24" fill="#8caec7" />
      <rect x="-30" width="60" height="47" rx="24" fill="#e7edf7" />
      <path d="M-29 28Q0 33 29 28M0 31V47" fill="none" stroke="#8297b4" strokeWidth="2.5" />
      <rect x="-4" y="29" width="8" height="11" rx="4" fill="#38526d" />
    </g>
  );
}

function Arm({ side, id, mouse = false }: { side: "left" | "right"; id: BuddyId; mouse?: boolean }) {
  const { accent, fur, shade } = coats[id];
  const left = side === "left";
  const x = left ? 234 : mouse ? 479 : 366;
  const sleeve = left
    ? "M232 283Q192 312 234 324"
    : mouse
      ? "M411 283Q443 282 479 324"
      : "M407 283Q433 320 366 324";
  return (
    <g className={`buddy-arm buddy-arm-${side}`}>
      {mouse && <Mouse />}
      <path d={sleeve} stroke="#17344e" strokeWidth="65" strokeLinecap="round" fill="none" />
      <path d={sleeve} stroke="#35768c" strokeWidth="56" strokeLinecap="round" fill="none" />
      <g transform={`translate(${x} 330)`}>
        <rect x="-35" y="-29" width="70" height="32" rx="15" fill="#1c475d" />
        <rect x="-34" y="-28" width="68" height="26" rx="12" fill={accent} />
        <g className="buddy-paw">
          <rect x="-35" y="-13" width="70" height="39" rx="20" fill={shade} />
          <rect x="-34" y="-16" width="68" height="38" rx="19" fill={fur} />
          {[-20, 0, 20].map((dx, index) => (
            <g key={dx} transform={`translate(${dx} ${index === 1 ? 1 : -2})`}>
              <g className={`buddy-finger buddy-finger-${index}`}>
                <rect x="-11" y="6" width="22" height="25" rx="11" fill={shade} />
                <rect x="-10" y="3" width="20" height="25" rx="10" fill="#fff0d5" />
              </g>
            </g>
          ))}
        </g>
      </g>
    </g>
  );
}

export function YooAvatar({
  state,
  pose,
  avatarId = "pip",
  avatarImageUrl,
  viseme = 0,
  talking = false,
}: {
  state: PresenceState;
  pose?: AvatarPose;
  avatarId?: AvatarId;
  avatarImageUrl?: string;
  /** 0–4 mouth shape while TTS is playing. */
  viseme?: number;
  talking?: boolean;
}) {
  const still = useMemo(() => {
    if (isRasterUrl(avatarImageUrl)) return avatarImageUrl;
    if (avatarId.startsWith("custom-")) {
      return loadCustomAvatars().find((a) => a.id === avatarId)?.imageUrl;
    }
  }, [avatarImageUrl, avatarId]);
  const { id, name } = buddyFor(avatarId);
  const mouth = talking && Number.isInteger(viseme) && viseme >= 1 && viseme <= 4 ? viseme : 0;
  const mouse = state === "mousing";

  return (
    <div
      className="buddy-stage"
      data-state={state}
      data-pose={poseFromSession(state, pose)}
      data-talking={talking}
    >
      {still ? (
        <img src={still} alt="Custom still avatar" draggable={false} />
      ) : (
        <svg viewBox="0 0 640 416" role="img" aria-label={`${name} at the desk, ${state}`}>
          <Studio />
          <Hoodie accent={coats[id].accent} />
          <g className="buddy-hold">
            <g className="buddy-head">
              <BuddyHead id={id} viseme={mouth} />
            </g>
          </g>
          <Desk />
          {!mouse && <Mouse />}
          <Arm side="left" id={id} />
          <Arm side="right" id={id} mouse={mouse} />
          {state === "thinking" && (
            <g fill="#e3fff5">
              <circle cx="457" cy="99" r="4" />
              <circle cx="466" cy="86" r="6" />
              <rect x="461" y="36" width="64" height="40" rx="20" />
              <g fill="#316780">
                <circle cx="479" cy="56" r="4" />
                <circle cx="493" cy="56" r="4" />
                <circle cx="507" cy="56" r="4" />
              </g>
            </g>
          )}
        </svg>
      )}
    </div>
  );
}
