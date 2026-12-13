"use strict";

/**
 * Call-panel mic control. Safe to inline in the webview: no Node built-ins.
 * Node tests require() it. Button text matches capture, not the last click.
 */
(function (factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window === "object" && window) window.YooMic = api;
})(function () {
  function trackStop(stream) {
    const tracks = stream && typeof stream.getTracks === "function" ? stream.getTracks() : [];
    for (const track of tracks) {
      try { track.stop(); } catch { /* already stopped */ }
    }
  }

  function altText(result) {
    if (!result) return "";
    const alt = result[0] || (typeof result.item === "function" ? result.item(0) : null);
    return alt && alt.transcript ? String(alt.transcript) : "";
  }

  const DEFAULT_WAKE_PHRASES = ["hey yoo", "hey you", "okay yoo", "ok yoo"];

  /**
   * Match a spoken wake phrase at the start of a transcript. Returns the remaining
   * text after the phrase ("" when the phrase stands alone), or null when absent.
   */
  function matchWakePhrase(transcript, phrases = DEFAULT_WAKE_PHRASES) {
    const original = String(transcript || "").trim();
    const text = original.toLowerCase().replace(/^[.,!?\s]+|[.,!?\s]+$/g, "");
    for (const phrase of phrases || DEFAULT_WAKE_PHRASES) {
      const p = String(phrase || "").trim().toLowerCase();
      if (!p) continue;
      if (text === p) return "";
      if (text.startsWith(p) && /^[\s,;:!?]/.test(text.slice(p.length))) {
        const rest = original.slice(original.toLowerCase().indexOf(p) + p.length)
          .replace(/^[\s,;:!?]+/, "").trim();
        return rest.slice(0, 4000);
      }
    }
    return null;
  }

  function createPanelMic({ post, button, warn, speechCtor, getUserMedia, uuid, wake }) {
    let want = false;
    let live = false;
    let capture = null;
    let hostPending = false;
    let callId = null;
    let recognition = null;
    let stream = null;
    let token = 0;
    let reason = "";
    let wakeOn = false;
    let wakeRec = null;
    let wakeToken = 0;

    function label() {
      button.textContent = live ? "Mute" : "Unmute";
      button.disabled = false;
      if (typeof button.setAttribute === "function") {
        button.setAttribute("aria-pressed", live ? "true" : "false");
      }
    }

    function setReason(text) {
      const next = text || "";
      const previous = reason;
      reason = next;
      if (!warn) return;
      if (next) warn.textContent = next;
      else if (previous && warn.textContent === previous) warn.textContent = "";
    }

    function publish(enabled, via) {
      post({ type: "mic", enabled: Boolean(enabled), capture: enabled ? (via || null) : null });
    }

    function stopRecognition() {
      const rec = recognition;
      recognition = null;
      if (!rec) return;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.abort(); } catch { /* not started */ }
    }

    function releaseStream() {
      trackStop(stream);
      stream = null;
    }

    function stopWake() {
      const rec = wakeRec;
      wakeRec = null;
      if (!rec) return;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.abort(); } catch { /* not started */ }
    }

    /** Idle listening for "hey yoo" while no call is up. Webview recognition only. */
    function armWake(mine) {
      if (!wakeOn || !wake || typeof speechCtor !== "function") return;
      if (callId || live || hostPending || want || wakeRec) return;
      let rec;
      try { rec = new speechCtor(); } catch { return; }
      wakeRec = rec;
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = "en-US";
      rec.onresult = (event) => {
        if (rec !== wakeRec || !wakeOn || callId || mine !== wakeToken) return;
        const results = event && event.results;
        if (!results) return;
        let finalText = "";
        const from = event.resultIndex || 0;
        for (let i = from; i < results.length; i++) {
          const result = results[i];
          if (result && result.isFinal) finalText += altText(result);
        }
        if (!finalText.trim()) return;
        const remainder = matchWakePhrase(finalText, wake.phrases);
        if (remainder === null) return;
        stopWake();
        try { wake.onWake(remainder); } catch { /* panel handler must not break the mic */ }
      };
      rec.onerror = (event) => {
        if (rec !== wakeRec) return;
        const code = event && event.error;
        if (code === "aborted" || code === "no-speech") return;
        stopWake();
        if (mine !== wakeToken || !wakeOn) return;
        wakeOn = false;
        setReason("Hands-free mic blocked. Press Hands-free to try again.");
        if (wake.onError) {
          try { wake.onError(reason); } catch { /* optional */ }
        }
      };
      rec.onend = () => {
        if (rec !== wakeRec) return;
        wakeRec = null;
        if (wakeOn && !callId && !live && !want && mine === wakeToken) {
          setTimeout(() => { if (mine === wakeToken) armWake(mine); }, 350);
        }
      };
      try { rec.start(); } catch { wakeRec = null; }
    }

    function setWake(on) {
      wakeOn = Boolean(on) && Boolean(wake);
      const mine = ++wakeToken;
      if (!wakeOn) {
        stopWake();
        if (reason.startsWith("Hands-free")) setReason("");
        return wakeOn;
      }
      setReason("");
      armWake(mine);
      return wakeOn;
    }

    function requestHost() {
      if (hostPending) return;
      stopRecognition();
      releaseStream();
      capture = "host";
      live = false;
      hostPending = true;
      setReason("");
      label();
      publish(true, "host");
    }

    function deliver(text) {
      const spoken = String(text || "").trim().slice(0, 4000);
      if (!spoken || !callId || !want) return;
      post({
        type: "ui",
        event: { op: "final", callId, id: uuid(), text: spoken },
      });
    }

    function arm(rec, ctor, mine) {
      recognition = rec;
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      rec.onresult = (event) => {
        if (rec !== recognition || !want) return;
        const results = event && event.results;
        if (!results) return;
        let finalText = "";
        const from = event.resultIndex || 0;
        for (let i = from; i < results.length; i++) {
          const result = results[i];
          if (result && result.isFinal) finalText += altText(result);
        }
        if (finalText.trim()) deliver(finalText);
      };
      rec.onerror = (event) => {
        if (rec !== recognition) return;
        const code = event && event.error;
        if (code === "aborted" || code === "no-speech") return;
        stopRecognition();
        releaseStream();
        if (mine !== token || !want) return;
        requestHost();
      };
      rec.onend = () => {
        if (rec !== recognition || mine !== token || !want || capture !== "webview") return;
        recognition = null;
        let next;
        try { next = new ctor(); } catch { requestHost(); return; }
        arm(next, ctor, mine);
        try { next.start(); } catch { requestHost(); }
      };
    }

    function beginRecognition(ctor, mine) {
      return new Promise((resolve) => {
        let rec;
        try { rec = new ctor(); } catch { resolve({ ok: false }); return; }
        let settled = false;
        const giveUp = () => {
          if (settled) return;
          settled = true;
          stopRecognition();
          resolve({ ok: false });
        };
        arm(rec, ctor, mine);
        const armedError = rec.onerror;
        rec.onerror = (event) => {
          const code = event && event.error;
          if (!settled && code !== "aborted" && code !== "no-speech") {
            giveUp();
            return;
          }
          if (armedError) armedError(event);
        };
        try { rec.start(); } catch { giveUp(); return; }
        if (!settled) {
          settled = true;
          resolve({ ok: true });
        }
      });
    }

    async function openWebview(mine) {
      if (typeof speechCtor !== "function") return { ok: false };
      if (typeof getUserMedia === "function") {
        try {
          stream = await getUserMedia({ audio: true });
        } catch {
          return { ok: false };
        }
        if (mine !== token || !want) return { ok: false };
      }
      const started = await beginRecognition(speechCtor, mine);
      if (!started.ok) releaseStream();
      return started;
    }

    async function setMic(on) {
      if (on && (live || hostPending)) return;
      const mine = ++token;
      if (!on) {
        want = false;
        live = false;
        capture = null;
        hostPending = false;
        stopRecognition();
        releaseStream();
        setReason("");
        label();
        publish(false);
        return;
      }
      want = true;
      capture = null;
      setReason("");
      label();
      const started = await openWebview(mine);
      if (mine !== token || !want) {
        if (!want) {
          stopRecognition();
          releaseStream();
        }
        return;
      }
      if (started.ok) {
        capture = "webview";
        live = true;
        hostPending = false;
        setReason("");
        label();
        publish(true, "webview");
        return;
      }
      requestHost();
    }

    function onHostState(msg) {
      if (capture !== "host" && !hostPending) return;
      hostPending = false;
      if (msg && msg.live) {
        if (!want) return;
        capture = "host";
        live = true;
        setReason("");
        label();
        return;
      }
      live = false;
      capture = null;
      want = false;
      setReason(msg && msg.reason ? String(msg.reason) : "");
      label();
    }

    function noteCall(next) {
      const id = next || null;
      if (id === callId) return;
      callId = id;
      if (!id) {
        void setMic(false);
        if (wakeOn) armWake(wakeToken);
      } else {
        stopWake();
        void setMic(true);
      }
    }

    label();
    return {
      toggle() { return setMic(!live); },
      mute() { return setMic(false); },
      noteCall,
      onHostState,
      setWake,
      wakeActive() { return wakeOn; },
      blockedReason() { return reason; },
      snapshot() { return { live, want, capture, hostPending, callId, reason, wake: wakeOn && Boolean(wakeRec) }; },
    };
  }

  return { createPanelMic, matchWakePhrase, DEFAULT_WAKE_PHRASES };
});
