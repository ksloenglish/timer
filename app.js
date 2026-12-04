(() => {
  "use strict";

  /* ========================================================================
     Storage Keys & Defaults
     ======================================================================== */
  const SETTINGS_KEY = "kslo_timer_settings_v1";
  const RECENTS_KEY = "kslo_timer_recents_v1";
  const LAST_DURATION_KEY = "kslo_timer_last_duration_v1";
  const LAST_NAME_KEY = "kslo_timer_last_name_v1";

  const DEFAULT_SETTINGS = {
    theme: "dark",        // "dark" | "light" | "system"
    format: "auto",       // "auto" | "compact" | "full" | "tenths"
    sound: "chime",       // "chime" | "alarm-clock" | "bell" | "gentle" | "radar" | "digital" | "none"
    duration: 5,          // seconds, 0 = until stopped
    volume: 80,           // 0 - 100
    vibrate: false,       // boolean
    wakeLock: true        // boolean
  };

  const VALID_SOUNDS = new Set(["chime", "alarm-clock", "bell", "gentle", "radar", "digital", "none"]);

  /* ========================================================================
     DOM Elements
     ======================================================================== */
  const appEl = document.getElementById("app");
  const themeColorMeta = document.getElementById("theme-color-meta");
  const setupView = document.getElementById("setup-view");
  const timerView = document.getElementById("timer-view");

  const startBtn = document.getElementById("start-btn");
  const setupRepeatBtn = document.getElementById("setup-repeat-btn");
  const runningRepeatBtn = document.getElementById("running-repeat-btn");
  const repeatStatusPill = document.getElementById("repeat-status-pill");
  const repeatCountText = document.getElementById("repeat-count-text");

  const timerNameInput = document.getElementById("timer-name-input");
  const clearNameBtn = document.getElementById("clear-name-btn");
  const timerTitleWrap = document.getElementById("timer-title-wrap");
  const timerTitleDisplay = document.getElementById("timer-title-display");

  const timerDisplayContainer = document.getElementById("timer-display-container");
  const timerDisplay = document.getElementById("timer-display");
  const alarmBanner = document.getElementById("alarm-banner");
  const alarmBannerText = document.getElementById("alarm-banner-text");
  const dismissAlarmBtn = document.getElementById("dismiss-alarm-btn");

  const pauseResumeBtn = document.getElementById("pause-resume-btn");
  const pauseResumeLabel = document.getElementById("pause-resume-label");
  const pauseIcon = document.getElementById("pause-icon");
  const playIcon = document.getElementById("play-icon");
  const restartIcon = document.getElementById("restart-icon");
  const cancelBtn = document.getElementById("cancel-btn");

  const fullscreenBtn = document.getElementById("fullscreen-btn");
  const fullscreenEnterIcon = document.getElementById("fullscreen-enter-icon");
  const fullscreenExitIcon = document.getElementById("fullscreen-exit-icon");

  const settingsBtn = document.getElementById("settings-btn");
  const settingsOverlay = document.getElementById("settings-overlay");
  const settingsDoneBtn = document.getElementById("settings-done-btn");

  const settingTheme = document.getElementById("setting-theme");
  const settingFormat = document.getElementById("setting-format");
  const formatPreview = document.getElementById("format-preview");
  const settingSound = document.getElementById("setting-sound");
  const previewSoundBtn = document.getElementById("preview-sound-btn");
  const settingDuration = document.getElementById("setting-duration");
  const settingVolume = document.getElementById("setting-volume");
  const volumeValue = document.getElementById("volume-value");
  const settingVibrate = document.getElementById("setting-vibrate");
  const settingWakelock = document.getElementById("setting-wakelock");
  const wakelockStatus = document.getElementById("wakelock-status");
  const notificationsRow = document.getElementById("notifications-row");
  const notificationsStatus = document.getElementById("notifications-status");

  const recentsBtn = document.getElementById("recents-btn");
  const recentsOverlay = document.getElementById("recents-overlay");
  const recentsCloseBtn = document.getElementById("recents-close-btn");
  const recentsList = document.getElementById("recents-list");
  const recentsEmpty = document.getElementById("recents-empty");
  const clearRecentsBtn = document.getElementById("clear-recents-btn");
  const presetsGrid = document.getElementById("presets-grid");

  const copyrightYearEl = document.getElementById("copyright-year");

  /* ========================================================================
     State
     ======================================================================== */
  let settings = loadSettings();
  let recents = loadRecents();
  let repeatEnabled = false;
  let repeatCycles = 0;

  let timerState = "idle"; // "idle" | "running" | "paused" | "finished"
  let activeTimerName = "";
  let initialDurationMs = 150000; // Default 2m 30s (matches screenshot 3)
  let remainingMs = 150000;
  let endTimestamp = 0;
  let rafId = null;
  let bgIntervalId = null;
  let lastRenderedText = "";
  let lastFitPattern = "";
  let wakeLockSentinel = null;

  /* ========================================================================
     Auto-Updating Copyright Year
     ======================================================================== */
  function updateCopyrightYear() {
    if (copyrightYearEl) {
      copyrightYearEl.textContent = String(new Date().getFullYear());
    }
  }
  updateCopyrightYear();
  document.addEventListener("visibilitychange", updateCopyrightYear);

  /* ========================================================================
     Persistence Helpers
     ======================================================================== */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const merged = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
      if (!VALID_SOUNDS.has(merged.sound)) merged.sound = "alarm-clock";
      return merged;
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  }

  function loadRecents() {
    try {
      const raw = localStorage.getItem(RECENTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((item) => {
          if (typeof item === "number" && Number.isFinite(item) && item > 0) {
            return { seconds: item, name: "" };
          }
          if (item && typeof item === "object" && Number.isFinite(item.seconds) && item.seconds > 0) {
            return {
              seconds: Math.round(item.seconds),
              name: typeof item.name === "string" ? item.name.trim().slice(0, 80) : ""
            };
          }
          return null;
        })
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  function saveRecents() {
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(recents));
    } catch {
      // Ignore
    }
  }

  function addRecent(totalSeconds, name = "") {
    if (!totalSeconds || totalSeconds <= 0) return;
    const cleanName = (name || "").trim().slice(0, 80);
    const dedupKey = `${totalSeconds}|${cleanName.toLowerCase()}`;
    recents = [
      { seconds: totalSeconds, name: cleanName },
      ...recents.filter((item) => `${item.seconds}|${(item.name || "").toLowerCase()}` !== dedupKey)
    ].slice(0, 8);
    saveRecents();
    renderRecents();
  }

  function loadLastName() {
    try {
      return (localStorage.getItem(LAST_NAME_KEY) || "").slice(0, 80);
    } catch {
      return "";
    }
  }

  function saveLastName(name) {
    try {
      localStorage.setItem(LAST_NAME_KEY, (name || "").slice(0, 80));
    } catch {
      // Ignore
    }
  }

  function loadLastDuration() {
    try {
      const raw = localStorage.getItem(LAST_DURATION_KEY);
      if (!raw) return 150; // 2 min 30 sec default
      const val = parseInt(raw, 10);
      return Number.isFinite(val) && val >= 0 ? val : 150;
    } catch {
      return 150;
    }
  }

  function saveLastDuration(totalSeconds) {
    try {
      localStorage.setItem(LAST_DURATION_KEY, String(totalSeconds));
    } catch {
      // Ignore
    }
  }

  /* ========================================================================
     Theme Management
     ======================================================================== */
  const systemDarkQuery = window.matchMedia("(prefers-color-scheme: dark)");

  function applyTheme() {
    let resolved = settings.theme;
    if (resolved === "system") {
      resolved = systemDarkQuery.matches ? "dark" : "light";
    }
    document.documentElement.setAttribute("data-theme", resolved);
    if (themeColorMeta) {
      themeColorMeta.setAttribute("content", resolved === "dark" ? "#000000" : "#ffffff");
    }
  }

  systemDarkQuery.addEventListener("change", () => {
    if (settings.theme === "system") applyTheme();
  });

  /* ========================================================================
     Web Audio API Alarm Synthesizer
     ======================================================================== */
  class AlarmPlayer {
    constructor() {
      this.ctx = null;
      this.noiseBuffer = null;
      this.loopTimer = null;
      this.stopTimer = null;
      this.previewStopTimer = null;
      this.vibrateTimer = null;
      this.isPlaying = false;
      this.activeNodes = [];
      this.activeOutputs = [];
      this.audioUnlocked = false;
      this.alarmClockAudio = new Audio("assets/alarm-clock.mp3");
      this.alarmClockAudio.preload = "auto";
    }

    ensureContext() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    getNoiseBuffer(ctx) {
      if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
        return this.noiseBuffer;
      }
      const length = Math.floor(ctx.sampleRate * 0.5);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    }

    unlock() {
      const ctx = this.ensureContext();
      if (ctx) {
        try {
          const buffer = ctx.createBuffer(1, 1, 22050);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          source.start(0);
        } catch {
          // Ignore
        }
      }
      // Prime HTML5 audio element on first user gesture (for iOS/iPadOS Safari)
      if (!this.audioUnlocked && this.alarmClockAudio) {
        this.audioUnlocked = true;
        try {
          const prevMuted = this.alarmClockAudio.muted;
          this.alarmClockAudio.muted = true;
          const p = this.alarmClockAudio.play();
          if (p && typeof p.then === "function") {
            p.then(() => {
              this.alarmClockAudio.pause();
              this.alarmClockAudio.currentTime = 0;
              this.alarmClockAudio.muted = prevMuted;
            }).catch(() => {
              this.alarmClockAudio.muted = prevMuted;
            });
          } else {
            this.alarmClockAudio.pause();
            this.alarmClockAudio.currentTime = 0;
            this.alarmClockAudio.muted = prevMuted;
          }
        } catch {
          // Ignore
        }
      }
    }

    playAlarmClockAudio(volumePct, { loop = false, maxDurationMs = 0 } = {}) {
      if (volumePct <= 0) return true;
      const audio = this.alarmClockAudio;
      if (!audio) return false;
      try {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
        audio.loop = Boolean(loop);
        audio.volume = Math.max(0, Math.min(1, volumePct / 100));
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            // Fallback to synthesized mechanical bell if MP3 playback fails
            this.playPattern("alarm-clock", volumePct);
          });
        }
        if (maxDurationMs > 0) {
          if (this.previewStopTimer) clearTimeout(this.previewStopTimer);
          this.previewStopTimer = window.setTimeout(() => {
            this.stopAlarmClockAudio();
          }, maxDurationMs);
        }
        return true;
      } catch {
        return false;
      }
    }

    stopAlarmClockAudio() {
      if (this.previewStopTimer) {
        clearTimeout(this.previewStopTimer);
        this.previewStopTimer = null;
      }
      if (this.alarmClockAudio) {
        try {
          this.alarmClockAudio.pause();
          this.alarmClockAudio.currentTime = 0;
          this.alarmClockAudio.loop = false;
        } catch {
          // Ignore
        }
      }
    }

    playPattern(soundName, volumePct) {
      if (soundName === "none" || volumePct <= 0) return;
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const vol = Math.max(0.001, Math.min(1, volumePct / 100));

      const playTone = (freq, startOffset, duration, type = "sine", gainScale = 0.45) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);

        const peak = Math.max(0.001, vol * gainScale);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.linearRampToValueAtTime(peak, now + startOffset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.04);
        this.activeNodes.push(osc);
      };

      switch (soundName) {
        case "chime":
          // Bright harmonic chime triad
          playTone(523.25, 0.0, 0.75, "sine", 0.36);   // C5
          playTone(659.25, 0.13, 0.75, "sine", 0.34);  // E5
          playTone(783.99, 0.26, 0.85, "sine", 0.34);  // G5
          playTone(1046.5, 0.39, 1.05, "triangle", 0.28); // C6
          break;

        case "alarm-clock": {
          // Traditional wall-mounted mechanical 6-inch electric school corridor bell
          // Persistent steel gong modes + FM metallic clang + 26 Hz solenoid striker + hallway reflections
          const ringDur = 2.15;
          const tailDur = 0.95;
          const totalDur = ringDur + tailDur;
          const noiseBuf = this.getNoiseBuffer(ctx);

          const masterOut = ctx.createGain();
          masterOut.gain.setValueAtTime(vol * 0.72, now);

          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -12;
          comp.knee.value = 16;
          comp.ratio.value = 4.5;
          comp.attack.value = 0.002;
          comp.release.value = 0.1;

          // Subtle school hallway early reflections
          const dryGain = ctx.createGain();
          dryGain.gain.value = 0.82;
          const wetGain = ctx.createGain();
          wetGain.gain.value = 0.28;
          const hallFilter = ctx.createBiquadFilter();
          hallFilter.type = "lowpass";
          hallFilter.frequency.value = 3200;

          const delayA = ctx.createDelay(0.1);
          delayA.delayTime.value = 0.019;
          const delayB = ctx.createDelay(0.1);
          delayB.delayTime.value = 0.043;

          masterOut.connect(comp);
          comp.connect(dryGain);
          dryGain.connect(ctx.destination);

          comp.connect(delayA);
          comp.connect(delayB);
          delayA.connect(hallFilter);
          delayB.connect(hallFilter);
          hallFilter.connect(wetGain);
          wetGain.connect(ctx.destination);
          this.activeOutputs.push(masterOut, dryGain, wetGain);

          // Continuous gong body envelope (sustained while solenoid hammers, rings out naturally on release)
          const gongEnv = ctx.createGain();
          gongEnv.gain.setValueAtTime(0.0001, now);
          gongEnv.gain.linearRampToValueAtTime(0.88, now + 0.025);
          gongEnv.gain.setValueAtTime(0.92, now + ringDur);
          gongEnv.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

          // 26 Hz solenoid striker amplitude modulation on the gong body
          const modGain = ctx.createGain();
          modGain.gain.setValueAtTime(0.76, now);
          const lfo = ctx.createOscillator();
          lfo.type = "triangle";
          lfo.frequency.setValueAtTime(26.5, now);
          const lfoDepth = ctx.createGain();
          lfoDepth.gain.setValueAtTime(0.24, now);
          lfoDepth.gain.setValueAtTime(0.24, now + ringDur - 0.02);
          lfoDepth.gain.linearRampToValueAtTime(0.0, now + ringDur + 0.05);
          lfo.connect(lfoDepth);
          lfoDepth.connect(modGain.gain);
          lfo.start(now);
          lfo.stop(now + ringDur + 0.08);
          this.activeNodes.push(lfo);

          // Warm steel gong tonal shaping
          const gongTone = ctx.createBiquadFilter();
          gongTone.type = "highshelf";
          gongTone.frequency.value = 4600;
          gongTone.gain.value = -5;

          gongEnv.connect(modGain);
          modGain.connect(gongTone);
          gongTone.connect(masterOut);

          // 6-inch stamped steel gong inharmonic modes + subtle FM metallic shimmer
          const gongModes = [
            { freq: 672, weight: 0.24, fmDepth: 34 },
            { freq: 1086, weight: 0.21, fmDepth: 52 },
            { freq: 1592, weight: 0.17, fmDepth: 68 },
            { freq: 2235, weight: 0.13, fmDepth: 80 },
            { freq: 3110, weight: 0.075, fmDepth: 90 },
            { freq: 4190, weight: 0.04, fmDepth: 70 }
          ];

          for (const m of gongModes) {
            const carrier = ctx.createOscillator();
            carrier.type = "sine";
            carrier.frequency.setValueAtTime(m.freq, now);

            // Inharmonic FM modulator gives authentic clangorous steel-dome texture
            const modOsc = ctx.createOscillator();
            modOsc.type = "sine";
            modOsc.frequency.setValueAtTime(m.freq * 1.4142, now);
            const fmGain = ctx.createGain();
            fmGain.gain.setValueAtTime(m.fmDepth, now);
            fmGain.gain.setValueAtTime(m.fmDepth, now + ringDur);
            fmGain.gain.exponentialRampToValueAtTime(1.0, now + totalDur);
            modOsc.connect(fmGain);
            fmGain.connect(carrier.frequency);

            const modeGain = ctx.createGain();
            modeGain.gain.setValueAtTime(m.weight, now);
            // Higher modes decay faster during release tail
            const tailRatio = m.freq > 2000 ? 0.55 : 0.9;
            modeGain.gain.setValueAtTime(m.weight, now + ringDur);
            modeGain.gain.exponentialRampToValueAtTime(0.0005, now + ringDur + tailDur * tailRatio);

            carrier.connect(modeGain);
            modeGain.connect(gongEnv);

            carrier.start(now);
            modOsc.start(now);
            carrier.stop(now + totalDur + 0.05);
            modOsc.stop(now + totalDur + 0.05);
            this.activeNodes.push(carrier, modOsc);
          }

          // Mechanical metal striker hammering the rim of the steel dome at ~26.5 Hz
          const strikeInterval = 1 / 26.5;
          const strikeCount = Math.floor(ringDur / strikeInterval);
          for (let i = 0; i < strikeCount; i++) {
            const jitter = i === 0 ? 0 : (Math.random() - 0.5) * 0.003;
            const t = now + i * strikeInterval + jitter;

            const clickSrc = ctx.createBufferSource();
            clickSrc.buffer = noiseBuf;
            const clickBp = ctx.createBiquadFilter();
            clickBp.type = "bandpass";
            clickBp.frequency.setValueAtTime(2750 + (Math.random() - 0.5) * 320, t);
            clickBp.Q.setValueAtTime(2.8, t);

            const clickGain = ctx.createGain();
            const amp = 0.24 * (0.82 + Math.random() * 0.34);
            clickGain.gain.setValueAtTime(0.0001, t);
            clickGain.gain.linearRampToValueAtTime(amp, t + 0.0015);
            clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);

            clickSrc.connect(clickBp);
            clickBp.connect(clickGain);
            clickGain.connect(masterOut);

            clickSrc.start(t, Math.random() * 0.2, 0.02);
            this.activeNodes.push(clickSrc);
          }
          break;
        }

        case "bell":
          // Resonant metallic bell
          playTone(880, 0.0, 1.25, "sine", 0.42);
          playTone(1760, 0.0, 0.85, "sine", 0.16);
          playTone(2637, 0.0, 0.55, "sine", 0.08);
          playTone(880, 0.65, 1.1, "sine", 0.36);
          playTone(1760, 0.65, 0.7, "sine", 0.14);
          break;

        case "digital":
          // Classic 4-beep electronic timer
          for (let i = 0; i < 4; i++) {
            playTone(1760, i * 0.15, 0.09, "square", 0.16);
          }
          break;

        case "gentle":
          // Warm soft chord swell
          playTone(440.0, 0.0, 1.35, "sine", 0.24);
          playTone(554.37, 0.05, 1.3, "sine", 0.2);
          playTone(659.25, 0.1, 1.25, "sine", 0.2);
          break;

        case "radar":
          // Crisp repeating radar pulse
          playTone(987.77, 0.0, 0.18, "triangle", 0.34);
          playTone(1318.5, 0.19, 0.18, "triangle", 0.34);
          playTone(987.77, 0.38, 0.18, "triangle", 0.34);
          playTone(1318.5, 0.57, 0.28, "triangle", 0.36);
          break;

        default:
          playTone(784, 0.0, 0.6, "sine", 0.35);
      }
    }

    preview(soundName, volumePct) {
      this.stop();
      if (soundName === "alarm-clock") {
        if (this.playAlarmClockAudio(volumePct, { loop: false, maxDurationMs: 3200 })) return;
      }
      this.playPattern(soundName, volumePct);
    }

    playShortPing(soundName, volumePct) {
      // Used when repeat mode cycles automatically
      if (soundName === "alarm-clock") {
        this.playAlarmClockAudio(volumePct, { loop: false, maxDurationMs: 2200 });
      } else {
        this.playPattern(soundName, volumePct);
      }
      if (settings.vibrate && "vibrate" in navigator) {
        try {
          navigator.vibrate([180, 80, 180]);
        } catch {
          // Ignore
        }
      }
    }

    start(soundName, volumePct, durationSeconds, onAutoStop) {
      this.stop();
      this.isPlaying = true;

      if (soundName === "alarm-clock") {
        const played = this.playAlarmClockAudio(volumePct, { loop: true });
        if (settings.vibrate && "vibrate" in navigator) {
          try {
            navigator.vibrate([400, 200, 400]);
          } catch {
            // Ignore
          }
        }
        if (played) {
          if (durationSeconds > 0) {
            this.stopTimer = window.setTimeout(() => {
              this.stop();
              if (typeof onAutoStop === "function") onAutoStop();
            }, durationSeconds * 1000);
          }
          return;
        }
      }

      const intervalMs =
        soundName === "alarm-clock"
          ? 3600
          : soundName === "digital"
          ? 1100
          : soundName === "radar"
          ? 1200
          : 1650;

      const triggerOnce = () => {
        if (!this.isPlaying) return;
        this.playPattern(soundName, volumePct);
        if (settings.vibrate && "vibrate" in navigator) {
          try {
            navigator.vibrate([260, 140, 260]);
          } catch {
            // Ignore
          }
        }
      };

      triggerOnce();
      this.loopTimer = window.setInterval(triggerOnce, intervalMs);

      if (durationSeconds > 0) {
        this.stopTimer = window.setTimeout(() => {
          this.stop();
          if (typeof onAutoStop === "function") onAutoStop();
        }, durationSeconds * 1000);
      }
    }

    stop() {
      this.isPlaying = false;
      this.stopAlarmClockAudio();
      if (this.loopTimer) {
        clearInterval(this.loopTimer);
        this.loopTimer = null;
      }
      if (this.stopTimer) {
        clearTimeout(this.stopTimer);
        this.stopTimer = null;
      }
      if (this.vibrateTimer) {
        clearInterval(this.vibrateTimer);
        this.vibrateTimer = null;
      }
      if ("vibrate" in navigator) {
        try {
          navigator.vibrate(0);
        } catch {
          // Ignore
        }
      }
      for (const node of this.activeNodes) {
        try {
          node.stop();
        } catch {
          // Already stopped
        }
      }
      this.activeNodes = [];
      for (const out of this.activeOutputs) {
        try {
          out.disconnect();
        } catch {
          // Already disconnected
        }
      }
      this.activeOutputs = [];
    }
  }

  const alarmPlayer = new AlarmPlayer();

  /* ========================================================================
     Dual-Ergonomics Wheel Column (Touch Drag + Mouse Wheel + Click + Type)
     ======================================================================== */
  class WheelColumn {
    constructor(columnEl, initialValue, onChange) {
      this.columnEl = columnEl;
      this.unit = columnEl.dataset.unit;
      this.min = parseInt(columnEl.dataset.min, 10) || 0;
      this.max = parseInt(columnEl.dataset.max, 10) || 59;
      this.onChange = onChange;

      this.viewport = columnEl.querySelector(".wheel-viewport");
      this.track = columnEl.querySelector(".wheel-track");
      this.input = columnEl.querySelector(".direct-input");
      this.upBtn = columnEl.querySelector(".picker-step-up");
      this.downBtn = columnEl.querySelector(".picker-step-down");

      this.value = this.clamp(initialValue);
      this.offset = 0; // current visual index (float during drag/momentum)
      this.rowHeight = this.readRowHeight();

      this.isDragging = false;
      this.pointerId = null;
      this.dragStartY = 0;
      this.dragStartOffset = 0;
      this.lastPointerY = 0;
      this.lastPointerTime = 0;
      this.velocity = 0;
      this.movedDistance = 0;
      this.animRaf = null;
      this.wheelAccum = 0;
      this.wheelResetTimer = null;
      this.holdTimer = null;
      this.holdInterval = null;

      this.items = [];
      this.buildItems();
      this.setValue(this.value, false);
      this.bindEvents();
    }

    readRowHeight() {
      const val = getComputedStyle(document.documentElement).getPropertyValue("--picker-row-h");
      const parsed = parseFloat(val);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 48;
    }

    clamp(v) {
      return Math.max(this.min, Math.min(this.max, Math.round(v)));
    }

    buildItems() {
      const frag = document.createDocumentFragment();
      this.items = [];
      for (let i = this.min; i <= this.max; i++) {
        const div = document.createElement("div");
        div.className = "wheel-item";
        div.dataset.value = String(i);
        div.textContent = String(i);
        frag.appendChild(div);
        this.items.push(div);
      }
      this.track.innerHTML = "";
      this.track.appendChild(frag);
    }

    refreshMetrics() {
      this.rowHeight = this.readRowHeight();
      this.renderOffset(this.offset);
    }

    renderOffset(floatVal) {
      this.offset = Math.max(this.min - 0.6, Math.min(this.max + 0.6, floatVal));
      // Center row is index 2 of 5 visible rows
      const y = (2 - (this.offset - this.min)) * this.rowHeight;
      this.track.style.transform = `translate3d(0, ${y}px, 0)`;

      const nearest = this.clamp(this.offset);
      for (let i = 0; i < this.items.length; i++) {
        const val = this.min + i;
        const dist = Math.abs(val - nearest);
        const el = this.items[i];
        el.classList.toggle("is-selected", dist === 0);
        el.classList.toggle("is-near", dist === 1);
      }
    }

    setValue(newVal, animate = true, notify = true) {
      const clamped = this.clamp(newVal);
      const changed = clamped !== this.value;
      this.value = clamped;
      this.viewport.setAttribute("aria-valuenow", String(clamped));

      if (this.animRaf) {
        cancelAnimationFrame(this.animRaf);
        this.animRaf = null;
      }

      if (!animate) {
        this.renderOffset(clamped);
      } else {
        this.animateTo(clamped);
      }

      if (changed && notify && typeof this.onChange === "function") {
        this.onChange(clamped);
      }
    }

    step(delta) {
      this.setValue(this.value + delta, true, true);
    }

    animateTo(targetVal) {
      const startVal = this.offset;
      const diff = targetVal - startVal;
      if (Math.abs(diff) < 0.005) {
        this.renderOffset(targetVal);
        return;
      }
      const duration = Math.min(260, Math.max(110, Math.abs(diff) * 45));
      const startTime = performance.now();

      const tick = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        this.renderOffset(startVal + diff * eased);
        if (t < 1) {
          this.animRaf = requestAnimationFrame(tick);
        } else {
          this.animRaf = null;
          this.renderOffset(targetVal);
        }
      };
      this.animRaf = requestAnimationFrame(tick);
    }

    startMomentum(initialVelocity) {
      if (this.animRaf) cancelAnimationFrame(this.animRaf);
      let vel = initialVelocity; // rows per ms
      let lastTime = performance.now();

      const glide = (now) => {
        const dt = Math.min(32, now - lastTime);
        lastTime = now;

        const nextOffset = this.offset + vel * dt;
        vel *= Math.pow(0.92, dt / 16);

        if (nextOffset < this.min || nextOffset > this.max) {
          const bound = this.clamp(nextOffset);
          this.setValue(bound, true, true);
          return;
        }

        this.renderOffset(nextOffset);
        const liveNearest = this.clamp(nextOffset);
        if (liveNearest !== this.value) {
          this.value = liveNearest;
          this.viewport.setAttribute("aria-valuenow", String(liveNearest));
          if (typeof this.onChange === "function") this.onChange(liveNearest);
        }

        if (Math.abs(vel) > 0.0025) {
          this.animRaf = requestAnimationFrame(glide);
        } else {
          this.setValue(this.clamp(this.offset), true, true);
        }
      };

      this.animRaf = requestAnimationFrame(glide);
    }

    openDirectInput(seedChar = null) {
      this.columnEl.classList.add("is-editing");
      this.input.value = seedChar !== null ? seedChar : String(this.value);
      this.input.focus();
      if (seedChar === null) {
        this.input.select();
      } else {
        this.input.setSelectionRange(this.input.value.length, this.input.value.length);
      }
    }

    commitDirectInput(moveFocusDir = 0) {
      if (!this.columnEl.classList.contains("is-editing")) return;
      const raw = this.input.value.replace(/\D/g, "");
      if (raw !== "") {
        const parsed = parseInt(raw, 10);
        if (Number.isFinite(parsed)) {
          this.setValue(parsed, false, true);
        }
      }
      this.columnEl.classList.remove("is-editing");
      this.input.blur();

      if (moveFocusDir !== 0) {
        const cols = Array.from(document.querySelectorAll(".picker-column"));
        const idx = cols.indexOf(this.columnEl);
        const nextCol = cols[idx + moveFocusDir];
        if (nextCol) {
          const vp = nextCol.querySelector(".wheel-viewport");
          if (vp) vp.focus();
        }
      }
    }

    cancelDirectInput() {
      if (!this.columnEl.classList.contains("is-editing")) return;
      this.columnEl.classList.remove("is-editing");
      this.input.blur();
      this.viewport.focus();
    }

    bindEvents() {
      // Pointer drag & click-to-select / click-to-type
      this.viewport.addEventListener("pointerdown", (e) => {
        if (e.target === this.input) return;
        if (e.button !== 0 && e.pointerType === "mouse") return;

        if (this.animRaf) {
          cancelAnimationFrame(this.animRaf);
          this.animRaf = null;
        }

        this.isDragging = true;
        this.pointerId = e.pointerId;
        this.dragStartY = e.clientY;
        this.dragStartOffset = this.offset;
        this.lastPointerY = e.clientY;
        this.lastPointerTime = performance.now();
        this.velocity = 0;
        this.movedDistance = 0;

        this.viewport.classList.add("is-dragging");
        try {
          this.viewport.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      });

      this.viewport.addEventListener("pointermove", (e) => {
        if (!this.isDragging || e.pointerId !== this.pointerId) return;
        const now = performance.now();
        const dy = e.clientY - this.dragStartY;
        this.movedDistance = Math.max(this.movedDistance, Math.abs(dy));

        const deltaRows = -dy / this.rowHeight;
        this.renderOffset(this.dragStartOffset + deltaRows);

        const dt = Math.max(1, now - this.lastPointerTime);
        const stepRows = -(e.clientY - this.lastPointerY) / this.rowHeight;
        this.velocity = 0.7 * (stepRows / dt) + 0.3 * this.velocity;

        this.lastPointerY = e.clientY;
        this.lastPointerTime = now;

        const liveNearest = this.clamp(this.offset);
        if (liveNearest !== this.value) {
          this.value = liveNearest;
          this.viewport.setAttribute("aria-valuenow", String(liveNearest));
          if (typeof this.onChange === "function") this.onChange(liveNearest);
        }
      });

      const endDrag = (e) => {
        if (!this.isDragging || e.pointerId !== this.pointerId) return;
        this.isDragging = false;
        this.viewport.classList.remove("is-dragging");
        try {
          this.viewport.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }

        // Distinguish click/tap vs drag
        if (this.movedDistance < 6) {
          const rect = this.viewport.getBoundingClientRect();
          const clickY = e.clientY - rect.top;
          const rowIndexFromTop = Math.floor(clickY / this.rowHeight); // 0..4, center = 2
          const deltaFromCenter = rowIndexFromTop - 2;

          if (deltaFromCenter === 0) {
            this.openDirectInput();
          } else {
            this.setValue(this.value + deltaFromCenter, true, true);
          }
          return;
        }

        const timeSinceLastMove = performance.now() - this.lastPointerTime;
        if (timeSinceLastMove < 80 && Math.abs(this.velocity) > 0.008) {
          this.startMomentum(this.velocity);
        } else {
          this.setValue(this.clamp(this.offset), true, true);
        }
      };

      this.viewport.addEventListener("pointerup", endDrag);
      this.viewport.addEventListener("pointercancel", endDrag);

      // Desktop mouse wheel / trackpad scroll
      this.columnEl.addEventListener(
        "wheel",
        (e) => {
          if (this.columnEl.classList.contains("is-editing")) return;
          e.preventDefault();
          let delta = e.deltaY;
          if (e.deltaMode === 1) delta *= 32;
          else if (e.deltaMode === 2) delta *= 240;

          this.wheelAccum += delta;
          const threshold = 42;
          if (Math.abs(this.wheelAccum) >= threshold) {
            const steps = Math.trunc(this.wheelAccum / threshold);
            this.wheelAccum -= steps * threshold;
            this.setValue(this.value + steps, true, true);
          }

          clearTimeout(this.wheelResetTimer);
          this.wheelResetTimer = setTimeout(() => {
            this.wheelAccum = 0;
          }, 160);
        },
        { passive: false }
      );

      // Keyboard navigation when viewport is focused
      this.viewport.addEventListener("keydown", (e) => {
        if (this.columnEl.classList.contains("is-editing")) return;

        if (e.key === "ArrowUp") {
          e.preventDefault();
          this.step(-1);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          this.step(1);
        } else if (e.key === "PageUp") {
          e.preventDefault();
          this.step(-5);
        } else if (e.key === "PageDown") {
          e.preventDefault();
          this.step(5);
        } else if (e.key === "Home") {
          e.preventDefault();
          this.setValue(this.min, true, true);
        } else if (e.key === "End") {
          e.preventDefault();
          this.setValue(this.max, true, true);
        } else if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          this.openDirectInput(e.key);
        } else if (e.key === "Enter") {
          e.preventDefault();
          startTimerFromSetup();
        }
      });

      // Direct keyboard input handlers
      this.input.addEventListener("input", () => {
        this.input.value = this.input.value.replace(/\D/g, "").slice(0, 2);
      });

      this.input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          this.commitDirectInput(0);
          this.viewport.focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          this.cancelDirectInput();
        } else if (e.key === "Tab") {
          e.preventDefault();
          this.commitDirectInput(e.shiftKey ? -1 : 1);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          this.commitDirectInput(0);
          this.step(-1);
          this.viewport.focus();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          this.commitDirectInput(0);
          this.step(1);
          this.viewport.focus();
        }
      });

      this.input.addEventListener("blur", () => {
        this.commitDirectInput(0);
      });

      // Desktop hover stepper buttons with press-and-hold repeat
      const bindHoldButton = (btn, delta) => {
        if (!btn) return;
        const stopHold = () => {
          clearTimeout(this.holdTimer);
          clearInterval(this.holdInterval);
        };
        btn.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          this.step(delta);
          stopHold();
          this.holdTimer = setTimeout(() => {
            this.holdInterval = setInterval(() => this.step(delta), 85);
          }, 360);
        });
        btn.addEventListener("pointerup", stopHold);
        btn.addEventListener("pointerleave", stopHold);
        btn.addEventListener("pointercancel", stopHold);
      };

      bindHoldButton(this.upBtn, -1);
      bindHoldButton(this.downBtn, 1);
    }
  }

  /* ========================================================================
     Initialize Wheel Columns
     ======================================================================== */
  const initialTotalSec = loadLastDuration();
  const initH = Math.floor(initialTotalSec / 3600);
  const initM = Math.floor((initialTotalSec % 3600) / 60);
  const initS = initialTotalSec % 60;

  const columnElements = {
    hours: document.querySelector('.picker-column[data-unit="hours"]'),
    minutes: document.querySelector('.picker-column[data-unit="minutes"]'),
    seconds: document.querySelector('.picker-column[data-unit="seconds"]')
  };

  function getSelectedTotalSeconds() {
    return (
      wheelColumns.hours.value * 3600 +
      wheelColumns.minutes.value * 60 +
      wheelColumns.seconds.value
    );
  }

  function syncStartButtonState() {
    const total = getSelectedTotalSeconds();
    startBtn.classList.toggle("is-zero", total <= 0);
    saveLastDuration(total);
  }

  const wheelColumns = {
    hours: new WheelColumn(columnElements.hours, initH, syncStartButtonState),
    minutes: new WheelColumn(columnElements.minutes, initM, syncStartButtonState),
    seconds: new WheelColumn(columnElements.seconds, initS, syncStartButtonState)
  };

  function setPickerSeconds(totalSeconds, animate = true) {
    const clamped = Math.max(0, Math.min(99 * 3600 + 59 * 60 + 59, Math.round(totalSeconds)));
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
    wheelColumns.hours.setValue(h, animate, false);
    wheelColumns.minutes.setValue(m, animate, false);
    wheelColumns.seconds.setValue(s, animate, false);
    syncStartButtonState();
  }

  syncStartButtonState();

  /* ========================================================================
     Time Formatting & Maximum-Width Dynamic Text Fitting
     ======================================================================== */
  function formatTimeString(ms, formatMode) {
    const safeMs = Math.max(0, ms);
    const pad2 = (n) => String(n).padStart(2, "0");

    if (formatMode === "tenths") {
      const totalTenths = Math.ceil(safeMs / 100);
      const tenths = totalTenths % 10;
      const totalSec = Math.floor(totalTenths / 10);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      if (h > 0) {
        return `${pad2(h)}:${pad2(m)}:${pad2(s)}.${tenths}`;
      }
      return `${pad2(m)}:${pad2(s)}.${tenths}`;
    }

    const totalSec = Math.ceil(safeMs / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;

    if (formatMode === "full") {
      return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
    }

    if (formatMode === "compact") {
      if (h > 0) return `${h}:${pad2(m)}:${pad2(s)}`;
      return `${m}:${pad2(s)}`;
    }

    // "auto" (default, matches screenshots 1 & 2)
    if (h > 0) {
      return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
    }
    return `${pad2(m)}:${pad2(s)}`;
  }

  function renderDisplayMarkup(timeStr) {
    let html = "";
    for (const ch of timeStr) {
      if (ch === ":") {
        html += '<span class="t-colon" aria-hidden="true"></span>';
      } else if (ch === ".") {
        html += '<span class="t-dot">.</span>';
      } else {
        html += `<span class="t-digit">${ch}</span>`;
      }
    }
    return html;
  }

  // Hidden offscreen measurer for exact edge-to-edge font sizing
  const measurer = document.createElement("div");
  measurer.className = "timer-display";
  measurer.setAttribute("aria-hidden", "true");
  measurer.style.position = "fixed";
  measurer.style.left = "-9999px";
  measurer.style.top = "-9999px";
  measurer.style.visibility = "hidden";
  measurer.style.pointerEvents = "none";
  measurer.style.fontSize = "100px";
  document.body.appendChild(measurer);

  function fitTimerDisplay(timeStr, force = false) {
    if (timerView.hidden) return;
    const containerRect = timerDisplayContainer.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) return;

    // Replace all digits with '8' so font size stays locked as digits tick
    const pattern = timeStr.replace(/\d/g, "8");
    const fitKey = `${pattern}|${Math.round(containerRect.width)}|${Math.round(containerRect.height)}`;
    if (!force && fitKey === lastFitPattern) return;
    lastFitPattern = fitKey;

    measurer.innerHTML = renderDisplayMarkup(pattern);
    const measuredRect = measurer.getBoundingClientRect();
    if (measuredRect.width <= 0 || measuredRect.height <= 0) return;

    const targetWidth = containerRect.width * 0.96;
    const targetHeight = containerRect.height * 0.9;

    const scaleByWidth = targetWidth / measuredRect.width;
    const scaleByHeight = targetHeight / measuredRect.height;
    const bestFontSize = Math.max(36, Math.floor(100 * Math.min(scaleByWidth, scaleByHeight)));

    timerDisplay.style.fontSize = `${bestFontSize}px`;
  }

  function updateTimerDisplay(ms, forceFit = false) {
    const formatted = formatTimeString(ms, settings.format);
    if (formatted !== lastRenderedText || forceFit) {
      lastRenderedText = formatted;
      timerDisplay.innerHTML = renderDisplayMarkup(formatted);
      timerDisplay.setAttribute("aria-label", formatted);
      fitTimerDisplay(formatted, forceFit);

      const namePrefix = activeTimerName ? ` · ${activeTimerName}` : "";
      if (timerState === "running") {
        document.title = `${formatted}${namePrefix} — K S Lo English`;
      } else if (timerState === "paused") {
        document.title = `${formatted} (Paused)${namePrefix} — K S Lo English`;
      } else if (timerState === "finished") {
        document.title = activeTimerName
          ? `Time's Up! · ${activeTimerName} — K S Lo English`
          : `Time's Up! — K S Lo English`;
      }
    }
  }

  const resizeObserver = new ResizeObserver(() => {
    Object.values(wheelColumns).forEach((col) => col.refreshMetrics());
    if (!timerView.hidden) {
      fitTimerDisplay(lastRenderedText || formatTimeString(remainingMs, settings.format), true);
    }
  });
  resizeObserver.observe(appEl);

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (!timerView.hidden) {
        fitTimerDisplay(lastRenderedText || formatTimeString(remainingMs, settings.format), true);
      }
    });
  }

  /* ========================================================================
     Screen Wake Lock API
     ======================================================================== */
  async function requestWakeLock() {
    if (!settings.wakeLock || !("wakeLock" in navigator) || timerState !== "running") return;
    try {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
      wakeLockSentinel.addEventListener("release", () => {
        wakeLockSentinel = null;
      });
    } catch {
      // Ignore (e.g. low battery or unsupported browser context)
    }
  }

  async function releaseWakeLock() {
    if (!wakeLockSentinel) return;
    try {
      await wakeLockSentinel.release();
    } catch {
      // Ignore
    }
    wakeLockSentinel = null;
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && timerState === "running") {
      requestWakeLock();
    }
  });

  /* ========================================================================
     Browser Notifications
     ======================================================================== */
  function updateNotificationsUI() {
    if (!("Notification" in window)) {
      notificationsStatus.textContent = "Unsupported";
      return;
    }
    const perm = Notification.permission;
    if (perm === "granted") {
      notificationsStatus.textContent = "Allowed";
    } else if (perm === "denied") {
      notificationsStatus.textContent = "Blocked";
    } else {
      notificationsStatus.textContent = "Ask";
    }
  }

  function sendFinishedNotification() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    if (document.visibilityState === "visible") return;
    try {
      const title = activeTimerName
        ? `${activeTimerName} — Time's Up!`
        : "Timer Finished — K S Lo English";
      const body = activeTimerName
        ? `Your "${activeTimerName}" (${formatHumanDuration(Math.round(initialDurationMs / 1000))}) countdown is complete.`
        : `Your ${formatHumanDuration(Math.round(initialDurationMs / 1000))} timer is complete.`;
      const n = new Notification(title, {
        body,
        icon: "assets/kslo-logo.png"
      });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // Ignore
    }
  }

  /* ========================================================================
     Timer Engine (Start, Pause, Resume, Repeat, Finish, Cancel)
     ======================================================================== */
  function syncRepeatUI() {
    const pressed = String(repeatEnabled);
    setupRepeatBtn.setAttribute("aria-pressed", pressed);
    runningRepeatBtn.setAttribute("aria-pressed", pressed);

    if (repeatEnabled && timerState !== "idle") {
      repeatStatusPill.hidden = false;
      repeatCountText.textContent =
        repeatCycles > 0 ? `Repeat on · #${repeatCycles + 1}` : "Repeat on";
    } else {
      repeatStatusPill.hidden = true;
    }
  }

  function syncTimerControlsUI() {
    timerDisplay.classList.toggle("is-paused", timerState === "paused");
    timerDisplay.classList.toggle("is-finished", timerState === "finished");

    pauseIcon.toggleAttribute("hidden", timerState !== "running");
    playIcon.toggleAttribute("hidden", timerState !== "paused");
    restartIcon.toggleAttribute("hidden", timerState !== "finished");

    pauseResumeBtn.classList.toggle("is-primary", timerState === "paused" || timerState === "finished");

    if (timerState === "running") {
      pauseResumeLabel.textContent = "Pause";
      pauseResumeBtn.setAttribute("aria-label", "Pause timer");
    } else if (timerState === "paused") {
      pauseResumeLabel.textContent = "Resume";
      pauseResumeBtn.setAttribute("aria-label", "Resume timer");
    } else if (timerState === "finished") {
      pauseResumeLabel.textContent = "Restart";
      pauseResumeBtn.setAttribute("aria-label", "Restart timer");
    }

    syncRepeatUI();
  }

  function switchView(viewName) {
    appEl.setAttribute("data-view", viewName);
    setupView.hidden = viewName !== "setup";
    timerView.hidden = viewName !== "timer";
    if (viewName === "timer") {
      requestAnimationFrame(() => {
        fitTimerDisplay(lastRenderedText || formatTimeString(remainingMs, settings.format), true);
      });
    } else {
      document.title = "Countdown Timer — K S Lo English";
    }
  }

  function stopTickerLoops() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (bgIntervalId) {
      clearInterval(bgIntervalId);
      bgIntervalId = null;
    }
  }

  function tickCountdown() {
    if (timerState !== "running") return;
    remainingMs = Math.max(0, endTimestamp - performance.now());
    updateTimerDisplay(remainingMs);

    if (remainingMs <= 0) {
      handleTimerFinished();
      return;
    }
    rafId = requestAnimationFrame(tickCountdown);
  }

  function startTickerLoops() {
    stopTickerLoops();
    rafId = requestAnimationFrame(tickCountdown);
    // Fallback check for background tabs where rAF is throttled
    bgIntervalId = window.setInterval(() => {
      if (timerState !== "running") return;
      remainingMs = Math.max(0, endTimestamp - performance.now());
      updateTimerDisplay(remainingMs);
      if (remainingMs <= 0) {
        handleTimerFinished();
      }
    }, 250);
  }

  function setTimerName(name) {
    const clean = (name || "").slice(0, 80);
    timerNameInput.value = clean;
    clearNameBtn.hidden = clean.trim().length === 0;
    saveLastName(clean);
  }

  function syncActiveTitleUI() {
    const hasTitle = activeTimerName.length > 0;
    timerTitleWrap.hidden = !hasTitle;
    timerTitleDisplay.textContent = activeTimerName;
    if (alarmBannerText) {
      alarmBannerText.textContent = hasTitle ? `${activeTimerName} — Time's up` : "Time's up";
    }
  }

  function startTimer(totalSeconds, nameOverride) {
    if (!totalSeconds || totalSeconds <= 0) {
      startBtn.classList.remove("shake");
      void startBtn.offsetWidth;
      startBtn.classList.add("shake");
      return;
    }

    alarmPlayer.unlock();
    alarmPlayer.stop();
    alarmBanner.hidden = true;

    activeTimerName = (nameOverride !== undefined ? nameOverride : timerNameInput.value).trim().slice(0, 80);
    initialDurationMs = totalSeconds * 1000;
    remainingMs = initialDurationMs;
    repeatCycles = 0;
    timerState = "running";
    endTimestamp = performance.now() + remainingMs;

    addRecent(totalSeconds, activeTimerName);
    lastRenderedText = "";
    lastFitPattern = "";

    syncActiveTitleUI();
    switchView("timer");
    syncTimerControlsUI();
    updateTimerDisplay(remainingMs, true);
    startTickerLoops();
    requestWakeLock();
  }

  function startTimerFromSetup() {
    // Commit any active typed input first
    Object.values(wheelColumns).forEach((col) => col.commitDirectInput(0));
    startTimer(getSelectedTotalSeconds());
  }

  function pauseTimer() {
    if (timerState !== "running") return;
    remainingMs = Math.max(0, endTimestamp - performance.now());
    timerState = "paused";
    stopTickerLoops();
    releaseWakeLock();
    syncTimerControlsUI();
    updateTimerDisplay(remainingMs);
  }

  function resumeTimer() {
    if (timerState !== "paused") return;
    alarmPlayer.unlock();
    timerState = "running";
    endTimestamp = performance.now() + remainingMs;
    syncTimerControlsUI();
    startTickerLoops();
    requestWakeLock();
  }

  function restartTimer() {
    alarmPlayer.stop();
    alarmBanner.hidden = true;
    remainingMs = initialDurationMs;
    timerState = "running";
    endTimestamp = performance.now() + remainingMs;
    lastRenderedText = "";
    syncTimerControlsUI();
    updateTimerDisplay(remainingMs, true);
    startTickerLoops();
    requestWakeLock();
  }

  function handleTimerFinished() {
    stopTickerLoops();

    if (repeatEnabled) {
      repeatCycles += 1;
      alarmPlayer.playShortPing(settings.sound, settings.volume);
      remainingMs = initialDurationMs;
      endTimestamp = performance.now() + remainingMs;
      syncRepeatUI();
      updateTimerDisplay(remainingMs);
      startTickerLoops();
      return;
    }

    timerState = "finished";
    remainingMs = 0;
    releaseWakeLock();
    syncTimerControlsUI();
    updateTimerDisplay(0, true);
    alarmBanner.hidden = false;
    sendFinishedNotification();

    alarmPlayer.start(settings.sound, settings.volume, settings.duration, () => {
      // Auto-stopped after configured duration; keep visual finished state until dismissed
      if (!alarmPlayer.isPlaying) {
        dismissAlarmBtn.textContent = "Dismiss";
      }
    });
    dismissAlarmBtn.textContent = settings.sound === "none" ? "Dismiss" : "Stop Alarm";
  }

  function dismissAlarm() {
    alarmPlayer.stop();
    alarmBanner.hidden = true;
    timerDisplay.classList.remove("is-finished");
  }

  function cancelTimer() {
    stopTickerLoops();
    alarmPlayer.stop();
    releaseWakeLock();
    alarmBanner.hidden = true;
    timerState = "idle";
    repeatCycles = 0;
    syncRepeatUI();
    switchView("setup");
  }

  function toggleRepeat() {
    repeatEnabled = !repeatEnabled;
    syncRepeatUI();
  }

  /* ========================================================================
     Recents & Presets Sheet
     ======================================================================== */
  function formatHumanDuration(totalSec) {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const parts = [];
    if (h > 0) parts.push(`${h} hr`);
    if (m > 0) parts.push(`${m} min`);
    if (s > 0 || parts.length === 0) parts.push(`${s} sec`);
    return parts.join(" ");
  }

  function renderRecents() {
    recentsList.innerHTML = "";
    const hasItems = recents.length > 0;
    recentsEmpty.hidden = hasItems;
    clearRecentsBtn.hidden = !hasItems;
    recentsList.hidden = !hasItems;

    if (!hasItems) return;

    const frag = document.createDocumentFragment();
    for (const entry of recents) {
      const sec = entry.seconds;
      const entryName = entry.name || "";

      const li = document.createElement("li");
      li.className = "recent-item";

      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "recent-load-btn";

      const topLine = document.createElement("div");
      topLine.className = "recent-top-line";

      const timeSpan = document.createElement("span");
      timeSpan.className = "recent-time";
      timeSpan.textContent = formatTimeString(sec * 1000, "auto");

      const metaSpan = document.createElement("span");
      metaSpan.className = "recent-meta";
      metaSpan.textContent = formatHumanDuration(sec);

      topLine.appendChild(timeSpan);
      topLine.appendChild(metaSpan);
      loadBtn.appendChild(topLine);

      if (entryName) {
        const nameSpan = document.createElement("span");
        nameSpan.className = "recent-name";
        nameSpan.textContent = entryName;
        loadBtn.appendChild(nameSpan);
      }

      loadBtn.addEventListener("click", () => {
        setPickerSeconds(sec, true);
        setTimerName(entryName);
        closeRecents();
      });

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "recent-play-btn";
      playBtn.setAttribute(
        "aria-label",
        entryName
          ? `Start ${entryName} (${formatHumanDuration(sec)})`
          : `Start ${formatHumanDuration(sec)} timer`
      );
      playBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path d="M7.5 4.8c0-.9.98-1.45 1.75-.98l11.2 6.8a1.15 1.15 0 0 1 0 1.96l-11.2 6.8c-.77.47-1.75-.08-1.75-.98V4.8z"></path>
        </svg>
      `;
      playBtn.addEventListener("click", () => {
        setPickerSeconds(sec, false);
        setTimerName(entryName);
        closeRecents();
        startTimer(sec, entryName);
      });

      li.appendChild(loadBtn);
      li.appendChild(playBtn);
      frag.appendChild(li);
    }
    recentsList.appendChild(frag);
  }

  function openRecents() {
    renderRecents();
    recentsOverlay.hidden = false;
    recentsBtn.setAttribute("aria-expanded", "true");
    recentsCloseBtn.focus();
  }

  function closeRecents() {
    recentsOverlay.hidden = true;
    recentsBtn.setAttribute("aria-expanded", "false");
  }

  /* ========================================================================
     Settings Modal Synchronization
     ======================================================================== */
  function updateSliderProgress() {
    const val = Number(settingVolume.value);
    settingVolume.style.setProperty("--progress", `${val}%`);
    volumeValue.textContent = `${val}%`;
  }

  function updateFormatPreview() {
    const sampleMs = 43000; // 43 seconds (matches screenshot 2's 00:43 preview!)
    formatPreview.textContent = formatTimeString(sampleMs, settings.format);
  }

  function syncSettingsControls() {
    settingTheme.value = settings.theme;
    settingFormat.value = settings.format;
    settingSound.value = settings.sound;
    settingDuration.value = String(settings.duration);
    settingVolume.value = String(settings.volume);
    settingVibrate.checked = Boolean(settings.vibrate);
    settingWakelock.checked = Boolean(settings.wakeLock);

    if (!("wakeLock" in navigator)) {
      wakelockStatus.textContent = "Not supported in this browser";
    } else {
      wakelockStatus.textContent = "Prevents sleep while timer runs";
    }

    updateSliderProgress();
    updateFormatPreview();
    updateNotificationsUI();
  }

  function openSettings() {
    syncSettingsControls();
    settingsOverlay.hidden = false;
    settingsDoneBtn.focus();
  }

  function closeSettings() {
    settingsOverlay.hidden = true;
    alarmPlayer.stop();
  }

  /* ========================================================================
     Fullscreen Support
     ======================================================================== */
  function syncFullscreenUI() {
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    fullscreenEnterIcon.toggleAttribute("hidden", isFs);
    fullscreenExitIcon.toggleAttribute("hidden", !isFs);
  }

  function toggleFullscreen() {
    const docEl = document.documentElement;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
      if (req) req.call(docEl).catch?.(() => {});
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document).catch?.(() => {});
    }
  }

  if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) {
    fullscreenBtn.hidden = true;
  }
  document.addEventListener("fullscreenchange", syncFullscreenUI);
  document.addEventListener("webkitfullscreenchange", syncFullscreenUI);

  /* ========================================================================
     Event Wiring
     ======================================================================== */
  timerNameInput.addEventListener("input", () => {
    clearNameBtn.hidden = timerNameInput.value.trim().length === 0;
    saveLastName(timerNameInput.value);
  });

  timerNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      timerNameInput.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      timerNameInput.blur();
    }
  });

  clearNameBtn.addEventListener("click", () => {
    setTimerName("");
    timerNameInput.focus();
  });

  startBtn.addEventListener("click", startTimerFromSetup);
  setupRepeatBtn.addEventListener("click", toggleRepeat);
  runningRepeatBtn.addEventListener("click", toggleRepeat);

  pauseResumeBtn.addEventListener("click", () => {
    if (timerState === "running") {
      pauseTimer();
    } else if (timerState === "paused") {
      resumeTimer();
    } else if (timerState === "finished") {
      restartTimer();
    }
  });

  dismissAlarmBtn.addEventListener("click", dismissAlarm);
  cancelBtn.addEventListener("click", cancelTimer);
  fullscreenBtn.addEventListener("click", toggleFullscreen);

  // Clicking the big timer display when finished stops alarm cleanly
  timerDisplayContainer.addEventListener("click", () => {
    if (timerState === "finished" && alarmPlayer.isPlaying) {
      dismissAlarm();
    }
  });

  // Settings Modal Events
  settingsBtn.addEventListener("click", openSettings);
  settingsDoneBtn.addEventListener("click", closeSettings);
  settingsOverlay.addEventListener("click", (e) => {
    if (e.target === settingsOverlay) closeSettings();
  });

  settingTheme.addEventListener("change", () => {
    settings.theme = settingTheme.value;
    saveSettings();
    applyTheme();
  });

  settingFormat.addEventListener("change", () => {
    settings.format = settingFormat.value;
    saveSettings();
    updateFormatPreview();
    if (timerState !== "idle") {
      lastRenderedText = "";
      lastFitPattern = "";
      updateTimerDisplay(remainingMs, true);
    }
  });

  settingSound.addEventListener("change", () => {
    settings.sound = settingSound.value;
    saveSettings();
    alarmPlayer.preview(settings.sound, settings.volume);
  });

  previewSoundBtn.addEventListener("click", () => {
    settings.sound = settingSound.value;
    alarmPlayer.preview(settings.sound, settings.volume);
  });

  settingDuration.addEventListener("change", () => {
    settings.duration = parseInt(settingDuration.value, 10) || 0;
    saveSettings();
  });

  settingVolume.addEventListener("input", () => {
    settings.volume = parseInt(settingVolume.value, 10);
    updateSliderProgress();
    saveSettings();
  });

  settingVolume.addEventListener("change", () => {
    alarmPlayer.preview(settings.sound, settings.volume);
  });

  settingVibrate.addEventListener("change", () => {
    settings.vibrate = settingVibrate.checked;
    saveSettings();
    if (settings.vibrate && "vibrate" in navigator) {
      try {
        navigator.vibrate(120);
      } catch {
        // Ignore
      }
    }
  });

  settingWakelock.addEventListener("change", () => {
    settings.wakeLock = settingWakelock.checked;
    saveSettings();
    if (settings.wakeLock && timerState === "running") {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
  });

  notificationsRow.addEventListener("click", async () => {
    if (!("Notification" in window)) return;
    if (Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore
      }
      updateNotificationsUI();
    }
  });

  // Recents Modal Events
  recentsBtn.addEventListener("click", openRecents);
  recentsCloseBtn.addEventListener("click", closeRecents);
  recentsOverlay.addEventListener("click", (e) => {
    if (e.target === recentsOverlay) closeRecents();
  });

  clearRecentsBtn.addEventListener("click", () => {
    recents = [];
    saveRecents();
    renderRecents();
  });

  presetsGrid.addEventListener("click", (e) => {
    const chip = e.target.closest(".preset-chip");
    if (!chip) return;
    const sec = parseInt(chip.dataset.seconds, 10);
    if (!Number.isFinite(sec)) return;
    setPickerSeconds(sec, true);
    closeRecents();
  });

  // Global Keyboard Shortcuts
  document.addEventListener("keydown", (e) => {
    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === "INPUT" || activeTag === "SELECT" || activeTag === "TEXTAREA";

    if (e.key === "Escape") {
      if (!settingsOverlay.hidden) {
        e.preventDefault();
        closeSettings();
        return;
      }
      if (!recentsOverlay.hidden) {
        e.preventDefault();
        closeRecents();
        return;
      }
      if (timerState === "finished" && alarmPlayer.isPlaying) {
        e.preventDefault();
        dismissAlarm();
        return;
      }
      if (timerState !== "idle" && !isTyping) {
        e.preventDefault();
        cancelTimer();
      }
      return;
    }

    if (isTyping || !settingsOverlay.hidden || !recentsOverlay.hidden) return;

    if (e.key === " ") {
      e.preventDefault();
      if (timerState === "idle") {
        startTimerFromSetup();
      } else if (timerState === "running") {
        pauseTimer();
      } else if (timerState === "paused") {
        resumeTimer();
      } else if (timerState === "finished") {
        if (alarmPlayer.isPlaying) dismissAlarm();
        else restartTimer();
      }
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      toggleRepeat();
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === ",") {
      e.preventDefault();
      openSettings();
    }
  });

  /* ========================================================================
     Initial Boot
     ======================================================================== */
  setTimerName(loadLastName());
  applyTheme();
  syncSettingsControls();
  syncRepeatUI();
  renderRecents();
})();
