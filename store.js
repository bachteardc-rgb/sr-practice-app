// 수행일지 — 저장소(로컬 캐시·임시 저장·동기화 대기열 + Supabase RPC + 날씨 조회)
(function () {
  'use strict';

  const CFG = window.SR_CONFIG || {};
  const SUPABASE_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const SUPABASE_KEY = String(CFG.SUPABASE_KEY || '').trim();
  const cloud = !!(SUPABASE_URL && SUPABASE_KEY);

  const LS = {
    demo: 'sr_demo_v1',          // (구) 데모 저장 키 — 새 캐시로 옮기면서 더는 쓰지 않음
    code: 'sr_code',             // 접속 코드 (기기의 기억)
    manualLoc: 'sr_manual_loc',
    cache: 'sr_cache_v2',        // 로컬 캐시 (기록·독송·축원 사본)
    pending: 'sr_pending_v2',    // 아직 서버에 못 보낸 변경 대기열
    draftPrefix: 'sr_draft_v2_'  // 날짜별 작성 중 임시 초안
  };

  function today() { return window.Calc.todayStr(); }
  function addDays(s, n) { return window.Calc.addDays(s, n); }

  // ==========================================================================
  // 1) Supabase — 단일 RPC public.sr_api(p_code, p_action, p_payload)
  //    · 실패 원인을 코드(err.code)로 구분한다.
  //      NETWORK / TIMEOUT / HTTP_xxx / BAD_RESPONSE
  //      (서버가 ok:false 로 돌려준 것은 app.js 에서 err.code 에 그대로 담김)
  // ==========================================================================
  async function rpc(action, payload, code, opts) {
    const timeout = (opts && opts.timeout) || 12000;
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeout);
    let res;
    try {
      res = await fetch(SUPABASE_URL + '/rest/v1/rpc/sr_api', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + SUPABASE_KEY
        },
        body: JSON.stringify({ p_code: code == null ? '' : code, p_action: action, p_payload: payload || {} }),
        signal: ctrl ? ctrl.signal : undefined
      });
    } catch (e) {
      const aborted = !!(e && e.name === 'AbortError');
      const err = new Error(aborted ? '서버 응답이 늦어지고 있습니다.' : '서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
      err.code = aborted ? 'TIMEOUT' : 'NETWORK';
      throw err;
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const msg = (data && (data.message || data.hint || data.error)) || ('서버 응답이 올바르지 않습니다 (HTTP ' + res.status + ').');
      const err = new Error(msg);
      err.code = 'HTTP_' + res.status;
      err.status = res.status;
      throw err;
    }
    if (!data || typeof data !== 'object') {
      const err = new Error('서버 응답을 읽지 못했습니다.');
      err.code = 'BAD_RESPONSE';
      throw err;
    }
    return data;
  }

  // ==========================================================================
  // 2) 로컬 캐시 — localStorage + IndexedDB 이중 저장
  // ==========================================================================
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB 없음')); return; }
      const req = window.indexedDB.open('sr-journal', 1);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 열기 실패')); };
    });
  }
  function idbSet(key, val) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function idbGet(key) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction('kv', 'readonly');
        const rq = tx.objectStore('kv').get(key);
        rq.onsuccess = function () { resolve(rq.result || null); };
        rq.onerror = function () { reject(rq.error); };
      });
    });
  }

  function validCache(rec) {
    return !!(rec && rec.data && typeof rec.data === 'object' && rec.data.days && typeof rec.data.days === 'object' && Array.isArray(rec.data.goals));
  }
  function saveCache(data) {
    const rec = { v: 2, savedAt: new Date().toISOString(), data: data };
    try { localStorage.setItem(LS.cache, JSON.stringify(rec)); } catch (e) { /* 저장 공간 부족 등 무시 */ }
    try { idbSet('cache', rec).catch(function () { /* IndexedDB 사용 불가 시 localStorage 만 */ }); } catch (e) { /* 무시 */ }
    return rec;
  }
  function loadCacheSync() {
    try {
      const rec = JSON.parse(localStorage.getItem(LS.cache) || 'null');
      if (validCache(rec)) return rec;
    } catch (e) { /* 무시 */ }
    return null;
  }
  function loadCacheAsync() {
    const sync = loadCacheSync();
    if (sync) return Promise.resolve(sync);
    return idbGet('cache').then(function (rec) { return validCache(rec) ? rec : null; }).catch(function () { return null; });
  }
  function clearCache() {
    try { localStorage.removeItem(LS.cache); } catch (e) { /* 무시 */ }
    try { idbSet('cache', null).catch(function () {}); } catch (e) { /* 무시 */ }
  }
  function requestPersist() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(function () { /* 무시 */ });
      }
    } catch (e) { /* 무시 */ }
  }

  // ---------- 동기화 대기열 ----------
  function savePending(list) {
    try { localStorage.setItem(LS.pending, JSON.stringify(list || [])); } catch (e) { /* 무시 */ }
  }
  function loadPending() {
    try {
      const list = JSON.parse(localStorage.getItem(LS.pending) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  // ---------- 작성 중 임시 초안 (날짜별) ----------
  function saveDraft(day, obj) {
    try { localStorage.setItem(LS.draftPrefix + day, JSON.stringify(obj)); } catch (e) { /* 무시 */ }
    try { idbSet('draft_' + day, obj).catch(function () {}); } catch (e) { /* 무시 */ }
  }
  function loadDraft(day) {
    try {
      const d = JSON.parse(localStorage.getItem(LS.draftPrefix + day) || 'null');
      if (d && typeof d === 'object') return d;
    } catch (e) { /* 무시 */ }
    return null;
  }
  function loadDraftAsync(day) {
    const sync = loadDraft(day);
    if (sync) return Promise.resolve(sync);
    return idbGet('draft_' + day).then(function (d) { return (d && typeof d === 'object') ? d : null; }).catch(function () { return null; });
  }
  function clearDraft(day) {
    try { localStorage.removeItem(LS.draftPrefix + day); } catch (e) { /* 무시 */ }
    try { idbSet('draft_' + day, null).catch(function () {}); } catch (e) { /* 무시 */ }
  }

  // ==========================================================================
  // 3) 날씨 — Open-Meteo(무료·무키) + BigDataCloud 역지오코딩(무료·무키)
  // ==========================================================================
  const PAIN_PARTS = ['허리', '무릎', '어깨', '목', '머리', '배'];

  function wmoDesc(code) {
    const W = {
      0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '서리 안개',
      51: '약한 이슬비', 53: '이슬비', 55: '짙은 이슬비', 56: '어는 이슬비', 57: '어는 이슬비',
      61: '약한 비', 63: '비', 65: '강한 비', 66: '어는 비', 67: '어는 비',
      71: '약한 눈', 73: '눈', 75: '강한 눈', 77: '눈 알갱이',
      80: '약한 소나기', 81: '소나기', 82: '강한 소나기', 85: '약한 눈 소나기', 86: '눈 소나기',
      95: '뇌우', 96: '뇌우(우박)', 99: '강한 뇌우(우박)'
    };
    return W[Number(code)] || '알 수 없음';
  }
  function wmoCat(code) {
    code = Number(code);
    if (code <= 1) return '맑음';
    if (code === 2 || code === 3 || code === 45 || code === 48) return '흐림';
    if ([71, 73, 75, 77, 85, 86].indexOf(code) >= 0) return '눈';
    if (code >= 51) return '비';
    return '흐림';
  }
  function pmGrade(v, kind) {
    if (v == null || !isFinite(Number(v))) return '';
    const t = kind === 'pm10' ? [30, 80, 150] : [15, 35, 75];
    if (v <= t[0]) return '좋음';
    if (v <= t[1]) return '보통';
    if (v <= t[2]) return '나쁨';
    return '매우 나쁨';
  }

  async function fetchJson(url, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 9000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function reverseGeocode(lat, lon) {
    try {
      const j = await fetchJson('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat + '&longitude=' + lon + '&localityLanguage=ko', 6000);
      const parts = [];
      if (j.city && j.locality && j.city !== j.locality) { parts.push(j.city); parts.push(j.locality); }
      else if (j.city) parts.push(j.city);
      else if (j.locality) parts.push(j.locality);
      else if (j.principalSubdivision) parts.push(j.principalSubdivision);
      return parts.join(' ');
    } catch (e) { return ''; }
  }

  async function fetchWeatherAt(lat, lon, placeName) {
    const u1 = 'https://api.open-meteo.com/v1/forecast?latitude=' + Number(lat).toFixed(4) + '&longitude=' + Number(lon).toFixed(4) +
      '&current=temperature_2m,relative_humidity_2m,weather_code&timezone=auto';
    const u2 = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + Number(lat).toFixed(4) + '&longitude=' + Number(lon).toFixed(4) +
      '&current=pm10,pm2_5&timezone=auto';
    const out = await Promise.all([fetchJson(u1), fetchJson(u2).catch(function () { return null; })]);
    const fc = out[0], aq = out[1];
    if (!fc || !fc.current) throw new Error('날씨 응답을 읽지 못했습니다.');
    const code = fc.current.weather_code;
    const pm10 = aq && aq.current && aq.current.pm10 != null ? Math.round(aq.current.pm10 * 10) / 10 : null;
    const pm25 = aq && aq.current && aq.current.pm2_5 != null ? Math.round(aq.current.pm2_5 * 10) / 10 : null;
    const name = placeName || '';
    return {
      ok: true,
      temp: Math.round(fc.current.temperature_2m * 10) / 10,
      humidity: fc.current.relative_humidity_2m,
      code: code, desc: wmoDesc(code), cat: wmoCat(code),
      pm10: pm10, pm25: pm25, pm10_grade: pmGrade(pm10, 'pm10'), pm25_grade: pmGrade(pm25, 'pm25'),
      place: name, lat: Math.round(Number(lat) * 10000) / 10000, lon: Math.round(Number(lon) * 10000) / 10000,
      at: new Date().toISOString(), source: 'open-meteo'
    };
  }

  function getPosition(timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) return reject(new Error('이 기기에서는 위치 기능을 쓸 수 없습니다.'));
      navigator.geolocation.getCurrentPosition(
        function (pos) { resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }); },
        function (err) {
          reject(new Error(err && err.code === 1 ? '위치 권한이 거부되었습니다.' : '현재 위치를 확인하지 못했습니다.'));
        },
        { enableHighAccuracy: false, timeout: timeoutMs || 8000, maximumAge: 600000 }
      );
    });
  }

  async function searchPlace(q) {
    try {
      const u1 = 'https://nominatim.openstreetmap.org/search?q=' + encodeURIComponent(q) +
        '&format=jsonv2&limit=6&accept-language=ko&countrycodes=kr&addressdetails=1';
      const list = await fetchJson(u1, 9000);
      if (Array.isArray(list) && list.length) {
        return list.map(function (r) {
          const a = r.address || {};
          const main = r.name || String(r.display_name || '').split(',')[0];
          const parent = a.city || a.province || a.state || '';
          const sub = a.borough || a.city_district || a.county || a.municipality || '';
          const parts = [main];
          [sub, parent].forEach(function (x) { if (x && parts.indexOf(x) < 0) parts.push(x); });
          return {
            name: main, label: parts.join(' · '),
            latitude: Number(r.lat), longitude: Number(r.lon), country_code: String(a.country_code || 'kr').toUpperCase()
          };
        });
      }
    } catch (e) { /* 아래 대체 검색으로 */ }

    const u2 = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=8&language=ko&format=json';
    const j = await fetchJson(u2, 8000);
    const list = (j && Array.isArray(j.results)) ? j.results : [];
    list.sort(function (a, b) { return (a.country_code === 'KR' ? 0 : 1) - (b.country_code === 'KR' ? 0 : 1); });
    return list.slice(0, 6).map(function (r) {
      const sub = [r.admin2, r.admin1].filter(function (x, i, a) { return x && x !== r.name && a.indexOf(x) === i; });
      return {
        name: r.name, label: r.name + (sub.length ? ' · ' + sub.join(' ') : ''),
        latitude: r.latitude, longitude: r.longitude, country_code: r.country_code
      };
    });
  }

  function getManualLoc() {
    try { const j = JSON.parse(localStorage.getItem(LS.manualLoc) || 'null'); return j && isFinite(j.latitude) && isFinite(j.longitude) ? j : null; } catch (e) { return null; }
  }
  function setManualLoc(loc) { try { localStorage.setItem(LS.manualLoc, JSON.stringify(loc)); } catch (e) { /* 무시 */ } }
  function clearManualLoc() { try { localStorage.removeItem(LS.manualLoc); } catch (e) { /* 무시 */ } }

  // ==========================================================================
  // 4) 데모(체험) 씨앗 자료 — 가명·가짜 날씨, 실제 개인정보 없음
  // ==========================================================================
  function seedGoals() {
    const created = new Date(Date.now() - 40 * 86400000).toISOString();
    const t = today();
    return [
      { id: 'g_demo_jwason', name: '좌선', unit: '분', target_value: 30, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 1, created_at: created },
      { id: 'g_demo_108', name: '108배', unit: '회', target_value: 108, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 2, created_at: created },
      { id: 'g_demo_yeombul', name: '염불·기도', unit: '분', target_value: 20, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 3, created_at: created },
      { id: 'g_demo_gyeongjeon', name: '경전 읽기', unit: '분', target_value: 20, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 4, created_at: created },
      { id: 'g_demo_ango', name: '동안거 108배 완등', unit: '회', target_value: 10800, period_type: 'range', start_date: addDays(t, -27), end_date: addDays(t, 72), active: true, sort_order: 5, created_at: created }
    ];
  }

  function seedDays(goals) {
    let s = 20261228;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
    function pick(a) { return a[Math.floor(rnd() * a.length)]; }
    function wpick(pairs) {
      const total = pairs.reduce(function (a, p) { return a + p[1]; }, 0);
      const r = rnd() * total; let acc = 0;
      for (let i = 0; i < pairs.length; i++) { acc += pairs[i][1]; if (r < acc) return pairs[i][0]; }
      return pairs[pairs.length - 1][0];
    }
    const events = [
      ['새벽 좌선으로 하루를 열고, 오전에 경전을 읽었다.', ''],
      ['법회에 참석해 함께 염불하고 발원했다.', '법회'],
      ['병원에 다녀와서 몸을 살폈다.', '외출'],
      ['휴일 — 집에서 느긋하게 쉬며 책을 읽었다.', '휴일'],
      ['이른 아침 산책 후 좌선을 길게 했다.', ''],
      ['비가 와서 실내에서 염불과 독송에 집중했다.', ''],
      ['일정이 많아 좌선을 짧게만 했다.', '외출'],
      ['어깨가 결려서 108배를 절반만 했다.', '아픔'],
      ['나란다에서 함께 정진했다.', ''],
      ['집에서 조용히 독경하고 일찍 잠자리에 들었다.', '휴일']
    ];
    const todayStr = today();
    const days = {};
    for (let i = 30; i >= 1; i--) {
      const day = addDays(todayStr, -i);
      if (rnd() < 0.13) continue;
      const sleep = wpick([[5.5, 15], [6, 20], [6.5, 20], [7, 20], [7.5, 15], [8, 10]]);
      const caffeine = wpick([[0, 40], [1, 35], [2, 18], [3, 7]]);
      const cat = wpick([['맑음', 38], ['흐림', 32], ['비', 18], ['눈', 12]]);
      const tempBand = cat === '눈' ? 'neg' : wpick([['neg', 20], ['low', 24], ['mid', 28], ['high', 28]]);
      const temp = tempBand === 'neg' ? Math.round((-1 - rnd() * 6) * 10) / 10
        : tempBand === 'low' ? Math.round((0.5 + rnd() * 9) * 10) / 10
        : tempBand === 'mid' ? Math.round((10.5 + rnd() * 9) * 10) / 10
        : Math.round((20.5 + rnd() * 4) * 10) / 10;
      const code = cat === '맑음' ? pick([0, 1]) : cat === '흐림' ? pick([2, 3, 45]) : cat === '비' ? pick([61, 63, 80]) : pick([71, 73, 75]);
      const hum = cat === '맑음' ? Math.round(35 + rnd() * 20) : cat === '흐림' ? Math.round(55 + rnd() * 15) : cat === '비' ? Math.round(75 + rnd() * 20) : Math.round(65 + rnd() * 20);
      const pm10 = Math.round((22 + rnd() * 85) * 10) / 10;
      const pm25 = Math.round((pm10 * 0.5 + rnd() * 8) * 10) / 10;
      const mood = wpick([['평온', 35], ['기쁨', 15], ['산만', 18], ['졸림', 12], ['불안', 10], ['짜증', 10]]);
      const condition = wpick([['좋음', 35], ['보통', 35], ['피곤', 20], ['아픔', 10]]);

      let painLevel = 0; const painParts = [];
      if (condition === '아픔' || rnd() < 0.3) {
        painLevel = wpick([[1, 35], [2, 35], [3, 30]]);
        painParts.push(pick(PAIN_PARTS));
        if (rnd() < 0.3) painParts.push(pick(PAIN_PARTS));
      }
      const ev = pick(events);
      const tags = [];
      if (ev[1]) tags.push(ev[1]);
      if (rnd() < 0.28) { const extra = pick(['법회', '외출', '휴일', '아픔', '기타']); if (tags.indexOf(extra) < 0) tags.push(extra); }
      if (painLevel > 0 && tags.indexOf('아픔') < 0 && rnd() < 0.6) tags.push('아픔');

      const times = [];
      times.push(wpick([['새벽', 30], ['오전', 40], ['오후', 15], ['저녁', 10], ['밤', 5]]));
      if (rnd() < 0.35) { const t2 = pick(['새벽', '오전', '오후', '저녁', '밤']); if (times.indexOf(t2) < 0) times.push(t2); }
      const place = wpick([['나란다', 34], ['복지관', 38], ['이동', 10], ['절', 10], ['기타', 8]]);
      const medTaken = painLevel > 0 ? (rnd() < 0.85) : (rnd() < 0.15);

      let f = 0.5 + rnd() * 0.35;
      if (sleep >= 7) f += 0.18; else if (sleep < 6) f -= 0.16;
      if (caffeine === 0) f += 0.08; else if (caffeine >= 2) f -= 0.1;
      if (cat === '맑음') f += 0.06; else if (cat === '비' || cat === '눈') f -= 0.1;
      if (mood === '산만' || mood === '불안' || mood === '짜증') f -= 0.12;
      if (condition === '피곤' || condition === '아픔') f -= 0.18;
      if (times.indexOf('새벽') >= 0) f += 0.08;
      if (place === '나란다') f += 0.1; else if (place === '이동') f -= 0.06;
      if (painLevel >= 2) f -= 0.12; else if (painLevel === 1) f -= 0.04;
      if (rnd() < 0.12) f += 0.3;

      const values = {};
      goals.forEach(function (g) {
        const dt = window.Calc.dayTarget(g);
        let v = dt * (f + (rnd() * 0.2 - 0.1));
        if (v >= dt * 1.02) v = dt * (1 + rnd() * 0.15);
        if (v < 0) v = 0;
        v = g.unit === '분' ? Math.round(v / 5) * 5 : Math.round(v);
        if (g.unit === '회' && g.target_value === 108) v = Math.min(v, 216);
        values[g.id] = v;
      });

      const w = {
        ok: true, temp: temp, humidity: hum, code: code, desc: wmoDesc(code), cat: cat,
        pm10: pm10, pm25: pm25, pm10_grade: pmGrade(pm10, 'pm10'), pm25_grade: pmGrade(pm25, 'pm25'),
        place: '데모 동네', lat: null, lon: null, at: day + 'T07:30:00+09:00', source: 'demo'
      };
      days[day] = {
        day: day, main_event: ev[0], event_tags: tags, mood: mood, condition: condition,
        pain_level: painLevel, pain_parts: painParts, med_taken: medTaken,
        med_memo: painLevel > 0 ? (rnd() < 0.5 ? '진통제 1정' : '') : '',
        sleep_hours: sleep, caffeine_cups: caffeine, times: times, place: place,
        weather: w, values: values,
        created_at: day + 'T21:30:00+09:00', updated_at: day + 'T21:30:00+09:00'
      };
    }
    return days;
  }

  function demoDefaultGoals() {
    const created = new Date().toISOString();
    function id() { return 'g_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
    return [
      { id: id(), name: '좌선', unit: '분', target_value: 30, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 1, created_at: created },
      { id: id(), name: '108배', unit: '회', target_value: 108, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 2, created_at: created },
      { id: id(), name: '염불·기도', unit: '분', target_value: 20, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 3, created_at: created },
      { id: id(), name: '경전 읽기', unit: '분', target_value: 20, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 4, created_at: created }
    ];
  }

  function demoSeed() {
    const goals = seedGoals();
    return { goals: goals, days: seedDays(goals), chant: {}, prayerFamilies: [], prayerPeople: [] };
  }
  function demoClear() {
    return { goals: demoDefaultGoals(), days: {}, chant: {}, prayerFamilies: [], prayerPeople: [] };
  }

  window.Store = {
    cloud: cloud,
    rpc: rpc,
    // cache / queue / draft
    saveCache: saveCache, loadCacheSync: loadCacheSync, loadCacheAsync: loadCacheAsync, clearCache: clearCache,
    requestPersist: requestPersist,
    savePending: savePending, loadPending: loadPending,
    saveDraft: saveDraft, loadDraft: loadDraft, loadDraftAsync: loadDraftAsync, clearDraft: clearDraft,
    // demo seeds
    demoSeed: demoSeed, demoClear: demoClear,
    // weather
    wmoDesc: wmoDesc, wmoCat: wmoCat, pmGrade: pmGrade,
    fetchWeatherAt: fetchWeatherAt, reverseGeocode: reverseGeocode, getPosition: getPosition, searchPlace: searchPlace,
    getManualLoc: getManualLoc, setManualLoc: setManualLoc, clearManualLoc: clearManualLoc,
    // storage keys
    LS: LS, PAIN_PARTS: PAIN_PARTS
  };
})();
