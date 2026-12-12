/** Contracts for browser speech providers. Do not silently emit empty audio/transcripts. */
export interface Recognition {
  startListen(): void;
  stopListen(): void;
}

export interface Playback {
  setVoice(id: string): void;
  speak(text: string): void;
  cancelSpeak(): void;
  preview(): void;
  unlock(): void;
}

export type CallProvider = Recognition & Playback;
