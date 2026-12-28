// 수행기록 — 저장소(데모 localStorage / Supabase RPC 단일 창구) + 날씨 조회
(function () {
  'use strict';

  const CFG = window.SR_CONFIG || {};
  const SUPABASE_URL = String(CFG.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const SUPABASE_KEY = String(CFG.SUPABASE_KEY || '').trim();
  const cloud = !!(SUPABASE_URL && SUPABASE_KEY);

  const LS = {
    demo: 'sr_demo_v1',
    code: 'sr_code',
    manualLoc: 'sr_manual_loc'
  };

  function today() { return window.Calc.todayStr(); }
  function addDays(s, n) { return window.Calc.addDays(s, n); }

  // ==========================================================================
  // 1) Supabase — 단일 RPC public.sr_api(p_code, p_action, p_payload)
  // ==========================================================================
  async function rpc(action, payload, code) {
    let res;
    try {
      res = await fetch(SUPABASE_URL + '/rest/v1/rpc/sr_api', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + SUPABASE_KEY
        },
        body: JSON.stringify({ p_code: code == null ? '' : code, p_action: action, p_payload: payload || {} })
      });
    } catch (e) {
      const err = new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
      err.code = 'NETWORK';
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const msg = (data && (data.message || data.hint || data.error)) || ('서버 응답이 올바르지 않습니다 (HTTP ' + res.status + ').');
      const err = new Error(msg);
      err.code = 'HTTP_' + res.status;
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
  // 2) 데모(체험) 저장소 — 이 브라우저 localStorage 에만 저장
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

  // ---------- 데모 씨앗 자료 (가명·가짜 날씨, 실제 개인정보 없음) ----------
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
      // 가중치 합이 1이든 100이든 모두 받도록 합계로 나눠 뽑는다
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
      ['선원에서 함께 정진했다.', ''],
      ['집에서 조용히 독경하고 일찍 잠자리에 들었다.', '휴일']
    ];
    const todayStr = today();
    const days = {};
    for (let i = 30; i >= 1; i--) {
      const day = addDays(todayStr, -i);
      if (rnd() < 0.13) continue; // 기록을 거른 날
      const sleep = wpick([[5.5, 15], [6, 20], [6.5, 20], [7, 20], [7.5, 15], [8, 10]]);
      const caffeine = wpick([[0, 40], [1, 35], [2, 18], [3, 7]]);
      const cat = wpick([['맑음', 0.38], ['흐림', 0.32], ['비', 0.18], ['눈', 0.12]]);
      // 기온 구간 4가지(영하·0~10℃·10~20℃·20℃ 이상)가 모두 고루 나오도록 가짜 기온을 뽑는다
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
      const place = wpick([['선원', 34], ['집', 38], ['이동', 10], ['절', 10], ['기타', 8]]);
      const medTaken = painLevel > 0 ? (rnd() < 0.85) : (rnd() < 0.15);

      let f = 0.5 + rnd() * 0.35;
      if (sleep >= 7) f += 0.18; else if (sleep < 6) f -= 0.16;
      if (caffeine === 0) f += 0.08; else if (caffeine >= 2) f -= 0.1;
      if (cat === '맑음') f += 0.06; else if (cat === '비' || cat === '눈') f -= 0.1;
      if (mood === '산만' || mood === '불안' || mood === '짜증') f -= 0.12;
      if (condition === '피곤' || condition === '아픔') f -= 0.18;
      if (times.indexOf('새벽') >= 0) f += 0.08;
      if (place === '선원') f += 0.1; else if (place === '이동') f -= 0.06;
      if (painLevel >= 2) f -= 0.12; else if (painLevel === 1) f -= 0.04;
      if (rnd() < 0.12) f += 0.3; // 잘한 날

      const values = {};
      goals.forEach(function (g) {
        const dt = window.Calc.dayTarget(g);
        let v = dt * (f + (rnd() * 0.2 - 0.1));
        if (v >= dt * 1.02) v = dt * (1 + rnd() * 0.15); // 목표를 넘긴 날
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

  function demoSeed() {
    const goals = seedGoals();
    return { goals: goals, days: seedDays(goals) };
  }
  function demoSave(raw) {
    try { localStorage.setItem(LS.demo, JSON.stringify(raw)); } catch (e) { /* 저장 공간 부족 등은 조용히 넘어감 */ }
  }
  function demoLoad() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(LS.demo) || 'null'); } catch (e) { raw = null; }
    if (!raw || !Array.isArray(raw.goals) || !raw.days || typeof raw.days !== 'object') {
      raw = demoSeed();
      demoSave(raw);
    }
    raw.goals.sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
    return raw;
  }
  function demoReset() {
    try { localStorage.removeItem(LS.demo); } catch (e) { /* 무시 */ }
    return demoLoad();
  }
  function demoClearAll() {
    const raw = { goals: demoDefaultGoals(), days: {} };
    demoSave(raw);
    return raw;
  }
  function demoDefaultGoals() {
    // 처음 시작할 때의 예시 항목 4개 (편집 가능)
    const created = new Date().toISOString();
    return [
      { id: 'g_' + Math.random().toString(36).slice(2, 10), name: '좌선', unit: '분', target_value: 30, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 1, created_at: created },
      { id: 'g_' + Math.random().toString(36).slice(2, 10), name: '108배', unit: '회', target_value: 108, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 2, created_at: created },
      { id: 'g_' + Math.random().toString(36).slice(2, 10), name: '염불·기도', unit: '분', target_value: 20, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 3, created_at: created },
      { id: 'g_' + Math.random().toString(36).slice(2, 10), name: '경전 읽기', unit: '분', target_value: 20, period_type: 'daily', start_date: null, end_date: null, active: true, sort_order: 4, created_at: created }
    ];
  }
  function demoSaveDay(day, entry) {
    const raw = demoLoad();
    const now = new Date().toISOString();
    const prev = raw.days[day];
    raw.days[day] = Object.assign({}, entry, { day: day, created_at: prev ? prev.created_at : now, updated_at: now });
    demoSave(raw);
    return raw.days[day];
  }
  function demoDeleteDay(day) {
    const raw = demoLoad();
    delete raw.days[day];
    demoSave(raw);
  }
  function demoSaveGoal(goal) {
    const raw = demoLoad();
    const now = new Date().toISOString();
    const idx = raw.goals.findIndex(function (g) { return g.id === goal.id; });
    let saved;
    if (idx >= 0) {
      saved = Object.assign({}, raw.goals[idx], goal, { updated_at: now });
      raw.goals[idx] = saved;
    } else {
      const maxSort = raw.goals.reduce(function (m, g) { return Math.max(m, g.sort_order || 0); }, 0);
      saved = Object.assign({
        id: 'g_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
        created_at: now, updated_at: now, sort_order: maxSort + 1, active: true
      }, goal);
      raw.goals.push(saved);
    }
    raw.goals.sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
    demoSave(raw);
    return saved;
  }
  function demoSetGoalActive(id, active) {
    const raw = demoLoad();
    const g = raw.goals.find(function (x) { return x.id === id; });
    if (!g) throw new Error('목표를 찾을 수 없습니다.');
    g.active = !!active;
    g.updated_at = new Date().toISOString();
    demoSave(raw);
    return g;
  }
  function demoImportAll(goals, days) {
    const now = new Date().toISOString();
    const gs = (goals || []).map(function (g, i) {
      return {
        id: String(g.id || ('g_' + Math.random().toString(36).slice(2, 10))),
        name: String(g.name || '목표'), unit: String(g.unit || ''),
        target_value: Number(g.target_value) || 1,
        period_type: g.period_type === 'range' ? 'range' : 'daily',
        start_date: g.period_type === 'range' ? g.start_date : null,
        end_date: g.period_type === 'range' ? g.end_date : null,
        active: g.active !== false,
        sort_order: g.sort_order != null ? g.sort_order : i + 1,
        created_at: g.created_at || now, updated_at: now
      };
    });
    const ds = {};
    (days || []).forEach(function (d) {
      if (!d || !d.day) return;
      ds[d.day] = Object.assign({
        event_tags: [], mood: '', condition: '', pain_level: 0, pain_parts: [], med_taken: false, med_memo: '',
        sleep_hours: null, caffeine_cups: null, times: [], place: '', weather: {}, values: {}
      }, d, { day: d.day, updated_at: now, created_at: d.created_at || now });
    });
    const raw = { goals: gs, days: ds };
    demoSave(raw);
    return { goals: gs.length, days: Object.keys(ds).length };
  }

  // ==========================================================================
  // 3) 날씨 — Open-Meteo(무료·무키) + BigDataCloud 역지오코딩(무료·무키)
  // ==========================================================================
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
    // 1) OpenStreetMap Nominatim — 한국의 시·군·구·동 이름 검색에 강하다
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

    // 2) 대체: Open-Meteo 지오코딩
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

  window.Store = {
    cloud: cloud,
    rpc: rpc,
    // demo
    demoLoad: demoLoad, demoReset: demoReset, demoClearAll: demoClearAll, demoDefaultGoals: demoDefaultGoals,
    demoSaveDay: demoSaveDay, demoDeleteDay: demoDeleteDay, demoSaveGoal: demoSaveGoal,
    demoSetGoalActive: demoSetGoalActive, demoImportAll: demoImportAll,
    // weather
    wmoDesc: wmoDesc, wmoCat: wmoCat, pmGrade: pmGrade,
    fetchWeatherAt: fetchWeatherAt, reverseGeocode: reverseGeocode, getPosition: getPosition, searchPlace: searchPlace,
    getManualLoc: getManualLoc, setManualLoc: setManualLoc, clearManualLoc: clearManualLoc,
    // storage keys
    LS: LS, PAIN_PARTS: PAIN_PARTS
  };
})();
