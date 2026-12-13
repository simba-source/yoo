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

  function createPanelMic({ post, button, warn, speechCtor, getUserMedia, uuid }) {
    let want = false;
    let live = false;
    let capture = null;
    let hostPending = false;
    let callId = null;
    let recognition = null;
    let stream = null;
    let token = 0;
    let reason = "";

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
      if (!id) void setMic(false);
      else void setMic(true);
    }

    label();
    return {
      toggle() { return setMic(!live); },
      mute() { return setMic(false); },
      noteCall,
      onHostState,
      blockedReason() { return reason; },
      snapshot() { return { live, want, capture, hostPending, callId, reason }; },
    };
  }

  return { createPanelMic };
});
