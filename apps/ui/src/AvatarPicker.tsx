import { useId, useRef, useState, type FormEvent } from "react";
import type { AvatarId } from "@yoo/protocol";
import {
  AVATAR_OPTIONS,
  buddyFor,
  buddyMatchingPrompt,
  GENERATE_NOTE,
  isRasterUrl,
  loadAvatarPrompt,
  loadCustomAvatars,
  readStill,
  saveAvatarPrompt,
  saveCustomAvatars,
} from "./avatars";
import { BuddyHead } from "./BuddyHead";
import "./buddy-picker.css";

export function AvatarPicker({
  selected,
  selectedImageUrl,
  onSelect,
}: {
  selected: AvatarId;
  selectedImageUrl?: string;
  onSelect: (id: AvatarId, imageUrl?: string) => void;
}) {
  const [customs, setCustoms] = useState(loadCustomAvatars);
  const fileInput = useRef<HTMLInputElement>(null);
  const hint = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(loadAvatarPrompt);
  const [genOpen, setGenOpen] = useState(false);
  const isStill = isRasterUrl(selectedImageUrl) || customs.some((a) => a.id === selected);
  const activeBuddy = isStill ? undefined : buddyFor(selected).id;

  const onUpload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const imageUrl = await readStill(file);
      const id = `custom-${Date.now().toString(36)}`;
      const name = file.name.replace(/\.[^.]+$/, "") || "Upload";
      const recent = [{ id, name, imageUrl }, ...customs.filter((a) => a.imageUrl !== imageUrl)].slice(0, 24);
      setCustoms(recent);
      if (!saveCustomAvatars(recent)) {
        setError("Image selected, but the browser couldn’t save your recent uploads.");
      }
      onSelect(id, imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onGenerate = (event: FormEvent) => {
    event.preventDefault();
    const text = prompt.trim();
    if (!text) return;
    saveAvatarPrompt(text);
    setError(null);
    const match = buddyMatchingPrompt(text);
    if (match) {
      const buddy = buddyFor(match);
      onSelect(match, undefined);
      setNote(`${GENERATE_NOTE} Showing ${buddy.name}.`);
      return;
    }
    setNote(GENERATE_NOTE);
  };

  return (
    <section className="buddy-picker" aria-label="Choose your desk buddy">
      <div className="buddy-choices">
        {AVATAR_OPTIONS.map(({ id, name, description }) => (
          <button
            key={id}
            type="button"
            aria-label={`${name}, ${description}`}
            aria-pressed={id === activeBuddy}
            disabled={busy}
            onClick={() => {
              setError(null);
              setNote(null);
              onSelect(id, undefined);
            }}
          >
            <svg viewBox="150 8 340 260" aria-hidden="true">
              <BuddyHead id={id} />
            </svg>
            {name}
          </button>
        ))}
        <button
          className="buddy-upload"
          type="button"
          aria-describedby={hint}
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 16V3M6 9L12 3L18 9M3 15V18Q3 21 6 21H18Q21 21 21 18V15" />
          </svg>
          {busy ? "Saving…" : "Upload"}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void onUpload(file);
          }}
        />
      </div>
      <div className="buddy-generate">
        <button
          className="buddy-generate-toggle"
          type="button"
          aria-expanded={genOpen}
          disabled={busy}
          onClick={() => setGenOpen((open) => !open)}
        >
          Generate
        </button>
        <form hidden={!genOpen} onSubmit={onGenerate}>
          <input
            aria-label="Avatar prompt"
            maxLength={240}
            value={prompt}
            placeholder="Describe a desk buddy"
            onChange={(e) => setPrompt(e.target.value)}
          />
          <button type="submit" disabled={busy || !prompt.trim()}>Generate</button>
        </form>
      </div>
      {customs.length > 0 ? (
        <div className="buddy-stills" role="group" aria-label="Recent uploads">
          {customs.map(({ id, name, imageUrl }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === selected}
              disabled={busy}
              onClick={() => {
                setError(null);
                setNote(null);
                onSelect(id, imageUrl);
              }}
            >
              <img src={imageUrl} alt="" draggable={false} />
              <span>{name}</span>
            </button>
          ))}
        </div>
      ) : null}
      <p id={hint}>Uploads stay still, without lip sync. PNG, JPEG or WebP up to 8 MB.</p>
      {note && <p role="status">{note}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
