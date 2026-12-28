// 수행기록 — 화면과 동작 (계산은 calc.js, 저장·날씨는 store.js)
(function () {
  'use strict';

  const C = window.Calc;
  const S = window.Store;

  const TAGS_PRESET = ['법회', '외출', '휴일', '아픔', '기타'];
  const PLACE_PRESET = ['선원', '집', '이동', '기타'];
  const SAMPLE_MIN = 5;
  const FS_KEY = 'sr_fontsize';

  // ---------- 상태 ----------
  const state = {
    ready: false,
    goals: [],
    days: {},
    view: 'today',
    editDay: C.todayStr(),
    recMonth: C.todayStr().slice(0, 7),
    code: ''
  };

  let form = null;                 // 오늘 화면 입력 상태
  let weatherState = { data: null, source: 'none', loading: false, error: '' };
  let weatherReqId = 0;
  let manualOpen = false;
  let manualQuery = '';
  let manualResults = [];
  let manualMsg = '';
  let dirty = false;
  let editingGoalId = null;
  let goalModalType = 'daily';
  let authMode = '';
  let toastTimer = null;
  let lastY = 0;
  let scrollTicking = false;

  // ---------- 도우미 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtNum(n) {
    if (n == null || n === '' || !isFinite(Number(n))) return '–';
    return Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }
  function pct(r) { return (r == null || !isFinite(r)) ? '–' : Math.round(r) + '%'; }
  function clockOf(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return '';
    return C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
  }
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-show'); }, 2400);
  }
  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.textContent;
      btn.textContent = label || '처리 중…';
      btn.disabled = true;
    } else {
      if (btn.dataset.label) btn.textContent = btn.dataset.label;
      btn.disabled = false;
    }
  }
  function handleErr(err) {
    if (err && err.code === 'BAD_CODE') { showAuth('login', '코드가 맞지 않습니다.'); return; }
    toast((err && err.message) || '처리하지 못했습니다.');
  }

  // Supabase RPC — 결과가 ok:false면 Error(code, message)로 던진다
  async function api(action, payload, code) {
    const res = await S.rpc(action, payload || {}, code == null ? state.code : code);
    if (!res || res.ok !== true) {
      const err = new Error((res && res.message) || '요청을 처리하지 못했습니다.');
      err.code = (res && res.code) || 'ERR';
      throw err;
    }
    return res;
  }

  // ==========================================================================
  // 시작 · 접속 코드 (Supabase 모드)
  // ==========================================================================
  function applyFontSize(fs) {
    if (['100', '125', '150'].indexOf(fs) < 0) fs = '100';
    document.documentElement.setAttribute('data-fs', fs);
    try { localStorage.setItem(FS_KEY, fs); } catch (e) { /* 무시 */ }
  }

  function applyModeBadge() {
    $('modeBadge').hidden = !!S.cloud;
  }

  function showAuth(mode, message) {
    authMode = mode;
    const scr = $('authScreen');
    scr.hidden = false;
    const fields = $('authFields'), retry = $('authRetry');
    const desc = $('authDesc'), err = $('authErr');
    err.hidden = true; err.textContent = '';
    $('authCode').value = ''; $('authConfirm').value = '';
    if (mode === 'checking') {
      desc.textContent = '서버에 연결하는 중입니다…';
      fields.hidden = true; retry.hidden = true;
    } else if (mode === 'error') {
      desc.textContent = message || '서버에 연결하지 못했습니다.';
      fields.hidden = true; retry.hidden = false;
    } else if (mode === 'setup') {
      desc.textContent = '처음입니다. 앱에 들어갈 개인 접속 코드를 정해 주세요. (공백 없이 4~32자)';
      $('authCodeLabel').textContent = '새 접속 코드';
      $('authConfirmWrap').hidden = false;
      $('authSubmit').textContent = '코드 정하고 시작하기';
      fields.hidden = false; retry.hidden = true;
      setTimeout(function () { $('authCode').focus(); }, 50);
    } else {
      desc.textContent = '정해 둔 개인 접속 코드를 입력해 주세요.';
      $('authCodeLabel').textContent = '접속 코드';
      $('authConfirmWrap').hidden = true;
      $('authSubmit').textContent = '들어가기';
      fields.hidden = false; retry.hidden = true;
      if (message) { err.textContent = message; err.hidden = false; }
      setTimeout(function () { $('authCode').focus(); }, 50);
    }
  }
  function showAuthErr(msg) {
    const err = $('authErr');
    err.textContent = msg; err.hidden = false;
  }
  function setAuthBusy(b) {
    const btn = $('authSubmit');
    if (b) {
      btn.dataset.label = btn.textContent;
      btn.textContent = '확인 중…';
      btn.disabled = true;
    } else {
      if (btn.dataset.label) btn.textContent = btn.dataset.label;
      btn.disabled = false;
    }
  }

  async function initCloud() {
    state.code = '';
    try { state.code = localStorage.getItem(S.LS.code) || ''; } catch (e) { state.code = ''; }
    showAuth('checking');
    try {
      const st = await S.rpc('status', {}, '');
      if (!st || st.ok !== true) throw new Error((st && st.message) || '서버 상태를 확인하지 못했습니다.');
      if (!st.configured) { showAuth('setup'); return; }
      if (state.code) {
        try {
          const v = await api('verify', {});
          if (v.ok) { await cloudLoad(); return; }
        } catch (e) { /* 저장된 코드가 더 이상 맞지 않음 → 다시 입력 */ }
        state.code = '';
        try { localStorage.removeItem(S.LS.code); } catch (e) { /* 무시 */ }
      }
      showAuth('login');
    } catch (e) {
      showAuth('error', e.message);
    }
  }

  async function cloudLoad() {
    const res = await api('load', {});
    state.goals = (res.goals || []).slice();
    state.days = {};
    (res.days || []).forEach(function (d) { state.days[d.day] = d; });
    state.editDay = C.todayStr();
    state.recMonth = state.editDay.slice(0, 7);
    showApp();
  }

  async function onAuthSubmit() {
    const code = ($('authCode').value || '').trim();
    if (authMode === 'setup') {
      const code2 = ($('authConfirm').value || '').trim();
      if (!/^\S{4,32}$/.test(code)) { showAuthErr('접속 코드는 공백 없이 4~32자로 정해 주세요.'); return; }
      if (code !== code2) { showAuthErr('두 번 적은 코드가 다릅니다.'); return; }
      try {
        setAuthBusy(true);
        await api('bootstrap', { code: code }, '');
        state.code = code;
        try { localStorage.setItem(S.LS.code, code); } catch (e) { /* 무시 */ }
        await cloudLoad();
      } catch (e) { setAuthBusy(false); showAuthErr(e.message); }
    } else if (authMode === 'login') {
      if (!code) { showAuthErr('접속 코드를 입력해 주세요.'); return; }
      try {
        setAuthBusy(true);
        await api('verify', {}, code);
        state.code = code;
        try { localStorage.setItem(S.LS.code, code); } catch (e) { /* 무시 */ }
        await cloudLoad();
      } catch (e) {
        setAuthBusy(false);
        showAuthErr(e.code === 'BAD_CODE' ? '코드가 맞지 않습니다.' : e.message);
      }
    }
  }

  function initDemo() {
    const raw = S.demoLoad();
    state.goals = raw.goals.slice();
    state.days = raw.days;
    state.editDay = C.todayStr();
    state.recMonth = state.editDay.slice(0, 7);
    showApp();
  }

  function showApp() {
    $('authScreen').hidden = true;
    applyModeBadge();
    loadDay(state.editDay);
    renderSettings();
    renderRecords();
    renderAnalysis();
    switchView('today', { noScroll: true });
    state.ready = true;
  }

  // ==========================================================================
  // 오늘 화면 — 폼 상태
  // ==========================================================================
  function blankForm(day) {
    return {
      day: day, mainEvent: '', tags: [], mood: '', condition: '',
      painLevel: 0, painParts: [], medTaken: false, medMemo: '',
      sleep: '', caffeine: 0, times: [], placeChip: '', placeOther: '', values: {}
    };
  }
  function formFromEntry(e) {
    const f = blankForm(e.day);
    f.mainEvent = e.main_event || '';
    f.tags = Array.isArray(e.event_tags) ? e.event_tags.slice() : [];
    f.mood = e.mood || '';
    f.condition = e.condition || '';
    f.painLevel = Number(e.pain_level) || 0;
    f.painParts = Array.isArray(e.pain_parts) ? e.pain_parts.slice() : [];
    f.medTaken = !!e.med_taken;
    f.medMemo = e.med_memo || '';
    f.sleep = e.sleep_hours == null ? '' : String(e.sleep_hours);
    f.caffeine = e.caffeine_cups == null ? 0 : (Number(e.caffeine_cups) || 0);
    f.times = Array.isArray(e.times) ? e.times.slice() : [];
    const place = e.place || '';
    if (PLACE_PRESET.indexOf(place) >= 0) { f.placeChip = place; f.placeOther = ''; }
    else if (place) { f.placeChip = '기타'; f.placeOther = place; }
    f.values = {};
    Object.keys(e.values || {}).forEach(function (k) { f.values[k] = Number(e.values[k]) || 0; });
    return f;
  }

  function activeGoalsFor(day) {
    return state.goals.filter(function (g) { return g.active && C.appliesOn(g, day); });
  }
  function goalMetaText(g) {
    const u = g.unit || '';
    if (g.period_type === 'range') {
      return '기간 ' + C.fmtMD(g.start_date) + '–' + C.fmtMD(g.end_date) + ' · 총 ' + fmtNum(g.target_value) + u;
    }
    return '매일 ' + fmtNum(g.target_value) + u;
  }

  function markDirty() {
    if (!dirty) { dirty = true; updateSaveState(); }
  }
  function updateSaveState() {
    const el = $('saveState');
    const e = state.days[state.editDay];
    el.classList.toggle('is-dirty', dirty);
    if (dirty) el.textContent = '저장하지 않은 변경이 있습니다.';
    else if (e) el.textContent = C.fmtMD(state.editDay) + ' 기록 저장됨 · ' + clockOf(e.updated_at);
    else el.textContent = '아직 저장하지 않았습니다.';
    $('saveChip').textContent = dirty ? '미저장' : (e ? '저장됨' : '');
  }

  function loadDay(day) {
    state.editDay = day;
    const entry = state.days[day];
    form = entry ? formFromEntry(entry) : blankForm(day);
    dirty = false;
    manualOpen = false; manualQuery = ''; manualResults = []; manualMsg = '';
    if (entry && entry.weather && entry.weather.ok) {
      weatherState = { data: entry.weather, source: 'saved', loading: false, error: '' };
      weatherReqId++;
    } else {
      weatherState = { data: null, source: 'none', loading: false, error: '' };
      autoFetchWeather();
    }
    renderTodayForm();
  }

  function renderTodayForm() {
    const today = C.todayStr();
    const dd = C.parseDay(state.editDay);
    $('dayInput').value = state.editDay;
    $('dayInput').max = today;
    $('dateText').textContent = (dd.getMonth() + 1) + '월 ' + dd.getDate() + '일 (' + C.weekdayName(state.editDay) + ')';
    $('todayLabel').textContent = dd.getFullYear() + '년';
    $('todayBadge').hidden = state.editDay !== today;
    $('nextDay').disabled = state.editDay >= today;

    $('fEvent').value = form.mainEvent;
    $('fEventErr').hidden = true;

    renderTagChips();
    renderPainChips();

    syncPressed('moodChips', 'mood', function (v) { return form.mood === v; });
    syncPressed('condChips', 'cond', function (v) { return form.condition === v; });
    syncPressed('painLevelChips', 'level', function (v) { return String(form.painLevel) === v; });
    syncPressed('timeChips', 'time', function (v) { return form.times.indexOf(v) >= 0; });
    syncPlaceUI();

    $('painOther').value = '';
    $('medTaken').checked = !!form.medTaken;
    $('medMemo').value = form.medMemo;
    $('sleepHours').value = form.sleep;
    $('caffVal').textContent = form.caffeine + '잔';
    $('placeOther').value = form.placeOther;

    renderGoalInputs();
    renderWeather();
    updateDayRatePill();
    updateSaveState();
    $('deleteDayBtn').hidden = !state.days[state.editDay];
  }

  function syncPressed(boxId, attr, isOn) {
    Array.prototype.forEach.call($(boxId).querySelectorAll('[data-' + attr + ']'), function (b) {
      b.setAttribute('aria-pressed', isOn(b.getAttribute('data-' + attr)) ? 'true' : 'false');
    });
  }
  function syncPlaceUI() {
    syncPressed('placeChips', 'place', function (v) { return form.placeChip === v; });
    $('placeOtherWrap').hidden = form.placeChip !== '기타';
  }

  // ---------- 태그 칩 ----------
  function tagOptions() {
    const list = TAGS_PRESET.slice();
    form.tags.forEach(function (t) { if (list.indexOf(t) < 0) list.push(t); });
    const counts = {};
    Object.keys(state.days).forEach(function (d) {
      (state.days[d].event_tags || []).forEach(function (t) {
        if (t && list.indexOf(t) < 0) counts[t] = (counts[t] || 0) + 1;
      });
    });
    Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).forEach(function (t) {
      if (list.length < 12) list.push(t);
    });
    return list;
  }
  function renderTagChips() {
    $('tagChips').innerHTML = tagOptions().map(function (t) {
      return '<button type="button" class="chip" data-tag="' + esc(t) + '" aria-pressed="' + (form.tags.indexOf(t) >= 0) + '">' + esc(t) + '</button>';
    }).join('');
  }

  // ---------- 통증 부위 칩 ----------
  function renderPainChips() {
    const opts = S.PAIN_PARTS.slice();
    form.painParts.forEach(function (p) { if (p && opts.indexOf(p) < 0) opts.push(p); });
    $('painChips').innerHTML = opts.map(function (p) {
      return '<button type="button" class="chip" data-part="' + esc(p) + '" aria-pressed="' + (form.painParts.indexOf(p) >= 0) + '">' + esc(p) + '</button>';
    }).join('');
  }

  // ---------- 수행·목표 입력 ----------
  function stepFor(g) {
    if (!g) return 1;
    if (g.unit === '분') return 5;
    if (Number(g.target_value) >= 1000) return 10;
    return 1;
  }
  function findGoalRow(id) {
    const rows = document.querySelectorAll('#goalInputs .goal-row');
    for (let i = 0; i < rows.length; i++) if (rows[i].getAttribute('data-goal') === id) return rows[i];
    return null;
  }
  function renderGoalInputs() {
    const gs = activeGoalsFor(state.editDay);
    const box = $('goalInputs');
    $('goalEmptyHint').hidden = gs.length > 0;
    if (!gs.length) { box.innerHTML = ''; return; }
    box.innerHTML = gs.map(function (g) {
      const raw = form.values[g.id];
      const val = (raw == null || raw === '') ? '' : raw;
      const dt = C.dayTarget(g);
      const rate = (val === '') ? null : Math.max(0, Math.min(100, Number(val) / dt * 100));
      const done = rate != null && rate >= 100;
      return '<div class="goal-row" data-goal="' + esc(g.id) + '">' +
        '<div class="goal-row__head">' +
          '<span class="goal-name">' + esc(g.name) + '</span>' +
          '<span class="goal-meta">' + esc(goalMetaText(g)) + '</span>' +
          '<span class="rate-pill' + (done ? ' is-done' : '') + '" data-rate>' + (rate == null ? '–' : pct(rate)) + '</span>' +
        '</div>' +
        '<div class="goal-row__ctrl">' +
          '<button type="button" class="step-btn" data-step="-1" aria-label="' + esc(g.name) + ' 줄이기">−</button>' +
          '<input type="number" inputmode="decimal" min="0" step="any" value="' + esc(val) + '" data-goal-val="' + esc(g.id) + '" aria-label="' + esc(g.name) + ' 실제값 (' + esc(g.unit) + ')">' +
          '<span class="goal-unit">' + esc(g.unit) + '</span>' +
          '<button type="button" class="step-btn" data-step="1" aria-label="' + esc(g.name) + ' 늘리기">＋</button>' +
        '</div>' +
        '<div class="progress"><div class="progress__bar' + (done ? ' is-done' : '') + '" data-bar style="width:' + (rate == null ? 0 : rate).toFixed(1) + '%"></div></div>' +
      '</div>';
    }).join('');
  }
  function updateGoalRow(id) {
    const g = state.goals.find(function (x) { return x.id === id; });
    const row = findGoalRow(id);
    if (!g || !row) return;
    const raw = form.values[id];
    const val = (raw == null || raw === '') ? null : Number(raw);
    const dt = C.dayTarget(g);
    const rate = val == null ? null : Math.max(0, Math.min(100, val / dt * 100));
    const done = rate != null && rate >= 100;
    const pill = row.querySelector('[data-rate]');
    const bar = row.querySelector('[data-bar]');
    pill.textContent = rate == null ? '–' : pct(rate);
    pill.classList.toggle('is-done', done);
    bar.style.width = (rate == null ? 0 : rate).toFixed(1) + '%';
    bar.classList.toggle('is-done', done);
  }
  function currentDayRate() {
    const gs = activeGoalsFor(state.editDay);
    if (!gs.length) return null;
    let any = false;
    gs.forEach(function (g) { if (form.values[g.id] != null && form.values[g.id] !== '') any = true; });
    if (!any) return null;
    let s = 0;
    gs.forEach(function (g) {
      const v = Number(form.values[g.id]) || 0;
      const t = C.dayTarget(g);
      s += Math.max(0, Math.min(100, t > 0 ? v / t * 100 : 0));
    });
    return s / gs.length;
  }
  function updateDayRatePill() {
    const el = $('dayRatePill');
    const r = currentDayRate();
    el.textContent = r == null ? '달성률 –' : '달성률 ' + Math.round(r) + '%';
    el.classList.toggle('is-done', r != null && r >= 100);
  }

  // ==========================================================================
  // 날씨
  // ==========================================================================
  function weatherHtml() {
    const d = weatherState.data;
    let main = '';
    if (weatherState.loading && !d) {
      main = '<div class="weather__state">날씨를 확인하는 중입니다…</div>';
    } else if (d && d.ok) {
      const dust = [];
      if (d.pm10 != null) dust.push('미세먼지 ' + fmtNum(d.pm10) + (d.pm10_grade ? '(' + d.pm10_grade + ')' : ''));
      if (d.pm25 != null) dust.push('초미세 ' + fmtNum(d.pm25) + (d.pm25_grade ? '(' + d.pm25_grade + ')' : ''));
      const line2 = [];
      if (d.humidity != null) line2.push('습도 ' + d.humidity + '%');
      if (dust.length) line2.push(dust.join(' · '));
      const loc = [];
      if (d.place) loc.push(d.place);
      else if (d.lat != null && d.lon != null) loc.push(Number(d.lat).toFixed(3) + ', ' + Number(d.lon).toFixed(3));
      loc.push(weatherState.source === 'saved' ? '저장된 날씨' : '자동 확인');
      if (d.at) loc.push(clockOf(d.at));
      main = '<div class="weather__main">' +
          '<div><div class="weather__temp">' + fmtNum(d.temp) + '°</div>' +
          '<div class="weather__desc">' + esc(d.desc || d.cat || '날씨') + '</div></div>' +
        '</div>' +
        (line2.length ? '<div class="weather__sub">' + esc(line2.join(' · ')) + '</div>' : '') +
        '<div class="weather__loc">' + esc(loc.join(' · ')) + '</div>';
    } else {
      main = '<div class="weather__temp">—</div><div class="weather__desc">날씨 미확인</div>' +
        '<div class="weather__sub">' + esc(weatherState.error || '위치를 확인하지 못해 날씨를 저장하지 못했습니다. 「다시 확인」이나 「위치 지정」을 눌러 주세요.') + '</div>';
    }
    let html = '<h2>날씨</h2>' + main;
    if (weatherState.error && d && d.ok) html += '<p class="weather__msg">' + esc(weatherState.error) + '</p>';
    html += '<div class="btn-row weather__btns">' +
      '<button type="button" class="btn" id="weatherRefresh"' + (weatherState.loading ? ' disabled' : '') + '>' + (weatherState.loading ? '확인 중…' : '다시 확인') + '</button>' +
      '<button type="button" class="btn" id="weatherManualBtn">위치 지정</button>' +
      '</div>';
    if (manualOpen) html += weatherManualHtml();
    return html;
  }
  function weatherManualHtml() {
    let h = '<div class="weather__manual">' +
      '<div class="sub-label">위치 직접 지정 (시·군·구 이름으로 찾기)</div>' +
      '<div class="weather__search">' +
        '<label class="sr-only" for="wSearchInput">지역 이름</label>' +
        '<input type="text" id="wSearchInput" maxlength="30" placeholder="예: 강남구, 부산진구" autocomplete="off" value="' + esc(manualQuery) + '">' +
        '<button type="button" class="btn" id="wSearchBtn">찾기</button>' +
      '</div>';
    if (manualMsg) h += '<p class="weather__msg">' + esc(manualMsg) + '</p>';
    if (manualResults.length) {
      h += '<div class="weather__results">' + manualResults.map(function (r, i) {
        return '<button type="button" class="btn" data-place-idx="' + i + '">' + esc(r.label) + '</button>';
      }).join('') + '</div>';
    }
    const ml = S.getManualLoc();
    if (ml) {
      h += '<p class="weather__msg">저장한 위치: ' + esc(ml.name || (ml.latitude + ', ' + ml.longitude)) + '</p>' +
        '<button type="button" class="btn block" id="wUseGeo" style="margin-top:8px">현재 위치 사용으로 되돌리기</button>';
    }
    h += '</div>';
    return h;
  }
  function renderWeather() {
    $('weatherCard').innerHTML = weatherHtml();
  }

  async function autoFetchWeather() {
    const reqId = ++weatherReqId;
    weatherState.loading = true;
    weatherState.error = '';
    renderWeather();
    try {
      const manual = S.getManualLoc();
      let lat, lon, name = '';
      if (manual) {
        lat = manual.latitude; lon = manual.longitude; name = manual.name || '';
      } else {
        const pos = await S.getPosition(8000);
        lat = pos.lat; lon = pos.lon;
        name = await S.reverseGeocode(lat, lon);
      }
      if (reqId !== weatherReqId) return;
      const data = await S.fetchWeatherAt(lat, lon, name);
      if (reqId !== weatherReqId) return;
      weatherState.data = data;
      weatherState.source = 'live';
      weatherState.loading = false;
      weatherState.error = '';
      renderWeather();
    } catch (e) {
      if (reqId !== weatherReqId) return;
      weatherState.loading = false;
      weatherState.error = (e && e.message) || '위치를 확인하지 못했습니다.';
      renderWeather();
    }
  }

  async function doPlaceSearch() {
    const q = (manualQuery || '').trim();
    manualMsg = '';
    manualResults = [];
    if (q.length < 2) { manualMsg = '지역 이름을 두 글자 이상 적어 주세요.'; renderWeather(); return; }
    manualMsg = '찾는 중…';
    renderWeather();
    try {
      const list = await S.searchPlace(q);
      manualResults = list;
      manualMsg = list.length ? '찾은 곳을 눌러 주세요.' : '찾는 곳이 없습니다. 다른 이름으로 찾아보세요. (예: 강남구, 종로구)';
    } catch (e) {
      manualResults = [];
      manualMsg = '검색하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    }
    renderWeather();
  }

  async function fetchWeatherForManual(name, lat, lon) {
    S.setManualLoc({ name: name, latitude: lat, longitude: lon });
    manualResults = []; manualMsg = ''; manualOpen = false;
    const reqId = ++weatherReqId;
    weatherState.loading = true;
    weatherState.error = '';
    renderWeather();
    try {
      const data = await S.fetchWeatherAt(lat, lon, name);
      if (reqId !== weatherReqId) return;
      weatherState.data = data;
      weatherState.source = 'live';
      weatherState.loading = false;
      renderWeather();
    } catch (e) {
      if (reqId !== weatherReqId) return;
      weatherState.loading = false;
      weatherState.error = (e && e.message) || '날씨를 가져오지 못했습니다.';
      renderWeather();
    }
  }

  // ==========================================================================
  // 저장 · 삭제
  // ==========================================================================
  function collectForm() {
    const e = {
      main_event: ($('fEvent').value || '').trim(),
      event_tags: form.tags.slice(),
      mood: form.mood || '',
      condition: form.condition || '',
      pain_level: form.painLevel || 0,
      pain_parts: form.painParts.slice(),
      med_taken: !!$('medTaken').checked,
      med_memo: ($('medMemo').value || '').trim(),
      sleep_hours: null,
      caffeine_cups: form.caffeine || 0,
      times: form.times.slice(),
      place: '',
      weather: (weatherState.data && weatherState.data.ok) ? weatherState.data : { ok: false }
    };
    const po = ($('painOther').value || '').trim();
    if (po && e.pain_parts.indexOf(po) < 0) e.pain_parts.push(po);
    const sl = ($('sleepHours').value || '').trim();
    if (sl !== '') e.sleep_hours = Number(sl);
    if (form.placeChip === '기타') e.place = (($('placeOther').value || '').trim() || '기타');
    else e.place = form.placeChip || '';

    const values = {};
    const existing = state.days[state.editDay];
    if (existing && existing.values) Object.keys(existing.values).forEach(function (k) { values[k] = Number(existing.values[k]) || 0; });
    Array.prototype.forEach.call(document.querySelectorAll('#goalInputs input[data-goal-val]'), function (inp) {
      const id = inp.getAttribute('data-goal-val');
      const raw = String(inp.value || '').trim();
      values[id] = raw === '' ? 0 : (Number(raw) || 0);
    });
    return { e: e, values: values };
  }

  async function saveEntry() {
    const evText = ($('fEvent').value || '').trim();
    if (!evText) {
      $('fEventErr').hidden = false;
      $('fEvent').focus();
      toast('주요사건을 꼭 적어 주세요.');
      return;
    }
    $('fEventErr').hidden = true;
    const sleepRaw = ($('sleepHours').value || '').trim();
    if (sleepRaw !== '') {
      const sv = Number(sleepRaw);
      if (!isFinite(sv) || sv < 0 || sv > 24) { toast('수면 시간은 0~24 사이 숫자로 적어 주세요.'); $('sleepHours').focus(); return; }
    }
    const col = collectForm();
    if (!col.e.main_event) { $('fEventErr').hidden = false; $('fEvent').focus(); return; }
    const entry = Object.assign({ day: state.editDay }, col.e, { values: col.values });
    try {
      setBusy($('saveBtn'), true, '저장 중…');
      if (S.cloud) {
        const res = await api('save_day', { day: state.editDay, entry: entry, values: col.values });
        state.days[state.editDay] = res.day;
      } else {
        state.days[state.editDay] = S.demoSaveDay(state.editDay, entry);
      }
      form.values = col.values;
      dirty = false;
      $('deleteDayBtn').hidden = false;
      updateDayRatePill();
      updateSaveState();
      renderRecords();
      renderAnalysis();
      toast('저장했습니다.');
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy($('saveBtn'), false);
    }
  }

  async function deleteEntry() {
    const day = state.editDay;
    if (!state.days[day]) return;
    if (!window.confirm(C.fmtKoreanDate(day) + ' 기록을 지울까요? 되돌릴 수 없습니다.')) return;
    try {
      if (S.cloud) await api('delete_day', { day: day });
      else S.demoDeleteDay(day);
      delete state.days[day];
      loadDay(day);
      renderRecords();
      renderAnalysis();
      toast('삭제했습니다.');
    } catch (err) { handleErr(err); }
  }

  // ==========================================================================
  // 화면 전환 · 스크롤 시 하단 바 숨김
  // ==========================================================================
  function switchView(view, opts) {
    state.view = view;
    ['today', 'records', 'analysis', 'settings'].forEach(function (v) { $('view-' + v).hidden = (v !== view); });
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      if (b.getAttribute('data-view') === view) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (view === 'records') renderRecords();
    if (view === 'analysis') renderAnalysis();
    if (view === 'settings') renderSettings();
    if (!opts || !opts.noScroll) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    $('bottomNav').classList.remove('is-hidden');
    lastY = window.scrollY || 0;
  }
  function modalOpen() { return !$('modalGoal').hidden || !$('modalCode').hidden; }
  function onScroll() {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(function () {
      scrollTicking = false;
      const nav = $('bottomNav');
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const delta = y - lastY;
      const doc = document.documentElement;
      const atBottom = (window.innerHeight + y) >= (doc.scrollHeight - 64);
      if (!modalOpen() && y > 80 && delta > 8 && !atBottom) nav.classList.add('is-hidden');
      else if (delta < -8 || y <= 40 || atBottom) nav.classList.remove('is-hidden');
      lastY = y;
    });
  }

  // ==========================================================================
  // 기록 목록
  // ==========================================================================
  function shiftMonth(ym, delta) {
    const p = ym.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + C.pad(d.getMonth() + 1);
  }
  function renderRecords() {
    const ym = state.recMonth;
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    $('recMonthLabel').textContent = y + '년 ' + m + '월';
    $('recNext').disabled = ym >= C.todayStr().slice(0, 7);
    const entries = C.entriesInMonth(state.days, ym).slice().reverse();
    const overall = C.monthOverall(state.goals, state.days, ym);
    $('recSummary').textContent = entries.length
      ? '이 달 기록 ' + entries.length + '일 · 평균 달성률 ' + pct(overall.rate)
      : '이 달에는 아직 기록이 없습니다.';
    const list = $('recList');
    if (!entries.length) {
      list.innerHTML = '<p class="rec-empty">기록이 없습니다. 「오늘」 화면에서 그날의 기록을 남겨 보세요.</p>';
      return;
    }
    list.innerHTML = entries.map(function (e) {
      const rate = C.dayRate(state.goals, e);
      const meta = [];
      if (e.mood) meta.push('기분 ' + e.mood);
      if (e.condition) meta.push('컨디션 ' + e.condition);
      const w = e.weather || {};
      if (w.ok) meta.push((w.cat || '날씨') + ' ' + fmtNum(w.temp) + '°');
      else meta.push('날씨 미확인');
      if (e.event_tags && e.event_tags.length) meta.push('#' + e.event_tags.join(' #'));
      const evText = e.main_event.length > 60 ? e.main_event.slice(0, 60) + '…' : e.main_event;
      const done = rate != null && rate >= 100;
      return '<button type="button" class="rec-item" data-rec-day="' + esc(e.day) + '">' +
        '<span class="rec-item__top">' +
          '<span class="rec-date">' + esc(C.fmtMDD(e.day)) + ' (' + esc(C.weekdayName(e.day)) + ')</span>' +
          '<span class="rate-pill' + (done ? ' is-done' : '') + '">' + (rate == null ? '–' : pct(rate)) + '</span>' +
        '</span>' +
        '<span class="rec-event">' + esc(evText) + '</span>' +
        '<span class="rec-meta">' + esc(meta.join(' · ')) + '</span>' +
      '</button>';
    }).join('');
  }

  // ==========================================================================
  // 분석
  // ==========================================================================
  function renderGroupBlock(b) {
    const shown = b.stats.filter(function (s) { return s.n > 0; });
    let h = '<div class="group-block"><h3>' + esc(b.title) + '</h3>';
    if (!shown.length) return h + '<p class="group-empty">아직 자료가 없습니다.</p></div>';
    h += shown.map(function (s) {
      const w = Math.max(0, Math.min(100, s.rate || 0));
      const note = s.n < SAMPLE_MIN ? '<span class="g-note">표본 적음</span>' : '';
      return '<div class="g-row">' +
        '<div class="g-row__top"><span class="g-label">' + esc(s.key) + '</span>' +
        '<span class="g-val"><b>' + pct(s.rate) + '</b> · n=' + s.n + note + '</span></div>' +
        '<div class="g-bar"><div class="g-bar__fill" style="width:' + w.toFixed(1) + '%"></div></div>' +
        '</div>';
    }).join('');
    return h + '</div>';
  }

  function renderTrend() {
    const today = C.todayStr();
    const series = C.recentSeries(state.goals, state.days, today, 30);
    const W = 360, H = 200, padL = 40, padR = 8, padT = 12, padB = 34;
    const cw = W - padL - padR, ch = H - padT - padB;
    const N = series.length, bw = cw / N;
    let bars = '', grid = '', labels = '';
    let recCount = 0, sum = 0;
    series.forEach(function (p, i) {
      const x = padL + i * bw + 1;
      const w = Math.max(2, bw - 2.5);
      if (p.rate == null) {
        bars += '<rect class="chart-empty" x="' + x.toFixed(1) + '" y="' + (H - padB - 2) + '" width="' + w.toFixed(1) + '" height="2" rx="1"/>';
      } else {
        recCount++; sum += p.rate;
        const h = Math.max(3, p.rate / 100 * ch);
        bars += '<rect class="chart-bar' + (i === N - 1 ? ' is-today' : '') + '" x="' + x.toFixed(1) + '" y="' + (H - padB - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2"><title>' + esc(C.fmtMD(p.day)) + ' ' + pct(p.rate) + '</title></rect>';
      }
    });
    [0, 50, 100].forEach(function (v) {
      const y = padT + ch * (1 - v / 100);
      grid += '<line class="chart-grid" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
      grid += '<text class="chart-axis" x="' + (padL - 6) + '" y="' + (y + 5).toFixed(1) + '" text-anchor="end">' + v + '%</text>';
    });
    [0, 5, 10, 15, 20, 25, 29].forEach(function (i) {
      const p = series[i];
      if (!p) return;
      const isFirst = i === 0, isLast = i === N - 1;
      const txt = (isFirst || isLast) ? C.fmtMD(p.day) : String(Number(p.day.slice(8, 10)));
      const x = isFirst ? padL : (isLast ? W - padR : padL + i * bw + bw / 2);
      const anchor = isFirst ? 'start' : (isLast ? 'end' : 'middle');
      labels += '<text class="chart-axis" x="' + x.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="' + anchor + '">' + txt + '</text>';
    });
    const avg = recCount ? sum / recCount : null;
    $('anTrend').innerHTML =
      '<div class="card__head"><h2>최근 30일 달성률 (%)</h2><span class="rate-pill">기록 ' + recCount + '일</span></div>' +
      '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="최근 30일 달성률 막대그래프">' + grid + bars + labels + '</svg>' +
      '<p class="chart-note">30일 평균 ' + (avg == null ? '–' : pct(avg)) + ' · 회색 짧은 선은 기록이 없는 날, 초록 막대는 오늘입니다.</p>';
  }

  function rateNum(r) {
    if (r == null || !isFinite(r)) return '–';
    return Math.round(r) + '%';
  }

  // 영향 큰 요인 Top 3 — 13개 조건 묶음의 최고−최저 격차(%p)
  function renderFactors(entries) {
    const top = C.topFactors(entries, state.goals, SAMPLE_MIN, 3);
    let h = '<div class="card__head"><h2>영향 큰 요인 Top 3</h2><span class="rate-pill">양쪽 ' + SAMPLE_MIN + '일 이상</span></div>';
    if (!top.length) {
      h += '<p class="group-empty">양쪽 모두 ' + SAMPLE_MIN + '일 이상 쌓인 조건이 생기면 여기에 영향 큰 요인 Top 3가 표시됩니다.</p>';
    } else {
      h += '<ol class="factor-list">' + top.map(function (f, i) {
        return '<li class="factor-item">' +
          '<div class="factor-item__top">' +
            '<span class="factor-rank" aria-hidden="true">' + (i + 1) + '</span>' +
            '<span class="factor-name">' + esc(f.title) + '</span>' +
            '<span class="factor-gap">+' + Math.round(f.gap) + '%p 차이</span>' +
          '</div>' +
          '<div class="factor-item__detail">' +
            '최고 ' + esc(f.hi.key) + ' <b>' + rateNum(f.hi.rate) + '</b> (n=' + f.hi.n + ') vs ' +
            '최저 ' + esc(f.lo.key) + ' <b>' + rateNum(f.lo.rate) + '</b> (n=' + f.lo.n + ')' +
          '</div>' +
        '</li>';
      }).join('') + '</ol>';
    }
    h += '<p class="chart-note">연관·경향이며 원인으로 단정할 수 없습니다.</p>';
    $('anFactors').innerHTML = h;
  }

  // 숫자 항목 상관관계 (피어슨 r, 표본 7일 이상부터)
  function renderCorrelations(entries) {
    const list = C.correlations(entries, state.goals, 7);
    let h = '<div class="card__head"><h2>숫자 항목 상관관계</h2><span class="rate-pill">피어슨 r</span></div>';
    h += '<div class="corr-list">' + list.map(function (c) {
      if (!c.enough) {
        return '<div class="corr-row">' +
          '<span class="corr-label">' + esc(c.label) + '</span>' +
          '<span class="corr-val corr-val--none">' + esc(c.text) + '</span>' +
        '</div>';
      }
      const rv = c.r == null ? '–' : ((c.r >= 0 ? '+' : '') + c.r.toFixed(2));
      return '<div class="corr-row">' +
        '<span class="corr-label">' + esc(c.label) + '</span>' +
        '<span class="corr-val"><b>r=' + esc(rv) + '</b> · n=' + c.n + '</span>' +
        '<span class="corr-text">' + esc(c.text) + '</span>' +
      '</div>';
    }).join('') + '</div>';
    h += '<p class="chart-note">r이 높다고 반드시 원인인 것은 아닙니다. 함께 늘고 줄어드는 경향만 보여 줍니다.</p>';
    $('anCorr').innerHTML = h;
  }

  // 달성률 낮은 날 5일 — 누르면 그날 「오늘」 편집 화면으로 이동
  function renderLowDays(entries) {
    const low = C.lowestDays(entries, state.goals, 5);
    let h = '<div class="card__head"><h2>달성률 낮은 날 5일</h2><span class="rate-pill">누르면 그날 보기</span></div>';
    if (!low.length) {
      h += '<p class="group-empty">달성률을 계산할 기록이 아직 없습니다.</p>';
      $('anLow').innerHTML = h;
      return;
    }
    h += '<div class="low-list">' + low.map(function (d) {
      const ev = d.main_event.length > 80 ? d.main_event.slice(0, 80) + '…' : d.main_event;
      const tags = d.event_tags.length
        ? '<span class="low-tags">' + d.event_tags.map(function (t) { return '#' + esc(t); }).join(' ') + '</span>'
        : '';
      return '<button type="button" class="rec-item low-item" data-low-day="' + esc(d.day) + '">' +
        '<span class="rec-item__top">' +
          '<span class="rec-date">' + esc(C.fmtMDD(d.day)) + ' (' + esc(C.weekdayName(d.day)) + ')</span>' +
          '<span class="rate-pill">' + pct(d.rate) + '</span>' +
        '</span>' +
        '<span class="rec-event">' + esc(ev) + '</span>' +
        tags +
      '</button>';
    }).join('') + '</div>';
    $('anLow').innerHTML = h;
  }

  function renderAnalysis() {
    const today = C.todayStr();
    const ym = today.slice(0, 7);
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    const entries = Object.keys(state.days).sort().map(function (d) { return state.days[d]; });
    const monthEntries = C.entriesInMonth(state.days, ym);
    const overall = C.monthOverall(state.goals, state.days, ym);

    $('anHint').textContent = y + '년 ' + m + '월 기준 · 달성률은 그날 적용되는 목표들의 평균(목표를 넘겨도 100%로 셈)입니다. 표본이 ' + SAMPLE_MIN + '일 미만인 묶음은 「표본 적음」으로 표시합니다.';

    const active = state.goals.filter(function (g) { return g.active; });
    let html = '<section class="card" id="anMonthCard">' +
      '<div class="card__head"><h2>' + m + '월 항목별 달성</h2><span class="rate-pill">기록 ' + monthEntries.length + '일</span></div>';
    if (!active.length) {
      html += '<p class="group-empty">활성 목표가 없습니다. 설정에서 목표를 추가하세요.</p>';
    } else if (!monthEntries.length) {
      html += '<p class="group-empty">이번 달 기록이 아직 없습니다.</p>';
    } else {
      html += '<div class="an-summary"><p class="an-summary__line">이번 달 평균 달성률 <b>' + pct(overall.rate) + '</b> · 기록 ' + monthEntries.length + '일</p></div>';
      active.forEach(function (g) {
        const st = C.monthGoalStats(g, state.days, ym);
        if (g.period_type === 'range') {
          const rp = C.rangeProgress(g, state.days, today);
          const shownPct = Math.round(rp.pct);
          const barW = Math.max(0, Math.min(100, shownPct));
          let foot;
          if (rp.before) foot = '아직 기간 전입니다.';
          else if (rp.finished) foot = '기간이 끝났습니다.';
          else foot = '오늘까지 진행 ' + rp.elapsed + '/' + rp.total + '일 · 남은 ' + rp.remaining + '일 · 기간 페이스 ' + pct(rp.pacePct);
          html += '<div class="an-goal">' +
            '<div class="an-goal__head"><h3>' + esc(g.name) + '</h3><span class="pill">기간 목표</span></div>' +
            '<div class="an-goal__rate"><span class="big-num">' + shownPct + '%</span>' +
            '<span class="an-goal__sub">기간 누적 ' + fmtNum(rp.sum) + ' / ' + fmtNum(g.target_value) + esc(g.unit || '') + '</span></div>' +
            '<div class="progress"><div class="progress__bar' + (barW >= 100 ? ' is-done' : '') + '" style="width:' + barW + '%"></div></div>' +
            '<div class="an-goal__foot">' + esc(foot) + ' · 기간 ' + C.fmtMD(g.start_date) + '–' + C.fmtMD(g.end_date) + ' (' + rp.total + '일) · 이번 달 ' + pct(st.rate) + ' (기록 ' + st.n + '일)</div>' +
          '</div>';
        } else {
          const rate = st.rate == null ? null : st.rate;
          const barW = Math.max(0, Math.min(100, rate || 0));
          const stk = C.streak(g, state.days, today);
          html += '<div class="an-goal">' +
            '<div class="an-goal__head"><h3>' + esc(g.name) + '</h3><span class="pill">매일 ' + fmtNum(g.target_value) + esc(g.unit || '') + '</span></div>' +
            '<div class="an-goal__rate"><span class="big-num">' + pct(rate) + '</span>' +
            '<span class="an-goal__sub">이번 달 ' + fmtNum(st.sum) + ' / ' + fmtNum(st.targetSum) + esc(g.unit || '') + ' (' + st.n + '일 기록)</span></div>' +
            '<div class="progress"><div class="progress__bar' + (barW >= 100 ? ' is-done' : '') + '" style="width:' + barW + '%"></div></div>' +
            '<div class="an-goal__foot">달성 ' + st.achieved + '일 / ' + st.n + '일 · 연속 달성 ' + stk + '일</div>' +
          '</div>';
        }
      });
    }
    html += '</section>';
    $('anMonth').innerHTML = html;

    renderFactors(entries);
    renderTrend();

    const blocks = [
      { title: '요일별 달성률', stats: C.groupStats(entries, state.goals, C.wdKey, C.WEEK_ORDER) },
      { title: '시간대별 달성률', stats: C.groupStats(entries, state.goals, C.timeKey, C.TIME_ORDER) },
      { title: '날씨별 달성률', stats: C.groupStats(entries, state.goals, C.weatherKey, C.WEATHER_ORDER) },
      { title: '미세먼지별 달성률', stats: C.groupStats(entries, state.goals, C.dustKey, C.DUST_ORDER) },
      { title: '수면 시간별 달성률', stats: C.groupStats(entries, state.goals, C.sleepKey, C.SLEEP_ORDER) },
      { title: '카페인별 달성률', stats: C.groupStats(entries, state.goals, C.caffeineKey, C.CAFFEINE_ORDER) },
      { title: '기분별 달성률', stats: C.groupStats(entries, state.goals, C.moodKey, C.MOODS) },
      { title: '컨디션별 달성률', stats: C.groupStats(entries, state.goals, C.conditionKey, C.CONDITIONS) },
      { title: '사건 태그별 달성률', stats: C.groupStats(entries, state.goals, C.tagKey, null) },
      { title: '장소별 달성률', stats: C.groupStats(entries, state.goals, C.placeKey, C.PLACE_ORDER) },
      { title: '기온 구간별 달성률', stats: C.groupStats(entries, state.goals, C.tempKey, C.TEMP_ORDER) },
      { title: '통증 강도별 달성률', stats: C.groupStats(entries, state.goals, C.painKey, C.PAIN_ORDER) },
      { title: '약 복용별 달성률', stats: C.groupStats(entries, state.goals, C.medKey, C.MED_ORDER) }
    ];
    const groups = [[0, 1], [2, 3], [4, 5], [6, 7], [8], [9, 10], [11, 12]];
    $('anGroups').innerHTML = groups.map(function (idx) {
      return '<section class="card">' + idx.map(function (i) { return renderGroupBlock(blocks[i]); }).join('') + '</section>';
    }).join('');

    renderCorrelations(entries);
    renderLowDays(entries);
  }

  // ==========================================================================
  // 설정 — 목표 관리
  // ==========================================================================
  function upsertLocalGoal(g) {
    if (!g) return;
    const idx = state.goals.findIndex(function (x) { return x.id === g.id; });
    if (idx >= 0) state.goals[idx] = g; else state.goals.push(g);
    state.goals.sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
  }

  function renderSettings() {
    const box = $('goalList');
    const gs = state.goals.slice().sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
    if (!gs.length) {
      box.innerHTML = '<p class="mgr-empty">목표가 없습니다. 아래 「목표 추가」로 새 목표를 만들어 보세요.</p>';
    } else {
      box.innerHTML = gs.map(function (g) {
        const inactive = !g.active;
        return '<div class="goal-mgr-item' + (inactive ? ' is-inactive' : '') + '">' +
          '<div class="goal-mgr-item__head">' +
            '<span class="goal-mgr-item__name">' + esc(g.name) + '</span>' +
            '<span class="goal-mgr-item__meta">' + esc(goalMetaText(g)) + '</span>' +
            (inactive ? '<span class="pill pill--muted">중지됨</span>' : '') +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn" data-goal-edit="' + esc(g.id) + '">수정</button>' +
            (inactive
              ? '<button type="button" class="btn" data-goal-toggle="' + esc(g.id) + '" data-active="1">되살리기</button>'
              : '<button type="button" class="btn danger" data-goal-toggle="' + esc(g.id) + '" data-active="0">중지</button>') +
          '</div>' +
        '</div>';
      }).join('');
    }
    const fs = document.documentElement.getAttribute('data-fs') || '100';
    Array.prototype.forEach.call($('fsGroup').querySelectorAll('[data-fs]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-fs') === fs ? 'true' : 'false');
    });
    if (S.cloud) {
      $('codeBody').innerHTML = '<p class="hint">이 기기에는 접속 코드가 기억되어 있습니다. 코드를 바꾸면 다른 기기에서는 새 코드로 들어가야 합니다.</p>' +
        '<button type="button" class="btn block" id="changeCodeBtn">접속 코드 변경</button>';
    } else {
      $('codeBody').innerHTML = '<p class="hint">지금은 데모 모드라 접속 코드를 묻지 않습니다. Supabase를 연결하면 이 화면에서 접속 코드를 바꿀 수 있습니다. (코드는 앱에 저장하지 않고 해시로만 보관합니다.)</p>';
    }
    $('demoCard').hidden = !!S.cloud;
    $('aboutText').innerHTML = '수행기록 · 개인용 기록장<br>' +
      '저장 방식: ' + (S.cloud ? 'Supabase 클라우드 (접속 코드로 보호)' : '이 브라우저에만 저장 (데모 데이터)') + '<br>' +
      '날씨: Open-Meteo (무료·무키) · 위치 이름: BigDataCloud';
  }

  function renderAllData() {
    renderTodayForm();
    renderSettings();
    renderRecords();
    renderAnalysis();
  }

  function openGoalModal(id) {
    editingGoalId = id || null;
    const g = id ? state.goals.find(function (x) { return x.id === id; }) : null;
    $('gmTitle').textContent = g ? '목표 수정' : '목표 추가';
    $('gmName').value = g ? g.name : '';
    $('gmUnit').value = g ? g.unit : '';
    $('gmTarget').value = g ? g.target_value : '';
    setGoalModalType(g ? g.period_type : 'daily');
    $('gmStart').value = (g && g.start_date) ? g.start_date : C.todayStr();
    $('gmEnd').value = (g && g.end_date) ? g.end_date : C.addDays(C.todayStr(), 99);
    $('gmError').hidden = true;
    $('modalGoal').hidden = false;
    setTimeout(function () { $('gmName').focus(); }, 30);
  }
  function setGoalModalType(type) {
    goalModalType = type === 'range' ? 'range' : 'daily';
    Array.prototype.forEach.call($('gmTypeGroup').querySelectorAll('[data-type]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-type') === goalModalType ? 'true' : 'false');
    });
    $('gmRangeWrap').hidden = goalModalType !== 'range';
  }
  function closeGoalModal() { $('modalGoal').hidden = true; editingGoalId = null; }
  function showGoalErr(msg) {
    const el = $('gmError');
    el.textContent = msg; el.hidden = false;
  }

  async function saveGoalModal() {
    $('gmError').hidden = true;
    const name = ($('gmName').value || '').trim();
    const unit = ($('gmUnit').value || '').trim();
    const tv = Number($('gmTarget').value);
    if (!name) { showGoalErr('목표 이름을 적어 주세요.'); return; }
    if (!isFinite(tv) || tv <= 0) { showGoalErr('목표값은 0보다 큰 숫자로 적어 주세요.'); return; }
    let start = null, end = null;
    if (goalModalType === 'range') {
      start = $('gmStart').value; end = $('gmEnd').value;
      if (!start || !end) { showGoalErr('기간의 시작일과 종료일을 골라 주세요.'); return; }
      if (end < start) { showGoalErr('종료일은 시작일보다 앞설 수 없습니다.'); return; }
    }
    const existing = editingGoalId ? state.goals.find(function (x) { return x.id === editingGoalId; }) : null;
    const goal = {
      name: name.slice(0, 24), unit: unit.slice(0, 8), target_value: tv,
      period_type: goalModalType, start_date: start, end_date: end,
      active: existing ? existing.active : true
    };
    if (editingGoalId) goal.id = editingGoalId;
    try {
      setBusy($('gmSave'), true, '저장 중…');
      if (S.cloud) {
        const res = await api('save_goal', { goal: goal });
        upsertLocalGoal(res.goal);
      } else {
        upsertLocalGoal(S.demoSaveGoal(goal));
      }
      setBusy($('gmSave'), false);
      closeGoalModal();
      renderAllData();
      toast(existing ? '목표를 고쳤습니다.' : '목표를 추가했습니다.');
    } catch (err) {
      setBusy($('gmSave'), false);
      if (err.code === 'BAD_CODE') { closeGoalModal(); handleErr(err); }
      else showGoalErr(err.message);
    }
  }

  async function toggleGoalActive(id, active) {
    const g = state.goals.find(function (x) { return x.id === id; });
    if (!g) return;
    if (!active && !window.confirm('「' + g.name + '」 목표를 중지할까요? 지난 기록은 그대로 남습니다.')) return;
    try {
      if (S.cloud) {
        const res = await api('set_goal_active', { id: id, active: active });
        upsertLocalGoal(res.goal);
      } else {
        upsertLocalGoal(S.demoSetGoalActive(id, active));
      }
      renderAllData();
      toast(active ? '목표를 되살렸습니다.' : '목표를 중지했습니다.');
    } catch (err) { handleErr(err); }
  }

  // ---------- 백업 ----------
  function exportData() {
    const days = Object.keys(state.days).sort().map(function (d) { return state.days[d]; });
    const payload = { app: 'sr-practice', version: 1, exported_at: new Date().toISOString(), goals: state.goals, days: days };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '수행기록_백업_' + C.todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('JSON 파일로 내보냈습니다.');
  }

  async function reloadFromStore() {
    if (S.cloud) {
      const res = await api('load', {});
      state.goals = (res.goals || []).slice();
      state.days = {};
      (res.days || []).forEach(function (d) { state.days[d.day] = d; });
    } else {
      const raw = S.demoLoad();
      state.goals = raw.goals.slice();
      state.days = raw.days;
    }
    if (!state.days[state.editDay]) state.editDay = C.todayStr();
    loadDay(state.editDay);
    renderSettings();
    renderRecords();
    renderAnalysis();
  }

  function onImportFile(ev) {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function () {
      let data;
      try { data = JSON.parse(String(reader.result || '')); } catch (e) { toast('JSON 파일을 읽지 못했습니다.'); return; }
      if (!data || !Array.isArray(data.goals) || !Array.isArray(data.days)) { toast('수행기록 백업 파일이 아닙니다.'); return; }
      if (!window.confirm('가져오면 지금 기록 ' + Object.keys(state.days).length + '일과 목표 ' + state.goals.length + '개를 모두 이 백업(목표 ' + data.goals.length + '개 · 기록 ' + data.days.length + '일)으로 바꿉니다. 계속할까요?')) return;
      try {
        if (S.cloud) {
          await api('import_all', { goals: data.goals, days: data.days });
        } else {
          S.demoImportAll(data.goals, data.days);
        }
        await reloadFromStore();
        toast('백업을 가져왔습니다.');
      } catch (err) { handleErr(err); }
    };
    reader.readAsText(file);
  }

  async function onDemoReset() {
    if (!window.confirm('이 기기의 데모 자료를 처음 상태(가짜 기록 30일)로 되돌릴까요? 지금 데모에 저장한 내용은 지워집니다.')) return;
    const raw = S.demoReset();
    state.goals = raw.goals.slice();
    state.days = raw.days;
    state.editDay = C.todayStr();
    state.recMonth = state.editDay.slice(0, 7);
    loadDay(state.editDay);
    renderSettings();
    renderRecords();
    renderAnalysis();
    toast('데모 자료를 처음 상태로 되돌렸습니다.');
  }
  async function onDemoClear() {
    if (!window.confirm('이 기기의 데모 기록을 모두 비울까요? 목표는 처음 예시 4개로 돌아갑니다.')) return;
    const raw = S.demoClearAll();
    state.goals = raw.goals.slice();
    state.days = raw.days;
    state.editDay = C.todayStr();
    state.recMonth = state.editDay.slice(0, 7);
    loadDay(state.editDay);
    renderSettings();
    renderRecords();
    renderAnalysis();
    toast('데모 기록을 비웠습니다.');
  }

  // ---------- 접속 코드 변경 (Supabase 모드) ----------
  function openCodeModal() {
    $('cmNew').value = ''; $('cmConfirm').value = ''; $('cmError').hidden = true;
    $('modalCode').hidden = false;
    setTimeout(function () { $('cmNew').focus(); }, 30);
  }
  async function saveCodeModal() {
    const errEl = $('cmError');
    errEl.hidden = true;
    const c1 = ($('cmNew').value || '').trim();
    const c2 = ($('cmConfirm').value || '').trim();
    if (!/^\S{4,32}$/.test(c1)) { errEl.textContent = '새 접속 코드는 공백 없이 4~32자로 정해 주세요.'; errEl.hidden = false; return; }
    if (c1 !== c2) { errEl.textContent = '두 번 적은 코드가 다릅니다.'; errEl.hidden = false; return; }
    try {
      setBusy($('cmSave'), true, '변경 중…');
      await api('change_code', { new_code: c1 });
      state.code = c1;
      try { localStorage.setItem(S.LS.code, c1); } catch (e) { /* 무시 */ }
      setBusy($('cmSave'), false);
      $('modalCode').hidden = true;
      toast('접속 코드를 바꿨습니다.');
    } catch (err) {
      setBusy($('cmSave'), false);
      if (err.code === 'BAD_CODE') { $('modalCode').hidden = true; handleErr(err); }
      else { errEl.textContent = err.message; errEl.hidden = false; }
    }
  }

  // ==========================================================================
  // 이벤트 연결
  // ==========================================================================
  function confirmLeave() {
    if (!dirty) return true;
    return window.confirm('저장하지 않은 내용이 있습니다. 다른 날짜로 옮길까요?');
  }

  function bindEvents() {
    // ----- 상단 / 하단 내비게이션 -----
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
    });
    window.addEventListener('scroll', onScroll, { passive: true });

    // ----- 날짜 이동 -----
    $('prevDay').addEventListener('click', function () {
      if (!confirmLeave()) return;
      loadDay(C.addDays(state.editDay, -1));
    });
    $('nextDay').addEventListener('click', function () {
      if (state.editDay >= C.todayStr()) return;
      if (!confirmLeave()) return;
      loadDay(C.addDays(state.editDay, 1));
    });
    $('dayInput').addEventListener('change', function () {
      let v = $('dayInput').value;
      if (!v) { $('dayInput').value = state.editDay; return; }
      if (v > C.todayStr()) v = C.todayStr();
      if (v === state.editDay) return;
      if (!confirmLeave()) { $('dayInput').value = state.editDay; return; }
      loadDay(v);
    });

    // ----- 날씨 -----
    $('weatherCard').addEventListener('click', function (e) {
      if (e.target.closest('#weatherRefresh')) { autoFetchWeather(); return; }
      if (e.target.closest('#weatherManualBtn')) {
        manualOpen = !manualOpen;
        if (!manualOpen) { manualResults = []; manualMsg = ''; }
        renderWeather();
        return;
      }
      const rb = e.target.closest('[data-place-idx]');
      if (rb) {
        const r = manualResults[Number(rb.getAttribute('data-place-idx'))];
        if (r) fetchWeatherForManual(r.label, r.latitude, r.longitude);
        return;
      }
      if (e.target.closest('#wSearchBtn')) { doPlaceSearch(); return; }
      if (e.target.closest('#wUseGeo')) { S.clearManualLoc(); autoFetchWeather(); return; }
    });
    $('weatherCard').addEventListener('input', function (e) {
      if (e.target && e.target.id === 'wSearchInput') manualQuery = e.target.value;
    });
    $('weatherCard').addEventListener('keydown', function (e) {
      if (e.target && e.target.id === 'wSearchInput' && e.key === 'Enter') { e.preventDefault(); doPlaceSearch(); }
    });

    // ----- 수행·목표 입력 -----
    $('goalInputs').addEventListener('input', function (e) {
      const inp = e.target.closest('input[data-goal-val]');
      if (!inp) return;
      const id = inp.getAttribute('data-goal-val');
      const raw = String(inp.value || '').trim();
      if (raw === '') delete form.values[id]; else form.values[id] = Number(raw) || 0;
      updateGoalRow(id);
      updateDayRatePill();
      markDirty();
    });
    $('goalInputs').addEventListener('click', function (e) {
      const btn = e.target.closest('.step-btn');
      if (!btn) return;
      const row = btn.closest('.goal-row');
      if (!row) return;
      const id = row.getAttribute('data-goal');
      const g = state.goals.find(function (x) { return x.id === id; });
      const inp = row.querySelector('input[data-goal-val]');
      const cur = Number(inp.value) || 0;
      const nv = Math.max(0, cur + Number(btn.getAttribute('data-step')) * stepFor(g));
      inp.value = String(Math.round(nv * 100) / 100);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
    $('goSettingsLink').addEventListener('click', function () { switchView('settings'); });

    // ----- 주요사건 -----
    $('fEvent').addEventListener('input', function () {
      form.mainEvent = $('fEvent').value;
      if (form.mainEvent.trim()) $('fEventErr').hidden = true;
      markDirty();
    });
    $('tagChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      const t = b.getAttribute('data-tag');
      const i = form.tags.indexOf(t);
      if (i >= 0) form.tags.splice(i, 1); else form.tags.push(t);
      b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
      markDirty();
    });
    $('tagAddBtn').addEventListener('click', function () {
      const row = $('tagAddRow');
      row.hidden = !row.hidden;
      if (!row.hidden) $('tagAddInput').focus();
    });
    function addTagFromInput() {
      const t = ($('tagAddInput').value || '').trim().slice(0, 16);
      if (!t) { $('tagAddInput').focus(); return; }
      if (form.tags.indexOf(t) < 0) form.tags.push(t);
      $('tagAddInput').value = '';
      $('tagAddRow').hidden = true;
      renderTagChips();
      markDirty();
    }
    $('tagAddConfirm').addEventListener('click', addTagFromInput);
    $('tagAddInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addTagFromInput(); }
    });

    // ----- 기분·컨디션 -----
    $('moodChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-mood]'); if (!b) return;
      const v = b.getAttribute('data-mood');
      form.mood = (form.mood === v) ? '' : v;
      syncPressed('moodChips', 'mood', function (x) { return form.mood === x; });
      markDirty();
    });
    $('condChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-cond]'); if (!b) return;
      const v = b.getAttribute('data-cond');
      form.condition = (form.condition === v) ? '' : v;
      syncPressed('condChips', 'cond', function (x) { return form.condition === x; });
      markDirty();
    });

    // ----- 통증·약 -----
    $('painChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-part]'); if (!b) return;
      const p = b.getAttribute('data-part');
      const i = form.painParts.indexOf(p);
      if (i >= 0) form.painParts.splice(i, 1); else form.painParts.push(p);
      b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
      markDirty();
    });
    $('painOther').addEventListener('change', function () {
      const p = ($('painOther').value || '').trim().slice(0, 20);
      if (!p) return;
      if (form.painParts.indexOf(p) < 0) form.painParts.push(p);
      $('painOther').value = '';
      renderPainChips();
      markDirty();
    });
    $('painOther').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('painOther').dispatchEvent(new Event('change')); }
    });
    $('painLevelChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-level]'); if (!b) return;
      form.painLevel = Number(b.getAttribute('data-level')) || 0;
      syncPressed('painLevelChips', 'level', function (v) { return String(form.painLevel) === v; });
      markDirty();
    });
    $('medTaken').addEventListener('change', function () { form.medTaken = $('medTaken').checked; markDirty(); });
    $('medMemo').addEventListener('input', function () { form.medMemo = $('medMemo').value; markDirty(); });

    // ----- 수면·카페인 -----
    $('sleepHours').addEventListener('input', function () { form.sleep = $('sleepHours').value; markDirty(); });
    function setCaffeine(n) {
      form.caffeine = Math.max(0, Math.min(50, n));
      $('caffVal').textContent = form.caffeine + '잔';
      markDirty();
    }
    $('caffMinus').addEventListener('click', function () { setCaffeine(form.caffeine - 1); });
    $('caffPlus').addEventListener('click', function () { setCaffeine(form.caffeine + 1); });

    // ----- 시간대·장소 -----
    $('timeChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-time]'); if (!b) return;
      const v = b.getAttribute('data-time');
      const i = form.times.indexOf(v);
      if (i >= 0) form.times.splice(i, 1); else form.times.push(v);
      b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
      markDirty();
    });
    $('placeChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-place]'); if (!b) return;
      const v = b.getAttribute('data-place');
      form.placeChip = (form.placeChip === v) ? '' : v;
      syncPlaceUI();
      if (form.placeChip === '기타') setTimeout(function () { $('placeOther').focus(); }, 20);
      markDirty();
    });
    $('placeOther').addEventListener('input', function () { form.placeOther = $('placeOther').value; markDirty(); });

    // ----- 저장·삭제 -----
    $('saveBtn').addEventListener('click', saveEntry);
    $('deleteDayBtn').addEventListener('click', deleteEntry);

    // ----- 기록 -----
    $('recPrev').addEventListener('click', function () { state.recMonth = shiftMonth(state.recMonth, -1); renderRecords(); });
    $('recNext').addEventListener('click', function () {
      if (state.recMonth >= C.todayStr().slice(0, 7)) return;
      state.recMonth = shiftMonth(state.recMonth, 1); renderRecords();
    });
    $('recList').addEventListener('click', function (e) {
      const b = e.target.closest('[data-rec-day]'); if (!b) return;
      const day = b.getAttribute('data-rec-day');
      if (!confirmLeave()) return;
      loadDay(day);
      switchView('today', { noScroll: true });
      window.scrollTo(0, 0);
    });

    // ----- 분석: 달성률 낮은 날 카드 → 그날 「오늘」 편집 화면 -----
    $('anLow').addEventListener('click', function (e) {
      const b = e.target.closest('[data-low-day]'); if (!b) return;
      const day = b.getAttribute('data-low-day');
      if (!confirmLeave()) return;
      loadDay(day);
      switchView('today', { noScroll: true });
      window.scrollTo(0, 0);
    });

    // ----- 설정: 목표 관리 -----
    $('addGoalBtn').addEventListener('click', function () { openGoalModal(null); });
    $('goalList').addEventListener('click', function (e) {
      const ed = e.target.closest('[data-goal-edit]');
      if (ed) { openGoalModal(ed.getAttribute('data-goal-edit')); return; }
      const tg = e.target.closest('[data-goal-toggle]');
      if (tg) toggleGoalActive(tg.getAttribute('data-goal-toggle'), tg.getAttribute('data-active') === '1');
    });
    $('gmTypeGroup').addEventListener('click', function (e) {
      const b = e.target.closest('[data-type]'); if (!b) return;
      setGoalModalType(b.getAttribute('data-type'));
    });
    $('gmCancel').addEventListener('click', closeGoalModal);
    $('gmSave').addEventListener('click', saveGoalModal);
    $('modalGoal').addEventListener('click', function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute('data-close') === 'goal') closeGoalModal();
    });

    // ----- 설정: 백업 -----
    $('exportBtn').addEventListener('click', exportData);
    $('importBtn').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', onImportFile);

    // ----- 설정: 글씨 크기 -----
    $('fsGroup').addEventListener('click', function (e) {
      const b = e.target.closest('[data-fs]'); if (!b) return;
      applyFontSize(b.getAttribute('data-fs'));
      renderSettings();
    });

    // ----- 설정: 접속 코드 / 데모 -----
    $('codeBody').addEventListener('click', function (e) {
      if (e.target.closest('#changeCodeBtn')) openCodeModal();
    });
    $('cmCancel').addEventListener('click', function () { $('modalCode').hidden = true; });
    $('cmSave').addEventListener('click', saveCodeModal);
    $('modalCode').addEventListener('click', function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute('data-close') === 'code') $('modalCode').hidden = true;
    });
    $('demoResetBtn').addEventListener('click', onDemoReset);
    $('demoClearBtn').addEventListener('click', onDemoClear);

    // ----- 접속 코드 화면 -----
    $('authSubmit').addEventListener('click', onAuthSubmit);
    $('authRetry').addEventListener('click', initCloud);
    ['authCode', 'authConfirm'].forEach(function (id) {
      $(id).addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); onAuthSubmit(); }
      });
    });

    // ----- ESC 로 모달 닫기 -----
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('modalGoal').hidden) closeGoalModal();
      if (!$('modalCode').hidden) $('modalCode').hidden = true;
    });
  }

  function init() {
    let fs = '100';
    try { fs = localStorage.getItem(FS_KEY) || '100'; } catch (e) { fs = '100'; }
    applyFontSize(fs);
    bindEvents();
    if (S.cloud) initCloud(); else initDemo();
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* 오프라인/파일 열기 등 */ });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
