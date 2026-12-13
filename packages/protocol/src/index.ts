import { z } from "zod";

export type AvatarId = string;
export type AvatarPose = "desk_idle" | "desk_typing" | "desk_thinking" | "facing_camera";
export const WorkState = z.enum(["thinking", "typing", "mousing"]);
export type PresenceState = z.infer<typeof WorkState> | "idle" | "listening" | "speaking" | "asking" | "error";
export function poseForState(state: PresenceState): AvatarPose {
  if (state === "typing" || state === "mousing") return "desk_typing";
  if (state === "thinking") return "desk_thinking";
  if (state === "speaking" || state === "asking") return "facing_camera";
  return "desk_idle";
}

export const SESSION_URI = "yo://session";
export type CaptionLine = { id: string; role: "user" | "agent" | "system"; text: string };
// Theme kinds track VS Code's ColorThemeKind so the Call UI can match the editor.
export type ThemeKind = "light" | "dark" | "hc-dark" | "hc-light";
export const ThemeKindSchema = z.enum(["light", "dark", "hc-dark", "hc-light"]);
// A six-digit hex accent (#rrggbb) or null when the host cannot report one.
export const AccentColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export type ThemeState = { kind: ThemeKind; accent: string | null };
export type SessionSnapshot = {
  callId: string | null;
  agent: { workspace: string; mode: "chat" | "code" | "mcp" } | null;
  pairing: { code: string; kind: "vscode" | "mcp" } | null;
  captions: CaptionLine[];
  pending: number;
  state: PresenceState;
  notice: string;
  // Theme pushed by an in-editor host (VS Code). Null on the standalone browser path.
  theme: ThemeState | null;
};

// The browser can submit events, never replace captions or write an agent response.
export const UiEvent = z.discriminatedUnion("op", [
  z.object({ op: z.literal("pair"), kind: z.enum(["vscode", "mcp"]) }),
  z.object({ op: z.literal("disconnect") }),
  z.object({ op: z.literal("start") }),
  z.object({ op: z.literal("hangup"), callId: z.string().uuid() }),
  z.object({ op: z.literal("cancel"), callId: z.string().uuid() }),
  z.object({
    op: z.literal("final"), callId: z.string().uuid(), id: z.string().uuid(),
    text: z.string().trim().min(1).max(4000),
  }),
]);
export type UiEvent = z.infer<typeof UiEvent>;

export const ReplyText = z.string().trim().min(1).max(16000);
export const HostEvent = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("pair"), code: z.string().trim().max(64),
    workspace: z.string().trim().min(1).max(256), mode: z.enum(["chat", "code", "mcp"]),
  }),
  // Trusted localhost host attaches to an open Call UI without a pairing code.
  z.object({
    op: z.literal("attach"),
    workspace: z.string().trim().min(1).max(256), mode: z.enum(["chat", "code", "mcp"]),
  }),
  z.object({ op: z.literal("disconnect") }),
  z.object({ op: z.literal("status") }),
  z.object({ op: z.literal("poll") }),
  // An in-editor host reports its color theme so the Call UI can match it.
  z.object({ op: z.literal("theme"), kind: ThemeKindSchema, accent: AccentColor.nullish() }),
  z.object({ op: z.literal("state"), id: z.string().uuid(), state: WorkState }),
  z.object({ op: z.literal("reply"), id: z.string().uuid(), text: ReplyText }),
  z.object({ op: z.literal("fail"), id: z.string().uuid(), message: z.string().max(500) }),
  z.object({ op: z.literal("hangup"), callId: z.string().uuid() }),
]);
export type HostEvent = z.infer<typeof HostEvent>;

/** Host-only transcript queries (list saved calls or fetch one). Bearer required. */
export const TranscriptEvent = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({ op: z.literal("get"), callId: z.string().uuid() }),
]);
export type TranscriptEvent = z.infer<typeof TranscriptEvent>;

/** HTTP panel channel used by the IDE sidebar (open / poll / close + normal UiEvents). */
export const PanelEvent = z.union([
  z.object({ op: z.literal("open") }),
  z.object({ op: z.literal("close") }),
  z.object({ op: z.literal("poll") }),
  UiEvent,
]);
export type PanelEvent = z.infer<typeof PanelEvent>;
