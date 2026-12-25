(function () {
  "use strict";

  var root = document.getElementById("ambient-card");
  if (!root) return;

  /* ---------- 时钟 ---------- */
  var WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  var timeEl = root.querySelector(".js-clock-time");
  var dateEl = root.querySelector(".js-clock-date");
  var clockFormat = root.getAttribute("data-clock-format") === "12" ? "12" : "24";
  var showDate = root.getAttribute("data-show-date") !== "0";

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function updateClock() {
    var now = new Date();
    if (timeEl) {
      if (clockFormat === "12") {
        var h12 = now.getHours() % 12 || 12;
        timeEl.textContent = h12 + ":" + pad2(now.getMinutes()) + (now.getHours() < 12 ? " AM" : " PM");
      } else {
        timeEl.textContent = pad2(now.getHours()) + ":" + pad2(now.getMinutes());
      }
    }
    if (showDate && dateEl) dateEl.textContent = (now.getMonth() + 1) + "月" + now.getDate() + "日 " + WEEKDAYS[now.getDay()];
  }
  updateClock();
  window.setInterval(updateClock, 10000);

  /* ---------- 天气 ---------- */
  var weatherIconEl = root.querySelector(".js-weather-icon");
  var weatherTempEl = root.querySelector(".js-weather-temp");
  var weatherDescEl = root.querySelector(".js-weather-desc");
  var ICON_ATTR = 'width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  var CLOUD = '<path d="M6.2 14.8h7.5a3 3 0 0 0 .5-5.96A4.5 4.5 0 0 0 5.9 7.7 3.55 3.55 0 0 0 6.2 14.8Z"/>';
  var ICONS = {
    clear: '<svg ' + ICON_ATTR + '><circle cx="10" cy="10" r="3.4"/><path d="M10 2.2v1.8M10 16v1.8M2.2 10H4M16 10h1.8M4.5 4.5l1.3 1.3M14.2 14.2l1.3 1.3M15.5 4.5l-1.3 1.3M5.8 14.2l-1.3 1.3"/></svg>',
    partly: '<svg ' + ICON_ATTR + '><circle cx="7.2" cy="7.2" r="2.6"/><path d="M7.2 1.8v1.2M2.5 7.2h1.2M4 3.8l.9.9M10.4 3.8l-.9.9"/><path d="M8 15.2h6.6a2.6 2.6 0 0 0 .4-5.17A3.9 3.9 0 0 0 7.7 9 3.1 3.1 0 0 0 8 15.2Z" fill="var(--bg-card)"/></svg>',
    cloudy: '<svg ' + ICON_ATTR + '>' + CLOUD + '</svg>',
    fog: '<svg ' + ICON_ATTR + '><path d="M6.2 12.6h7.5a3 3 0 0 0 .5-5.96A4.5 4.5 0 0 0 5.9 5.5a3.55 3.55 0 0 0 .3 7.1Z"/><path d="M3.5 15.6h9M7 18h9.5"/></svg>',
    rain: '<svg ' + ICON_ATTR + '><path d="M6.2 12.2h7.5a3 3 0 0 0 .5-5.96A4.5 4.5 0 0 0 5.9 5.1a3.55 3.55 0 0 0 .3 7.1Z"/><path d="M6.5 14.5l-.8 2.3M10.2 14.5L9.4 16.8M13.9 14.5l-.8 2.3"/></svg>',
    snow: '<svg ' + ICON_ATTR + '><path d="M6.2 11.8h7.5a3 3 0 0 0 .5-5.96A4.5 4.5 0 0 0 5.9 4.7a3.55 3.55 0 0 0 .3 7.1Z"/><circle cx="6.4" cy="14.8" r=".8" fill="currentColor" stroke="none"/><circle cx="10.2" cy="16.7" r=".8" fill="currentColor" stroke="none"/><circle cx="14" cy="14.8" r=".8" fill="currentColor" stroke="none"/></svg>',
    storm: '<svg ' + ICON_ATTR + '>' + CLOUD + '<path d="M10.6 13.2l-1.7 2.5h2l-1 2.7"/></svg>'
  };
  var WEATHER_KEY = "audience:weather-v1";

  function renderWeather(data) {
    if (!data) return;
    if (weatherTempEl) weatherTempEl.textContent = (data.temp == null ? "--" : data.temp) + "°";
    if (weatherDescEl) weatherDescEl.textContent = (data.city || "成都") + " · " + (data.text || "天气");
    if (weatherIconEl) weatherIconEl.innerHTML = ICONS[data.group] || ICONS.cloudy;
    root.setAttribute("data-weather", data.group || "cloudy");
  }

  function readWeatherCache() {
    try {
      var cached = JSON.parse(window.localStorage.getItem(WEATHER_KEY) || "null");
      return cached && cached.data ? cached : null;
    } catch (e) { return null; }
  }

  function loadWeather() {
    var cached = readWeatherCache();
    if (cached) renderWeather(cached.data);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) return;
    fetch("/api/weather", { credentials: "same-origin", headers: { accept: "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.ok) throw new Error("weather unavailable");
        renderWeather(data);
        try { window.localStorage.setItem(WEATHER_KEY, JSON.stringify({ at: Date.now(), data: data })); } catch (e) { /* ignore */ }
      })
      .catch(function () {
        if (!cached) {
          if (weatherTempEl) weatherTempEl.textContent = "--°";
          if (weatherDescEl) weatherDescEl.textContent = "天气暂不可用";
          if (weatherIconEl) weatherIconEl.innerHTML = ICONS.cloudy;
        }
      });
  }
  var weatherEnabled = root.getAttribute("data-weather-enabled") !== "0";
  if (weatherEnabled && weatherIconEl) {
    loadWeather();
    window.setInterval(loadWeather, 15 * 60 * 1000);
  }

  /* ---------- 档案电台 ---------- */
  var playlist = [];
  try { playlist = JSON.parse(root.getAttribute("data-playlist") || "[]"); } catch (e) { playlist = []; }
  if (!Array.isArray(playlist)) playlist = [];
  var customTracks = playlist.filter(function (item) { return item && item.title && item.url; }).map(function (item) {
    return { title: item.title, url: item.url, cover: item.cover || "" };
  });
  var AMBIENT_TRACKS = [
    { id: "rain", title: "雨夜书房", kind: "rain" },
    { id: "mist", title: "晨雾", kind: "mist" },
    { id: "stars", title: "星轨", kind: "stars" }
  ];
  var tracks = customTracks.length ? customTracks : AMBIENT_TRACKS;
  var isCustom = customTracks.length > 0;
  var index = 0;
  try {
    var savedIndex = Number(window.localStorage.getItem("audience:player-track"));
    if (Number.isInteger(savedIndex) && savedIndex >= 0 && savedIndex < tracks.length) index = savedIndex;
  } catch (e) { /* ignore */ }
  var defaultVolumeAttr = parseFloat(root.getAttribute("data-default-volume"));
  var volume = Number.isFinite(defaultVolumeAttr) ? Math.min(1, Math.max(0, defaultVolumeAttr)) : 0.6;
  try {
    var savedVolume = parseFloat(window.localStorage.getItem("audience:player-volume"));
    if (!isNaN(savedVolume)) volume = Math.min(1, Math.max(0, savedVolume));
  } catch (e) { /* ignore */ }

  var toggleBtn = root.querySelector(".js-player-toggle");
  var nextBtn = root.querySelector(".js-player-next");
  var metaBtn = root.querySelector(".js-player-meta");
  var titleEl = root.querySelector(".js-player-title");
  var subEl = root.querySelector(".js-player-sub");
  var panelEl = root.querySelector(".js-player-panel");
  var tracksEl = root.querySelector(".js-player-tracks");
  var volumeEl = root.querySelector(".js-player-volume");
  var ICON_PLAY = '<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5l7 4.5-7 4.5z" fill="currentColor"/></svg>';
  var ICON_PAUSE = '<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><rect x="2.2" y="1.5" width="2.6" height="9" rx=".6" fill="currentColor"/><rect x="7.2" y="1.5" width="2.6" height="9" rx=".6" fill="currentColor"/></svg>';
  var isPlaying = false;
  if (root.getAttribute("data-radio-enabled") === "0" || !toggleBtn) return;

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, String(value)); } catch (e) { /* ignore */ }
  }

  function updateUI() {
    var track = tracks[index];
    if (titleEl) titleEl.textContent = track ? track.title : "档案电台";
    if (subEl) subEl.textContent = (isPlaying ? "播放中" : "点击播放") + " · " + pad2(index + 1) + "/" + pad2(tracks.length);
    if (toggleBtn) {
      toggleBtn.innerHTML = isPlaying ? ICON_PAUSE : ICON_PLAY;
      toggleBtn.setAttribute("aria-pressed", isPlaying ? "true" : "false");
      toggleBtn.setAttribute("aria-label", isPlaying ? "暂停音乐" : "播放音乐");
    }
    if (metaBtn && track) metaBtn.title = track.title + " · 展开歌单";
    if (tracksEl) {
      Array.prototype.forEach.call(tracksEl.children, function (button, i) {
        button.classList.toggle("is-active", i === index);
        if (i === index) button.setAttribute("aria-current", "true");
        else button.removeAttribute("aria-current");
      });
    }
  }

  function renderTrackList() {
    if (!tracksEl) return;
    tracksEl.textContent = "";
    tracks.forEach(function (track, i) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "player-track";
      var label = document.createElement("span");
      label.textContent = track.title;
      var num = document.createElement("i");
      num.textContent = pad2(i + 1);
      button.appendChild(label);
      button.appendChild(num);
      button.addEventListener("click", function () { selectTrack(i, true); });
      tracksEl.appendChild(button);
    });
  }

  /* 自定义歌单使用 <audio>；内置电台用 Web Audio 实时合成，不需要任何音频文件 */
  var audio = null;

  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = "none";
    audio.volume = volume;
    audio.addEventListener("ended", function () {
      if (isPlaying) selectTrack(index + 1, true);
    });
    audio.addEventListener("error", function () {
      if (!audio.getAttribute("src")) return;
      isPlaying = false;
      updateUI();
      if (subEl) subEl.textContent = "音频加载失败，请检查地址";
    });
    return audio;
  }

  var engine = { ctx: null, master: null, sources: [], timers: [], noise: null };
  var AudioCtor = window.AudioContext || window.webkitAudioContext;

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureContext() {
    if (!AudioCtor) throw new Error("Web Audio unsupported");
    if (!engine.ctx) engine.ctx = new AudioCtor();
    if (engine.ctx.state === "suspended") engine.ctx.resume().catch(function () { /* ignore */ });
    return engine.ctx;
  }

  function stopAmbient() {
    engine.timers.forEach(function (timer) { window.clearInterval(timer); });
    engine.timers = [];
    var ctx = engine.ctx;
    var oldMaster = engine.master;
    var oldSources = engine.sources;
    engine.master = null;
    engine.sources = [];
    if (ctx && oldMaster) {
      try {
        var now = ctx.currentTime;
        oldMaster.gain.cancelScheduledValues(now);
        oldMaster.gain.setTargetAtTime(0.0001, now, 0.04);
      } catch (e) { /* ignore */ }
    }
    window.setTimeout(function () {
      oldSources.forEach(function (source) {
        try { source.stop(); } catch (e) { /* ignore */ }
        try { source.disconnect(); } catch (e) { /* ignore */ }
      });
      if (oldMaster) { try { oldMaster.disconnect(); } catch (e) { /* ignore */ } }
    }, 180);
  }

  function noiseBuffer(ctx) {
    if (engine.noise) return engine.noise;
    var length = ctx.sampleRate * 2;
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    var last = 0;
    for (var i = 0; i < length; i++) {
      var white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2 + white * 0.25;
    }
    engine.noise = buffer;
    return buffer;
  }

  function startNoise(ctx, master, kind) {
    var source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    source.loop = true;
    var filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = kind === "rain" ? 1500 : kind === "mist" ? 480 : 340;
    filter.Q.value = 0.4;
    var gain = ctx.createGain();
    gain.gain.value = kind === "rain" ? 0.055 : kind === "mist" ? 0.018 : 0.012;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.onended = function () {
      var pos = engine.sources.indexOf(source);
      if (pos >= 0) engine.sources.splice(pos, 1);
      try { source.disconnect(); filter.disconnect(); gain.disconnect(); } catch (e) { /* ignore */ }
    };
    source.start();
    engine.sources.push(source);
  }

  function playPadChord(ctx, master, notes, start, duration, peak) {
    notes.forEach(function (midi) {
      [-4, 4].forEach(function (detune) {
        var osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = midiToFreq(midi);
        osc.detune.value = detune;
        var gain = ctx.createGain();
        var level = peak / Math.sqrt(notes.length);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 2.2);
        gain.gain.setValueAtTime(level, start + duration * 0.62);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain);
        gain.connect(master);
        osc.onended = function () {
          var pos = engine.sources.indexOf(osc);
          if (pos >= 0) engine.sources.splice(pos, 1);
          try { osc.disconnect(); gain.disconnect(); } catch (e) { /* ignore */ }
        };
        osc.start(start);
        osc.stop(start + duration + 0.1);
        engine.sources.push(osc);
      });
    });
  }

  function playBell(ctx, master, midi, start, peak) {
    [1, 2.01].forEach(function (ratio, i) {
      var osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = midiToFreq(midi) * ratio;
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak / (i + 1), start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 3.2);
      osc.connect(gain);
      gain.connect(master);
      osc.onended = function () {
        var pos = engine.sources.indexOf(osc);
        if (pos >= 0) engine.sources.splice(pos, 1);
        try { osc.disconnect(); gain.disconnect(); } catch (e) { /* ignore */ }
      };
      osc.start(start);
      osc.stop(start + 3.3);
      engine.sources.push(osc);
    });
  }

  var PROGRESSIONS = {
    rain: [[45, 52, 55, 59, 64], [41, 48, 53, 57, 60], [36, 43, 48, 52, 55], [43, 50, 55, 59, 64]],
    mist: [[50, 57, 61, 66], [47, 54, 57, 61, 64], [43, 50, 54, 59, 62], [45, 52, 57, 61, 64], [42, 49, 54, 57, 61]],
    stars: [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62], [45, 52, 57, 62, 64]]
  };
  var BELLS = [74, 76, 78, 81, 83, 86, 88];

  function startAmbient(kind) {
    var ctx = ensureContext();
    if (engine.master) stopAmbient();
    var master = ctx.createGain();
    master.gain.value = Math.max(0.0001, volume * 0.55);
    master.connect(ctx.destination);
    engine.master = master;
    startNoise(ctx, master, kind);
    var chords = PROGRESSIONS[kind] || PROGRESSIONS.mist;
    var chordDuration = kind === "rain" ? 7 : 8;
    var peak = kind === "rain" ? 0.05 : kind === "mist" ? 0.065 : 0.045;
    var step = 0;
    var scheduleChord = function () {
      if (!engine.master) return;
      var notes = chords[step % chords.length];
      step += 1;
      playPadChord(ctx, master, notes, ctx.currentTime + 0.05, chordDuration, peak);
    };
    scheduleChord();
    engine.timers.push(window.setInterval(scheduleChord, chordDuration * 0.8 * 1000));
    if (kind === "stars") {
      engine.timers.push(window.setInterval(function () {
        if (!engine.master) return;
        var midi = BELLS[Math.floor(Math.random() * BELLS.length)];
        var at = ctx.currentTime + 0.2 + Math.random() * 1.1;
        playBell(ctx, master, midi, at, 0.035);
        if (Math.random() < 0.5) {
          playBell(ctx, master, BELLS[Math.floor(Math.random() * BELLS.length)], at + 1.4, 0.024);
        }
      }, 2600));
    }
  }

  function applyVolume() {
    if (isCustom) {
      if (audio) audio.volume = volume;
      return;
    }
    if (engine.ctx && engine.master) {
      try { engine.master.gain.setTargetAtTime(Math.max(0.0001, volume * 0.55), engine.ctx.currentTime, 0.05); } catch (e) { /* ignore */ }
    }
  }

  function startPlayback() {
    var track = tracks[index];
    if (!track) return;
    if (isCustom) {
      var player = ensureAudio();
      if (player.getAttribute("data-src") !== track.url) {
        player.setAttribute("data-src", track.url);
        player.src = track.url;
      }
      player.volume = volume;
      var promise = player.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch(function () {
          isPlaying = false;
          updateUI();
          if (subEl) subEl.textContent = "无法播放，请检查音频地址";
        });
      }
    } else {
      try {
        startAmbient(track.kind || "mist");
      } catch (err) {
        isPlaying = false;
        updateUI();
        if (subEl) subEl.textContent = "当前浏览器不支持环境音乐";
        return;
      }
    }
    isPlaying = true;
    updateUI();
  }

  function stopPlayback() {
    if (isCustom) {
      if (audio) audio.pause();
    } else {
      stopAmbient();
    }
    isPlaying = false;
    updateUI();
  }

  function selectTrack(nextIndex, autoplay) {
    if (isPlaying) stopPlayback();
    index = ((nextIndex % tracks.length) + tracks.length) % tracks.length;
    storageSet("audience:player-track", index);
    updateUI();
    if (autoplay) startPlayback();
  }

  function togglePlayback() {
    if (isPlaying) stopPlayback();
    else startPlayback();
  }

  if (!isCustom) {
    AMBIENT_TRACKS.forEach(function (track) { track.url = ""; });
  }
  renderTrackList();
  if (volumeEl) {
    volumeEl.value = String(volume);
    volumeEl.addEventListener("input", function () {
      volume = Math.min(1, Math.max(0, parseFloat(volumeEl.value) || 0));
      storageSet("audience:player-volume", volume);
      applyVolume();
    });
  }
  if (toggleBtn) toggleBtn.addEventListener("click", togglePlayback);
  if (nextBtn) nextBtn.addEventListener("click", function () { selectTrack(index + 1, isPlaying); });
  if (metaBtn && panelEl) {
    metaBtn.addEventListener("click", function () {
      var open = panelEl.hidden;
      panelEl.hidden = !open;
      metaBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }
  window.addEventListener("pagehide", function () {
    if (!isCustom && engine.master) stopAmbient();
  });
  updateUI();
})();
