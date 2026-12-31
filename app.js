// 수행일지 — 화면과 동작 (계산은 calc.js, 음력은 data/lunar.js, 문구는 data/texts.js·data/mn10.js, 저장은 store.js)
(function () {
  'use strict';

  const C = window.Calc;
  const S = window.Store;
  const LUN = window.Lunar;
  const TX = window.Texts;
  const MN = window.MN10;
  const SU = window.SUTRAS || {};
  const CH = window.CHANGS || {};
  const DM = window.DIAMOND || {};   // 금강경(v30) — 조계종 표준 금강반야바라밀경 (data/diamond.js)

  const TAGS_PRESET = ['법회', '외출', '휴일', '아픔', '기타'];
  const PLACE_PRESET = ['나란다', '복지관', '이동', '기타'];
  const PAIN_LABELS = ['0 없음', '1 약함', '2 중간', '3 심함'];
  const SWELL_LABELS = C.SWELL_LABELS || ['0 없음', '1 약간', '2 중간', '3 심함'];
  const CYCLE_STAGE = '__cycle';
  const SWELL_PREFIX = '__swell_';
  // 태그 숨김 표식 — sr_chant_logs 표에 숨김 단계(__tag_hide_<태그>)로 저장한다.
  // 자리(day)는 sr_do_save_chant 의 날짜 허용 범위(2020-01-01~2100-12-31) 안의 가장 낮은 날을 쓴다.
  const TAG_HIDE_DAY = '2020-01-01';
  const TAG_HIDE_PREFIX = '__tag_hide_';
  // 주요사건을 비워 저장할 때 서버로만 보내는 채움 문자 (PostgreSQL btrim 은 공백만 지우므로 통과)
  const EMPTY_EVENT_TOKEN = '\u200b';
  const BOWEL_CLASS = { '없음': 'none', '딱딱': 'hard', '양호': 'ok', '무름': 'soft', '설사': 'diarrhea' };
  const SAMPLE_MIN = 5;
  const FS_KEY = 'sr_fontsize';
  const STAGES = TX.STAGES;
  const STAGE_KEYS = STAGES.map(function (s) { return s.key; });
  const CHANT_FAM = 'chuwon_fam:';
  const MN_CHAPTER_SHORT = ['몸', '느낌', '마음', '법', '맺음'];
  // 대념처경(v33) — 종이책(일지 목표값)과 앱 읽음(내부 표식 mn10_app)을 합쳐 오늘·독송·일지가 같은 횟수를 본다.
  // mn10_app 은 sr_chant_logs 의 숨김 표식이며 독송 5단계 집계·관리·CSV에는 세지 않는다.
  const MN10_STAGE = 'mn10';
  const MN10_APP_STAGE = 'mn10_app';

  // ---------- 상태 ----------
  const state = {
    ready: false,
    mode: 'demo',           // 'cloud' | 'demo'
    ready2: false,
    goals: [],
    days: {},
    chant: {},              // { 'YYYY-MM-DD': { stageKey: doneAtIso } }
    prayerFamilies: [],
    prayerPeople: [],
    view: 'today',
    jtab: 'record',
    editDay: C.todayStr(),
    chantStage: 'sangui',
    chantDay: C.todayStr(),
    chantPrayerTab: 'alive',   // 축원 카드 탭 — 'alive'(생축) | 'memorial'(영가)
    chantMode: 'daily',       // 'daily'(일일 독송) | 'sutra'(경전·다라니)
    sutraId: null,            // null(7종 목록) | 'diamond' | 'cheonsu' | 'cheonsu_ko' | 'sinmyo' | 'yakchang' | 'beopseong' | 'yeongga'
    sutraScript: 'ko',        // 'ko' | 'both' | 'zh' — 신묘·약찬게·법성게
    csScript: 'both',         // 천수경(v34) 표기 방식 — 'both'(한자 병기, 기본) | 'ko' | 'zh'
    dmTab: 'recite',          // 금강경 안쪽 탭 — 'recite'(독송) | 'gathas'(게송) | 'learn'(안내)
    dmToc: false,             // 1~32분 목차 펼침
    dmCh: 1,                  // 금강경 지금 보고 있는 분(1~32) — 스크롤 위치로 갱신
    dmMode: 'both',           // 표기 방식 — 'both'(한자 병기, 기본) | 'eum'(한글 음만) | 'han'(한문만)
    dmKor: false,             // 번역 표시 (기기 로컬 sr_diamond_prefs)
    dmAwake: false,           // 화면 켜짐(Wake Lock)
    calMonth: C.todayStr().slice(0, 7),
    calSelDay: C.todayStr(),
    prayerMgrQuery: '',
    code: '',
    sync: { status: 'connecting', lastSync: null, lastError: '', dbOutdated: false }
  };

  let form = null;                 // 일지 기록 입력 상태
  let weatherState = { data: null, source: 'none', loading: false, error: '' };
  let weatherReqId = 0;
  let manualOpen = false;
  let manualQuery = '';
  let manualResults = [];
  let manualMsg = '';
  let dirty = false;
  let draftRestored = false;
  let draftTimer = null;
  let editingGoalId = null;
  let goalModalType = 'daily';
  let authMode = '';
  let toastTimer = null;
  let lastY = 0;
  let scrollTicking = false;
  let tagEditMode = false;         // 태그 편집 모드 — 칩에 ×를 띄우고 누르면 그 태그를 지운다

  // 동기화 대기열
  let pending = [];
  let flushing = false;
  let flushTimer = null;

  // 축원카드 모드 상태 (v27) — 보기(null)·추가·일괄 수정·일괄 삭제
  // { mode:'add'|'edit', tab, cards:[{tab,mode,familyId,address,bokwi,rows,deletedIds,error}] }
  // { mode:'delete', tab, selected:{familyId:true} }
  let prayerUi = null;

  // 금강경(v30) 상태 — 이어 읽기·표시 설정은 기기 로컬에만 저장한다(5단계 독송 집계·DB 무관)
  const DM_STATE_KEY = 'sr_diamond_state';   // { bun: 제N분, doneDay: 'YYYY-MM-DD', doneAt: iso }
  const DM_PREF_KEY = 'sr_diamond_prefs';    // { mode: 'both'|'eum'|'han', kor: 0|1 }
  const DM_ORIGIN = 'https://shesrab.github.io/geumganggyeong/';
  let dmBeads = [0, 0, 0, 0];                // 송경의식 진언별 3독 염주 점(0~3)
  let dmClockSec = 0, dmClockRun = false, dmClockTimer = null;
  let dmWakeLock = null, dmWantAwake = false;

  // 축원 모달 상태
  let editingFamilyId = null;
  let pfType = '생존축원';
  let editingPersonId = null;
  let editingPersonFamilyId = null;
  let ppKind = 'alive';

  // ---------- 도우미 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function escBr(s) { return esc(s).replace(/\n/g, '<br>'); }
  function fmtNum(n) {
    if (n == null || n === '' || !isFinite(Number(n))) return '–';
    return Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }
  // 주요사건 글에서 서버 채움 문자(\u200b)를 지우고 앞뒤 공백을 걷어 낸다.
  function cleanEventText(s) { return String(s == null ? '' : s).replace(/\u200b/g, '').trim(); }
  // 서버로 보낼 때는 빈 주요사건을 채움 문자로 바꿔 보낸다(DB의 not null·빈 값 검사 통과용).
  function toDbEvent(s) { const c = cleanEventText(s); return c === '' ? EMPTY_EVENT_TOKEN : c; }
  function pct(r) { return (r == null || !isFinite(r)) ? '–' : Math.round(r) + '%'; }
  function clockOf(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return '';
    return C.pad(d.getHours()) + ':' + C.pad(d.getMinutes());
  }
  function nowIso() { return new Date().toISOString(); }
  function uid(prefix, len) {
    let s = '';
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < (len || 10); i++) s += chars[Math.floor(Math.random() * chars.length)];
    return prefix + s + Date.now().toString(36).slice(-4);
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-show'); }, 2600);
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

  // ---------- 오류 구분 (자동 로그인 안정화의 핵심) ----------
  function rpcErr(res) {
    const err = new Error((res && res.message) || '요청을 처리하지 못했습니다.');
    err.code = (res && res.code) || 'ERR';
    return err;
  }
  function isAuthErr(err) {
    const c = err && err.code;
    return c === 'BAD_CODE' || c === 'NOT_SET' || c === 'HTTP_401' || c === 'HTTP_403';
  }
  function isTransient(err) {
    const c = (err && err.code) || '';
    return c === 'NETWORK' || c === 'TIMEOUT' || c === 'BAD_RESPONSE' || c === 'HTTP_408' || c === 'HTTP_429' || /^HTTP_5\d\d$/.test(c);
  }
  // 일시적 오류만 백오프로 다시 시도한다. BAD_CODE·HTTP 4xx(인증 외)는 다시 시도하지 않는다.
  async function rpcRetry(action, payload, code, tries) {
    const max = tries == null ? 2 : tries;
    let last = null;
    for (let i = 0; i <= max; i++) {
      try {
        const res = await S.rpc(action, payload || {}, code == null ? state.code : code);
        if (!res || res.ok !== true) throw rpcErr(res);
        return res;
      } catch (err) {
        last = err;
        if (!isTransient(err) || i >= max) throw err;
        await sleep(500 * Math.pow(2, i) + Math.floor(Math.random() * 200));
      }
    }
    throw last;
  }
  async function apiDirect(action, payload, code, tries) {
    return await rpcRetry(action, payload || {}, code == null ? state.code : code, tries == null ? 1 : tries);
  }

  // ==========================================================================
  // 글씨 크기 (관리 탭 · 독송 탭 동기화)
  // ==========================================================================
  function applyFontSize(fs) {
    if (['100', '125', '150'].indexOf(String(fs)) < 0) fs = '100';
    document.documentElement.setAttribute('data-fs', String(fs));
    try { localStorage.setItem(FS_KEY, String(fs)); } catch (e) { /* 무시 */ }
    syncFsButtons();
  }
  function syncFsButtons() {
    const fs = document.documentElement.getAttribute('data-fs') || '100';
    ['fsGroup', 'chantFsGroup'].forEach(function (id) {
      const g = $(id);
      if (!g) return;
      Array.prototype.forEach.call(g.querySelectorAll('[data-fs]'), function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-fs') === fs ? 'true' : 'false');
      });
    });
  }

  // ==========================================================================
  // 로컬 데이터 · 캐시 · 동기화 대기열
  // ==========================================================================
  function sortedGoals() {
    state.goals.sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); });
  }
  function sortedFamilies() {
    return state.prayerFamilies.slice().sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')); });
  }
  function applyData(d) {
    state.goals = Array.isArray(d.goals) ? d.goals.slice() : [];
    state.days = (d.days && typeof d.days === 'object') ? d.days : {};
    state.chant = (d.chant && typeof d.chant === 'object') ? d.chant : {};
    state.prayerFamilies = Array.isArray(d.prayerFamilies) ? d.prayerFamilies.slice() : [];
    state.prayerPeople = Array.isArray(d.prayerPeople) ? d.prayerPeople.slice() : [];
    sortedGoals();
  }
  function persistCache() {
    S.saveCache({
      mode: state.mode,
      v2LocalOnly: state.mode === 'cloud' && state.sync.dbOutdated === true,
      goals: state.goals,
      days: state.days,
      chant: state.chant,
      prayerFamilies: state.prayerFamilies,
      prayerPeople: state.prayerPeople
    });
  }
  function persistPending() { S.savePending(pending); }
  function readCode() { try { return localStorage.getItem(S.LS.code) || ''; } catch (e) { return ''; } }
  function writeCode(code) { state.code = code; try { localStorage.setItem(S.LS.code, code); } catch (e) { /* 무시 */ } }
  function clearStoredCode() { state.code = ''; try { localStorage.removeItem(S.LS.code); } catch (e) { /* 무시 */ } }

  function upsertLocalFamily(f) {
    if (!f || !f.id) return;
    const i = state.prayerFamilies.findIndex(function (x) { return x.id === f.id; });
    if (i >= 0) state.prayerFamilies[i] = Object.assign({}, state.prayerFamilies[i], f);
    else state.prayerFamilies.push(Object.assign({}, f));
  }
  function upsertLocalPerson(p) {
    if (!p || !p.id) return;
    const i = state.prayerPeople.findIndex(function (x) { return x.id === p.id; });
    if (i >= 0) state.prayerPeople[i] = Object.assign({}, state.prayerPeople[i], p);
    else state.prayerPeople.push(Object.assign({}, p));
  }
  function upsertLocalGoal(g) {
    if (!g) return;
    const idx = state.goals.findIndex(function (x) { return x.id === g.id; });
    if (idx >= 0) state.goals[idx] = Object.assign({}, state.goals[idx], g); else state.goals.push(g);
    sortedGoals();
  }
  function applyLocalSaveDay(day, entry, values) {
    const now = nowIso();
    const prev = state.days[day];
    state.days[day] = Object.assign({}, entry, {
      day: day, values: values || {},
      created_at: prev ? prev.created_at : (entry.created_at || now),
      updated_at: now
    });
    return state.days[day];
  }
  // 하루 기록을 서버로 보내는 대기열에 넣는다. 이 기기(state.days)에는 빈 주요사건을 '' 로 두고, 보낼 때만 채움 문자로 바꿔 싣는다.
  function queueSaveDay(day, entry, values) {
    const payloadEntry = Object.assign({}, entry, { main_event: toDbEvent(entry.main_event) });
    enqueue('save_day', { day: day, entry: payloadEntry, values: values || entry.values || {} });
  }

  function enqueue(action, payload) {
    if (state.mode !== 'cloud') return;
    pending.push({ id: uid('op_', 6), action: action, payload: payload || {}, ts: Date.now() });
    persistPending();
    updateSyncUi();
    scheduleFlush(50);
  }
  function scheduleFlush(delay) {
    if (state.mode !== 'cloud' || !state.code) return;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(function () { flushPending(); }, delay == null ? 60 : delay);
  }
  function applyOpLocally(op) {
    const p = op.payload || {};
    switch (op.action) {
      case 'save_day':
        if (p.day && p.entry) {
          const prev = state.days[p.day];
          state.days[p.day] = Object.assign({}, p.entry, {
            day: p.day, values: p.values || p.entry.values || {},
            main_event: cleanEventText(p.entry.main_event),
            created_at: prev ? prev.created_at : (p.entry.created_at || new Date(op.ts).toISOString()),
            updated_at: p.entry.updated_at || new Date(op.ts).toISOString()
          });
        }
        break;
      case 'delete_day': delete state.days[p.day]; break;
      case 'save_goal': if (p.goal) { upsertLocalGoal(Object.assign({}, p.goal)); } break;
      case 'set_goal_active': {
        const g = state.goals.find(function (x) { return x.id === p.id; });
        if (g) g.active = !!p.active;
        break;
      }
      case 'save_chant':
        if (p.day && p.stage) {
          if (p.done) { (state.chant[p.day] = state.chant[p.day] || {})[p.stage] = p.done_at || new Date(op.ts).toISOString(); }
          else if (state.chant[p.day]) { delete state.chant[p.day][p.stage]; if (!Object.keys(state.chant[p.day]).length) delete state.chant[p.day]; }
        }
        break;
      case 'save_prayer_family': if (p.family) upsertLocalFamily(p.family); break;
      case 'delete_prayer_family':
        if (p.id) {
          state.prayerFamilies = state.prayerFamilies.filter(function (f) { return f.id !== p.id; });
          state.prayerPeople = state.prayerPeople.filter(function (x) { return x.family_id !== p.id; });
        }
        break;
      case 'save_prayer_person': if (p.person) upsertLocalPerson(p.person); break;
      case 'delete_prayer_person': if (p.id) state.prayerPeople = state.prayerPeople.filter(function (x) { return x.id !== p.id; }); break;
    }
  }

  async function flushPending() {
    if (flushing || state.mode !== 'cloud' || !state.code) return;
    if (!pending.length) { updateSyncUi(); return; }
    flushing = true;
    while (pending.length) {
      const op = pending[0];
      try {
        await apiDirect(op.action, op.payload, null, 0);
        pending.shift();
        persistPending();
        state.sync.status = 'online';
        state.sync.lastSync = nowIso();
        state.sync.lastError = '';
      } catch (err) {
        if (isAuthErr(err)) { onAuthFailure(err); break; }
        if (isTransient(err)) {
          state.sync.status = 'offline';
          state.sync.lastError = err.message || '';
          break;
        }
        if (err.code === 'ACTION' || err.code === 'HTTP_404') {
          // 서버 DB가 아직 v2로 업데이트되지 않음 → 로컬 저장 유지, 안내 배지 표시
          state.sync.dbOutdated = true;
          pending.shift();
          persistPending();
          persistCache();
          continue;
        }
        // 그 밖의 서버 거절(값 오류 등)은 대기열에서 빼고 최근 오류로 기록
        state.sync.lastError = err.message || '';
        pending.shift();
        persistPending();
      }
    }
    flushing = false;
    updateSyncUi();
    if (state.view === 'manage') renderSyncCard();
  }

  async function cloudLoad(opts) {
    const pre = pending.slice();
    const localRec = S.loadCacheSync();
    const local = (localRec && localRec.data && localRec.data.mode === 'cloud') ? localRec.data : null;
    const localOnly = !!(local && local.v2LocalOnly);
    const res = await rpcRetry('load', {}, state.code, 1);
    state.goals = Array.isArray(res.goals) ? res.goals.slice() : [];
    state.days = {};
    (res.days || []).forEach(function (d) {
      if (d && d.day) {
        if (d.main_event != null) d.main_event = cleanEventText(d.main_event);
        state.days[d.day] = d;
      }
    });
    const hasV2 = Array.isArray(res.chant_logs) && Array.isArray(res.prayer_families) && Array.isArray(res.prayer_people);
    const uploadOps = [];
    if (hasV2) {
      state.chant = {};
      (res.chant_logs || []).forEach(function (r) {
        if (r && r.day && r.stage) (state.chant[r.day] = state.chant[r.day] || {})[r.stage] = r.done_at || nowIso();
      });
      state.prayerFamilies = Array.isArray(res.prayer_families) ? res.prayer_families.slice() : [];
      state.prayerPeople = Array.isArray(res.prayer_people) ? res.prayer_people.slice() : [];
      state.sync.dbOutdated = false;
      if (localOnly && local) {
        // DB 업데이트 전에 이 기기에만 저장해 둔 독송·축원을 서버에 아직 없으면 얹어 올린다
        Object.keys(local.chant || {}).forEach(function (day) {
          Object.keys(local.chant[day] || {}).forEach(function (stage) {
            if (!getChant(day, stage)) {
              (state.chant[day] = state.chant[day] || {})[stage] = local.chant[day][stage];
              uploadOps.push({ action: 'save_chant', payload: { day: day, stage: stage, done: true, done_at: local.chant[day][stage] } });
            }
          });
        });
        (local.prayerFamilies || []).forEach(function (f) {
          if (f && f.id && !state.prayerFamilies.some(function (x) { return x.id === f.id; })) {
            state.prayerFamilies.push(f);
            uploadOps.push({ action: 'save_prayer_family', payload: { family: f } });
          }
        });
        (local.prayerPeople || []).forEach(function (pp) {
          if (pp && pp.id && pp.family_id && state.prayerFamilies.some(function (x) { return x.id === pp.family_id; }) && !state.prayerPeople.some(function (x) { return x.id === pp.id; })) {
            state.prayerPeople.push(pp);
            uploadOps.push({ action: 'save_prayer_person', payload: { person: pp } });
          }
        });
      }
    } else {
      // 서버 DB가 아직 업데이트되지 않음 → 이 기기에 저장된 독송·축원 사본을 그대로 유지
      state.chant = (local && local.chant) ? local.chant : {};
      state.prayerFamilies = (local && local.prayerFamilies) ? local.prayerFamilies : [];
      state.prayerPeople = (local && local.prayerPeople) ? local.prayerPeople : [];
      state.sync.dbOutdated = true;
    }
    sortedGoals();
    // 아직 서버에 못 보낸 변경을 로컬에 다시 얹는다
    pre.forEach(function (op) { applyOpLocally(op); });
    if (uploadOps.length) {
      uploadOps.forEach(function (op) {
        pending.push({ id: uid('op_', 6), action: op.action, payload: op.payload, ts: Date.now() });
      });
      persistPending();
    }
    persistCache();
    if (opts && opts.keepView && state.ready) refreshAllViews();
    else showApp();
    if (pending.length) scheduleFlush(20);
  }

  async function handleStartupFailure(e) {
    // 여기서는 절대 저장된 접속 코드를 지우지 않는다.
    const rec = await S.loadCacheAsync();
    if (state.code && rec && rec.data && rec.data.mode === 'cloud') {
      applyData(rec.data);
      state.sync.status = 'offline';
      state.sync.lastError = (e && e.message) || '';
      showApp();
      updateSyncUi();
      toast('서버에 연결하지 못했습니다. 이 기기에 저장된 기록으로 이어갑니다.');
      return;
    }
    showAuth('error', (e && e.message) || '서버에 연결하지 못했습니다.');
  }

  // ==========================================================================
  // 시작 · 접속 코드 (Supabase 모드)
  // ==========================================================================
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
    if (!btn) return;
    if (b) {
      btn.dataset.label = btn.textContent;
      btn.textContent = '확인 중…';
      btn.disabled = true;
    } else {
      if (btn.dataset.label) btn.textContent = btn.dataset.label;
      btn.disabled = false;
    }
  }
  function onAuthFailure(err) {
    state.sync.status = 'auth';
    updateSyncUi();
    if (err && err.code === 'NOT_SET') { clearStoredCode(); showAuth('setup'); return; }
    // 서버가 명시적으로 인증 실패(BAD_CODE·HTTP 401/403)를 돌려줄 때만 저장 코드를 지운다
    clearStoredCode();
    showAuth('login', (err && err.code === 'BAD_CODE') ? '코드가 맞지 않습니다. 다시 입력해 주세요.' : '다시 로그인해 주세요.');
  }
  function handleErr(err) {
    if (isAuthErr(err)) { onAuthFailure(err); return; }
    toast((err && err.message) || '처리하지 못했습니다.');
  }

  async function initCloud() {
    state.mode = 'cloud';
    state.code = readCode();
    state.sync.status = 'connecting';
    showAuth('checking');
    let st;
    try { st = await rpcRetry('status', {}, '', 2); }
    catch (e) { return handleStartupFailure(e); }
    if (!st.configured) { showAuth('setup'); return; }
    if (!state.code) { showAuth('login'); return; }
    try { await rpcRetry('verify', {}, state.code, 2); }
    catch (e) {
      if (isAuthErr(e)) {
        if (e.code === 'NOT_SET') { clearStoredCode(); showAuth('setup'); return; }
        clearStoredCode();
        showAuth('login', e.code === 'BAD_CODE' ? '코드가 맞지 않습니다.' : '다시 로그인해 주세요.');
        return;
      }
      return handleStartupFailure(e);
    }
    try {
      await cloudLoad();
      state.sync.status = 'online';
      state.sync.lastError = '';
      state.sync.lastSync = nowIso();
      updateSyncUi();
      if (state.view === 'manage') renderSyncCard();
    } catch (e) {
      if (isAuthErr(e)) {
        clearStoredCode();
        showAuth('login', e.code === 'BAD_CODE' ? '코드가 맞지 않습니다.' : '다시 로그인해 주세요.');
        return;
      }
      return handleStartupFailure(e);
    }
  }

  async function onAuthSubmit() {
    const code = ($('authCode').value || '').trim();
    if (authMode === 'setup') {
      const code2 = ($('authConfirm').value || '').trim();
      if (!/^\S{4,32}$/.test(code)) { showAuthErr('접속 코드는 공백 없이 4~32자로 정해 주세요.'); return; }
      if (code !== code2) { showAuthErr('두 번 적은 코드가 다릅니다.'); return; }
      try {
        setAuthBusy(true);
        await apiDirect('bootstrap', { code: code }, '', 1);
        writeCode(code);
        await cloudLoad();
        state.sync.status = 'online';
        state.sync.lastSync = nowIso();
        updateSyncUi();
      } catch (e) { setAuthBusy(false); showAuthErr(e.message); }
    } else if (authMode === 'login') {
      if (!code) { showAuthErr('접속 코드를 입력해 주세요.'); return; }
      try {
        setAuthBusy(true);
        await rpcRetry('verify', {}, code, 1);
        writeCode(code);
        await cloudLoad();
        state.sync.status = 'online';
        state.sync.lastSync = nowIso();
        updateSyncUi();
        if (pending.length) scheduleFlush(30);
      } catch (e) {
        setAuthBusy(false);
        showAuthErr(e.code === 'BAD_CODE' ? '코드가 맞지 않습니다.' : e.message);
      }
    }
  }

  function initDemo() {
    state.mode = 'demo';
    state.code = '';
    state.sync.status = 'demo';
    const rec = S.loadCacheSync();
    if (rec && rec.data && rec.data.mode === 'demo') {
      applyData(rec.data);
    } else {
      const seeded = S.demoSeed();
      applyData({ goals: seeded.goals, days: seeded.days, chant: seeded.chant, prayerFamilies: seeded.prayerFamilies, prayerPeople: seeded.prayerPeople });
      persistCache();
    }
    showApp();
  }

  function showApp() {
    $('authScreen').hidden = true;
    state.editDay = C.todayStr();
    state.chantDay = state.editDay;
    state.calMonth = state.editDay.slice(0, 7);
    state.calSelDay = state.editDay;
    loadDay(state.editDay);
    renderToday();
    renderChantTabs();
    renderChantContent();
    renderCalendar();
    renderAnalysis();
    renderManage();
    switchView('today', { noScroll: true });
    state.ready = true;
    updateSyncUi();
  }
  function refreshAllViews() {
    const keepDay = state.editDay;
    loadDay(keepDay);
    renderToday();
    renderChantContent();
    renderCalendar();
    renderAnalysis();
    renderManage();
    updateSyncUi();
  }

  // ---------- 상태 표시 ----------
  function updateModeBadge() {
    const b = $('modeBadge');
    if (!b) return;
    if (state.mode === 'demo') { b.hidden = false; b.textContent = '데모 데이터'; return; }
    if (state.sync.dbOutdated) { b.hidden = false; b.textContent = 'DB 업데이트 필요'; return; }
    if (state.sync.status === 'offline') { b.hidden = false; b.textContent = '오프라인'; return; }
    if (pending.length) { b.hidden = false; b.textContent = '동기화 중 ' + pending.length; return; }
    b.hidden = true;
  }
  function updateSyncUi() {
    updateModeBadge();
    if (state.view === 'manage' && state.ready) renderSyncCard();
  }

  async function syncNow() {
    if (state.mode !== 'cloud') { toast('지금은 데모 모드입니다.'); return; }
    if (!state.code) { showAuth('login'); return; }
    state.sync.status = 'connecting';
    updateSyncUi();
    try { await rpcRetry('verify', {}, state.code, 1); }
    catch (e) {
      if (isAuthErr(e)) { onAuthFailure(e); return; }
      if (isTransient(e)) {
        state.sync.status = 'offline'; state.sync.lastError = e.message || '';
        updateSyncUi();
        toast('서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
        return;
      }
      state.sync.status = 'online';
      toast(e.message || '동기화하지 못했습니다.');
      return;
    }
    try {
      await cloudLoad({ keepView: true });
      state.sync.status = 'online';
      state.sync.lastError = '';
      state.sync.lastSync = nowIso();
      updateSyncUi();
      toast('동기화했습니다.');
      if (pending.length) scheduleFlush(20);
    } catch (e) {
      if (isAuthErr(e)) { onAuthFailure(e); return; }
      if (isTransient(e)) {
        state.sync.status = 'offline'; state.sync.lastError = e.message || '';
        updateSyncUi();
        toast('서버에 연결하지 못했습니다.');
      } else toast(e.message || '동기화하지 못했습니다.');
    }
  }

  // ==========================================================================
  // 음력 · 재일 · 기일 도우미
  // ==========================================================================
  function lunarOf(day) { return LUN.solarToLunar(day); }
  function observancesOn(day) { return LUN.observancesOn(day); }
  function familyOf(id) { return state.prayerFamilies.find(function (f) { return f.id === id; }) || null; }
  function peopleOf(familyId) {
    return state.prayerPeople.filter(function (p) { return p.family_id === familyId; })
      .sort(function (a, b) { return (a.kind === b.kind ? 0 : (a.kind === 'alive' ? -1 : 1)) || String(a.relation || '').localeCompare(String(b.relation || '')) || String(a.created_at || '').localeCompare(String(b.created_at || '')); });
  }
  function personDateLabel(p, hideEmpty) {
    const isMem = p.kind === 'memorial';
    const mm = p.birth_or_memorial_month, dd = p.birth_or_memorial_day;
    const hasDate = mm != null && mm !== '' && dd != null && dd !== '';
    if (!hasDate) return hideEmpty ? '' : (isMem ? '기일 미입력' : '생일 미입력');
    return (isMem ? '기일 ' : '생일 ') + (p.lunar_solar === 'solar' ? '양력 ' : '음력 ') + (p.is_leap ? '윤' : '') + Number(mm) + '월 ' + Number(dd) + '일';
  }
  // 그 양력 날짜에 기일이 드는 영가 목록 (가족 이름 포함)
  function memorialPeopleOn(day) {
    const p = String(day).split('-').map(Number);
    const sy = p[0], sm = p[1], sd = p[2];
    const lun = LUN.solarToLunar(sy, sm, sd);
    const out = [];
    state.prayerPeople.forEach(function (pp) {
      if (pp.kind !== 'memorial') return;
      if (pp.birth_or_memorial_month == null || pp.birth_or_memorial_month === '' || pp.birth_or_memorial_day == null || pp.birth_or_memorial_day === '') return;
      const m = Number(pp.birth_or_memorial_month), d = Number(pp.birth_or_memorial_day);
      let hit = false;
      if (pp.lunar_solar === 'solar') {
        hit = (sm === m && sd === d);
      } else if (lun) {
        hit = (lun.m === m && lun.d === d && ((pp.is_leap === true || pp.is_leap === 'true') ? lun.isLeap : !lun.isLeap));
      }
      if (hit) {
        const fam = familyOf(pp.family_id);
        out.push(Object.assign({}, pp, { family_name: fam ? fam.family_name : '' }));
      }
    });
    return out;
  }
  // 달력 한 달(ym) 안에 드는 기일 지도 { day: [person...] }
  function memorialMapForMonth(ym) {
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    const map = {};
    function add(dayStr, pp) {
      if (!dayStr || dayStr.slice(0, 7) !== ym) return;
      (map[dayStr] = map[dayStr] || []).push(pp);
    }
    state.prayerPeople.forEach(function (pp) {
      if (pp.kind !== 'memorial') return;
      if (pp.birth_or_memorial_month == null || pp.birth_or_memorial_month === '' || pp.birth_or_memorial_day == null || pp.birth_or_memorial_day === '') return;
      const lm = Number(pp.birth_or_memorial_month), ld = Number(pp.birth_or_memorial_day);
      if (pp.lunar_solar === 'solar') {
        const dt = new Date(y, m - 1, ld);
        if (dt.getMonth() === m - 1 && dt.getDate() === ld) {
          add(C.toStr(dt), pp);
        }
      } else {
        [y - 1, y].forEach(function (ly) {
          const r = LUN.lunarToSolar(ly, lm, ld, pp.is_leap === true || pp.is_leap === 'true');
          if (r) add(r.y + '-' + C.pad(r.m) + '-' + C.pad(r.d), pp);
        });
      }
    });
    // 같은 사람이 두 번 들어가지 않게 정리
    Object.keys(map).forEach(function (d) {
      const seen = {};
      map[d] = map[d].filter(function (pp) { if (seen[pp.id]) return false; seen[pp.id] = true; return true; });
    });
    return map;
  }
  function getChant(day, stage) {
    return (state.chant[day] && state.chant[day][stage]) ? state.chant[day][stage] : '';
  }
  function countChantStages(day) {
    let n = 0;
    STAGE_KEYS.forEach(function (k) {
      if (k === MN10_STAGE ? mn10IsDone(day) : getChant(day, k)) n++;
    });
    return n;
  }

  // ---------- 대념처경 — 종이책(일지 목표값) + 앱 읽음 통합 (v33) ----------
  // 이름에 '대념처경'이 든 수행 목표(공백 무시). 활성 목표를 먼저, 없으면 비활성 중 첫 번째를 쓴다.
  function mn10Goal() {
    const gs = state.goals || [];
    const match = function (g) { return String((g && g.name) || '').replace(/\s+/g, '').indexOf('대념처경') >= 0; };
    const act = gs.filter(function (g) { return g.active && match(g); });
    if (act.length) return act[0];
    const rest = gs.filter(match);
    return rest.length ? rest[0] : null;
  }
  // 일지에 적은 대념처경 횟수(= 최종 합계: 종이책 + 앱). 음수·빈값은 0. 소수·정수 그대로 둔다.
  function journalTotal(day) {
    const g = mn10Goal();
    if (!g) return 0;
    const e = state.days[day];
    const n = Number(e && e.values ? e.values[g.id] : 0);
    return (isFinite(n) && n > 0) ? n : 0;
  }
  // 앱에서 직접 읽은 횟수(내부 표식 mn10_app — 0 또는 1)
  function mn10AppCount(day) { return getChant(day, MN10_APP_STAGE) ? 1 : 0; }
  // 최종 읽음 상태 — 일지 1회 이상 · 기존 독송 체크 · 앱 읽음 1회 중 하나라도 있으면 읽음 완료
  function mn10IsDone(day) { return journalTotal(day) >= 1 || !!getChant(day, MN10_STAGE) || mn10AppCount(day) >= 1; }
  // 합계를 '일지 N + 앱 1' / '일지 N' / '앱 1' 로 풀어 쓴다(앱 1회는 합계에 이미 들어 있다).
  function mn10PartsText(total, app) {
    const t = (isFinite(Number(total)) && Number(total) > 0) ? Number(total) : 0;
    const paper = Math.max(0, t - (app ? 1 : 0));
    if (app && paper > 0) return '일지 ' + fmtNum(paper) + ' + 앱 1';
    if (app) return '앱 1';
    if (paper > 0) return '일지 ' + fmtNum(paper);
    return '';
  }
  // 화면 공통 상태 문구 — '읽음 완료 · 총 2회 (일지 1 + 앱 1)' / 읽지 않았으면 ''
  function mn10StatusText(day) {
    if (!mn10IsDone(day)) return '';
    const total = journalTotal(day), app = mn10AppCount(day);
    if (!(total > 0)) return '읽음 완료';
    const parts = mn10PartsText(total, app);
    return '읽음 완료 · 총 ' + fmtNum(total) + '회' + (parts ? ' (' + parts + ')' : '');
  }

  // ---------- 주기 · 붓기 정도 (기존 sr_chant_logs 표에 숨김 표식으로 저장 — 독송 5단계 집계와 분리) ----------
  function getCycle(day) { return !!getChant(day, CYCLE_STAGE); }
  function getSwellLevel(day) {
    for (let i = 1; i <= 3; i++) if (getChant(day, SWELL_PREFIX + i)) return i;
    return 0;
  }
  function cycleDayList() {
    return Object.keys(state.chant || {}).filter(function (d) { return getCycle(d); }).sort();
  }
  function cycleSummaryNow(today) { return C.cycleSummary(cycleDayList(), today || C.todayStr()); }
  function syncCycleUi(day) {
    if (day == null) day = state.editDay;
    if (day !== state.editDay) return;
    const btn = $('cycleToggleBtn');
    if (btn) {
      const on = getCycle(state.editDay);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.textContent = on ? '주기 중' : '주기 기록';
    }
    const hint = $('cycleHint');
    if (hint) hint.textContent = getCycle(state.editDay) ? '이 날은 주기로 기록되어 있습니다. 다시 누르면 해제합니다.' : '누르면 이 날을 주기로 바로 기록합니다. (저장 버튼과 따로 바로 반영)';
  }
  function refreshAfterCycleChange(day) {
    syncCycleUi(day);
    if (state.view === 'today') renderToday();
    if (state.view === 'calendar') renderCalendar();
    if (state.view === 'journal' && state.jtab === 'analysis') renderAnalysis();
  }
  function setCycle(day, on) {
    on = !!on;
    const cur = getCycle(day);
    if (cur === on) { syncCycleUi(day); return; }
    let at = '';
    if (on) {
      at = nowIso();
      (state.chant[day] = state.chant[day] || {})[CYCLE_STAGE] = at;
    } else if (state.chant[day]) {
      delete state.chant[day][CYCLE_STAGE];
      if (!Object.keys(state.chant[day]).length) delete state.chant[day];
    }
    persistCache();
    enqueue('save_chant', on
      ? { day: day, stage: CYCLE_STAGE, done: true, done_at: at }
      : { day: day, stage: CYCLE_STAGE, done: false });
    refreshAfterCycleChange(day);
    toast(on ? '주기 기록됨' : '주기 해제됨');
  }
  // 붓기 정도는 1단계만 남기고 나머지 __swell_* 는 지운다. 0이면 모두 지운다(없음 = 0 없음).
  function setSwellLevel(day, lv) {
    lv = Math.round(Number(lv) || 0);
    if (lv < 0) lv = 0;
    if (lv > 3) lv = 3;
    let changed = false;
    for (let i = 1; i <= 3; i++) {
      const key = SWELL_PREFIX + i;
      const has = !!getChant(day, key);
      const want = (i === lv);
      if (want && !has) {
        const at = nowIso();
        (state.chant[day] = state.chant[day] || {})[key] = at;
        enqueue('save_chant', { day: day, stage: key, done: true, done_at: at });
        changed = true;
      } else if (!want && has) {
        delete state.chant[day][key];
        if (!Object.keys(state.chant[day]).length) delete state.chant[day];
        enqueue('save_chant', { day: day, stage: key, done: false });
        changed = true;
      }
    }
    if (changed) persistCache();
    return changed;
  }
  // ---------- 배변 상태 (독송 기록 표에 숨김 표식 __bowel_* 로 저장 — 독송 5단계 집계와 분리) ----------
  function getBowelStatus(day) { return C.bowelStatusFromMap(state.chant[day]); }
  // 배변 상태는 1단계만 남기고 나머지 __bowel_* 는 지운다. null(미기록)이면 모두 지운다.
  function setBowelStatus(day, label) {
    const want = label ? C.bowelStageOf(label) : '';
    let changed = false;
    (C.BOWEL_DEFS || []).forEach(function (b) {
      const has = !!getChant(day, b.stage);
      const on = (b.stage === want);
      if (on && !has) {
        const at = nowIso();
        (state.chant[day] = state.chant[day] || {})[b.stage] = at;
        enqueue('save_chant', { day: day, stage: b.stage, done: true, done_at: at });
        changed = true;
      } else if (!on && has) {
        delete state.chant[day][b.stage];
        if (!Object.keys(state.chant[day]).length) delete state.chant[day];
        enqueue('save_chant', { day: day, stage: b.stage, done: false });
        changed = true;
      }
    });
    if (changed) persistCache();
    return changed;
  }
  function bowelInfoNow() {
    return { discomfort: C.bowelDiscomfortMap(state.chant || {}) };
  }
  // ---------- 수면 질(1~5) · 스트레스 강도(1~5) (숨김 표식 __sleep_q_* · __stress_* 로 저장 — 독송 5단계 집계와 분리) ----------
  function getSleepQuality(day) { return C.sleepQLevelFromMap(state.chant[day]); }
  // 1~5단계 하나만 남기고 나머지 __sleep_q_* 는 지운다. null·0이면 모두 지운다(미기록).
  function setSleepQuality(day, lv) {
    const n = (lv == null || lv === '') ? 0 : Math.round(Number(lv));
    const want = (n >= 1 && n <= 5) ? n : 0;
    let changed = false;
    (C.SLEEP_Q_DEFS || []).forEach(function (b) {
      const has = !!getChant(day, b.stage);
      const on = (b.lv === want);
      if (on && !has) {
        const at = nowIso();
        (state.chant[day] = state.chant[day] || {})[b.stage] = at;
        enqueue('save_chant', { day: day, stage: b.stage, done: true, done_at: at });
        changed = true;
      } else if (!on && has) {
        delete state.chant[day][b.stage];
        if (!Object.keys(state.chant[day]).length) delete state.chant[day];
        enqueue('save_chant', { day: day, stage: b.stage, done: false });
        changed = true;
      }
    });
    if (changed) persistCache();
    return changed;
  }
  function getStressLevel(day) { return C.stressLevelFromMap(state.chant[day]); }
  function setStressLevel(day, lv) {
    const n = (lv == null || lv === '') ? 0 : Math.round(Number(lv));
    const want = (n >= 1 && n <= 5) ? n : 0;
    let changed = false;
    (C.STRESS_DEFS || []).forEach(function (b) {
      const has = !!getChant(day, b.stage);
      const on = (b.lv === want);
      if (on && !has) {
        const at = nowIso();
        (state.chant[day] = state.chant[day] || {})[b.stage] = at;
        enqueue('save_chant', { day: day, stage: b.stage, done: true, done_at: at });
        changed = true;
      } else if (!on && has) {
        delete state.chant[day][b.stage];
        if (!Object.keys(state.chant[day]).length) delete state.chant[day];
        enqueue('save_chant', { day: day, stage: b.stage, done: false });
        changed = true;
      }
    });
    if (changed) persistCache();
    return changed;
  }
  // 분석에 넘길 사본에 주기 단계·붓기 정도·배변 상태·수면 질·스트레스 강도를 얹는다 (원본 state.days 는 건드리지 않음)
  function enrichEntry(e, cyc, bowel) {
    if (!e) return e;
    const summary = cyc || cycleSummaryNow();
    const b = bowel || bowelInfoNow();
    return Object.assign({}, e, {
      _cycle_stage: C.cycleStageOn(e.day, summary.days, summary),
      _swelling_level: getSwellLevel(e.day),
      _bowel_status: getBowelStatus(e.day),
      _bowel_discomfort: (b.discomfort && b.discomfort[e.day] != null) ? b.discomfort[e.day] : null,
      _sleep_quality: getSleepQuality(e.day),
      _stress_level: getStressLevel(e.day)
    });
  }
  function enrichedEntries() {
    const cyc = cycleSummaryNow();
    const bowel = bowelInfoNow();
    return Object.keys(state.days).sort().map(function (d) { return enrichEntry(state.days[d], cyc, bowel); });
  }

  // ==========================================================================
  // 오늘 화면
  // ==========================================================================
  function diaryDetailHtml(e, opts) {
    if (!e) return '';
    const rows = [];
    function kv(k, v) { if (v != null && String(v).trim() !== '') rows.push('<div class="kv-row"><dt>' + esc(k) + '</dt><dd>' + v + '</dd></div>'); }
    // 목표
    const goals = state.goals.filter(function (g) {
      return C.appliesOn(g, e.day) && (g.active || (e.values && e.values[g.id] != null));
    });
    if (goals.length) {
      const goalHtml = goals.map(function (g) {
        const v = C.goalValue(e, g.id);
        const t = C.dayTarget(g);
        const r = C.goalRateOn(e, g);
        return '<div class="kv-goal"><span>' + esc(g.name) + '</span><b>' + fmtNum(v) + esc(g.unit || '') + '</b> / ' + fmtNum(Math.round(t * 100) / 100) + esc(g.unit || '') + ' · ' + Math.round(r) + '%</div>';
      }).join('');
      const r = C.dayRate(state.goals, e);
      rows.push('<div class="kv-row"><dt>수행 목표</dt><dd>' + (r == null ? '' : '<span class="rate-pill' + (r >= 100 ? ' is-done' : '') + '">달성률 ' + Math.round(r) + '%</span>') + goalHtml + '</dd></div>');
    }
    kv('주요사건', escBr(cleanEventText(e.main_event)));
    if (e.event_tags && e.event_tags.length) kv('태그', e.event_tags.map(function (t) { return '#' + esc(t); }).join(' '));
    if (e.mood) kv('기분', esc(e.mood));
    if (e.condition) kv('컨디션', esc(e.condition));
    if ((e.pain_level != null && Number(e.pain_level) > 0) || (e.pain_parts && e.pain_parts.length)) {
      const parts = (e.pain_parts || []).join(', ');
      const lv = PAIN_LABELS[Number(e.pain_level) || 0] || '';
      kv('통증', esc((parts ? parts + ' · ' : '') + lv));
    }
    const swLv = getSwellLevel(e.day);
    if (swLv > 0) kv('붓기', esc(SWELL_LABELS[swLv] || ''));
    const bw = getBowelStatus(e.day);
    if (bw) kv('배변', '<span class="bpill bpill--' + (BOWEL_CLASS[bw] || 'none') + '">' + esc(bw) + '</span>');
    if (!(opts && opts.skipCycle) && getCycle(e.day)) kv('주기', '<span class="pill pill--cycle">주기 중</span>');
    if (e.med_taken || e.med_memo) kv('약', (e.med_taken ? '복용함' : '복용 안 함') + (e.med_memo ? ' · ' + esc(e.med_memo) : ''));
    if (e.sleep_hours != null && e.sleep_hours !== '') kv('수면', fmtNum(e.sleep_hours) + '시간');
    const sqLabel = C.sleepQFromMap(state.chant[e.day]);
    if (sqLabel) kv('수면 질', '<span class="qpill qpill--sleep">' + esc(sqLabel) + '</span>');
    const stLabel = C.stressFromMap(state.chant[e.day]);
    if (stLabel) kv('스트레스', '<span class="qpill qpill--stress">' + esc(stLabel) + '</span>');
    if (e.caffeine_cups != null && Number(e.caffeine_cups) > 0) kv('카페인', e.caffeine_cups + '잔');
    if (e.times && e.times.length) kv('시간대', esc(e.times.join(', ')));
    if (e.place) kv('장소', esc(e.place));
    const w = e.weather || {};
    if (w.ok) {
      const bits = [];
      if (w.desc || w.cat) bits.push(esc(w.desc || w.cat));
      if (w.temp != null) bits.push(fmtNum(w.temp) + '°');
      if (w.humidity != null) bits.push('습도 ' + w.humidity + '%');
      if (w.pm10 != null) bits.push('미세먼지 ' + fmtNum(w.pm10) + (w.pm10_grade ? '(' + esc(w.pm10_grade) + ')' : ''));
      if (w.pm25 != null) bits.push('초미세 ' + fmtNum(w.pm25) + (w.pm25_grade ? '(' + esc(w.pm25_grade) + ')' : ''));
      if (w.place) bits.push(esc(w.place));
      kv('날씨', bits.join(' · '));
    }
    if (!rows.length) return '<p class="hint">저장된 내용이 없습니다.</p>';
    return '<dl class="kv-list">' + rows.join('') + '</dl>' + (e.updated_at ? '<p class="kv-foot">마지막 저장 ' + esc(C.fmtMD(e.day)) + ' ' + clockOf(e.updated_at) + '</p>' : '');
  }

  function renderToday() {
    const today = C.todayStr();
    const dd = C.parseDay(today);
    const lun = lunarOf(today);
    $('todayDateBig').textContent = dd.getFullYear() + '년 ' + (dd.getMonth() + 1) + '월 ' + dd.getDate() + '일 ' + C.weekdayName(today) + '요일';
    $('todayLunar').textContent = lun ? ('음력 ' + LUN.lunarText(lun) + (lun.isLeap ? ' (윤달)' : '')) : '음력 정보 없음';

    // 오늘 재일·기일 안내 배지
    const obs = observancesOn(today);
    const mem = memorialPeopleOn(today);
    let ah = '';
    obs.forEach(function (o) {
      ah += '<div class="alert-banner"><span class="alert-banner__badge">오늘</span><span>오늘은 <b>' + esc(o.name) + '</b>입니다.</span></div>';
    });
    mem.forEach(function (pp) {
      ah += '<div class="alert-banner alert-banner--mem"><span class="alert-banner__badge">기일</span><span>오늘은 <b>' + esc(memBaseName(pp.name)) + '</b> 영가 기일입니다.</span></div>';
    });
    // 주기 안내 (은은한 장미색 배너 · 이모지 없음)
    const cyc = cycleSummaryNow(today);
    if (getCycle(today)) {
      const act = C.activeRunOn(today, cyc);
      const dayN = act ? act.dayNum : 1;
      ah += '<div class="cycle-banner" role="note"><span class="cycle-banner__dot" aria-hidden="true"></span><span>주기 중 · <b>' + dayN + '일째</b></span></div>';
    } else if (cyc.overdueDays >= 1 && cyc.overdueDays <= 14) {
      ah += '<div class="cycle-banner" role="note"><span class="cycle-banner__dot" aria-hidden="true"></span><span>예상 주기 <b>+' + cyc.overdueDays + '일 경과</b></span></div>';
    } else if (cyc.nextStart) {
      const dUntil = cyc.daysUntilNext;
      if (dUntil === 0) {
        ah += '<div class="cycle-banner" role="note"><span class="cycle-banner__dot" aria-hidden="true"></span><span><b>주기 예상일</b> · ' + C.fmtMD(cyc.nextStart) + ' ~ ' + C.fmtMD(cyc.nextEnd) + '</span></div>';
      } else if (cyc.inWindow) {
        ah += '<div class="cycle-banner" role="note"><span class="cycle-banner__dot" aria-hidden="true"></span><span><b>주기 예상 기간</b> · ' + C.fmtMD(cyc.nextStart) + ' ~ ' + C.fmtMD(cyc.nextEnd) + '</span></div>';
      } else if (dUntil >= 1 && dUntil <= 7) {
        ah += '<div class="cycle-banner" role="note"><span class="cycle-banner__dot" aria-hidden="true"></span><span>예상 주기 <b>D-' + dUntil + '</b> · ' + C.fmtMD(cyc.nextStart) + ' 예상</span></div>';
      }
    }
    $('todayAlerts').innerHTML = ah;

    // 다음 재일·명절
    const next = LUN.nextObservances(today, 6).filter(function (n) { return n.diff > 0; }).slice(0, 3);
    $('todayNext').innerHTML = '<div class="card__head"><h2>다음 재일·명절</h2></div>' +
      (next.length ? '<div class="next-list">' + next.map(function (n) {
        return '<div class="next-row"><span class="next-name">' + n.items.map(function (i) { return esc(i.name); }).join(' · ') + '</span>' +
          '<span class="next-date">' + C.fmtMD(n.day) + ' (' + C.weekdayName(n.day) + ')</span>' +
          '<span class="rate-pill">D-' + n.diff + '</span></div>';
      }).join('') + '</div>' : '<p class="hint">1년 안에 표시할 재일이 없습니다.</p>');

    // 오늘 독송 빠른 체크
    let doneCount = 0;
    const quick = STAGES.map(function (s) {
      const isMn10 = s.key === MN10_STAGE;
      const at = isMn10 ? mn10IsDone(today) : getChant(today, s.key);
      if (at) doneCount++;
      let subText;
      let extra = '';
      if (isMn10 && mn10Goal()) {
        const app = mn10AppCount(today);
        subText = at ? ('✓ ' + mn10StatusText(today)) : '아직 읽지 않음 · 눌러서 보기';
        extra = '<button type="button" class="quick-app' + (app ? ' is-on' : '') + '" data-quick-toggle="mn10" aria-pressed="' + (app ? 'true' : 'false') + '" aria-label="' + (app ? '앱 읽음 취소 (-1)' : '앱에서도 읽음 (+1)') + '" title="' + (app ? '앱 읽음 취소 (-1)' : '앱에서도 읽음 (+1)') + '">' + (app ? '앱 취소' : '앱 +1') + '</button>';
      } else if (isMn10) {
        const rawAt = getChant(today, s.key);
        subText = rawAt ? ('읽음 완료 · ' + clockOf(rawAt)) : '아직 읽지 않음 · 눌러서 보기';
      } else {
        subText = at ? ('읽음 완료 · ' + clockOf(at)) : '아직 읽지 않음 · 눌러서 보기';
      }
      return '<div class="quick-row">' +
        '<button type="button" class="quick-check' + (at ? ' is-done' : '') + '" data-quick-toggle="' + s.key + '" aria-pressed="' + (at ? 'true' : 'false') + '" aria-label="' + esc(s.name) + ' 오늘 완료 체크">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>' +
        '<button type="button" class="quick-name" data-quick-open="' + s.key + '">' +
          '<span class="quick-name__t">' + esc(s.name) + '</span>' +
          '<span class="quick-name__s">' + esc(subText) + '</span></button>' +
        extra +
      '</div>';
    }).join('');
    $('todayQuick').innerHTML = quick;
    const cnt = $('todayChantCount');
    cnt.textContent = doneCount + '/5';
    cnt.classList.toggle('is-done', doneCount === 5);

    // 오늘 수행일지 요약
    const e = state.days[today];
    const rate = e ? C.dayRate(state.goals, e) : null;
    const pill = $('todayRate');
    if (!e) { pill.textContent = '미작성'; pill.classList.remove('is-done'); }
    else { pill.textContent = rate == null ? '기록' : ('달성률 ' + Math.round(rate) + '%'); pill.classList.toggle('is-done', rate != null && rate >= 100); }
    $('todayJournalBody').innerHTML = e ? diaryDetailHtml(e) : '<p class="hint">오늘의 수행일지가 아직 없습니다. 하루를 마치며 한 장 남겨 보세요.</p>';
    $('todayWriteBtn').textContent = e ? '오늘 일지 수정' : '오늘 일지 쓰기';
  }

  // ==========================================================================
  // 독송 화면
  // ==========================================================================
  function toggleChant(day, stage) {
    if (stage === MN10_STAGE) { toggleMn10(day); return; }
    toggleChantRaw(day, stage);
  }

  // 대념처경 읽음 표식 한 단계를 켜거나 끈다 — sr_chant_logs(day, stage).
  function setMn10Stage(day, on) {
    const cur = getChant(day, MN10_STAGE);
    if (on) {
      if (cur) return;
      const at = nowIso();
      (state.chant[day] = state.chant[day] || {})[MN10_STAGE] = at;
      enqueue('save_chant', { day: day, stage: MN10_STAGE, done: true, done_at: at });
    } else if (cur) {
      delete state.chant[day][MN10_STAGE];
      if (!Object.keys(state.chant[day]).length) delete state.chant[day];
      enqueue('save_chant', { day: day, stage: MN10_STAGE, done: false });
    }
  }
  function setMn10App(day, on) {
    const cur = !!getChant(day, MN10_APP_STAGE);
    if (on) {
      if (cur) return;
      const at = nowIso();
      (state.chant[day] = state.chant[day] || {})[MN10_APP_STAGE] = at;
      enqueue('save_chant', { day: day, stage: MN10_APP_STAGE, done: true, done_at: at });
    } else if (cur) {
      delete state.chant[day][MN10_APP_STAGE];
      if (!Object.keys(state.chant[day]).length) delete state.chant[day];
      enqueue('save_chant', { day: day, stage: MN10_APP_STAGE, done: false });
    }
  }
  // 대념처경 목표값만 바꿔 저장한다 — 그날 일지의 다른 칸(주요사건·태그·기분·수면·날씨 …)은 한 글자도 잃지 않는다.
  // 일지가 아직 없는 날이면 빈 일지를 만들어 목표값만 넣는다(빈 주요사건은 보낼 때 U+200B로 바뀐다).
  function saveMn10GoalValue(day, newTotal) {
    const g = mn10Goal();
    if (!g) return false;
    const v = Math.max(0, Number(newTotal) || 0);
    let entry;
    if (state.days[day]) {
      entry = Object.assign({}, state.days[day]);
      entry.values = Object.assign({}, entry.values || {});
    } else {
      entry = {
        day: day, main_event: '', event_tags: [], mood: '', condition: '', pain_level: 0, pain_parts: [],
        med_taken: false, med_memo: '', sleep_hours: null, caffeine_cups: null, times: [], place: '', weather: {}
      };
      entry.values = {};
    }
    entry.values[g.id] = v;
    const values = entry.values;
    const saved = applyLocalSaveDay(day, entry, values);
    queueSaveDay(day, saved, values);
    persistCache();
    // 일지 화면이 이 날을 보고 있으면 그 목표 숫자칸만 새 합계로 맞춘다(다른 입력 중인 칸은 건드리지 않는다).
    if (state.editDay === day && form) {
      form.values[g.id] = v;
      const row = findGoalRow(g.id);
      const inp = row ? row.querySelector('input[data-goal-val]') : null;
      if (inp) inp.value = String(v);
      updateGoalRow(g.id);
      updateDayRatePill();
      if (dirty) scheduleDraft();
    }
    return true;
  }
  // 앱에서 대념처경을 읽었을 때(+1) / 취소(-1) — 합계는 '종이책(일지) + 앱 1회'로 언제나 더해진다.
  function toggleMn10(day) {
    if (!mn10Goal()) { toggleChantRaw(day, MN10_STAGE); return; }
    const app = mn10AppCount(day) >= 1;
    const total = journalTotal(day);
    if (!app) {
      const newTotal = total + 1;
      setMn10App(day, true);
      setMn10Stage(day, true);
      saveMn10GoalValue(day, newTotal);
      persistCache();
      toast('앱에서 읽음 1회를 더해 총 ' + fmtNum(newTotal) + '회가 되었습니다.');
    } else {
      const newTotal = Math.max(0, total - 1);
      setMn10App(day, false);
      setMn10Stage(day, newTotal >= 1);
      saveMn10GoalValue(day, newTotal);
      persistCache();
      toast(newTotal >= 1 ? ('앱 읽음 1회를 빼서 총 ' + fmtNum(newTotal) + '회가 되었습니다.') : '앱 읽음을 취소했습니다.');
    }
    if (state.view === 'chant') renderChantContent();
    if (state.view === 'today') renderToday();
    if (state.view === 'calendar') renderCalendar();
    if (state.view === 'journal') {
      renderJournalChips();
      if (state.jtab === 'analysis') renderAnalysis();
    }
  }
  // 일지 저장 뒤 대념처경 독송 체크를 맞춘다 — 1회 이상이면 자동 완료, 0(또는 빈칸)이면 앱 읽음 표식까지 모두 해제.
  function syncMn10AfterJournalSave(day, values) {
    const g = mn10Goal();
    if (!g) return;
    const n = Number(values ? values[g.id] : 0);
    const total = (isFinite(n) && n > 0) ? n : 0;
    if (total >= 1) {
      setMn10Stage(day, true);
    } else {
      setMn10App(day, false);
      setMn10Stage(day, false);
    }
  }

  function toggleChantRaw(day, stage) {
    const cur = getChant(day, stage);
    let payload;
    const isFam = stage.indexOf(CHANT_FAM) === 0;
    const st = STAGES.find(function (x) { return x.key === stage; });
    const label = isFam ? '축원' : (st ? st.name : stage);
    if (cur) {
      if (state.chant[day]) {
        delete state.chant[day][stage];
        if (!Object.keys(state.chant[day]).length) delete state.chant[day];
      }
      payload = { day: day, stage: stage, done: false };
    } else {
      const at = nowIso();
      (state.chant[day] = state.chant[day] || {})[stage] = at;
      payload = { day: day, stage: stage, done: true, done_at: at };
    }
    persistCache();
    enqueue('save_chant', payload);
    toast(label + (cur ? ' 완료를 취소했습니다.' : ' 완료로 표시했습니다.'));
    if (state.view === 'chant') renderChantContent();
    if (state.view === 'today') renderToday();
    if (state.view === 'calendar') renderCalendar();
    if (state.view === 'journal') { renderJournalChips(); if (state.jtab === 'analysis') renderAnalysis(); }
  }

  function renderChantTabs() {
    Array.prototype.forEach.call($('chantModeTabs').querySelectorAll('[data-cmode]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-cmode') === state.chantMode ? 'true' : 'false');
    });
    $('chantTabs').hidden = state.chantMode === 'sutra';
    Array.prototype.forEach.call($('chantTabs').querySelectorAll('[data-stage]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-stage') === state.chantStage ? 'true' : 'false');
    });
    syncFsButtons();
  }

  // ---------- 경전·다라니 ----------
  const SUTRA_MENU = [
    { id: 'diamond', sub: '조계종 표준 · 송경의식·1~32분·회향' },
    { id: 'cheonsu', sub: '조계사 불공의례 · 한자병기 독음' },
    { id: 'cheonsu_ko', sub: '조계사 불공의례 · 한글 독송' },
    { id: 'sinmyo', sub: '천수경의 중심 다라니' },
    { id: 'yakchang', sub: '7언 54게송' },
    { id: 'beopseong', sub: '7언 30구 210자' },
    { id: 'yeongga', sub: '4자 4자 독송 · 본문 168줄' }
  ];
  const SUTRA_SCRIPTS = [['ko', '한글 독음'], ['both', '한자 함께'], ['zh', '한자 원문']];
  const CS_SCRIPTS = [['both', '한자 병기'], ['ko', '한글 독음'], ['zh', '한문 원문']];
  // v34: 중복이던 '조계종 표준 금강경 (참고)' 바로가기를 지웠다. 비어 있으면 외부 참고 링크 상자 자체를 그리지 않는다.
  const SUTRA_LINKS = [];

  function sutraMenuHtml() {
    let h = '<div class="chant-stage-head"><h2>경전·다라니</h2></div>';
    h += '<p class="chant-intro">고전 경전과 다라니를 한자·한글 독음으로, 영가전에는 4자 4자 큰 글씨로 읽습니다.</p>';
    h += '<div class="sutra-grid" role="group" aria-label="경전·다라니 고르기">';
    SUTRA_MENU.forEach(function (s) {
      const dt = SU[s.id] || CH[s.id];
      if (!dt) return;
      h += '<button type="button" class="sutra-tile" data-sutra="' + s.id + '">' +
        '<span class="sutra-tile__t">' + esc(dt.title) + '</span>' +
        '<span class="sutra-tile__h">' + esc(dt.hanjaTitle) + '</span>' +
        '<span class="sutra-tile__s">' + esc(s.sub) + '</span></button>';
    });
    h += '</div>';
    if (SUTRA_LINKS.length) {
      h += '<div class="sutra-links">' +
        '<h3 class="sutra-links__title">외부 참고 링크</h3>' +
        '<p class="hint">참고용 외부 원문 페이지로 연결됩니다.</p>' +
        SUTRA_LINKS.map(function (lk) {
          return '<a class="sutra-link" href="' + lk.url + '" target="_blank" rel="noopener"><span>' + esc(lk.name) + '</span><span aria-hidden="true">↗</span></a>';
        }).join('') +
        '</div>';
    }
    return h;
  }

  function sutraBackHtml() {
    return '<div class="sutra-top"><button type="button" class="btn sm sutra-back" data-sutra-back>← 목록으로</button></div>';
  }
  function sutraScriptHtml() {
    return '<div class="seg3 sutra-script" role="group" aria-label="원문 보기 방식">' + SUTRA_SCRIPTS.map(function (x) {
      return '<button type="button" class="seg-btn" data-sutra-script="' + x[0] + '" aria-pressed="' + (state.sutraScript === x[0] ? 'true' : 'false') + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function sutraPairHtml(pair) {
    const ko = pair[0] || '', zh = pair[1] || '', rep = pair[2] || 0;
    const repHtml = rep ? ' <span class="sutra-rep">' + rep + '번</span>' : '';
    if (state.sutraScript === 'zh' && zh) {
      return '<p class="sutra-line sutra-line--hanja sutra-line--only">' + esc(zh) + repHtml + '</p>';
    }
    if (state.sutraScript === 'both' && zh) {
      return '<div class="sutra-pair"><p class="sutra-line sutra-line--ko">' + esc(ko) + repHtml + '</p>' +
        '<p class="sutra-line sutra-line--hanja">' + esc(zh) + '</p></div>';
    }
    return '<p class="sutra-line sutra-line--ko">' + esc(ko) + repHtml + '</p>';
  }
  function sutraLinesHtml(lines) { return lines.map(sutraPairHtml).join(''); }
  // ---------- 금강경 (v30) — 조계종 표준 금강반야바라밀경 · 송경의식·1~32분·회향 ----------
  // 원본 「소리 내어 읽는 금강경」 https://shesrab.github.io/geumganggyeong/ (shesrab/geumganggyeong, 포교 나눔)
  // 본문·의식문·게송·안내는 data/diamond.js(window.DIAMOND) 그대로. 이어 읽기·표시 설정은 기기 로컬에만 저장.
  function dmPrefsLoad() {
    try {
      const p = JSON.parse(localStorage.getItem(DM_PREF_KEY) || '{}') || {};
      // v30의 han(한자 표시)만 있던 설정은 새 mode가 없으면 쓰지 않는다 — 이제 기본이 'both'(한자 병기)다.
      state.dmMode = (p.mode === 'both' || p.mode === 'eum' || p.mode === 'han') ? p.mode : 'both';
      state.dmKor = !!p.kor;
    } catch (e) { state.dmMode = 'both'; state.dmKor = false; }
  }
  function dmPrefsSave() {
    try { localStorage.setItem(DM_PREF_KEY, JSON.stringify({ mode: state.dmMode, kor: state.dmKor ? 1 : 0 })); } catch (e) {}
  }
  function dmStateLoad() {
    try { return JSON.parse(localStorage.getItem(DM_STATE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function dmStateSave(patch) {
    try {
      const cur = dmStateLoad();
      Object.keys(patch).forEach(function (k) { cur[k] = patch[k]; });
      localStorage.setItem(DM_STATE_KEY, JSON.stringify(cur));
    } catch (e) {}
  }
  function dmTotal() { return DM.chapters ? DM.chapters.length : 32; }
  function dmChOf(n) {
    const v = Math.round(Number(n) || 1);
    return Math.max(1, Math.min(dmTotal(), v));
  }
  function dmSavedBun() {
    const st = dmStateLoad();
    const n = Math.round(Number(st.bun) || 0);
    return (n >= 1 && n <= dmTotal()) ? n : 0;
  }

  // 독송 시계 — 탭해 시작·정지, 초기화는 0:00으로
  function dmClockFmt(sec) { return C.pad(Math.floor(sec / 60)) + ':' + C.pad(sec % 60); }
  function dmClockPaint() {
    const el = $('dmClock');
    if (el) el.textContent = dmClockFmt(dmClockSec);
    const btn = $('dmClockBtn');
    if (btn) {
      btn.setAttribute('aria-pressed', dmClockRun ? 'true' : 'false');
      btn.setAttribute('aria-label', dmClockRun ? '독송 시계 정지' : '독송 시계 시작');
    }
    const rst = $('dmClockReset');
    if (rst) { if (dmClockSec > 0) rst.removeAttribute('hidden'); else rst.setAttribute('hidden', ''); }
  }
  function dmClockStart() {
    if (dmClockRun) return;
    dmClockRun = true;
    clearInterval(dmClockTimer);
    dmClockTimer = setInterval(function () { dmClockSec++; dmClockPaint(); }, 1000);
    dmClockPaint();
  }
  function dmClockStop() {
    dmClockRun = false;
    if (dmClockTimer) { clearInterval(dmClockTimer); dmClockTimer = null; }
    dmClockPaint();
  }
  function dmClockReset() { dmClockStop(); dmClockSec = 0; dmClockPaint(); }

  // 화면 켜짐(Wake Lock) — 지원하지 않는 브라우저에서는 안내만 하고 아무 일도 하지 않는다
  function dmAwakePaint() {
    const b = $('dmAwakeBtn');
    if (b) b.setAttribute('aria-pressed', state.dmAwake ? 'true' : 'false');
  }
  function dmAwakeRelease() {
    dmWantAwake = false;
    state.dmAwake = false;
    const l = dmWakeLock; dmWakeLock = null;
    try { if (l && l.release) l.release(); } catch (e) {}
    dmAwakePaint();
  }
  function dmAwakeRequest() {
    if (!navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
      dmWantAwake = false; state.dmAwake = false; dmAwakePaint();
      toast('이 브라우저에서는 화면 켜짐을 지원하지 않습니다.');
      return;
    }
    navigator.wakeLock.request('screen').then(function (l) {
      dmWakeLock = l; state.dmAwake = true; dmAwakePaint();
      l.addEventListener('release', function () {
        if (dmWakeLock === l) { dmWakeLock = null; state.dmAwake = false; dmAwakePaint(); }
      });
    }).catch(function () {
      state.dmAwake = false; dmAwakePaint();
      toast('화면 켜짐을 켜지 못했습니다.');
    });
  }
  function dmAwakeToggle() {
    if (state.dmAwake) { dmAwakeRelease(); return; }
    dmWantAwake = true;
    dmAwakeRequest();
  }
  function dmOnVisible() {
    if (document.visibilityState !== 'visible') return;
    if (state.view === 'chant' && state.chantMode === 'sutra' && state.sutraId === 'diamond' && dmWantAwake && !state.dmAwake) {
      dmAwakeRequest();
    }
  }
  function dmAfterRender() {
    dmClockPaint(); dmAwakePaint();
    if (state.dmTab === 'recite' && state.sutraId === 'diamond') dmWatchStart(); else dmWatchStop();
  }

  // 스크롤 위치로 지금 읽는 분(1~32)을 감지해 sr_diamond_state.bun 에 남긴다(이어 읽기·목차 현재 분)
  let dmWatch = null;
  function dmWatchStop() {
    if (dmWatch) { try { dmWatch.disconnect(); } catch (e) {} dmWatch = null; }
  }
  function dmWatchStart() {
    dmWatchStop();
    if (typeof IntersectionObserver !== 'function') return;
    const secs = document.querySelectorAll('#chantContent section.dm-ch[data-dm-bun]');
    if (!secs.length) return;
    dmWatch = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        const n = Math.round(Number(en.target.getAttribute('data-dm-bun')) || 0);
        if (n < 1 || n > dmTotal() || n === state.dmCh) return;
        state.dmCh = n;
        dmStateSave({ bun: n });
        dmTocCurPaint();
      });
    }, { rootMargin: '-70px 0px -55% 0px' });
    Array.prototype.forEach.call(secs, function (s) { dmWatch.observe(s); });
  }
  function dmTocCurPaint() {
    Array.prototype.forEach.call(document.querySelectorAll('#chantContent .dm-toc__btn'), function (b) {
      const on = Number(b.getAttribute('data-dm-ch')) === state.dmCh;
      b.classList.toggle('is-cur', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function dmScrollToId(id) {
    const el = $(id);
    if (!el) return;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { el.scrollIntoView(); }
  }
  // 표기 방식 전환 — 화면을 다시 그리지 않고 제자리에서 바꿔 읽던 자리를 지킨다(원본 syncTools 방식)
  function dmSetMode(m) {
    if (m !== 'both' && m !== 'eum' && m !== 'han') return;
    const root = document.querySelector('#chantContent .dm');
    let anchor = null, before = 0;
    if (root) {
      anchor = Array.prototype.slice.call(root.querySelectorAll('.dm-u')).filter(function (u) { return u.getBoundingClientRect().bottom > 120; })[0] || null;
      before = anchor ? anchor.getBoundingClientRect().top : 0;
    }
    state.dmMode = m;
    dmPrefsSave();
    if (root) root.setAttribute('data-mode', m);
    Array.prototype.forEach.call(document.querySelectorAll('#chantContent [data-dm-mode]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-dm-mode') === m ? 'true' : 'false');
    });
    if (anchor) {
      const de = document.documentElement, prev = de.style.scrollBehavior;
      de.style.scrollBehavior = 'auto';
      window.scrollBy(0, anchor.getBoundingClientRect().top - before);
      de.style.scrollBehavior = prev;
    }
  }

  // 송경의식 3독 염주 점 — 0→1→2→3, 다시 누르면 그 자리까지 줄고 초기화는 0
  function dmBeadCount(ri) { return dmBeads[ri] || 0; }
  function dmBeadsPaint(ri) {
    const n = dmBeadCount(ri);
    Array.prototype.forEach.call(document.querySelectorAll('.dm-bead[data-rite="' + ri + '"]'), function (b, i) {
      const on = i < n;
      b.setAttribute('data-on', on ? '1' : '0');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // 글자 하나 = 한글 음(위) · 한자(아래) 한 칸. 구(句) 안에서 글자끼리 세로로 맞춘다.
  // 원본 「소리 내어 읽는 금강경」의 unit(han, eum) 그대로 — 글자 수가 어긋난 구는 짝짓지 않고 주묵색으로 눈에 띄게 둔다.
  function dmUnit(han, eum) {
    const h = Array.from(String(han == null ? '' : han)), e = Array.from(String(eum == null ? '' : eum));
    if (h.length !== e.length) {
      return '<span class="dm-u" data-bad="1"><span class="dm-c"><span class="dm-e">' + esc(eum) + '</span><span class="dm-h">' + esc(han) + '</span></span></span>';
    }
    return '<span class="dm-u">' + e.map(function (c, i) {
      return '<span class="dm-c"><span class="dm-e">' + esc(c) + '</span><span class="dm-h">' + esc(h[i]) + '</span></span>';
    }).join('') + '</span>';
  }
  function dmRiteHtml() {
    let h = '<div class="dm-sec-head"><p class="dm-eyebrow">경을 펴기 전에</p><h3 class="dm-hd">송경의식</h3></div>';
    h += '<ol class="dm-rites">';
    DM.rites.forEach(function (r, ri) {
      h += '<li class="dm-rite"><div class="dm-rite__nm">' + esc(r.nm) + '</div>' +
        '<p class="dm-rite__mean">' + esc(r.mean) + '</p>';
      if (r.lines) {
        // 개경게 — 한 줄씩 음(위)·한자(아래) 병기 + 그 아래 우리말 뜻
        h += '<div class="dm-rite__lines">' + r.lines.map(function (l) {
          return '<div class="dm-rline">' + dmUnit(l[1], l[0]) +
            (l[2] ? '<p class="dm-rline__k">' + esc(l[2]) + '</p>' : '') + '</div>';
        }).join('') + '</div>';
      } else {
        h += '<p class="dm-rite__txt">' + esc(r.txt) + '</p>';
      }
      if (r.beads) {
        h += '<div class="dm-beads" role="group" aria-label="' + esc(r.nm) + ' 세 번 염주">' +
          [0, 1, 2].map(function (bi) {
            const on = bi < dmBeadCount(ri);
            return '<button type="button" class="dm-bead" data-dm-bead="' + ri + ':' + bi + '" data-rite="' + ri + '" data-on="' + (on ? '1' : '0') + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(r.nm) + ' ' + (bi + 1) + '번째 독송"></button>';
          }).join('') +
          '<span class="dm-beads__lab">세 번</span>' +
          '<button type="button" class="dm-beads__reset" data-dm-bead-reset="' + ri + '">초기화</button>' +
          '</div>';
      }
      h += '</li>';
    });
    h += '</ol>';
    return h;
  }
  // 한 분의 구(句)를 흐름(flow)과 사구게(verse, 한자 첫머리 '*') 덩어리로 나눈다
  function dmSegs(ch) {
    const hs = ch.han.split(' '), es = ch.eum.split(' ');
    const segs = [];
    let cur = null;
    hs.forEach(function (h, i) {
      const mark = h.charAt(0) === '*';
      const type = mark ? 'verse' : 'flow';
      if (!cur || cur.type !== type) { cur = { type: type, e: [], h: [] }; segs.push(cur); }
      cur.e.push(es[i] || '');
      cur.h.push(mark ? h.slice(1) : h);
    });
    return segs;
  }
  function dmChapterHtml(n) {
    const ch = DM.chapters[n - 1];
    let h = '<section class="dm-ch" id="dm-bun-' + ch.n + '" data-dm-bun="' + ch.n + '" aria-label="제' + ch.n + '분 ' + esc(ch.t) + '">';
    h += '<div class="dm-head"><span class="dm-head__n">제' + ch.n + '분</span>' +
      '<h3 class="dm-head__title">' + esc(ch.t) + ' <span class="dm-head__th">' + esc(ch.th) + '</span></h3>' +
      '<p class="dm-head__sub">' + esc(ch.sub) + '</p></div>';
    h += '<div class="dm-body">';
    dmSegs(ch).forEach(function (seg) {
      if (seg.type === 'flow') {
        // 흐름 구(句) — 구 사이만 띄우고 글자마다 음(위)·한자(아래)를 맞춰 줄바꿈한다
        h += '<div class="dm-flow">' + seg.e.map(function (e, i) { return dmUnit(seg.h[i], e); }).join('') + '</div>';
      } else {
        // 사구게 — 한 구 한 줄로 세우고 왼쪽 초록 괘선·연한 초록 바탕
        h += '<div class="dm-verse">' + seg.e.map(function (e, i) {
          return '<div class="dm-vline">' + dmUnit(seg.h[i], e) + '</div>';
        }).join('') + '</div>';
      }
    });
    if (ch.kor && ch.kor.length) {
      h += '<div class="dm-kor">' + ch.kor.map(function (p) { return '<p class="dm-kor__p">' + esc(p) + '</p>'; }).join('') + '</div>';
    }
    h += '</div></section>';
    return h;
  }
  function dmHoeHtml() {
    const st = dmStateLoad();
    const doneToday = st.doneDay === C.todayStr();
    let h = '<div class="dm-hoe">';
    h += '<p class="dm-eyebrow">경을 덮은 뒤에</p>';
    h += '<h3 class="dm-hd dm-hd--center">회향게</h3>';
    h += '<p class="dm-hoe__lead">지은 공덕을 나에게 두지 않고 모두에게 돌립니다' +
      (dmClockSec > 0 ? '<br>이번에 ' + Math.floor(dmClockSec / 60) + '분 ' + (dmClockSec % 60) + '초를 읽으셨습니다' : '') + '</p>';
    h += '<div class="dm-hoe__lines">' + DM.hoehyang.map(function (l) {
      return '<div class="dm-hline">' + dmUnit(l[1], l[0]) +
        (l[2] ? '<p class="dm-hline__k">' + esc(l[2]) + '</p>' : '') + '</div>';
    }).join('') + '</div>';
    h += '<div class="dm-donewrap"><button type="button" class="btn block big ' + (doneToday ? 'is-done' : 'primary') + ' dm-done" data-dm-done>' +
      (doneToday ? ('✓ 금강경 독송 마침 · ' + clockOf(st.doneAt)) : '금강경 독송 마침') + '</button>';
    h += '<p class="dm-donehint">' + (doneToday ? '다시 누르면 취소됩니다 · 이 기기에만 남깁니다.' : '이 기기에만 오늘 읽음으로 남깁니다.') + '</p></div>';
    h += '</div>';
    return h;
  }
  function dmToggleDone() {
    const st = dmStateLoad();
    if (st.doneDay === C.todayStr()) {
      dmStateSave({ doneDay: '', doneAt: '' });
      toast('금강경 독송 마침을 취소했습니다.');
    } else {
      dmStateSave({ doneDay: C.todayStr(), doneAt: nowIso() });
      toast('금강경 독송을 마쳤습니다.');
    }
    // 제자리에서 버튼만 바꾼다 — 연속 스크롤 맨 아래(회향)에서 맨 위로 튀지 않게
    const st2 = dmStateLoad();
    const doneToday = st2.doneDay === C.todayStr();
    const btn = document.querySelector('#chantContent .dm-done');
    if (btn) {
      btn.classList.toggle('is-done', doneToday);
      btn.classList.toggle('primary', !doneToday);
      btn.textContent = doneToday ? ('✓ 금강경 독송 마침 · ' + clockOf(st2.doneAt)) : '금강경 독송 마침';
    }
    const hint = document.querySelector('#chantContent .dm-donehint');
    if (hint) hint.textContent = doneToday ? '다시 누르면 취소됩니다 · 이 기기에만 남깁니다.' : '이 기기에만 오늘 읽음으로 남깁니다.';
  }
  function dmGathasHtml() {
    let h = '<div class="dm-gathas">';
    DM.gathas.forEach(function (g) {
      // ' / '로 나눈 각 구를 음(위)·한자(아래)로 병기한다
      const eParts = g.eum.split(' / '), hParts = g.han.split(' / ');
      const lines = eParts.map(function (ep, i) {
        const hp = hParts[i] || '';
        const et = ep.split(' ').filter(Boolean), ht = hp.split(' ').filter(Boolean);
        if (et.length !== ht.length) return '<div class="dm-gline">' + dmUnit(hp, ep) + '</div>';
        return '<div class="dm-gline">' + et.map(function (t, k) { return dmUnit(ht[k], t); }).join('') + '</div>';
      }).join('');
      h += '<article class="dm-gatha"><div class="dm-gatha__bun">' + esc(g.bun) + '</div>' +
        lines + (g.kor ? '<p class="dm-gkor">' + esc(g.kor) + '</p>' : '') + '</article>';
    });
    h += '</div>';
    return h;
  }
  function dmLearnHtml() {
    let h = '<div class="dm-learn"><p class="dm-eyebrow">읽기 전에</p><h3 class="dm-hd">금강경이란</h3>';
    DM.learn.forEach(function (s, i) {
      h += '<details class="dm-acc"' + (i === 0 ? ' open' : '') + '><summary><span class="dm-acc__i">' + esc(s.i) + '</span>' + esc(s.t) +
        '<span class="dm-acc__caret" aria-hidden="true">›</span></summary><div class="dm-acc__body">' + s.body + '</div></details>';
    });
    h += '</div>';
    return h;
  }
  function dmTocHtml(cur) {
    let h = '<div class="dm-toc" role="group" aria-label="금강경 1~32분 목차">';
    DM.chapters.forEach(function (c) {
      h += '<button type="button" class="dm-toc__btn' + (c.n === cur ? ' is-cur' : '') + '" data-dm-ch="' + c.n + '" aria-pressed="' + (c.n === cur ? 'true' : 'false') + '">' + c.n + '. ' + esc(c.t) + '</button>';
    });
    h += '</div>';
    return h;
  }
  function dmStepsHtml() {
    // 빠른 이동 — 숨기는 탭이 아니라 각 자리로 부드럽게 점프한다
    return '<div class="dm-steps" role="group" aria-label="금강경 빠른 이동">' +
      '<button type="button" class="dm-step" data-dm-jump="rite">송경의식</button>' +
      '<button type="button" class="dm-step" data-dm-toc-toggle aria-pressed="' + (state.dmToc ? 'true' : 'false') + '">제1~32분 목차</button>' +
      '<button type="button" class="dm-step" data-dm-jump="hoe">회향</button>' +
      '</div>';
  }
  function dmResumeHtml() {
    if (state.dmTab !== 'recite') return '';
    const bun = dmSavedBun();
    if (!(bun > 1)) return '';
    return '<button type="button" class="dm-resume" data-dm-resume="' + bun + '">이어 읽기 · 제' + bun + '분 ' + esc(DM.chapters[bun - 1].t) + '</button>';
  }
  function dmToolsHtml() {
    // 1줄: 표기 방식 3등분(한자 병기 · 한글 음만 · 한문만)  2줄: 번역 · 화면 켜짐 · 독송 시계(00:00 · 초기화)
    const modes = [['both', '한자 병기'], ['eum', '한글 음만'], ['han', '한문만']];
    let h = '<div class="dm-tools" role="group" aria-label="금강경 읽기 도구">';
    h += '<div class="seg3 dm-modes" role="group" aria-label="금강경 표기 방식">' + modes.map(function (m) {
      return '<button type="button" class="seg-btn dm-mode" id="dmMode_' + m[0] + '" data-dm-mode="' + m[0] + '" aria-pressed="' + (state.dmMode === m[0] ? 'true' : 'false') + '">' + m[1] + '</button>';
    }).join('') + '</div>';
    h += '<div class="dm-tools__row2">' +
      '<button type="button" class="dm-pill" id="dmKorBtn" data-dm-toggle="kor" aria-pressed="' + (state.dmKor ? 'true' : 'false') + '">번역</button>' +
      '<button type="button" class="dm-pill" id="dmAwakeBtn" data-dm-awake aria-pressed="' + (state.dmAwake ? 'true' : 'false') + '">화면 켜짐</button>' +
      '<button type="button" class="dm-pill dm-pill--clock" id="dmClockBtn" data-dm-clock="toggle" aria-pressed="' + (dmClockRun ? 'true' : 'false') + '" aria-label="독송 시계 시작·정지"><span class="dm-clock__t" id="dmClock">' + dmClockFmt(dmClockSec) + '</span></button>' +
      '<button type="button" class="dm-pill dm-pill--reset" id="dmClockReset" data-dm-clock="reset" aria-label="독송 시계 초기화"' + (dmClockSec > 0 ? '' : ' hidden') + '>초기화</button>' +
      '</div>';
    h += '</div>';
    return h;
  }
  function diamondHtml() {
    if (!DM || !DM.chapters || DM.chapters.length !== 32) return sutraBackHtml() + '<p class="hint">금강경 자료를 불러오지 못했습니다.</p>';
    const n = dmChOf(state.dmCh);
    state.dmCh = n;
    if (state.dmTab !== 'recite' && state.dmTab !== 'gathas' && state.dmTab !== 'learn') state.dmTab = 'recite';
    let h = sutraBackHtml();
    h += '<div class="chant-stage-head dm-tophead"><h2>금강경 <span class="sutra-hanja-title">金剛般若波羅蜜經</span></h2></div>';
    h += '<p class="dm-src">조계종 표준 · 1~32분</p>';
    h += dmToolsHtml();
    h += '<div class="subtabs subtabs--3 dm-subtabs" role="group" aria-label="금강경 보기">' +
      [['recite', '독송'], ['gathas', '게송'], ['learn', '안내']].map(function (t) {
        return '<button type="button" class="subtab" data-dm-tab="' + t[0] + '" aria-pressed="' + (state.dmTab === t[0] ? 'true' : 'false') + '">' + t[1] + '</button>';
      }).join('') + '</div>';
    if (state.dmTab === 'recite') h += dmResumeHtml();
    h += '<div class="dm" data-mode="' + state.dmMode + '" data-kor="' + (state.dmKor ? '1' : '0') + '">';
    if (state.dmTab === 'recite') {
      // 연속 스크롤 — 송경의식 → 제1분 → … → 제32분 → 회향게까지 한 페이지에 이어서(← 이전/다음 → 없음)
      h += dmStepsHtml();
      h += '<div class="dm-toc-wrap"' + (state.dmToc ? '' : ' hidden') + '>' + dmTocHtml(n) + '</div>';
      h += '<section class="dm-sec dm-sec--rite" id="dm-sec-rite" aria-label="송경의식">' + dmRiteHtml() + '</section>';
      for (let i = 0; i < DM.chapters.length; i++) h += dmChapterHtml(DM.chapters[i].n);
      h += '<section class="dm-sec dm-sec--hoe" id="dm-sec-hoe" aria-label="회향게">' + dmHoeHtml() + '</section>';
    } else if (state.dmTab === 'gathas') {
      h += dmGathasHtml();
    } else {
      h += dmLearnHtml();
    }
    h += '</div>';
    // 맨 아래 원본 링크 — 꼬리말 화엄세계 링크와 같은 깔끔한 밑줄 링크
    h += '<div class="dm-origin"><p class="dm-origin__src">저본: 『조계종 표준 금강반야바라밀경 주석본』(대한불교조계종 교육원 편역, 2009) · 구마라집 한역 · 1,092구 5,147자</p>' +
      '<a class="dm-origin__link" href="' + DM_ORIGIN + '" target="_blank" rel="noopener">소리 내어 읽는 금강경 — 원본 페이지 보기</a></div>';
    return h;
  }
  function sinmyoLinesHtml() {
    const S = CH.sinmyo;
    if (!S) return '';
    let h = '<div class="sutra-body">' + S.lines.map(function (l) { return '<p class="sutra-line sutra-line--ko">' + esc(l) + '</p>'; }).join('') + '</div>';
    if (S.closing) {
      h += '<div class="sutra-body sutra-body--closing"><p class="sutra-line sutra-line--ko">' + esc(S.closing) + ' <span class="sutra-rep">' + (S.closingRepeat || 3) + '번</span></p></div>';
    }
    return h;
  }
  // ---------- 천수경 · 한글 천수경 (v34) — 조계사 『우리절 조계사 불공의례』 36~69쪽 ----------
  // 천수경: 짝수쪽(36~68쪽) 한자병기 독음 — 한글 음(위)·한자(아래) 1:1 병기(금강경 .dm-u/.dm-c 재사용), 3모드(한자 병기·한글 독음·한문 원문).
  // 한글 천수경: 홀수쪽(37~69쪽) 종단 표준의례 한글 독송 — 괄호 부제·-독송은 하지 않음. 배지.
  function csScriptHtml() {
    return '<div class="seg3 cs-modes" role="group" aria-label="천수경 보기 방식">' + CS_SCRIPTS.map(function (x) {
      return '<button type="button" class="seg-btn" data-cs-script="' + x[0] + '" aria-pressed="' + (state.csScript === x[0] ? 'true' : 'false') + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function csClauses(ko, zh) {
    // 조판의 절(句) — 공백으로 나눈 토큰 수와 글자 수가 서로 맞으면 절마다 음·한자를 1:1로 병기한다(두 구가 폭에 맞게 나뉜다)
    const ks = String(ko).split(' '), zs = String(zh).split(' ');
    if (ks.length > 1 && ks.length === zs.length && ks.every(function (k, i) { return Array.from(k).length === Array.from(zs[i]).length; })) {
      return ks.map(function (k, i) { return '<span class="cs-clause">' + dmUnit(zs[i], k) + '</span>'; });
    }
    return ['<span class="cs-clause">' + dmUnit(String(zh).replace(/\s+/g, ''), String(ko).replace(/\s+/g, '')) + '</span>'];
  }
  function csLineHtml(ln) {
    const ko = ln[0] || '', zh = ln[1] || '', rep = ln[2] || 0;
    if (!zh) return '<p class="cs-koonly">' + esc(ko) + (rep ? ' <span class="cs-rep">(' + rep + '편)</span>' : '') + '</p>';
    const ks = ko.split(' '), zs = zh.split(' ');
    const verse = ks.length === 2 && zs.length === 2 && ks.concat(zs).every(function (t) { return Array.from(t).length === 7; });
    return '<div class="cs-line' + (verse ? ' cs-line--verse' : '') + '">' + csClauses(ko, zh).join('') + (rep ? '<span class="cs-rep">(' + rep + '편)</span>' : '') + '</div>';
  }
  function csSourceHtml(Cc) {
    let h = '<div class="chant-sourcebox chant-sourcebox--foot"><p class="chant-source">' + esc(Cc.note) + '</p>';
    if (Cc.sourceUrl) h += '<p class="chant-source"><a href="' + esc(Cc.sourceUrl) + '" target="_blank" rel="noopener">' + esc(Cc.sourceLabel || Cc.sourceUrl) + '</a><br>' + esc(Cc.sourceUrl) + '</p>';
    if (Cc.desc) h += '<p class="chant-note">' + esc(Cc.desc) + '</p>';
    h += '</div>';
    return h;
  }
  function cheonsuHtml() {
    const Cc = CH.cheonsu;
    if (!Cc || !Cc.sections) return sutraBackHtml() + '<p class="hint">천수경 자료를 불러오지 못했습니다.</p>';
    const mode = state.csScript === 'ko' ? 'eum' : (state.csScript === 'zh' ? 'han' : 'both');
    let h = sutraBackHtml();
    h += '<div class="chant-stage-head"><h2>' + esc(Cc.title) + ' <span class="sutra-hanja-title">' + esc(Cc.hanjaTitle) + '</span></h2></div>';
    h += '<p class="chant-intro">' + esc(Cc.tagline) + '</p>';
    h += csScriptHtml();
    h += '<div class="dm cs-page" data-mode="' + mode + '">';
    if (mode === 'han') h += '<p class="cs-zhhint">한문(漢文)이 있는 구절만 보여 줍니다. 한문이 없는 진언 줄은 빠집니다.</p>';
    Cc.sections.forEach(function (sec) {
      h += '<section class="sutra-sec cs-sec">';
      if (sec.title) h += '<h3 class="chant-chapter">' + esc(sec.title) + (sec.hanja ? ' <span class="cs-hd-hanja">(' + esc(sec.hanja) + ')</span>' : '') + '</h3>';
      h += '<div class="cs-body">' + sec.lines.map(csLineHtml).join('') + '</div></section>';
    });
    h += '</div>';
    h += csSourceHtml(Cc);
    return h;
  }
  function cheonsuKoHtml() {
    const Ck = CH.cheonsu_ko;
    if (!Ck || !Ck.sections) return sutraBackHtml() + '<p class="hint">한글 천수경 자료를 불러오지 못했습니다.</p>';
    let h = sutraBackHtml();
    h += '<div class="chant-stage-head"><h2>' + esc(Ck.title) + ' <span class="sutra-hanja-title">' + esc(Ck.hanjaTitle) + '</span></h2></div>';
    h += '<p class="chant-intro">' + esc(Ck.tagline) + '</p>';
    h += '<div class="cs-ko">';
    Ck.sections.forEach(function (sec) {
      h += '<section class="sutra-sec cs-sec">';
      if (sec.title) {
        h += '<h3 class="chant-chapter cs-ko-hd">' + esc(sec.title) +
          (sec.sub ? ' <span class="cs-hd-sub">(' + esc(sec.sub) + ')</span>' : '') +
          (sec.skip ? ' <span class="cs-skip">-독송은 하지 않음.</span>' : '') + '</h3>';
      }
      h += '<div class="cs-body">' + sec.lines.map(function (l) { return '<p class="cs-koline">' + esc(l) + '</p>'; }).join('') + '</div></section>';
    });
    h += '</div>';
    h += csSourceHtml(Ck);
    return h;
  }
  function sinmyoHtml() {
    const S = CH.sinmyo;
    if (!S) return '<p class="hint">신묘장구대다라니 자료를 불러오지 못했습니다.</p>';
    let h = sutraBackHtml();
    h += '<div class="chant-stage-head"><h2>' + esc(S.title) + ' <span class="sutra-hanja-title">' + esc(S.hanjaTitle) + '</span></h2></div>';
    h += '<p class="chant-intro">' + esc(S.tagline) + '</p>';
    h += sinmyoLinesHtml();
    h += csSourceHtml(S);
    return h;
  }
  function verseSutraHtml(id) {
    const Cv = CH[id];
    if (!Cv) return '<p class="hint">자료를 불러오지 못했습니다.</p>';
    let h = sutraBackHtml();
    h += '<div class="chant-stage-head"><h2>' + esc(Cv.title) + ' <span class="sutra-hanja-title">' + esc(Cv.hanjaTitle) + '</span></h2></div>';
    h += '<p class="chant-intro">' + esc(Cv.tagline) + '</p>';
    h += sutraScriptHtml();
    if (Cv.titleLine) h += '<div class="sutra-body sutra-titleline">' + sutraPairHtml(Cv.titleLine) + '</div>';
    h += '<div class="sutra-body">' + sutraLinesHtml(Cv.lines) + '</div>';
    h += '<div class="chant-sourcebox chant-sourcebox--foot"><p class="chant-note">' + esc(Cv.note) + '</p></div>';
    return h;
  }
  // 영가전에(v28) — 4자 + 4자, 한 줄 8자 큰 글씨. 좌반 4자는 왼쪽 끝, 우반 4자는 오른쪽 끝에 맞춰 좌우 여백을 대칭으로 둔다.
  function yeonggaHtml() {
    const Y = SU.yeongga;
    if (!Y) return '<p class="hint">영가전에 자료를 불러오지 못했습니다.</p>';
    let h = sutraBackHtml();
    h += '<div class="chant-stage-head"><h2>' + esc(Y.title) + ' <span class="sutra-hanja-title">' + esc(Y.hanjaTitle) + '</span></h2></div>';
    h += '<p class="chant-intro">' + esc(Y.subtitle) + '</p>';
    h += '<div class="ygj-body">';
    Y.stanzas.forEach(function (st) {
      h += '<section class="ygj-stanza">' + st.map(function (pair) {
        return '<p class="ygj-line"><span class="ygj-l">' + esc(pair[0]) + '</span><span class="ygj-r">' + esc(pair[1]) + '</span></p>';
      }).join('') + '</section>';
    });
    h += '</div>';
    h += '<div class="chant-sourcebox chant-sourcebox--foot"><p class="chant-note">' + esc(Y.note) + '</p></div>';
    return h;
  }
  function renderSutraContent() {
    const box = $('chantContent');
    let h;
    if (state.sutraId === 'diamond') h = diamondHtml();
    else if (state.sutraId === 'cheonsu') h = cheonsuHtml();
    else if (state.sutraId === 'cheonsu_ko') h = cheonsuKoHtml();
    else if (state.sutraId === 'sinmyo') h = sinmyoHtml();
    else if (state.sutraId === 'yakchang' || state.sutraId === 'beopseong') h = verseSutraHtml(state.sutraId);
    else if (state.sutraId === 'yeongga') h = yeonggaHtml();
    else h = sutraMenuHtml();
    box.innerHTML = h;
    if (state.sutraId === 'diamond') dmAfterRender();
  }
  function openSutra(id) {
    if (state.sutraId === 'diamond' && id !== 'diamond') { dmClockStop(); dmAwakeRelease(); dmWatchStop(); }
    state.sutraId = id;
    state.sutraScript = 'ko';
    if (id === 'cheonsu' || id === 'cheonsu_ko') state.csScript = 'both';
    if (id === 'diamond') {
      dmPrefsLoad();
      state.dmTab = 'recite';
      state.dmToc = false;
      state.dmCh = dmSavedBun() || 1;   // 목차 현재 분 표시용 — 실제 이동은 상단 '이어 읽기' 배너로
      dmBeads = DM.rites ? DM.rites.map(function () { return 0; }) : [];
    }
    renderChantContent();
    window.scrollTo(0, 0);
  }

  function mnParaHtml(p) {
    // 원문 문단 그대로: 문장별 강제 줄바꿈 없음. 앞머리 사각 번호 [N]은 배지로, 들여쓰기·우측 정렬은 클래스로.
    let text = p.text, num = '';
    const m = /^\[(\d{1,2})\]\s*/.exec(text);
    if (m) {
      num = '<span class="mn10-num">' + m[1] + '</span>';
      text = text.slice(m[0].length);
    }
    const cls = 'chant-line mn10-line' + (p.indent ? ' mn10-indent' : '') + (p.align === 'right' ? ' mn10-end' : '');
    return '<p class="' + cls + '">' + num + esc(text) + '</p>';
  }
  function mnSecHtml(sec, sub) {
    const tag = sub ? 'h5' : 'h4';
    const cls = sub ? 'mn10-sec mn10-sec--sub' : 'mn10-sec';
    let h = '<section class="' + cls + '"><' + tag + ' class="mn10-sec__title' + (sub ? ' mn10-sec__title--sub' : '') + '">' + esc(sec.title) + '</' + tag + '>';
    (sec.blocks || []).forEach(function (b) {
      if (b.h) h += '<h5 class="mn10-sub">' + esc(b.h) + '</h5>';
      else h += mnParaHtml(b);
    });
    (sec.children || []).forEach(function (ch) { h += mnSecHtml(ch, true); });
    return h + '</section>';
  }

  function sanguiHtml() {
    return '<p class="chant-intro">' + esc(TX.sangui.intro) + '</p>' +
      '<div class="chant-stanza">' + TX.sangui.lines.map(function (l) { return '<p class="chant-line">' + esc(l) + '</p>'; }).join('') + '</div>';
  }
  function ogyeHtml() {
    return '<p class="chant-intro">' + esc(TX.ogye.intro) + '</p>' +
      '<ol class="ogye-list">' + TX.ogye.items.map(function (it, i) {
        return '<li class="ogye-item"><div class="ogye-head"><span class="ogye-ord">' + esc(it.ord) + '</span><span class="ogye-tag">' + esc(it.tag) + '</span></div>' +
          '<p class="ogye-title">' + esc(it.title) + '</p><p class="ogye-desc">' + (it.vow ? '<span class="ogye-vow">→ ' + esc(it.vow) + '</span> ' : '') + esc(it.desc) + '</p></li>';
      }).join('') + '</ol>';
  }
  function mn10Html() {
    let h = '<div class="chant-sourcebox"><p class="chant-source">출처: ' + esc(MN.source) + '<br><a href="' + esc(MN.sourceUrl) + '" target="_blank" rel="noopener">' + esc(MN.sourceLabel) + '</a></p>' +
      '<p class="chant-note">' + esc(MN.note) + '</p></div>';
    h += '<div class="mn10-nav" role="group" aria-label="대념처경 장 바로가기">' + MN.chapters.map(function (c, i) {
      return '<button type="button" class="mn10-nav__btn" data-mn10-jump="' + i + '">' + esc(MN_CHAPTER_SHORT[i] || c.title) + '</button>';
    }).join('') + '</div>';
    h += '<div class="mn10-preamble">' + (MN.preambleTitle ? '<h3 class="chant-chapter">' + esc(MN.preambleTitle) + '</h3>' : '') + MN.preamble.map(mnParaHtml).join('') + '</div>';
    MN.chapters.forEach(function (c, i) {
      h += '<section class="mn10-chapter" id="mn10-ch-' + i + '"><h3 class="chant-chapter">' + esc(c.title) + '</h3>';
      (c.intro || []).forEach(function (p) { h += mnParaHtml(p); });
      (c.sections || []).forEach(function (sec) { h += mnSecHtml(sec, false); });
      h += '</section>';
    });
    if (MN.end) h += mnParaHtml({ text: MN.end, align: 'right' });
    h += '<div class="chant-sourcebox chant-sourcebox--foot"><p class="chant-source">' + esc(MN.source) + '<br><a href="' + esc(MN.sourceUrl) + '" target="_blank" rel="noopener">' + esc(MN.sourceLabel) + '</a><br>' + esc(MN.sourceUrl) + '</p><p class="chant-note">' + esc(MN.note) + '</p></div>';
    return h;
  }

  // ---------- 축원카드 도우미 (v25) ----------
  // 복위자 정보는 family.memo, 생축 출생연도는 person.memo에 숨김 표식으로 저장한다(DB 변경 없음).
  const PF_BOKWI_TAG = '__bokwi:';
  const PP_BYEAR_TAG = '__byear:';
  function splitTaggedMemo(raw, tag) {
    const s = String(raw == null ? '' : raw);
    if (s.indexOf(tag) === -1) return { val: '', memo: s };
    const lines = s.split('\n');
    let val = '', found = false;
    const rest = [];
    lines.forEach(function (ln) {
      if (!found && ln.indexOf(tag) === 0) { val = ln.slice(tag.length); found = true; }
      else rest.push(ln);
    });
    return { val: val, memo: rest.join('\n').trim() };
  }
  function joinTaggedMemo(tag, val, memo) {
    const v = String(val == null ? '' : val).replace(/[\r\n]+/g, ' ').trim();
    const rest = String(memo == null ? '' : memo).replace(/\r/g, '').trim();
    if (!v) return rest.slice(0, 200);
    const vFit = v.slice(0, 200 - tag.length);
    const restFit = rest.slice(0, Math.max(0, 200 - tag.length - vFit.length - (rest ? 1 : 0)));
    return tag + vFit + (restFit ? '\n' + restFit : '');
  }
  function splitFamMemo(memo) { const r = splitTaggedMemo(memo, PF_BOKWI_TAG); return { bokwi: r.val, memo: r.memo }; }
  function famBokwi(f) { return f ? splitFamMemo(f.memo).bokwi : ''; }
  function famMemoText(f) { return f ? splitFamMemo(f.memo).memo : ''; }
  function joinFamMemo(bokwi, memo) { return joinTaggedMemo(PF_BOKWI_TAG, bokwi, memo); }
  function splitPersonMemo(memo) { const r = splitTaggedMemo(memo, PP_BYEAR_TAG); return { byear: /^[0-9]{4}$/.test(r.val) ? r.val : '', memo: r.memo }; }
  function joinPersonMemo(byear, memo) {
    const y = /^[0-9]{4}$/.test(String(byear == null ? '' : byear)) ? String(byear) : '';
    return joinTaggedMemo(PP_BYEAR_TAG, y, memo);
  }
  function personByear(p) { return p ? splitPersonMemo(p.memo).byear : ''; }

  function pad2(n) { const v = Number(n); return (v < 10 ? '0' : '') + v; }
  function memBaseName(name) { return String(name == null ? '' : name).trim().replace(/\s*영가$/, ''); }
  function memDisplayName(name) {
    const s = String(name == null ? '' : name).trim();
    if (!s) return '';
    return /\s*영가$/.test(s) ? s : s + ' 영가';
  }
  function hasPersonDate(p) {
    return !!(p && p.birth_or_memorial_month != null && p.birth_or_memorial_month !== '' && p.birth_or_memorial_day != null && p.birth_or_memorial_day !== '');
  }
  function datePrefixOf(p) { return p.lunar_solar === 'solar' ? '양 ' : ((p.is_leap === true || p.is_leap === 'true') ? '윤 ' : ''); }
  // 영가 기일 — 01.12 / 양 01.12 / 윤 01.12
  function giyilLabel(p) {
    if (!hasPersonDate(p)) return '';
    return datePrefixOf(p) + pad2(p.birth_or_memorial_month) + '.' + pad2(p.birth_or_memorial_day);
  }
  // 생축 생일 — 1980.12.03 / 12.03 / 양 12.03 / 윤 12.03
  function birthLabel(p) {
    if (!hasPersonDate(p)) return '';
    const y = personByear(p);
    return datePrefixOf(p) + (y ? y + '.' : '') + pad2(p.birth_or_memorial_month) + '.' + pad2(p.birth_or_memorial_day);
  }
  // 입력 문자열 → 날짜. opts.yearAllowed: 생년월일은 연도 허용, 기일은 연도 없이.
  function parsePrayerDate(raw, opts) {
    const allowYear = !!(opts && opts.yearAllowed);
    const s = String(raw == null ? '' : raw).trim();
    const hint = allowYear ? '날짜는 1980.12.03, 12.03, 양 12.03처럼 적어 주세요.' : '기일은 연도 없이 01.12, 양 01.12처럼 적어 주세요.';
    if (!s) return { ok: true, empty: true };
    let ls = 'lunar', leap = false, body = s;
    if (/^(양력?|solar)\s*/i.test(body)) { ls = 'solar'; body = body.replace(/^(양력?|solar)\s*/i, ''); }
    else if (/^(음력?|lunar)\s*/i.test(body)) { ls = 'lunar'; body = body.replace(/^(음력?|lunar)\s*/i, ''); }
    if (/^윤달?\s*/.test(body)) { leap = true; body = body.replace(/^윤달?\s*/, ''); }
    if (ls === 'solar' && leap) return { ok: false, msg: '양력에는 윤달을 쓸 수 없어요.' };
    const norm = body.replace(/[.．/／\-]/g, ' ').replace(/[월]/g, ' ').replace(/[일]/g, ' ').replace(/\s+/g, ' ').trim();
    const parts = norm ? norm.split(' ') : [];
    if (!parts.length || parts.length > 3 || parts.some(function (x) { return !/^\d{1,4}$/.test(x); })) return { ok: false, msg: hint };
    let year = null, month, day;
    if (parts.length === 3) {
      if (parts[0].length !== 4) return { ok: false, msg: '연도는 1980처럼 네 자리로 적어 주세요.' };
      if (!allowYear) return { ok: false, msg: '기일은 연도 없이 01.12처럼 적어 주세요.' };
      year = Number(parts[0]); month = Number(parts[1]); day = Number(parts[2]);
      if (year < 1900 || year > 2100) return { ok: false, msg: '연도는 1900~2100 사이로 적어 주세요.' };
    } else if (parts.length === 2) {
      month = Number(parts[0]); day = Number(parts[1]);
    } else {
      return { ok: false, msg: hint };
    }
    if (month < 1 || month > 12) return { ok: false, msg: '월은 1~12 사이여야 합니다.' };
    if (ls === 'lunar') {
      if (day < 1 || day > 30) return { ok: false, msg: '음력 날짜는 1~30일 사이여야 합니다.' };
    } else {
      const maxD = new Date(year || 2000, month, 0).getDate();
      if (day < 1 || day > maxD) return { ok: false, msg: month + '월은 1~' + maxD + '일 사이여야 합니다.' };
    }
    return { ok: true, empty: false, ls: ls, is_leap: ls === 'lunar' ? leap : false, year: year, month: month, day: day };
  }

  function matchFamilyQuery(f, q) {
    if (!q) return true;
    const hay = [f.address, f.family_name, f.wish_text, famMemoText(f), famBokwi(f)].concat(
      state.prayerPeople.filter(function (p) { return p.family_id === f.id; })
        .map(function (p) { return (p.name || '') + ' ' + (p.relation || ''); })
    ).join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  function typeCls(t) { return t === '영가축원' ? 'mem' : (t === '복합' ? 'both' : 'alive'); }
  function typeLabel(t) { return (!t || t === '생존축원') ? '축원' : t; }

  // 축원 탭별 카드 거르기 — 생축: 생존축원·복합(기본값 포함) / 영가: 영가축원·복합
  function familyInPrayerTab(f, tab) {
    if (!f || f.is_active === false) return false;
    const t = f.pray_type || '생존축원';
    if (tab === 'memorial') return t === '영가축원' || t === '복합';
    return t !== '영가축원';
  }
  // 탭별 구성원 — 생축은 alive만, 영가 탭은 memorial만 (반대쪽 구성원은 건드리지 않음)
  function peopleForTab(familyId, tab) {
    return state.prayerPeople.filter(function (p) {
      if (p.family_id !== familyId) return false;
      return tab === 'memorial' ? p.kind === 'memorial' : p.kind !== 'memorial';
    }).sort(function (a, b) {
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
  }
  function prayerTabsList(tab) {
    return sortedFamilies().filter(function (f) { return familyInPrayerTab(f, tab); });
  }
  function resolveFamilyName(existing, address, bokwi, firstMemberName, isMem) {
    const a = String(address || '').trim();
    if (a) {
      if (existing && existing.family_name && existing.address && String(existing.family_name) !== String(existing.address).slice(0, 40)) return String(existing.family_name).slice(0, 40);
      return a.slice(0, 40);
    }
    const b = String(bokwi || '').trim();
    if (b) return b.slice(0, 40);
    const exName = existing ? String(existing.family_name || '').trim() : '';
    const exAddr = existing ? String(existing.address || '').slice(0, 40) : '';
    if (exName && exName !== exAddr) return exName.slice(0, 40);
    const n = String(firstMemberName || '').trim();
    if (n) return (isMem ? (memBaseName(n) + ' 영가') : (n + ' 가족')).slice(0, 40);
    if (exName) return exName.slice(0, 40);
    return isMem ? '영가 축원' : '축원 가족';
  }

  // ---------- 축원카드 보기 모드 (v27) ----------
  // opts.select(삭제 모드)면 카드 맨 앞에 동그란 체크를 그린다. 카드마다 수정·삭제 버튼은 두지 않는다.
  function prayerCardHtml(f, day, tab, opts) {
    const isMem = tab === 'memorial';
    const ppl = peopleForTab(f.id, tab);
    const memToday = isMem ? memorialPeopleOn(day).map(function (m) { return m.id; }) : [];
    const title = f.address || f.family_name;
    const sel = !!(opts && opts.select);
    const checked = !!(sel && opts.checked);
    let h = '<article class="prayer-card prayer-card--' + (isMem ? 'mem' : 'alive') +
      (sel ? (' prayer-card--select' + (checked ? ' is-selected' : '')) : '') +
      '" data-pfam="' + esc(f.id) + '"' +
      (sel ? (' role="checkbox" tabindex="0" aria-checked="' + (checked ? 'true' : 'false') + '" data-pdel-card="' + esc(f.id) + '" aria-label="' + esc(title) + ' 카드 선택"') : '') + '>';
    if (sel) h += '<span class="prayer-del-check" aria-hidden="true"></span>';
    h += '<div class="prayer-card__body">';
    h += '<div class="prayer-card__head"><div class="prayer-card__addr">' + esc(title) + '</div>';
    if (isMem) {
      const bokwi = famBokwi(f);
      if (bokwi) h += '<div class="prayer-card__bokwi">' + esc(bokwi) + '</div>';
    }
    h += '</div>';
    if (ppl.length) {
      h += '<ul class="prayer-people prayer-people--' + (isMem ? 'mem' : 'alive') + '">' + ppl.map(function (p) {
        if (isMem) {
          const isToday = memToday.indexOf(p.id) >= 0;
          return '<li class="pp-item pp-item--memorial' + (isToday ? ' is-today' : '') + '">' +
            '<span class="pp-when"><span class="pp-date">' + esc(giyilLabel(p)) + '</span>' + (isToday ? '<span class="pp-today">오늘</span>' : '') + '</span>' +
            '<span class="pp-rel">' + esc(p.relation || '') + '</span>' +
            '<span class="pp-name"><b>' + esc(memDisplayName(p.name)) + '</b></span>' +
          '</li>';
        }
        return '<li class="pp-item pp-item--alive">' +
          '<span class="pp-date">' + esc(birthLabel(p)) + '</span>' +
          '<span class="pp-name"><b>' + esc(p.name || '') + '</b></span>' +
        '</li>';
      }).join('') + '</ul>';
    }
    h += '</div></article>';
    return h;
  }

  // ---------- 축원카드 모드 상태 (v27) ----------
  // prayerUi = null(보기) | { mode:'add', tab, cards:[card] }
  //          | { mode:'edit', tab, cards:[card,...] }  ← 현재 탭 모든 카드를 한꺼번에 수정
  //          | { mode:'delete', tab, selected:{familyId:true} }
  function currentPrayerTab() { return state.chantPrayerTab === 'memorial' ? 'memorial' : 'alive'; }
  function prayerTabWord(tab) { return tab === 'memorial' ? '영가' : '생축'; }

  // ---------- 축원카드 인라인 편집 카드 ----------
  function newPrayerEdit(tab, f) {
    const isMem = tab === 'memorial';
    const e = {
      tab: tab, mode: f ? 'edit' : 'add', familyId: f ? f.id : null,
      address: f ? (f.address || '') : '',
      bokwi: (isMem && f) ? famBokwi(f) : '',
      rows: [], deletedIds: [], error: ''
    };
    if (f) {
      peopleForTab(f.id, tab).forEach(function (p) {
        e.rows.push({
          id: p.id,
          date: isMem ? giyilLabel(p) : birthLabel(p),
          name: p.name || '',
          relation: isMem ? (p.relation || '') : ''
        });
      });
    }
    while (e.rows.length < 4) e.rows.push({ id: null, date: '', name: '', relation: '' });
    return e;
  }
  function pceRowHtml(tab, r, i) {
    const no = i + 1;
    const del = '<button type="button" class="pce-del" data-pe-del="' + i + '" aria-label="' + no + '번째 줄 지우기">×</button>';
    if (tab === 'memorial') {
      return '<div class="pce-row pce-row--mem" data-pe-row="' + i + '">' +
        '<input type="text" class="pce-in pce-in--date" data-pe-key="date" maxlength="12" placeholder="기일" aria-label="' + no + '번째 줄 기일 (예: 01.12)" autocomplete="off" value="' + esc(r.date) + '">' +
        '<input type="text" class="pce-in pce-in--rel" data-pe-key="relation" maxlength="20" placeholder="본관" aria-label="' + no + '번째 줄 본관" autocomplete="off" value="' + esc(r.relation) + '">' +
        '<input type="text" class="pce-in pce-in--name" data-pe-key="name" maxlength="30" placeholder="성함" aria-label="' + no + '번째 줄 성함" autocomplete="off" value="' + esc(r.name) + '">' +
        del + '</div>';
    }
    return '<div class="pce-row pce-row--alive" data-pe-row="' + i + '">' +
      '<input type="text" class="pce-in pce-in--date" data-pe-key="date" maxlength="16" placeholder="생년월일" aria-label="' + no + '번째 줄 생년월일" autocomplete="off" value="' + esc(r.date) + '">' +
      '<input type="text" class="pce-in pce-in--name" data-pe-key="name" maxlength="30" placeholder="가족 이름" aria-label="' + no + '번째 줄 가족 이름" autocomplete="off" value="' + esc(r.name) + '">' +
      del + '</div>';
  }
  function prayerCardEl(idx) {
    const box = $('prayerList');
    if (!box) return null;
    return box.querySelector('.prayer-card--edit[data-pedit-idx="' + idx + '"]');
  }
  function prayerEditCardHtml(e, idx) {
    if (!e) return '';
    const isMem = e.tab === 'memorial';
    let h = '<article class="prayer-card prayer-card--edit prayer-card--' + (isMem ? 'mem' : 'alive') + '" data-pedit-idx="' + idx + '"' +
      (e.familyId ? (' data-pedit-family="' + esc(e.familyId) + '"') : '') + '>';
    h += '<div class="pce-head">' + (isMem ? '영가' : '생축') + ' 카드 ' + (e.mode === 'edit' ? '수정' : '추가') + '</div>';
    h += '<label class="sr-only" for="pceAddress' + idx + '">주소</label>';
    h += '<input type="text" id="pceAddress' + idx + '" class="pce-in pce-addr" data-pe-field="address" maxlength="100" placeholder="' + (isMem ? '주소 (비워도 됨)' : '주소') + '" autocomplete="off" value="' + esc(e.address) + '">';
    if (isMem) {
      h += '<label class="sr-only" for="pceBokwi' + idx + '">복위자 정보</label>';
      h += '<input type="text" id="pceBokwi' + idx + '" class="pce-in pce-bokwi" data-pe-field="bokwi" maxlength="180" placeholder="복위자 정보 (예: 복위자 홍길동)" autocomplete="off" value="' + esc(e.bokwi) + '">';
    }
    h += '<p class="pce-hint">' + (isMem ? '기일 연도 없이 01.12 · 음력 기본(양력 "양 01.12") · "영가"는 자동 붙음' : '음력 기본 · 양력은 "양 1980.12.03" · 연도 생략 가능') + '</p>';
    h += '<div class="pce-rows" data-pe-rows>' + e.rows.map(function (r, i) { return pceRowHtml(e.tab, r, i); }).join('') + '</div>';
    h += '<button type="button" class="btn sm block pce-addrow" data-pe-addrow>＋ 줄 추가</button>';
    h += '<p class="field-error" data-pe-error' + (e.error ? '' : ' hidden') + '>' + esc(e.error || '') + '</p>';
    h += '</article>';
    return h;
  }
  function renderPrayerEditRows(idx, focusLast) {
    const cardEl = prayerCardEl(idx);
    if (!cardEl || !prayerUi || !prayerUi.cards[idx]) return;
    const e = prayerUi.cards[idx];
    const rowsEl = cardEl.querySelector('[data-pe-rows]');
    if (!rowsEl) return;
    rowsEl.innerHTML = e.rows.map(function (r, i) { return pceRowHtml(e.tab, r, i); }).join('');
    if (focusLast) {
      const rws = rowsEl.querySelectorAll('.pce-row');
      const last = rws[rws.length - 1];
      if (last) { const inp = last.querySelector('.pce-in'); if (inp) inp.focus(); }
    }
  }
  function syncPrayerCardFromDom(idx) {
    const e = prayerUi && prayerUi.cards[idx];
    const cardEl = prayerCardEl(idx);
    if (!e || !cardEl) return;
    const addrEl = cardEl.querySelector('[data-pe-field="address"]');
    if (addrEl) e.address = addrEl.value;
    const bokEl = cardEl.querySelector('[data-pe-field="bokwi"]');
    if (bokEl) e.bokwi = bokEl.value;
    Array.prototype.forEach.call(cardEl.querySelectorAll('[data-pe-row]'), function (rowEl) {
      const i = Number(rowEl.getAttribute('data-pe-row'));
      if (!e.rows[i]) return;
      Array.prototype.forEach.call(rowEl.querySelectorAll('[data-pe-key]'), function (inp) {
        e.rows[i][inp.getAttribute('data-pe-key')] = inp.value;
      });
    });
  }

  // ---------- 모드 전환 ----------
  function startPrayerAdd() {
    const tab = currentPrayerTab();
    prayerUi = { mode: 'add', tab: tab, cards: [newPrayerEdit(tab, null)] };
    renderPrayerChantList();
    const el = prayerCardEl(0);
    if (!el) return;
    try { el.scrollIntoView({ block: 'nearest' }); } catch (err) { /* 무시 */ }
    const first = el.querySelector('.pce-addr');
    if (first) { try { first.focus({ preventScroll: true }); } catch (err2) { /* 무시 */ } }
  }
  function startPrayerEditAll() {
    const tab = currentPrayerTab();
    const fams = prayerTabsList(tab);
    if (!fams.length) { toast('수정할 ' + prayerTabWord(tab) + ' 카드가 없습니다.'); return; }
    prayerUi = { mode: 'edit', tab: tab, cards: fams.map(function (f) { return newPrayerEdit(tab, f); }) };
    renderPrayerChantList();
  }
  function startPrayerDelete() {
    const tab = currentPrayerTab();
    const fams = prayerTabsList(tab);
    if (!fams.length) { toast('삭제할 ' + prayerTabWord(tab) + ' 카드가 없습니다.'); return; }
    prayerUi = { mode: 'delete', tab: tab, selected: {} };
    renderPrayerChantList();
  }
  function cancelPrayerMode() {
    if (!prayerUi) return;
    prayerUi = null;
    renderPrayerChantList();
  }

  // ---------- 삭제 모드 (동그란 체크 · 일괄 선택 삭제) ----------
  function updatePrayerDeleteDom() {
    if (!prayerUi || prayerUi.mode !== 'delete') return;
    Array.prototype.forEach.call(document.querySelectorAll('#prayerList [data-pdel-card]'), function (el) {
      const fid = el.getAttribute('data-pdel-card');
      const on = !!prayerUi.selected[fid];
      el.classList.toggle('is-selected', on);
      el.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    renderPrayerActionBar(prayerUi.tab, 'delete');
  }
  function togglePrayerDeleteSelect(fid) {
    if (!prayerUi || prayerUi.mode !== 'delete' || !familyOf(fid)) return;
    if (prayerUi.selected[fid]) delete prayerUi.selected[fid]; else prayerUi.selected[fid] = true;
    updatePrayerDeleteDom();
  }
  function togglePrayerSelectAll() {
    if (!prayerUi || prayerUi.mode !== 'delete') return;
    const fams = prayerTabsList(prayerUi.tab);
    const allOn = fams.length > 0 && fams.every(function (f) { return !!prayerUi.selected[f.id]; });
    const next = {};
    if (!allOn) fams.forEach(function (f) { next[f.id] = true; });
    prayerUi.selected = next;
    updatePrayerDeleteDom();
  }
  function deleteSelectedPrayerCards() {
    if (!prayerUi || prayerUi.mode !== 'delete') return;
    const fams = prayerTabsList(prayerUi.tab);
    const ids = fams.filter(function (f) { return !!prayerUi.selected[f.id]; }).map(function (f) { return f.id; });
    const n = ids.length;
    if (!n) return;
    const hasBoth = ids.some(function (id) { const f = familyOf(id); return f && f.pray_type === '복합'; });
    let msg = '선택한 ' + n + '개 카드를 삭제할까요? 되돌릴 수 없습니다.';
    if (hasBoth) msg += '\n복합 카드가 포함되어 있어 다른 탭의 구성원까지 함께 삭제됩니다.';
    if (!window.confirm(msg)) return;
    ids.forEach(function (id) {
      state.prayerFamilies = state.prayerFamilies.filter(function (x) { return x.id !== id; });
      state.prayerPeople = state.prayerPeople.filter(function (x) { return x.family_id !== id; });
    });
    persistCache();
    ids.forEach(function (id) { enqueue('delete_prayer_family', { id: id }); });
    prayerUi = null;
    refreshAfterPrayerChange();
    toast(n + '개 카드를 삭제했습니다.');
  }

  // ---------- 검증 · 저장 ----------
  function collectPrayerCard(e, isMem) {
    const addr = String(e.address || '').trim().slice(0, 100);
    const bokwi = isMem ? String(e.bokwi || '').trim().slice(0, 180) : '';
    const kept = [];
    const deletedIds = (e.deletedIds || []).slice();
    for (let i = 0; i < e.rows.length; i++) {
      const r = e.rows[i];
      const no = i + 1;
      const name = String(r.name || '').trim();
      const dateRaw = String(r.date || '').trim();
      const rel = isMem ? String(r.relation || '').trim() : '';
      if (r.id) {
        // 기존 구성원: 이름을 지우면 저장 시 삭제
        if (!name) { deletedIds.push(r.id); continue; }
      } else {
        if (!name && !dateRaw && !rel) continue;   // 빈 줄 무시
        if (!name) return { ok: false, msg: no + '번째 줄: ' + (isMem ? '성함' : '가족 이름') + '을 적어 주세요.', rowIdx: i };
      }
      const pd = parsePrayerDate(dateRaw, { yearAllowed: !isMem });
      if (!pd.ok) return { ok: false, msg: no + '번째 줄: ' + pd.msg, rowIdx: i };
      if (pd.empty && isMem) return { ok: false, msg: no + '번째 줄: 기일을 적어 주세요.', rowIdx: i };
      kept.push({ type: 'row', id: r.id || null, name: name, relation: rel, pd: pd });
    }
    const memberRows = kept.filter(function (k) { return k.type === 'row'; });
    if (!addr && !(isMem && bokwi) && !memberRows.length) {
      return { ok: false, msg: isMem ? '주소·복위자·성함 중 하나는 적어 주세요.' : '주소나 가족 이름 중 하나는 적어 주세요.', rowIdx: -1 };
    }
    return { ok: true, addr: addr, bokwi: bokwi, kept: kept, deletedIds: deletedIds, memberRows: memberRows };
  }
  function buildPrayerPerson(old, familyId, kind, k, isMem, now) {
    const pd = k.pd;
    return {
      id: old ? old.id : uid('pp_', 8),
      family_id: familyId,
      kind: kind,
      relation: isMem ? k.relation.slice(0, 20) : (old ? (old.relation || '') : ''),
      name: k.name.slice(0, 30),
      dharma_name: old ? (old.dharma_name || '') : '',
      lunar_solar: pd.empty ? 'lunar' : pd.ls,
      birth_or_memorial_month: pd.empty ? null : pd.month,
      birth_or_memorial_day: pd.empty ? null : pd.day,
      is_leap: pd.empty ? false : pd.is_leap,
      memo: joinPersonMemo((!isMem && pd.year) ? String(pd.year) : '', old ? splitPersonMemo(old.memo).memo : ''),
      created_at: old ? old.created_at : now,
      updated_at: now
    };
  }
  function samePrayerPerson(a, b) {
    function s(v) { return v == null ? '' : String(v); }
    return s(a.name) === s(b.name) && s(a.relation) === s(b.relation) &&
      (s(a.lunar_solar) || 'lunar') === (s(b.lunar_solar) || 'lunar') &&
      s(a.birth_or_memorial_month) === s(b.birth_or_memorial_month) &&
      s(a.birth_or_memorial_day) === s(b.birth_or_memorial_day) &&
      (!!a.is_leap) === (!!b.is_leap) && s(a.memo) === s(b.memo);
  }

  function savePrayerAdd() {
    const ui = prayerUi;
    if (!ui || ui.mode !== 'add' || !ui.cards[0]) return;
    const e = ui.cards[0];
    const isMem = e.tab === 'memorial';
    syncPrayerCardFromDom(0);
    const r = collectPrayerCard(e, isMem);
    const cardEl = prayerCardEl(0);
    const errEl = cardEl ? cardEl.querySelector('[data-pe-error]') : null;
    if (!r.ok) {
      e.error = r.msg;
      if (errEl) { errEl.textContent = r.msg; errEl.hidden = false; }
      toast(r.msg);
      const badRow = (cardEl && r.rowIdx >= 0) ? cardEl.querySelector('[data-pe-row="' + r.rowIdx + '"]') : null;
      if (badRow) { try { badRow.scrollIntoView({ block: 'center' }); } catch (err) { /* 무시 */ } }
      return;
    }
    const now = nowIso();
    const fam = {
      id: uid('pf_', 8),
      family_name: resolveFamilyName(null, r.addr, r.bokwi, r.memberRows.length ? r.memberRows[0].name : '', isMem),
      dharma_name: '',
      pray_type: isMem ? '영가축원' : '생존축원',
      wish_text: '',
      address: r.addr,
      memo: joinFamMemo(isMem ? r.bokwi : '', ''),
      sort_order: state.prayerFamilies.reduce(function (m, f) { return Math.max(m, f.sort_order || 0); }, 0) + 1,
      is_active: true,
      created_at: now,
      updated_at: now
    };
    upsertLocalFamily(fam);
    enqueue('save_prayer_family', { family: fam });
    r.kept.forEach(function (k) {
      const person = buildPrayerPerson(null, fam.id, isMem ? 'memorial' : 'alive', k, isMem, now);
      upsertLocalPerson(person);
      enqueue('save_prayer_person', { person: person });
    });
    persistCache();
    prayerUi = null;
    refreshAfterPrayerChange();
    toast('카드를 추가했습니다.');
  }

  function savePrayerEditAll() {
    const ui = prayerUi;
    if (!ui || ui.mode !== 'edit') return;
    const isMem = ui.tab === 'memorial';
    const results = [];
    let firstBad = -1, firstMsg = '';
    // 1) 모든 카드를 검증 — 하나라도 오류면 아무것도 저장하지 않고 첫 오류 카드로 이동
    ui.cards.forEach(function (e, idx) {
      syncPrayerCardFromDom(idx);
      const r = collectPrayerCard(e, isMem);
      e.error = r.ok ? '' : r.msg;
      results.push(r);
      if (!r.ok && firstBad < 0) { firstBad = idx; firstMsg = r.msg; }
      const cardEl = prayerCardEl(idx);
      const errEl = cardEl ? cardEl.querySelector('[data-pe-error]') : null;
      if (errEl) { errEl.textContent = e.error; errEl.hidden = !e.error; }
    });
    if (firstBad >= 0) {
      const el = prayerCardEl(firstBad);
      if (el) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) { /* 무시 */ } }
      toast(firstMsg);
      return;
    }
    // 2) 실제로 바뀐 카드·구성원만 골라 저장
    const now = nowIso();
    let changedCards = 0;
    ui.cards.forEach(function (e, idx) {
      const r = results[idx];
      const existing = familyOf(e.familyId);
      if (!existing) return;
      let cardChanged = false;
      const fam = Object.assign({}, existing, {
        family_name: resolveFamilyName(existing, r.addr, r.bokwi, r.memberRows.length ? r.memberRows[0].name : '', isMem),
        address: r.addr,
        memo: joinFamMemo(isMem ? r.bokwi : famBokwi(existing), famMemoText(existing))
      });
      if (fam.family_name !== existing.family_name || (fam.address || '') !== (existing.address || '') || (fam.memo || '') !== (existing.memo || '')) {
        fam.updated_at = now;
        upsertLocalFamily(fam);
        enqueue('save_prayer_family', { family: fam });
        cardChanged = true;
      }
      r.deletedIds.forEach(function (id) {
        state.prayerPeople = state.prayerPeople.filter(function (x) { return x.id !== id; });
        enqueue('delete_prayer_person', { id: id });
        cardChanged = true;
      });
      r.kept.forEach(function (k) {
        const old = k.id ? state.prayerPeople.find(function (x) { return x.id === k.id; }) : null;
        if (k.id && !old) return;
        const candidate = buildPrayerPerson(old, existing.id, isMem ? 'memorial' : 'alive', k, isMem, now);
        if (old && samePrayerPerson(old, candidate)) return;
        upsertLocalPerson(candidate);
        enqueue('save_prayer_person', { person: candidate });
        cardChanged = true;
      });
      if (cardChanged) changedCards++;
    });
    persistCache();
    prayerUi = null;
    refreshAfterPrayerChange();
    toast(changedCards ? (changedCards + '개 카드를 저장했습니다.') : '바뀐 내용이 없습니다.');
  }

  // ---------- 상단 액션 바 (보기: 추가·수정·삭제 3버튼 / 편집: 취소·저장 / 삭제: 취소·선택 삭제) ----------
  function prayerActionBarHtml(tab, mode) {
    const fams = prayerTabsList(tab);
    if (mode === 'view') {
      return '<div class="prayer-actions-top prayer-actions-top--3" role="group" aria-label="축원 카드 관리">' +
        '<button type="button" class="btn primary" data-paction="add">추가</button>' +
        '<button type="button" class="btn" data-paction="edit"' + (fams.length ? '' : ' disabled') + '>수정</button>' +
        '<button type="button" class="btn danger" data-paction="del"' + (fams.length ? '' : ' disabled') + '>삭제</button>' +
      '</div>';
    }
    if (mode === 'add' || mode === 'edit') {
      const hint = mode === 'add'
        ? ('새 ' + prayerTabWord(tab) + ' 카드 입력 중')
        : (fams.length + '장 카드 수정 중 · 바꾼 카드만 저장됩니다');
      return '<div class="prayer-actions-top prayer-actions-top--2" role="group" aria-label="축원 카드 편집">' +
        '<button type="button" class="btn" data-paction="cancel">취소</button>' +
        '<button type="button" class="btn primary" data-paction="save">저장</button>' +
      '</div><p class="prayer-mode-hint">' + hint + '</p>';
    }
    if (mode === 'delete') {
      const n = fams.filter(function (f) { return !!prayerUi.selected[f.id]; }).length;
      const all = fams.length > 0 && n === fams.length;
      return '<div class="prayer-actions-top prayer-actions-top--2" role="group" aria-label="축원 카드 삭제">' +
        '<button type="button" class="btn" data-paction="cancel">취소</button>' +
        '<button type="button" class="btn danger" data-paction="bulkdel"' + (n ? '' : ' disabled') + '>선택 삭제 (' + n + ')</button>' +
      '</div><div class="prayer-del-bar"><span class="prayer-del-count">' + (n ? (n + '장 선택됨') : '카드를 눌러 선택하세요') + '</span>' +
        '<button type="button" class="btn ghost sm prayer-del-all" data-paction="selall">' + (all ? '선택 해제' : '전체 선택') + '</button></div>';
    }
    return '';
  }
  function renderPrayerActionBar(tab, mode) {
    const bar = $('prayerActionBar');
    if (!bar) return;
    bar.className = 'prayer-actionbar' + (mode === 'add' || mode === 'edit' || mode === 'delete' ? ' prayer-actionbar--sticky' : '');
    bar.innerHTML = prayerActionBarHtml(tab, mode);
  }

  function renderPrayerChantList() {
    const box = $('prayerList');
    if (!box) return;
    const tab = currentPrayerTab();
    if (prayerUi && prayerUi.tab !== tab) prayerUi = null;
    const mode = prayerUi ? prayerUi.mode : 'view';
    const topbar = document.querySelector('.topbar');
    if (topbar) document.documentElement.style.setProperty('--prayer-sticky-top', Math.round(topbar.getBoundingClientRect().height) + 'px');
    renderPrayerActionBar(tab, mode);
    const day = state.chantDay;
    const fams = prayerTabsList(tab);
    let h = '';
    if (mode === 'add' && prayerUi.cards[0]) {
      h += prayerEditCardHtml(prayerUi.cards[0], 0);
    } else if (mode === 'edit') {
      prayerUi.cards.forEach(function (e, i) { h += prayerEditCardHtml(e, i); });
    } else {
      fams.forEach(function (f) {
        if (mode === 'delete') h += prayerCardHtml(f, day, tab, { select: true, checked: !!prayerUi.selected[f.id] });
        else h += prayerCardHtml(f, day, tab);
      });
      if (!fams.length) {
        const nm = prayerTabWord(tab);
        h += '<div class="prayer-empty"><p>등록된 ' + nm + ' 카드가 없습니다.</p><p class="hint">위의 「추가」로 첫 카드를 만들어 보세요.</p></div>';
      }
    }
    box.innerHTML = h;
  }

  function chuwonHtml(day) {
    const tab = currentPrayerTab();
    let h = '<p class="chant-intro">가족과 인연 있는 이들의 이름을 부르며 마음을 모으는 축원입니다. 다 읽은 뒤 맨 아래 「축원 완료」를 한 번만 눌러 기록하세요.</p>';
    h += '<div class="subtabs subtabs--2 prayer-tabs" id="prayerTabs" role="group" aria-label="축원 카드 종류">' +
      [['alive', '생축'], ['memorial', '영가']].map(function (x) {
        return '<button type="button" class="subtab" data-ptab="' + x[0] + '" aria-pressed="' + (tab === x[0] ? 'true' : 'false') + '">' + x[1] + '</button>';
      }).join('') + '</div>';
    h += '<div id="prayerActionBar" class="prayer-actionbar"></div>';
    h += '<div id="prayerList" class="prayer-list"></div>';
    return h;
  }

  function balwonHtml() {
    let h = '<p class="chant-intro">' + esc(TX.balwon.intro) + '</p>';
    TX.balwon.poems.forEach(function (pm) {
      h += '<article class="balwon-poem">' +
        '<div class="balwon-head"><span class="balwon-label">' + esc(pm.label) + '</span><h3 class="balwon-title">' + esc(pm.title) + '</h3></div>' +
        '<div class="chant-stanza">' + pm.paras.map(function (p) { return '<p class="chant-line">' + escBr(p) + '</p>'; }).join('') + '</div>' +
      '</article>';
    });
    h += '<p class="chant-note">원문은 첨부받은 발원문 그대로 수록했습니다.</p>';
    return h;
  }

  function renderChantContent() {
    renderChantTabs();
    if (state.chantStage !== 'chuwon') prayerUi = null;
    // 대념처경(v26)에서만 카드 여백을 줄여 본문 폭을 넓힌다. 삼귀의·오계·축원·발원·경전은 기존 여백 그대로.
    $('chantContent').classList.toggle('chant-card--mn10', state.chantMode !== 'sutra' && state.chantStage === 'mn10');
    // 영가전에(v28)에서만 카드 여백을 좁혀 8자 큰 글씨를 화면 폭에 맞춘다. 다른 경전 5종·일일 독송은 기존 여백 그대로.
    $('chantContent').classList.toggle('chant-card--ygj', state.chantMode === 'sutra' && state.sutraId === 'yeongga');
    // 금강경(v30)에서도 카드 여백을 좁혀 본문 폭을 넓힌다. 다른 경전·일일 독송은 기존 여백 그대로.
    const onDiamond = state.chantMode === 'sutra' && state.sutraId === 'diamond';
    $('chantContent').classList.toggle('chant-card--diamond', onDiamond);
    // 천수경·한글 천수경(v34) — 금강경처럼 카드 여백을 좁혀 본문 폭을 넓힌다(390px에서 7언 두 구·한자 병기 1:1).
    $('chantContent').classList.toggle('chant-card--cs', state.chantMode === 'sutra' && (state.sutraId === 'cheonsu' || state.sutraId === 'cheonsu_ko'));
    if (!onDiamond && (state.dmAwake || dmClockRun || dmWantAwake)) { dmAwakeRelease(); dmClockStop(); }
    if (!onDiamond) dmWatchStop();
    if (state.chantMode === 'sutra') { renderSutraContent(); return; }
    const day = state.chantDay, stage = state.chantStage;
    const st = STAGES.find(function (s) { return s.key === stage; }) || STAGES[0];
    const doneAt = getChant(day, stage);
    const isMn10 = stage === MN10_STAGE;
    const mn10G = isMn10 ? mn10Goal() : null;
    let h = '';
    if (day !== C.todayStr()) {
      h += '<div class="chant-daybar"><span>' + esc(C.fmtKoreanDate(day)) + ' 독송 기록</span><button type="button" class="btn sm" id="chantBackToday">오늘로</button></div>';
    }
    let headPill;
    if (isMn10 && mn10G) {
      const done = mn10IsDone(day);
      const total = journalTotal(day);
      const txt = done ? (total > 0 ? '✓ 읽음 완료 · 총 ' + fmtNum(total) + '회' : '✓ 읽음 완료') : '아직 읽지 않음';
      headPill = '<span class="pill ' + (done ? 'pill--ok' : 'pill--muted') + '">' + esc(txt) + '</span>';
    } else {
      headPill = '<span class="pill ' + (doneAt ? 'pill--ok' : 'pill--muted') + '">' + (doneAt ? ('읽음 완료 · ' + clockOf(doneAt)) : '아직 읽지 않음') + '</span>';
    }
    h += '<div class="chant-stage-head"><h2>' + esc(st.name) + '</h2>' + headPill + '</div>';
    if (isMn10 && mn10G) {
      // 상단 상태 상자 — 종이책(일지) + 앱 읽음을 합친 현재 횟수와 앱 읽음 버튼
      const done = mn10IsDone(day);
      const app = mn10AppCount(day) >= 1;
      const statusTxt = done ? ('✓ ' + mn10StatusText(day)) : '아직 읽지 않음';
      const appLabel = done ? (app ? '앱 읽음 취소 (-1)' : '앱에서도 읽음 (+1)') : '대념처경 완료 체크';
      h += '<div class="mn10-syncbar' + (done ? ' is-done' : '') + '"><span class="mn10-syncbar__t">' + esc(statusTxt) + '</span>' +
        '<button type="button" class="btn sm' + (done && !app ? ' primary' : '') + '" data-chant-toggle="mn10">' + appLabel + '</button></div>';
    }
    let body = '';
    if (stage === 'sangui') body = sanguiHtml();
    else if (stage === 'ogye') body = ogyeHtml();
    else if (stage === 'mn10') body = mn10Html();
    else if (stage === 'chuwon') body = chuwonHtml(day);
    else if (stage === 'balwon') body = balwonHtml();
    h += '<div class="chant-body" data-chant-stage="' + stage + '">' + body + '</div>';
    if (isMn10 && mn10G) {
      const done = mn10IsDone(day);
      const app = mn10AppCount(day) >= 1;
      if (!done) {
        h += '<div class="chant-donebar mn10-donebar"><button type="button" class="btn block big primary" data-chant-toggle="mn10">대념처경 완료 체크</button></div>';
      } else {
        h += '<div class="chant-donebar mn10-donebar">' +
          '<div class="mn10-state" role="status">' + esc('✓ ' + mn10StatusText(day)) + '</div>' +
          '<button type="button" class="btn block big' + (app ? ' is-done' : ' primary') + '" data-chant-toggle="mn10">' + (app ? '앱 읽음 취소 (-1)' : '앱에서도 읽음 (+1)') + '</button>' +
        '</div>';
      }
    } else {
      const doneLabel = stage === 'chuwon' ? '축원 완료' : '이 단계 읽음 완료';
      const doneActiveLabel = stage === 'chuwon' ? ('✓ 축원 완료 · ' + clockOf(doneAt) + ' (누르면 취소)') : ('✓ 읽음 완료 · ' + clockOf(doneAt) + ' (누르면 취소)');
      h += '<div class="chant-donebar"><button type="button" class="btn block big' + (doneAt ? ' is-done' : ' primary') + '" data-chant-toggle="' + stage + '">' +
        (doneAt ? doneActiveLabel : doneLabel) + '</button></div>';
    }
    $('chantContent').innerHTML = h;
    if (stage === 'chuwon') renderPrayerChantList();
  }

  function openChant(stage, day) {
    state.chantMode = 'daily';
    prayerUi = null;
    if (stage) state.chantStage = stage;
    state.chantDay = day || C.todayStr();
    switchView('chant');
  }

  // ==========================================================================
  // 달력 화면
  // ==========================================================================
  function shiftMonth(ym, delta) {
    const p = ym.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + C.pad(d.getMonth() + 1);
  }
  function calLegendHtml() {
    function it(badgeCls, badge, rest) {
      return '<span class="lg-i"><span class="cal-b ' + badgeCls + '">' + badge + '</span> ' + rest + '</span>';
    }
    return '<p>' + it('cal-b--obs', '초하루', '음력 1일') + it('cal-b--obs', '보름', '음력 15일') + it('cal-b--obs', '지장', '지장재일 18일') + it('cal-b--obs', '초파일', '음력 4월 8일') + it('cal-b--obs', '백중', '음력 7월 15일') + '</p>' +
      '<p>' + it('cal-b--obs', '성도', '성도재일 12월 8일') + it('cal-b--obs', '열반', '열반재일 2월 15일') + it('cal-b--obs', '동지', '24절기') + it('cal-b--mem', '기일', '등록한 영가 기일') + '</p>' +
      '<p><span class="lg-i"><span class="cal-dot on"></span> 수행일지 있음</span>' +
      '<span class="lg-i"><span class="cal-chant"><i class="on"></i><i class="on"></i><i></i><i></i><i></i></span> 독송 5단계 (삼귀의·오계·대념처경·축원·발원)</span></p>' +
      '<p><span class="lg-i"><span class="cal-b cal-b--cycle">주기</span> 주기 기록</span>' +
      '<span class="lg-i"><span class="cal-b cal-b--cycle-pred">예상</span> 주기 예상 기간</span></p>';
  }
  function renderCalendar() {
    const ym = state.calMonth;
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    $('calLabel').textContent = y + '년 ' + m + '월';
    $('calNext').disabled = ym >= '2050-12';
    $('calPrev').disabled = ym <= '1900-01';
    $('calLegend').innerHTML = calLegendHtml();
    const first = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const weeks = Math.ceil((first.getDay() + daysInMonth) / 7);
    const today = C.todayStr();
    const memMap = memorialMapForMonth(ym);
    const cycDays = cycleDayList();
    const cyc = C.cycleSummary(cycDays, today);
    let html = '';
    for (let i = 0; i < weeks * 7; i++) {
      const dt = new Date(y, m - 1, 1 - first.getDay() + i);
      if (dt.getMonth() !== m - 1) { html += '<div class="cal-cell cal-cell--blank" aria-hidden="true"></div>'; continue; }
      const day = C.toStr(dt);
      const lun = lunarOf(day);
      const obs = observancesOn(day);
      const mem = memMap[day] || [];
      const hasDiary = !!state.days[day];
      const cnt = countChantStages(day);
      const isCycle = cycDays.indexOf(day) >= 0;
      const isPred = !isCycle && !!cyc.predictedSet[day];
      const wk = dt.getDay();
      let cls = 'cal-cell';
      if (day === today) cls += ' is-today';
      if (day === state.calSelDay) cls += ' is-sel';
      if (isCycle) cls += ' is-cycle';
      else if (isPred) cls += ' is-cycle-pred';
      if (wk === 0) cls += ' is-sun'; else if (wk === 6) cls += ' is-sat';
      let segs = '';
      for (let k = 0; k < 5; k++) {
        const on = STAGE_KEYS[k] === MN10_STAGE ? mn10IsDone(day) : !!getChant(day, STAGE_KEYS[k]);
        segs += '<i class="' + (on ? 'on' : '') + '"></i>';
      }
      let badges = obs.map(function (o) { return '<span class="cal-b cal-b--obs">' + esc(o.short) + '</span>'; }).join('');
      if (mem.length) badges += '<span class="cal-b cal-b--mem">기일</span>';
      if (isCycle) badges += '<span class="cal-b cal-b--cycle">주기</span>';
      else if (isPred) badges += '<span class="cal-b cal-b--cycle-pred">예상</span>';
      const aria = (m + '월 ' + dt.getDate() + '일 ' + C.weekdayName(day) + '요일' + (lun ? ', 음력 ' + LUN.lunarText(lun) : '') +
        (obs.length ? ', ' + obs.map(function (o) { return o.name; }).join(' ') : '') +
        (mem.length ? ', 영가 기일 ' + mem.length + '명' : '') +
        (isCycle ? ', 주기 기록' : (isPred ? ', 주기 예상' : '')) +
        ', 독송 ' + cnt + '단계' + (hasDiary ? ', 일지 있음' : ''));
      html += '<button type="button" class="' + cls + '" data-cal-day="' + day + '" aria-label="' + esc(aria) + '">' +
        '<span class="cal-cell__top"><span class="cal-num">' + dt.getDate() + '</span><span class="cal-dot' + (hasDiary ? ' on' : '') + '"></span></span>' +
        '<span class="cal-lunar">' + (lun ? esc(LUN.lunarShort(lun)) : '') + '</span>' +
        (badges ? '<span class="cal-badges">' + badges + '</span>' : '') +
        '<span class="cal-chant" aria-hidden="true">' + segs + '</span>' +
      '</button>';
    }
    $('calGrid').innerHTML = html;
    renderCalDetail();
  }
  function renderCalDetail() {
    const day = state.calSelDay;
    const box = $('calDetail');
    if (!day) { box.innerHTML = ''; return; }
    const dd = C.parseDay(day);
    const lun = lunarOf(day);
    const obs = observancesOn(day);
    const mem = memorialPeopleOn(day);
    const e = state.days[day];
    const today = C.todayStr();
    const cycDays = cycleDayList();
    const cyc = C.cycleSummary(cycDays, today);
    const dayCycle = getCycle(day);
    const actRun = C.activeRunOn(day, cyc);
    const dayStage = C.cycleStageOn(day, cycDays, cyc);
    let h = '<section class="card cal-detail">';
    h += '<div class="cal-detail__head"><h2>' + dd.getFullYear() + '년 ' + (dd.getMonth() + 1) + '월 ' + dd.getDate() + '일 (' + C.weekdayName(day) + ')</h2>' + (day === today ? '<span class="pill pill--accent">오늘</span>' : '') +
      (dayCycle ? '<span class="pill pill--cycle">주기 중' + (actRun ? ' (' + actRun.dayNum + '일째)' : '') + '</span>' :
        (cyc.predictedSet[day] ? '<span class="pill pill--cycle-soft">주기 예상</span>' :
          (dayStage === '주기 전 7일' ? '<span class="pill pill--cycle-soft">주기 전 7일</span>' : ''))) + '</div>';
    h += '<p class="cal-detail__lunar">' + (lun ? ('음력 ' + esc(LUN.lunarText(lun)) + (lun.isLeap ? ' (윤달)' : '')) : '음력 정보 없음') + '</p>';
    if (obs.length) h += '<div class="cal-detail__tags">' + obs.map(function (o) { return '<span class="pill pill--ok">' + esc(o.name) + '</span>'; }).join('') + '</div>';
    if (mem.length) {
      h += '<div class="cal-detail__mem"><div class="sub-label">영가 기일</div>' + mem.map(function (pp) {
        return '<div class="mem-line">' + esc(pp.name) + ' · ' + esc(personDateLabel(pp)) + (pp.family_name ? ' · ' + esc(pp.family_name) : '') + '</div>';
      }).join('') + '</div>';
    }
    h += '<div class="sub-label">독송 5단계</div><div class="detail-chant">' + STAGES.map(function (s) {
      if (s.key === MN10_STAGE) {
        const done = mn10IsDone(day);
        const total = journalTotal(day);
        const atM = getChant(day, MN10_STAGE);
        const small = done ? (total > 0 ? '총 ' + fmtNum(total) + '회' : (atM ? clockOf(atM) : '')) : '';
        return '<span class="dchip' + (done ? ' is-done' : '') + '">' + (done ? '✓ ' : '') + esc(s.name) + (small ? ' <small>' + esc(small) + '</small>' : '') + '</span>';
      }
      const at = getChant(day, s.key);
      return '<span class="dchip' + (at ? ' is-done' : '') + '">' + (at ? '✓ ' : '') + esc(s.name) + (at ? ' <small>' + clockOf(at) + '</small>' : '') + '</span>';
    }).join('') + '</div>';
    h += '<div class="sub-label">수행일지</div>';
    h += e ? diaryDetailHtml(e, { skipCycle: true }) : '<p class="hint">이날 작성한 수행일지가 없습니다.</p>';
    h += '<div class="btn-row"><button type="button" class="btn primary" data-cal-edit="' + day + '">' + (e ? '이날 기록 수정' : '이날 기록 쓰기') + '</button>' +
      '<button type="button" class="btn" data-cal-chant="' + day + '">이날 독송 보기</button></div>';
    h += '<button type="button" class="btn block cycle-toggle' + (dayCycle ? ' is-on' : '') + '" data-cal-cycle="' + day + '" aria-pressed="' + (dayCycle ? 'true' : 'false') + '">' + (dayCycle ? '주기 해제' : '주기 기록') + '</button>';
    h += '<p class="hint cycle-hint">' + (dayCycle ? '이 날은 주기로 기록되어 있습니다. 다시 누르면 해제합니다.' : '일지를 쓰지 않아도 이 날을 주기로 바로 기록합니다.') + '</p>';
    h += '</section>';
    box.innerHTML = h;
  }

  function openJournal(day) {
    loadDay(day);
    state.jtab = 'record';
    switchView('journal');
    window.scrollTo(0, 0);
  }

  // ==========================================================================
  // 일지 기록 — 폼 상태 · 자동 임시 저장
  // ==========================================================================
  function blankForm(day) {
    return {
      day: day, mainEvent: '', tags: [], mood: '', condition: '',
      painLevel: 0, painParts: [], swellLevel: 0, bowel: null, sleepQ: null, stress: null, medTaken: false, medMemo: '',
      sleep: '', caffeine: '', times: [], placeChip: '', placeOther: '', values: {}
    };
  }
  function formFromEntry(e) {
    const f = blankForm(e.day);
    f.mainEvent = cleanEventText(e.main_event);
    f.tags = Array.isArray(e.event_tags) ? e.event_tags.slice() : [];
    f.mood = e.mood || '';
    f.condition = e.condition || '';
    f.painLevel = Number(e.pain_level) || 0;
    f.painParts = Array.isArray(e.pain_parts) ? e.pain_parts.slice() : [];
    f.medTaken = !!e.med_taken;
    f.medMemo = e.med_memo || '';
    f.sleep = e.sleep_hours == null ? '' : String(e.sleep_hours);
    f.caffeine = (e.caffeine_cups == null || e.caffeine_cups === '') ? '' : String(e.caffeine_cups);
    f.times = Array.isArray(e.times) ? e.times.slice() : [];
    const place = e.place || '';
    if (PLACE_PRESET.indexOf(place) >= 0) { f.placeChip = place; f.placeOther = ''; }
    else if (place) { f.placeChip = '기타'; f.placeOther = place; }
    f.values = {};
    Object.keys(e.values || {}).forEach(function (k) { f.values[k] = Number(e.values[k]) || 0; });
    f.swellLevel = 0;
    f.bowel = null;
    f.sleepQ = null;
    f.stress = null;
    return f;
  }
  function hasDraftContent(d) {
    if (!d || !d.e) return false;
    const e = d.e;
    const vals = d.values || {};
    const anyVal = Object.keys(vals).some(function (k) { return Number(vals[k]) > 0; });
    return !!(String(e.main_event || '').trim() || (e.event_tags && e.event_tags.length) || e.mood || e.condition ||
      Number(e.pain_level) > 0 || (e.pain_parts && e.pain_parts.length) || e.med_taken || e.med_memo ||
      (e.sleep_hours != null && e.sleep_hours !== '') || (e.caffeine_cups != null && e.caffeine_cups !== '') ||
      (e.times && e.times.length) || e.place || anyVal || Number(d.swell) > 0 || !!d.bowel || !!d.sleepQ || !!d.stress);
  }
  function formFromDraft(d) {
    const f = formFromEntry(Object.assign({ day: d.day }, d.e || {}));
    f.values = {};
    Object.keys(d.values || {}).forEach(function (k) { f.values[k] = Number(d.values[k]) || 0; });
    f.swellLevel = d.swell != null ? (Math.round(Number(d.swell)) || 0) : 0;
    f.bowel = d.bowel || null;
    f.sleepQ = d.sleepQ ? (Math.round(Number(d.sleepQ)) || null) : null;
    f.stress = d.stress ? (Math.round(Number(d.stress)) || null) : null;
    return f;
  }
  function showDraftNote(ts) {
    const el = $('draftNote');
    el.hidden = false;
    el.textContent = '작성 중인 내용은 자동으로 임시 저장됩니다 · ' + clockOf(new Date(ts).toISOString());
  }
  function flushDraft() {
    clearTimeout(draftTimer);
    if (!form || !dirty || !state.ready) return;
    let col;
    try { col = collectForm(); } catch (e) { return; }
    const d = { day: state.editDay, ts: Date.now(), e: col.e, values: col.values, swell: form.swellLevel || 0, bowel: form.bowel || null, sleepQ: form.sleepQ || null, stress: form.stress || null };
    S.saveDraft(state.editDay, d);
    showDraftNote(d.ts);
  }
  function scheduleDraft() {
    if (!state.ready) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDraft, 350);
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
    scheduleDraft();
  }
  function updateSaveState() {
    const el = $('saveState');
    const e = state.days[state.editDay];
    el.classList.toggle('is-dirty', dirty);
    if (dirty && draftRestored) el.textContent = '임시 저장에서 불러왔습니다. 「저장」을 눌러 확정해 주세요.';
    else if (dirty) el.textContent = '저장하지 않은 변경이 있습니다. (자동 임시 저장됨)';
    else if (e) el.textContent = C.fmtMD(state.editDay) + ' 기록 저장됨 · ' + clockOf(e.updated_at);
    else el.textContent = '아직 저장하지 않았습니다.';
    $('saveChip').textContent = dirty ? '미저장' : (e ? '저장됨' : '');
  }

  function loadDay(day) {
    if (dirty && form && state.editDay !== day) flushDraft();
    state.editDay = day;
    tagEditMode = false;
    const entry = state.days[day];
    const draft = S.loadDraft(day);
    form = null;
    dirty = false; draftRestored = false;
    if (draft && hasDraftContent(draft)) {
      const savedTs = entry ? (Date.parse(entry.updated_at || entry.created_at || '') || 0) : 0;
      if (!entry || (draft.ts || 0) > savedTs) {
        form = formFromDraft(draft);
        dirty = true; draftRestored = true;
      } else {
        S.clearDraft(day);
      }
    }
    if (!form) form = entry ? formFromEntry(entry) : blankForm(day);
    if (draftRestored && draft && draft.swell != null) form.swellLevel = Math.round(Number(draft.swell)) || 0;
    else form.swellLevel = getSwellLevel(day);
    if (draftRestored && draft && draft.bowel !== undefined) form.bowel = draft.bowel || null;
    else form.bowel = getBowelStatus(day);
    if (draftRestored && draft && draft.sleepQ !== undefined) form.sleepQ = draft.sleepQ ? (Math.round(Number(draft.sleepQ)) || null) : null;
    else form.sleepQ = getSleepQuality(day);
    if (draftRestored && draft && draft.stress !== undefined) form.stress = draft.stress ? (Math.round(Number(draft.stress)) || null) : null;
    else form.stress = getStressLevel(day);
    manualOpen = false; manualQuery = ''; manualResults = []; manualMsg = '';
    if (entry && entry.weather && entry.weather.ok) {
      weatherState = { data: entry.weather, source: 'saved', loading: false, error: '' };
      weatherReqId++;
    } else {
      weatherState = { data: null, source: 'none', loading: false, error: '' };
      autoFetchWeather();
    }
    renderTodayForm();
    if (draftRestored && draft) showDraftNote(draft.ts); else $('draftNote').hidden = true;
  }

  function renderTodayForm() {
    const today = C.todayStr();
    const dd = C.parseDay(state.editDay);
    const lun = lunarOf(state.editDay);
    $('dayInput').value = state.editDay;
    $('dayInput').max = today;
    $('dateText').textContent = (dd.getMonth() + 1) + '월 ' + dd.getDate() + '일 (' + C.weekdayName(state.editDay) + ')';
    $('jDateLine').textContent = dd.getFullYear() + '년 ' + (dd.getMonth() + 1) + '월 ' + dd.getDate() + '일 (' + C.weekdayName(state.editDay) + '요일)' + (lun ? ' · 음력 ' + LUN.lunarText(lun) : '');
    $('todayBadge').hidden = state.editDay !== today;
    $('nextDay').disabled = state.editDay >= today;

    $('fEvent').value = form.mainEvent;

    renderTagChips();
    renderPainChips();

    syncPressed('moodChips', 'mood', function (v) { return form.mood === v; });
    syncPressed('condChips', 'cond', function (v) { return form.condition === v; });
    syncPressed('painLevelChips', 'level', function (v) { return String(form.painLevel) === v; });
    syncPressed('swellChips', 'swell', function (v) { return String(form.swellLevel) === v; });
    syncPressed('bowelChips', 'bowel', function (v) { return form.bowel === v; });
    syncPressed('sleepQChips', 'sleep-q', function (v) { return form.sleepQ != null && String(form.sleepQ) === v; });
    syncPressed('stressChips', 'stress', function (v) { return form.stress != null && String(form.stress) === v; });
    syncPressed('timeChips', 'time', function (v) { return form.times.indexOf(v) >= 0; });
    syncPlaceUI();

    $('painOther').value = '';
    $('medTaken').checked = !!form.medTaken;
    $('medMemo').value = form.medMemo;
    $('sleepHours').value = form.sleep;
    $('caffeineCups').value = form.caffeine;
    $('placeOther').value = form.placeOther;

    renderGoalInputs();
    renderWeather();
    updateDayRatePill();
    updateSaveState();
    renderJournalChips();
    syncCycleUi(state.editDay);
    $('deleteDayBtn').hidden = !state.days[state.editDay];
  }

  function renderJournalChips() {
    const day = state.editDay;
    const mnG = mn10Goal();
    $('journalChantChips').innerHTML = STAGES.map(function (s) {
      if (s.key === MN10_STAGE && mnG) {
        const done = mn10IsDone(day);
        const total = journalTotal(day);
        const txt = done ? (total > 0 ? '✓ ' + fmtNum(total) + '회' : '✓ 읽음') : '–';
        return '<button type="button" class="jchip' + (done ? ' is-done' : '') + '" data-jchant="' + s.key + '" aria-label="' + esc(s.name) + ' 독송 보기">' +
          '<span class="jchip__n">' + esc(s.name) + '</span><span class="jchip__s">' + txt + '</span></button>';
      }
      const at = getChant(day, s.key);
      return '<button type="button" class="jchip' + (at ? ' is-done' : '') + '" data-jchant="' + s.key + '" aria-label="' + esc(s.name) + ' 독송 보기">' +
        '<span class="jchip__n">' + esc(s.name) + '</span><span class="jchip__s">' + (at ? '✓ ' + clockOf(at) : '–') + '</span></button>';
    }).join('');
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
  // 숨김 표식(day=TAG_HIDE_DAY, stage='__tag_hide_<태그>')이 있는 태그는 목록에서 빠진다.
  function hiddenTagSet() {
    const set = {};
    const m = state.chant && state.chant[TAG_HIDE_DAY];
    if (m) Object.keys(m).forEach(function (k) {
      if (k.indexOf(TAG_HIDE_PREFIX) === 0) {
        const t = k.slice(TAG_HIDE_PREFIX.length);
        if (t) set[t] = true;
      }
    });
    return set;
  }
  function setTagHidden(t, hidden) {
    const stage = TAG_HIDE_PREFIX + t;
    if (hidden) {
      if (getChant(TAG_HIDE_DAY, stage)) return;
      const at = nowIso();
      (state.chant[TAG_HIDE_DAY] = state.chant[TAG_HIDE_DAY] || {})[stage] = at;
      enqueue('save_chant', { day: TAG_HIDE_DAY, stage: stage, done: true, done_at: at });
    } else {
      if (!getChant(TAG_HIDE_DAY, stage)) return;
      delete state.chant[TAG_HIDE_DAY][stage];
      if (!Object.keys(state.chant[TAG_HIDE_DAY]).length) delete state.chant[TAG_HIDE_DAY];
      enqueue('save_chant', { day: TAG_HIDE_DAY, stage: stage, done: false });
    }
    persistCache();
  }
  // 이 태그가 붙어 있는 과거 기록 일수
  function tagUsageCount(t) {
    let n = 0;
    Object.keys(state.days).forEach(function (d) {
      const tags = state.days[d] && state.days[d].event_tags;
      if (Array.isArray(tags) && tags.indexOf(t) >= 0) n++;
    });
    return n;
  }
  function tagOptions() {
    const hidden = hiddenTagSet();
    const list = TAGS_PRESET.filter(function (t) { return !hidden[t]; });
    form.tags.forEach(function (t) { if (list.indexOf(t) < 0) list.push(t); });
    const counts = {};
    Object.keys(state.days).forEach(function (d) {
      (state.days[d].event_tags || []).forEach(function (t) {
        if (t && !hidden[t] && list.indexOf(t) < 0) counts[t] = (counts[t] || 0) + 1;
      });
    });
    Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).forEach(function (t) {
      if (list.length < 12) list.push(t);
    });
    return list;
  }
  function renderTagChips() {
    const ed = $('tagEditBtn');
    if (ed) {
      ed.setAttribute('aria-pressed', tagEditMode ? 'true' : 'false');
      ed.textContent = tagEditMode ? '완료' : '편집';
    }
    const box = $('tagChips');
    if (!box) return;
    if (!form) { box.innerHTML = ''; return; }
    box.innerHTML = tagOptions().map(function (t) {
      const on = form.tags.indexOf(t) >= 0;
      if (tagEditMode) {
        return '<button type="button" class="chip tag-del-chip' + (on ? ' is-sel' : '') + '" data-tag="' + esc(t) + '" aria-label="' + esc(t) + ' 태그 삭제"><span class="tag-del-chip__t">' + esc(t) + '</span><span class="tag-del-chip__x" aria-hidden="true">×</span></button>';
      }
      return '<button type="button" class="chip" data-tag="' + esc(t) + '" aria-pressed="' + on + '">' + esc(t) + '</button>';
    }).join('');
  }
  // 편집 모드에서 태그 하나를 지운다 — 목록에서 숨기고(모든 기기) 과거 기록 모두에서도 뺀다.
  function deleteTagEverywhere(t) {
    if (!t) return;
    const cnt = tagUsageCount(t);
    const msg = '"' + t + '" 태그를 삭제할까요?\n\n' +
      (cnt ? '목록에서 지워지고, 과거 ' + cnt + '일 기록에서도 이 태그가 삭제됩니다. (되돌릴 수 없음)' : '목록에서 지워집니다.');
    if (!window.confirm(msg)) return;
    if (form) {
      const i = form.tags.indexOf(t);
      if (i >= 0) form.tags.splice(i, 1);
    }
    const affected = [];
    Object.keys(state.days).sort().forEach(function (d) {
      const prev = state.days[d];
      const tags = prev && prev.event_tags;
      if (!Array.isArray(tags) || tags.indexOf(t) < 0) return;
      affected.push(d);
      const copy = Object.assign({}, prev, { event_tags: tags.filter(function (x) { return x !== t; }) });
      copy.main_event = cleanEventText(copy.main_event);
      const saved = applyLocalSaveDay(d, copy, prev.values || {});
      queueSaveDay(d, saved, saved.values || {});
      if (d === state.editDay && form && dirty) {
        // 지금 쓰던 날이면 다른 입력 칸은 그대로 둔 채 초안만 다시 적는다(방금 정리한 기록보다 초안이 새롭도록).
        flushDraft();
        const savedTs = Date.parse(saved.updated_at || '') || Date.now();
        const dr = S.loadDraft(d);
        if (dr && (dr.ts || 0) <= savedTs) { dr.ts = savedTs + 1; S.saveDraft(d, dr); }
      }
    });
    setTagHidden(t, true);
    renderTagChips();
    if (dirty) updateSaveState();
    renderToday();
    renderCalendar();
    if (state.jtab === 'analysis') renderAnalysis();
    toast('"' + t + '" 태그를 삭제했습니다.' + (affected.length ? ' (기록 ' + affected.length + '일 정리)' : ''));
  }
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
  function renderWeather() { $('weatherCard').innerHTML = weatherHtml(); }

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
      main_event: cleanEventText($('fEvent').value),
      event_tags: form.tags.slice(),
      mood: form.mood || '',
      condition: form.condition || '',
      pain_level: form.painLevel || 0,
      pain_parts: form.painParts.slice(),
      med_taken: !!$('medTaken').checked,
      med_memo: ($('medMemo').value || '').trim(),
      sleep_hours: null,
      caffeine_cups: null,
      times: form.times.slice(),
      place: '',
      weather: (weatherState.data && weatherState.data.ok) ? weatherState.data : { ok: false }
    };
    const po = ($('painOther').value || '').trim();
    if (po && e.pain_parts.indexOf(po) < 0) e.pain_parts.push(po);
    const sl = ($('sleepHours').value || '').trim();
    if (sl !== '') e.sleep_hours = Number(sl);
    const cf = ($('caffeineCups').value || '').trim();
    if (cf !== '') e.caffeine_cups = Number(cf);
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

  function saveEntry() {
    const sleepRaw = ($('sleepHours').value || '').trim();
    if (sleepRaw !== '') {
      const sv = Number(sleepRaw);
      if (!isFinite(sv) || sv < 0 || sv > 24) { toast('수면 시간은 0~24 사이 숫자로 적어 주세요.'); $('sleepHours').focus(); return; }
    }
    const caffRaw = ($('caffeineCups').value || '').trim();
    if (caffRaw !== '') {
      const cv = Number(caffRaw);
      if (!/^\d+$/.test(caffRaw) || !isFinite(cv) || cv < 0 || cv > 50) { toast('카페인 잔 수는 0~50 사이 정수로 적어 주세요.'); $('caffeineCups').focus(); return; }
    }
    const col = collectForm();
    const entry = Object.assign({ day: state.editDay }, col.e, { values: col.values });
    const saved = applyLocalSaveDay(state.editDay, entry, col.values);
    S.clearDraft(state.editDay);
    $('draftNote').hidden = true;
    form.values = col.values;
    dirty = false; draftRestored = false;
    persistCache();
    queueSaveDay(state.editDay, saved, col.values);
    syncMn10AfterJournalSave(state.editDay, col.values);
    persistCache();
    setSwellLevel(state.editDay, form.swellLevel);
    setBowelStatus(state.editDay, form.bowel);
    setSleepQuality(state.editDay, form.sleepQ);
    setStressLevel(state.editDay, form.stress);
    $('deleteDayBtn').hidden = false;
    updateDayRatePill();
    updateSaveState();
    renderJournalChips();
    renderAnalysis();
    renderCalendar();
    renderToday();
    toast((state.mode === 'cloud' && state.sync.status === 'offline') ? '이 기기에 저장했습니다. 연결되면 자동으로 동기화합니다.' : '저장했습니다.');
  }

  function deleteEntry() {
    const day = state.editDay;
    if (!state.days[day]) return;
    if (!window.confirm(C.fmtKoreanDate(day) + ' 기록을 지울까요? 되돌릴 수 없습니다.')) return;
    delete state.days[day];
    if (mn10Goal()) { setMn10App(day, false); setMn10Stage(day, false); }
    S.clearDraft(day);
    dirty = false; draftRestored = false;
    persistCache();
    enqueue('delete_day', { day: day });
    loadDay(day);
    renderAnalysis();
    renderCalendar();
    renderToday();
    toast('삭제했습니다.');
  }

  // ==========================================================================
  // 화면 전환 · 스크롤 시 하단 바 숨김
  // ==========================================================================
  function switchView(view, opts) {
    state.view = view;
    if (view !== 'chant') { dmClockStop(); dmAwakeRelease(); dmWatchStop(); }
    ['today', 'chant', 'calendar', 'journal', 'manage'].forEach(function (v) { $('view-' + v).hidden = (v !== view); });
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      if (b.getAttribute('data-view') === view) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (view === 'today') renderToday();
    if (view === 'chant') renderChantContent();
    if (view === 'calendar') renderCalendar();
    if (view === 'journal') { renderJournalSub(); renderJournalChips(); }
    if (view === 'manage') renderManage();
    $('backTodayWrap').hidden = (view === 'today');
    if (!opts || !opts.noScroll) window.scrollTo(0, 0);
    $('bottomNav').classList.remove('is-hidden');
    lastY = window.scrollY || 0;
  }
  function renderJournalSub() {
    const isRec = state.jtab !== 'analysis';
    $('journal-record').hidden = !isRec;
    $('journal-analysis').hidden = isRec;
    Array.prototype.forEach.call($('journalTabs').querySelectorAll('[data-jtab]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-jtab') === state.jtab ? 'true' : 'false');
    });
    if (!isRec) renderAnalysis();
  }
  function modalOpen() {
    return !$('modalGoal').hidden || !$('modalCode').hidden || !$('modalPrayerFamily').hidden || !$('modalPrayerPerson').hidden;
  }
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
  // 분석 (기존 13종 · 영향 요인 Top 3 · 피어슨 r 10종 · 낮은 날 5일 유지 + 독송 통계)
  // ==========================================================================
  function renderChantStats() {
    const today = C.todayStr();
    // 일지에만 대념처경 횟수를 적어 둔 날도 함께 센다(mn10_app 내부 표식은 따로 세지 않는다).
    const daySet = {};
    Object.keys(state.chant || {}).forEach(function (d) { daySet[d] = true; });
    Object.keys(state.days || {}).forEach(function (d) { daySet[d] = true; });
    const days = Object.keys(daySet).sort();
    let anyDay = 0, fullDay = 0;
    const stageCount = {};
    STAGE_KEYS.forEach(function (k) { stageCount[k] = 0; });
    days.forEach(function (d) {
      if (d === TAG_HIDE_DAY) return;
      let c = 0;
      STAGE_KEYS.forEach(function (k) {
        if (k === MN10_STAGE ? mn10IsDone(d) : !!getChant(d, k)) { c++; stageCount[k]++; }
      });
      if (c > 0) anyDay++;
      if (c === 5) fullDay++;
    });
    let streak = 0;
    let d = countChantStages(today) > 0 ? today : C.addDays(today, -1);
    while (countChantStages(d) > 0 && streak < 4000) { streak++; d = C.addDays(d, -1); }
    let h = '<div class="card__head"><h2>독송 기록</h2><span class="rate-pill">완료일 ' + anyDay + '일</span></div>';
    h += '<div class="an-summary"><p class="an-summary__line">5단계 모두 완료 <b>' + fullDay + '일</b> · 지금 연속 <b>' + streak + '일</b> (1단계 이상 기준)</p></div>';
    h += '<div class="corr-list chant-stat-list">' + STAGES.map(function (s) {
      return '<div class="corr-row"><span class="corr-label">' + esc(s.name) + '</span><span class="corr-val"><b>' + (stageCount[s.key] || 0) + '일</b></span></div>';
    }).join('') + '</div>';
    h += '<p class="chart-note">독송 탭에서 단계를 완료로 표시한 날을 셉니다.</p>';
    $('anChant').innerHTML = h;
  }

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
        (ev ? '<span class="rec-event">' + esc(ev) + '</span>' : '<span class="rec-event rec-event--none">주요사건 없음</span>') +
        tags +
      '</button>';
    }).join('') + '</div>';
    $('anLow').innerHTML = h;
  }

  // ---------- 주기별 비교 분석 (주기 중 · 주기 전 7일 · 평소) ----------
  function renderCycleCompare(entries) {
    const today = C.todayStr();
    const cyc = cycleSummaryNow(today);
    const cmp = C.cycleCompare(entries, state.goals);
    let h = '<div class="card__head"><h2>주기별 비교 분석</h2><span class="rate-pill">주기 기록 ' + cyc.count + '회</span></div>';

    let nextVal = '–', nextSub = '';
    if (cyc.nextStart) {
      nextVal = C.fmtMD(cyc.nextStart) + ' ~ ' + C.fmtMD(cyc.nextEnd);
      if (cyc.overdueDays >= 1 && cyc.overdueDays <= 14) nextSub = '+' + cyc.overdueDays + '일 경과';
      else if (cyc.daysUntilNext === 0) nextSub = '오늘';
      else if (cyc.inWindow) nextSub = '예상 기간';
      else if (cyc.daysUntilNext != null) nextSub = 'D-' + cyc.daysUntilNext;
    }
    h += '<div class="cyc-summary">' +
      '<div class="cyc-sum"><span class="cyc-sum__k">평균 주기</span><span class="cyc-sum__v">' + (cyc.avgCycle != null ? cyc.avgCycle + '일' : '–') + '</span></div>' +
      '<div class="cyc-sum"><span class="cyc-sum__k">평균 기간</span><span class="cyc-sum__v">' + (cyc.avgLen != null ? cyc.avgLen + '일' : '–') + '</span></div>' +
      '<div class="cyc-sum"><span class="cyc-sum__k">다음 예상</span><span class="cyc-sum__v">' + esc(nextVal) + '</span>' + (nextSub ? '<span class="cyc-sum__s">' + esc(nextSub) + '</span>' : '') + '</div>' +
    '</div>';
    if (cyc.count < 2) {
      h += '<p class="group-empty">주기 기록이 2회 이상 쌓이면 평균 주기와 다음 예상일이 계산됩니다.</p>';
    }
    if (!cyc.count) {
      h += '<p class="chart-note">주기는 달력의 날짜 상세 카드나 일지 기록의 「주기 기록」 버튼으로 표시합니다.</p>';
      $('anCycle').innerHTML = h;
      return;
    }
    function m(k, v) { return '<div class="cyc-m"><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>'; }
    h += '<div class="cyc-compare">' + cmp.map(function (r) {
      const isOn = r.key === '주기 중';
      let body;
      if (!r.total) {
        body = '<p class="hint cyc-empty">이 단계에 해당하는 기록이 아직 없습니다.</p>';
      } else {
        body = '<dl class="cyc-grid">' +
          m('평균 달성률', r.rate == null ? '–' : pct(r.rate)) +
          m('평균 통증', r.avgPain == null ? '–' : r.avgPain.toFixed(1)) +
          m('평균 붓기', r.avgSwell == null ? '–' : r.avgSwell.toFixed(1)) +
          m('평균 수면', r.avgSleep == null ? '–' : (fmtNum(r.avgSleep) + '시간')) +
          m('평균 수면 질', r.avgSleepQ == null ? '–' : r.avgSleepQ.toFixed(1)) +
          m('평균 스트레스', r.avgStress == null ? '–' : r.avgStress.toFixed(1)) +
          m('자주 나온 기분', r.topMood || '–') +
          m('자주 나온 컨디션', r.topCond || '–') +
        '</dl>';
      }
      return '<div class="cyc-stage' + (isOn ? ' cyc-stage--on' : '') + '">' +
        '<div class="cyc-stage__head"><span class="cyc-stage__name' + (isOn ? ' cyc-stage__name--on' : '') + '">' + esc(r.key) + '</span>' +
        '<span class="rate-pill">기록 ' + r.n + '일</span></div>' + body + '</div>';
    }).join('') + '</div>';
    h += '<p class="chart-note">주기 기록은 달력·일지에서 표시한 날을 기준으로 계산합니다. 붓기 정도를 고르지 않은 날은 0(없음)으로 셉니다. 연관·경향이며 원인으로 단정할 수 없습니다.</p>';
    $('anCycle').innerHTML = h;
  }

  // ---------- 장·배변 상태 분석 ----------
  function renderBowelAnalysis(entries) {
    const today = C.todayStr();
    const ba = C.bowelAnalysis(entries, state.goals);
    const stre = C.bowelNoneStreaks(state.chant || {}, today);
    let h = '<div class="card__head"><h2>장·배변 상태 분석</h2><span class="rate-pill">기록 ' + ba.recorded + '일</span></div>';
    if (!ba.recorded) {
      h += '<p class="group-empty">배변 상태를 기록한 날이 아직 없습니다. 일지 → 기록의 「배변 상태」에서 고르면 여기에 분석이 쌓입니다.</p>';
      $('anBowel').innerHTML = h;
      return;
    }
    h += '<div class="an-summary"><p class="an-summary__line">기록 <b>' + ba.recorded + '일</b> · 양호 <b>' + ba.goodPct + '%</b> · 현재 연속 없음 <b>' + stre.current + '일</b> · 최장 <b>' + stre.max + '일</b></p></div>';
    h += '<div class="bowel-counts" role="list" aria-label="배변 5단계 건수">' + ba.states.map(function (s) {
      return '<div class="bowel-count" role="listitem"><span class="bowel-dot bdot--' + (BOWEL_CLASS[s.key] || 'none') + '" aria-hidden="true"></span>' +
        '<span class="bowel-count__k">' + esc(s.key) + '</span><b class="bowel-count__v">' + s.n + '일</b></div>';
    }).join('') + '</div>';
    h += '<div class="bowel-states">' + ba.states.filter(function (s) { return s.n > 0; }).map(function (s) {
      return '<div class="bowel-state">' +
        '<div class="bowel-state__head"><span class="bowel-dot bdot--' + (BOWEL_CLASS[s.key] || 'none') + '" aria-hidden="true"></span>' +
        '<span class="bowel-state__name">' + esc(s.key) + '</span><span class="rate-pill">기록 ' + s.n + '일</span></div>' +
        '<dl class="cyc-grid">' +
          '<div class="cyc-m"><dt>평균 달성률</dt><dd>' + pct(s.rate) + '</dd></div>' +
          '<div class="cyc-m"><dt>평균 통증</dt><dd>' + (s.avgPain == null ? '–' : s.avgPain.toFixed(1)) + '</dd></div>' +
          '<div class="cyc-m"><dt>평균 붓기</dt><dd>' + (s.avgSwell == null ? '–' : s.avgSwell.toFixed(1)) + '</dd></div>' +
          '<div class="cyc-m"><dt>평균 수면</dt><dd>' + (s.avgSleep == null ? '–' : (fmtNum(s.avgSleep) + '시간')) + '</dd></div>' +
          '<div class="cyc-m"><dt>평균 수면 질</dt><dd>' + (s.avgSleepQ == null ? '–' : s.avgSleepQ.toFixed(1)) + '</dd></div>' +
          '<div class="cyc-m"><dt>평균 스트레스</dt><dd>' + (s.avgStress == null ? '–' : s.avgStress.toFixed(1)) + '</dd></div>' +
        '</dl></div>';
    }).join('') + '</div>';
    const cyc = cycleSummaryNow(today);
    if (cyc.count >= 2 && ba.cycle) {
      h += '<h3 class="bowel-sub">주기 단계별 배변</h3><div class="bowel-cycle">' + ba.cycle.map(function (r) {
        const isOn = r.key === '주기 중';
        const body = r.total
          ? '<dl class="cyc-grid bowel-cycle__grid">' +
              '<div class="cyc-m"><dt>양호</dt><dd>' + r.ok + '일</dd></div>' +
              '<div class="cyc-m"><dt>딱딱</dt><dd>' + r.hard + '일</dd></div>' +
              '<div class="cyc-m"><dt>무름·설사</dt><dd>' + r.softDiarrhea + '일</dd></div>' +
              '<div class="cyc-m"><dt>없음</dt><dd>' + r.none + '일</dd></div>' +
            '</dl>'
          : '<p class="hint cyc-empty">이 단계에 배변 기록이 없습니다.</p>';
        return '<div class="cyc-stage' + (isOn ? ' cyc-stage--on' : '') + '">' +
          '<div class="cyc-stage__head"><span class="cyc-stage__name' + (isOn ? ' cyc-stage__name--on' : '') + '">' + esc(r.key) + '</span>' +
          '<span class="rate-pill">배변 기록 ' + r.total + '일</span></div>' + body + '</div>';
      }).join('') + '</div>';
    }
    h += '<p class="chart-note">미기록 날은 통계에서 제외됩니다. 장 불편도(0~2): 양호 0 · 딱딱/무름/단독 없음 1 · 설사/연속 없음 2.</p>';
    $('anBowel').innerHTML = h;
  }

  function renderAnalysis() {
    const today = C.todayStr();
    const ym = today.slice(0, 7);
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    const entries = enrichedEntries();
    const monthEntries = C.entriesInMonth(state.days, ym);
    const overall = C.monthOverall(state.goals, state.days, ym);

    $('anHint').textContent = y + '년 ' + m + '월 기준 · 달성률은 그날 적용되는 목표들의 평균(목표를 넘겨도 100%로 셈)입니다. 표본이 ' + SAMPLE_MIN + '일 미만인 묶음은 「표본 적음」으로 표시합니다.';

    renderChantStats();

    const active = state.goals.filter(function (g) { return g.active; });
    let html = '<section class="card" id="anMonthCard">' +
      '<div class="card__head"><h2>' + m + '월 항목별 달성</h2><span class="rate-pill">기록 ' + monthEntries.length + '일</span></div>';
    if (!active.length) {
      html += '<p class="group-empty">활성 목표가 없습니다. 관리 탭에서 목표를 추가하세요.</p>';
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
    renderCycleCompare(entries);
    renderBowelAnalysis(entries);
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
      { title: '약 복용별 달성률', stats: C.groupStats(entries, state.goals, C.medKey, C.MED_ORDER) },
      { title: '주기별 달성률', stats: C.groupStats(entries, state.goals, C.cycleKey, C.CYCLE_ORDER) },
      { title: '붓기 정도별 달성률', stats: C.groupStats(entries, state.goals, C.swellKey, C.SWELL_ORDER) },
      { title: '배변 상태별 달성률', stats: C.groupStats(entries, state.goals, C.bowelKey, C.BOWEL_ORDER) },
      { title: '수면 질별 달성률', stats: C.groupStats(entries, state.goals, C.sleepQKey, C.SLEEP_Q_ORDER) },
      { title: '스트레스 강도별 달성률', stats: C.groupStats(entries, state.goals, C.stressKey, C.STRESS_ORDER) }
    ];
    const groups = [[0, 1], [2, 3], [4, 5], [6, 7], [8], [9, 10], [11, 12], [13, 14, 15], [16, 17]];
    $('anGroups').innerHTML = groups.map(function (idx) {
      return '<section class="card">' + idx.map(function (i) { return renderGroupBlock(blocks[i]); }).join('') + '</section>';
    }).join('');

    renderCorrelations(entries);
    renderLowDays(entries);
  }

  // ==========================================================================
  // 관리 화면
  // ==========================================================================
  function renderSyncCard() {
    const sb = $('syncStateBadge');
    if (sb) {
      if (state.mode === 'demo') sb.textContent = '데모 모드';
      else if (state.sync.status === 'connecting') sb.textContent = '확인 중';
      else if (state.sync.status === 'offline') sb.textContent = '오프라인';
      else if (state.sync.status === 'auth') sb.textContent = '로그인 필요';
      else sb.textContent = '연결됨';
    }
    let hint = '';
    if (state.mode === 'demo') hint = '지금은 이 브라우저에만 저장하는 데모 모드입니다.';
    else if (state.sync.status === 'offline') hint = '서버에 연결하지 못해 이 기기에 저장하고 있습니다. 연결되면 자동으로 동기화합니다. (저장된 접속 코드는 지우지 않습니다.)';
    else if (state.sync.status === 'auth') hint = '접속 코드를 다시 확인해 주세요.';
    else if (state.sync.dbOutdated) hint = '서버 DB에 새 표(독송·축원)가 아직 없습니다. 수행일지는 그대로 동기화되고, 독송·축원은 이 기기에 저장됩니다. — DB 업데이트 필요 (로컬 저장 중)';
    else hint = '서버와 연결되어 있습니다. 변경한 내용은 곧바로 이 기기에 저장되고 서버로 보내집니다.';
    $('syncHint').textContent = hint;
    let stats = '';
    if (state.mode === 'cloud') {
      const rows = [];
      rows.push(['미동기화 변경', pending.length + '개']);
      rows.push(['마지막 동기화', state.sync.lastSync ? clockOf(state.sync.lastSync) : '–']);
      if (state.sync.dbOutdated) rows.push(['DB 상태', '업데이트 필요 (로컬 저장 중)']);
      if (state.sync.lastError) rows.push(['최근 오류', state.sync.lastError]);
      stats = rows.map(function (s) { return '<div class="sync-row"><dt>' + esc(s[0]) + '</dt><dd>' + esc(s[1]) + '</dd></div>'; }).join('');
    }
    $('syncStats').innerHTML = stats;
    const showCloud = state.mode === 'cloud';
    $('syncBtns').hidden = !showCloud;
    $('logoutBtn').hidden = !showCloud;
    $('syncNowBtn').disabled = state.sync.status === 'connecting';
  }

  function renderGoalMgr() {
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
    syncFsButtons();
    $('demoCard').hidden = state.mode !== 'demo';
    $('aboutText').innerHTML = '수행일지 · 개인용 수행 기록장<br>' +
      '저장 방식: ' + (state.mode === 'cloud' ? 'Supabase 클라우드 (접속 코드로 보호) + 이 기기 캐시' : '이 브라우저에만 저장 (데모 데이터)') + '<br>' +
      '날씨: Open-Meteo (무료·무키) · 위치 이름: BigDataCloud<br>' +
      '음력·절기: 한국천문연구원 자료 기반 (1900~2050)';
  }

  function mgrPersonDateLabel(p) {
    if (!hasPersonDate(p)) return '';
    const isMem = p.kind === 'memorial';
    return (isMem ? '기일 ' : '생일 ') + (isMem ? giyilLabel(p) : birthLabel(p));
  }
  function renderPrayerMgrList() {
    const box = $('prayerMgrList');
    if (!box) return;
    const q = (state.prayerMgrQuery || '').trim().toLowerCase();
    if (!state.prayerFamilies.length) {
      box.innerHTML = '<p class="mgr-empty">등록한 축원 가족이 없습니다. 아래 「축원 가족 추가」로 첫 가족을 등록해 주세요.</p>';
      return;
    }
    const fams = sortedFamilies().filter(function (f) { return matchFamilyQuery(f, q); });
    if (!fams.length) { box.innerHTML = '<p class="mgr-empty">찾는 축원 가족이 없습니다.</p>'; return; }
    box.innerHTML = fams.map(function (f) {
      const ppl = peopleOf(f.id);
      const showType = f.pray_type === '영가축원' || f.pray_type === '복합';
      const title = f.address || f.family_name;
      const bokwi = famBokwi(f);
      const memoText = famMemoText(f);
      return '<div class="pm-item" data-pmfam="' + esc(f.id) + '">' +
        '<div class="pm-head">' +
          '<div class="pm-title">' + esc(title) + (f.is_active === false ? ' <span class="pill pill--muted">숨김</span>' : '') + '</div>' +
          (showType ? '<span class="prayer-type prayer-type--' + typeCls(f.pray_type) + '">' + esc(typeLabel(f.pray_type)) + '</span>' : '') +
        '</div>' +
        (bokwi ? '<p class="pm-bokwi">복위자: ' + esc(bokwi) + '</p>' : '') +
        (f.wish_text ? '<p class="pm-wish">' + escBr(f.wish_text) + '</p>' : '') +
        '<div class="pm-people">' + (ppl.length ? ppl.map(function (p) {
          const dt = mgrPersonDateLabel(p);
          const isMem = p.kind === 'memorial';
          const leftHtml = (isMem ? '<span class="pp-kind">영가</span>' : '') +
            (dt ? '<span class="pp-date">' + esc(dt) + '</span>' : '') +
            (isMem && p.relation ? '<span class="pp-rel-inline">' + esc(p.relation) + '</span>' : '');
          return '<div class="pm-person">' +
            '<div class="pm-person__row">' +
              '<span class="pm-person__left">' + leftHtml + '</span>' +
              '<span class="pm-person__name">' + esc(isMem ? memDisplayName(p.name) : (p.name || '')) + '</span>' +
            '</div>' +
            '<div class="pm-btns"><button type="button" class="btn sm" data-pperson-edit="' + esc(p.id) + '">수정</button><button type="button" class="btn sm danger" data-pperson-del="' + esc(p.id) + '">삭제</button></div>' +
          '</div>';
        }).join('') : '<p class="pm-empty">아직 구성원이 없습니다.</p>') + '</div>' +
        (memoText ? '<p class="pm-addr">' + esc(memoText) + '</p>' : '') +
        '<div class="btn-row btn-row--3" style="margin-top:10px">' +
          '<button type="button" class="btn sm" data-pfamily-addperson="' + esc(f.id) + '">＋ 구성원</button>' +
          '<button type="button" class="btn sm" data-pfamily-edit="' + esc(f.id) + '">수정</button>' +
          '<button type="button" class="btn sm danger" data-pfamily-del="' + esc(f.id) + '">삭제</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }
  function renderPrayerMgr() {
    $('prayerCountPill').textContent = state.prayerFamilies.length + '가족 · ' + state.prayerPeople.length + '명';
    renderPrayerMgrList();
  }

  function renderManage() {
    renderSyncCard();
    renderPrayerMgr();
    renderGoalMgr();
  }
  function refreshAfterPrayerChange() {
    renderPrayerMgr();
    renderToday();
    if (state.view === 'chant' && state.chantStage === 'chuwon') renderChantContent();
    if (state.view === 'calendar') renderCalendar();
  }

  // ---------- 목표 추가·수정 ----------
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

  function saveGoalModal() {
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
    const now = nowIso();
    const maxSort = state.goals.reduce(function (m, g) { return Math.max(m, g.sort_order || 0); }, 0);
    const goal = {
      id: existing ? existing.id : uid('g_', 8),
      name: name.slice(0, 24), unit: unit.slice(0, 8), target_value: tv,
      period_type: goalModalType, start_date: start, end_date: end,
      active: existing ? existing.active : true,
      sort_order: existing ? (existing.sort_order || 0) : maxSort + 1,
      created_at: existing ? existing.created_at : now,
      updated_at: now
    };
    upsertLocalGoal(goal);
    persistCache();
    enqueue('save_goal', { goal: goal });
    closeGoalModal();
    renderManage();
    loadDay(Math.min(state.editDay, C.todayStr()));
    renderToday();
    renderAnalysis();
    toast(existing ? '목표를 고쳤습니다.' : '목표를 추가했습니다.');
  }

  function toggleGoalActive(id, active) {
    const g = state.goals.find(function (x) { return x.id === id; });
    if (!g) return;
    if (!active && !window.confirm('「' + g.name + '」 목표를 중지할까요? 지난 기록은 그대로 남습니다.')) return;
    g.active = !!active;
    g.updated_at = nowIso();
    persistCache();
    enqueue('set_goal_active', { id: id, active: !!active });
    renderManage();
    renderTodayForm();
    renderToday();
    renderAnalysis();
    toast(active ? '목표를 되살렸습니다.' : '목표를 중지했습니다.');
  }

  // ---------- 축원 가족 모달 ----------
  function setPfType(t) {
    pfType = (t === '영가축원' || t === '복합') ? t : '생존축원';
    Array.prototype.forEach.call($('pfTypeGroup').querySelectorAll('[data-ptype]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-ptype') === pfType ? 'true' : 'false');
    });
  }
  function openFamilyModal(id) {
    editingFamilyId = id || null;
    const f = id ? state.prayerFamilies.find(function (x) { return x.id === id; }) : null;
    $('pfTitle').textContent = f ? '축원 가족 수정' : '축원 가족 추가';
    $('pfAddr').value = f ? (f.address || '') : '';
    $('pfName').value = f ? (f.family_name || '') : '';
    setPfType(f && f.pray_type ? f.pray_type : '생존축원');
    $('pfWish').value = f ? (f.wish_text || '') : '';
    $('pfMemo').value = f ? famMemoText(f) : '';
    $('pfError').hidden = true;
    $('modalPrayerFamily').hidden = false;
    setTimeout(function () { $('pfAddr').focus(); }, 30);
  }
  function closeFamilyModal() { $('modalPrayerFamily').hidden = true; editingFamilyId = null; }
  function saveFamilyModal() {
    const err = $('pfError');
    err.hidden = true;
    const addr = (($('pfAddr').value || '').trim()).slice(0, 100);
    const rawName = (($('pfName').value || '').trim()).slice(0, 40);
    const name = rawName || addr.slice(0, 40);
    if (!name) { err.textContent = '주소나 가족 이름 중 하나는 적어 주세요.'; err.hidden = false; $('pfAddr').focus(); return; }
    const existing = editingFamilyId ? state.prayerFamilies.find(function (x) { return x.id === editingFamilyId; }) : null;
    const now = nowIso();
    const maxSort = state.prayerFamilies.reduce(function (m, f) { return Math.max(m, f.sort_order || 0); }, 0);
    const fam = {
      id: existing ? existing.id : uid('pf_', 8),
      family_name: name,
      dharma_name: '',
      pray_type: pfType,
      wish_text: (($('pfWish').value || '').trim()).slice(0, 1000),
      address: addr,
      memo: joinFamMemo(existing ? famBokwi(existing) : '', (($('pfMemo').value || '').trim())),
      sort_order: existing ? (existing.sort_order || 0) : maxSort + 1,
      is_active: existing ? (existing.is_active !== false) : true,
      created_at: existing ? existing.created_at : now,
      updated_at: now
    };
    upsertLocalFamily(fam);
    persistCache();
    enqueue('save_prayer_family', { family: fam });
    closeFamilyModal();
    refreshAfterPrayerChange();
    toast(existing ? '축원 가족을 고쳤습니다.' : '축원 가족을 추가했습니다.');
  }

  // ---------- 축원 구성원 모달 ----------
  function setPpKind(k) {
    ppKind = k === 'memorial' ? 'memorial' : 'alive';
    Array.prototype.forEach.call($('ppKindGroup').querySelectorAll('[data-kind]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-kind') === ppKind ? 'true' : 'false');
    });
    updatePpDateUi();
  }
  function updatePpDateUi() {
    $('ppDateLabel').textContent = ppKind === 'memorial' ? '기일 (필수)' : '생일 (선택)';
    const bh = $('ppBatchDateHead');
    if (bh) bh.textContent = ppKind === 'memorial' ? '기일 (필수)' : '생일 (선택)';
  }
  function formatShortDate(p) {
    if (!p || p.birth_or_memorial_month == null || p.birth_or_memorial_month === '' || p.birth_or_memorial_day == null || p.birth_or_memorial_day === '') return '';
    const prefix = p.lunar_solar === 'solar' ? '양 ' : (p.is_leap ? '윤 ' : '');
    return prefix + Number(p.birth_or_memorial_month) + '/' + Number(p.birth_or_memorial_day);
  }
  function makeBatchRowHtml(n) {
    return '<div class="pp-batch-row" data-brow="' + n + '">' +
      '<div class="pp-batch-main">' +
        '<input type="text" data-bdate maxlength="18" placeholder="예: 3/15" aria-label="' + n + '번 생일 또는 기일" autocomplete="off">' +
        '<input type="text" data-bname maxlength="30" placeholder="이름 ' + n + '" aria-label="' + n + '번 이름" autocomplete="off">' +
      '</div>' +
    '</div>';
  }
  function parseShortDate(raw) {
    const s = String(raw || '').trim();
    if (!s) return { ok: true, empty: true };
    let ls = 'lunar';
    let leap = false;
    let body = s;
    if (/^(양력?|solar)\s*/i.test(body)) { ls = 'solar'; body = body.replace(/^(양력?|solar)\s*/i, ''); }
    else if (/^(음력?|lunar)\s*/i.test(body)) { ls = 'lunar'; body = body.replace(/^(음력?|lunar)\s*/i, ''); }
    if (/^윤달?\s*/.test(body)) { leap = true; body = body.replace(/^윤달?\s*/, ''); }
    if (ls === 'solar' && leap) return { ok: false, msg: '양력에는 윤달을 쓸 수 없어요.' };
    const m = body.match(/^(\d{1,2})\s*[./\-\s월]\s*(\d{1,2})\s*일?$/);
    if (!m) return { ok: false, msg: '날짜는 3/15, 양 3/15, 윤 3/15처럼 적어 주세요.' };
    const month = Number(m[1]), day = Number(m[2]);
    if (month < 1 || month > 12) return { ok: false, msg: '월은 1~12 사이여야 합니다.' };
    if (day < 1) return { ok: false, msg: '일은 1 이상이어야 합니다.' };
    if (ls === 'lunar') {
      if (day > 30) return { ok: false, msg: '음력 날짜는 1~30일 사이여야 합니다.' };
    } else {
      const maxD = new Date(2000, month, 0).getDate();
      if (day > maxD) return { ok: false, msg: month + '월은 1~' + maxD + '일 사이여야 합니다.' };
    }
    return { ok: true, empty: false, ls: ls, is_leap: ls === 'lunar' ? leap : false, month: month, day: day };
  }
  function openPersonModal(familyId, personId) {
    editingPersonFamilyId = familyId;
    editingPersonId = personId || null;
    const p = personId ? state.prayerPeople.find(function (x) { return x.id === personId; }) : null;
    $('ppTitle').textContent = p ? '구성원 수정' : '구성원 추가';
    setPpKind(p ? p.kind : 'alive');
    $('ppError').hidden = true;
    if (p) {
      $('ppBatchBox').hidden = true;
      $('ppSingleBox').hidden = false;
      $('ppSave').textContent = '저장';
      $('ppDate').value = formatShortDate(p);
      $('ppName').value = p.name || '';
      $('modalPrayerPerson').hidden = false;
      setTimeout(function () { $('ppName').focus(); }, 30);
    } else {
      $('ppBatchBox').hidden = false;
      $('ppSingleBox').hidden = true;
      $('ppSave').textContent = '한꺼번에 저장';
      $('ppBatchRows').innerHTML = [1, 2, 3, 4].map(makeBatchRowHtml).join('');
      $('modalPrayerPerson').hidden = false;
      setTimeout(function () {
        const firstName = $('ppBatchRows').querySelector('[data-bname]');
        if (firstName) firstName.focus();
      }, 30);
    }
  }
  function closePersonModal() { $('modalPrayerPerson').hidden = true; editingPersonId = null; editingPersonFamilyId = null; }
  function savePersonModal() {
    const err = $('ppError');
    err.hidden = true;
    if (!editingPersonId) {
      const rows = Array.prototype.slice.call($('ppBatchRows').querySelectorAll('.pp-batch-row'));
      const toAdd = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const no = i + 1;
        const name = (r.querySelector('[data-bname]').value || '').trim();
        const dateRaw = (r.querySelector('[data-bdate]').value || '').trim();
        if (!name && !dateRaw) continue;
        if (!name) { err.textContent = no + '번 줄의 이름을 적어 주세요.'; err.hidden = false; r.querySelector('[data-bname]').focus(); return; }
        const pd = parseShortDate(dateRaw);
        if (!pd.ok) { err.textContent = no + '번 줄: ' + pd.msg; err.hidden = false; r.querySelector('[data-bdate]').focus(); return; }
        if (pd.empty && ppKind === 'memorial') { err.textContent = no + '번 줄: 영가 기일을 적어 주세요.'; err.hidden = false; r.querySelector('[data-bdate]').focus(); return; }
        const now = nowIso();
        toAdd.push({
          id: uid('pp_', 8),
          family_id: editingPersonFamilyId,
          kind: ppKind,
          relation: '',
          name: name.slice(0, 30),
          dharma_name: '',
          lunar_solar: pd.empty ? 'lunar' : pd.ls,
          birth_or_memorial_month: pd.empty ? null : pd.month,
          birth_or_memorial_day: pd.empty ? null : pd.day,
          is_leap: pd.empty ? false : pd.is_leap,
          memo: '',
          created_at: now,
          updated_at: now
        });
      }
      if (!toAdd.length) { err.textContent = '추가할 이름을 한 명 이상 적어 주세요.'; err.hidden = false; return; }
      toAdd.forEach(function (person) {
        upsertLocalPerson(person);
        enqueue('save_prayer_person', { person: person });
      });
      persistCache();
      closePersonModal();
      refreshAfterPrayerChange();
      toast(toAdd.length + '명을 한꺼번에 추가했습니다.');
      return;
    }
    const name = ($('ppName').value || '').trim();
    if (!name) { err.textContent = '이름을 적어 주세요.'; err.hidden = false; $('ppName').focus(); return; }
    const pd = parseShortDate($('ppDate').value || '');
    if (!pd.ok) { err.textContent = pd.msg; err.hidden = false; $('ppDate').focus(); return; }
    if (pd.empty && ppKind === 'memorial') { err.textContent = '영가 기일을 적어 주세요.'; err.hidden = false; $('ppDate').focus(); return; }
    const existing = editingPersonId ? state.prayerPeople.find(function (x) { return x.id === editingPersonId; }) : null;
    const now = nowIso();
    const person = {
      id: existing ? existing.id : uid('pp_', 8),
      family_id: existing ? existing.family_id : editingPersonFamilyId,
      kind: ppKind,
      relation: existing ? (existing.relation || '') : '',
      name: name.slice(0, 30),
      dharma_name: '',
      lunar_solar: pd.empty ? 'lunar' : pd.ls,
      birth_or_memorial_month: pd.empty ? null : pd.month,
      birth_or_memorial_day: pd.empty ? null : pd.day,
      is_leap: pd.empty ? false : pd.is_leap,
      memo: existing ? (existing.memo || '') : '',
      created_at: existing ? existing.created_at : now,
      updated_at: now
    };
    upsertLocalPerson(person);
    persistCache();
    enqueue('save_prayer_person', { person: person });
    closePersonModal();
    refreshAfterPrayerChange();
    toast(existing ? '구성원을 고쳤습니다.' : '구성원을 추가했습니다.');
  }
  function deleteFamily(id) {
    const f = familyOf(id);
    if (!f) return;
    if (!window.confirm('「' + f.family_name + '」 가족과 구성원을 모두 지울까요? 되돌릴 수 없습니다.')) return;
    prayerUi = null;
    state.prayerFamilies = state.prayerFamilies.filter(function (x) { return x.id !== id; });
    state.prayerPeople = state.prayerPeople.filter(function (x) { return x.family_id !== id; });
    persistCache();
    enqueue('delete_prayer_family', { id: id });
    refreshAfterPrayerChange();
    toast('축원 가족을 지웠습니다.');
  }
  function deletePerson(id) {
    const p = state.prayerPeople.find(function (x) { return x.id === id; });
    if (!p) return;
    if (!window.confirm('「' + p.name + '」 구성원을 지울까요?')) return;
    state.prayerPeople = state.prayerPeople.filter(function (x) { return x.id !== id; });
    persistCache();
    enqueue('delete_prayer_person', { id: id });
    refreshAfterPrayerChange();
    toast('구성원을 지웠습니다.');
  }

  // ---------- 축원 백업 ----------
  function downloadBlob(name, content, type) {
    const blob = new Blob([content], { type: type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }
  function exportPrayerJson() {
    const payload = {
      app: 'sr-practice', kind: 'prayer', version: 2, exported_at: nowIso(),
      families: sortedFamilies(), people: state.prayerPeople.slice()
    };
    downloadBlob('수행일지_축원_' + C.todayStr() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('축원 자료를 JSON으로 내보냈습니다.');
  }
  function csvCell(v) {
    const s = (v == null) ? '' : String(v);
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function exportPrayerCsv() {
    const head = ['가족ID', '주소', '가족이름', '축원종류', '축원내용', '메모', '구분', '이름', '음양력', '월', '일', '윤달', '복위자', '생년', '본관'];
    const rows = [head.map(csvCell).join(',')];
    sortedFamilies().forEach(function (f) {
      const ppl = peopleOf(f.id);
      function famCells() { return [f.id, f.address || '', f.family_name, typeLabel(f.pray_type), f.wish_text || '', famMemoText(f), famBokwi(f)]; }
      if (!ppl.length) {
        rows.push(famCells().concat(['', '', '', '', '', '', '', '']).map(csvCell).join(','));
      } else {
        ppl.forEach(function (p) {
          const isMem = p.kind === 'memorial';
          rows.push(famCells().concat([
            isMem ? '영가' : '축원', isMem ? memDisplayName(p.name) : (p.name || ''),
            p.lunar_solar === 'solar' ? '양력' : '음력', p.birth_or_memorial_month != null ? p.birth_or_memorial_month : '', p.birth_or_memorial_day != null ? p.birth_or_memorial_day : '',
            p.is_leap ? '윤달' : '', personByear(p), isMem ? (p.relation || '') : ''
          ]).map(csvCell).join(','));
        });
      }
    });
    downloadBlob('수행일지_축원_' + C.todayStr() + '.csv', '\uFEFF' + rows.join('\r\n'), 'text/csv;charset=utf-8');
    toast('축원 자료를 CSV로 내보냈습니다.');
  }

  // ---------- 접속 코드 변경 · 로그아웃 ----------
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
      await apiDirect('change_code', { new_code: c1 }, null, 1);
      writeCode(c1);
      setBusy($('cmSave'), false);
      $('modalCode').hidden = true;
      toast('접속 코드를 바꿨습니다.');
    } catch (err) {
      setBusy($('cmSave'), false);
      if (isAuthErr(err)) { $('modalCode').hidden = true; onAuthFailure(err); }
      else { errEl.textContent = err.message; errEl.hidden = false; }
    }
  }
  function doLogout() {
    if (!window.confirm('로그아웃하면 이 기기에 저장된 접속 코드와 임시 캐시가 지워집니다. 서버의 기록은 그대로 남습니다.')) return;
    clearTimeout(flushTimer);
    clearStoredCode();
    pending = [];
    persistPending();
    S.clearCache();
    state.goals = []; state.days = {}; state.chant = {}; state.prayerFamilies = []; state.prayerPeople = [];
    state.sync.status = 'auth'; state.sync.dbOutdated = false; state.sync.lastError = ''; state.sync.lastSync = null;
    dirty = false; draftRestored = false;
    updateSyncUi();
    showAuth('login');
    toast('로그아웃했습니다.');
  }

  // ---------- 기록 백업 (기록·목표 JSON) ----------
  function exportData() {
    const days = Object.keys(state.days).sort().map(function (d) {
      const e = state.days[d];
      return Object.assign({}, e, { main_event: cleanEventText(e.main_event) });
    });
    const payload = { app: 'sr-practice', version: 1, exported_at: nowIso(), goals: state.goals, days: days };
    downloadBlob('수행일지_백업_' + C.todayStr() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('JSON 파일로 내보냈습니다.');
  }
  function normalizeImport(goals, days) {
    const now = nowIso();
    const gs = (goals || []).map(function (g, i) {
      return {
        id: String(g.id || uid('g_', 8)),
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
      }, d, { day: d.day, main_event: cleanEventText(d.main_event), updated_at: now, created_at: d.created_at || now });
    });
    return { goals: gs, days: ds };
  }
  function onImportFile(ev) {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function () {
      let data;
      try { data = JSON.parse(String(reader.result || '')); } catch (e) { toast('JSON 파일을 읽지 못했습니다.'); return; }
      if (!data || !Array.isArray(data.goals) || !Array.isArray(data.days)) { toast('수행일지 백업 파일이 아닙니다.'); return; }
      if (!window.confirm('가져오면 지금 기록 ' + Object.keys(state.days).length + '일과 목표 ' + state.goals.length + '개를 모두 이 백업(목표 ' + data.goals.length + '개 · 기록 ' + data.days.length + '일)으로 바꿉니다. 계속할까요?')) return;
      try {
        if (state.mode === 'cloud') {
          setBusy($('importBtn'), true, '가져오는 중…');
          const dbDays = data.days.map(function (d) {
            return Object.assign({}, d, { main_event: toDbEvent(d && d.main_event) });
          });
          await apiDirect('import_all', { goals: data.goals, days: dbDays }, null, 1);
          await cloudLoad({ keepView: true });
          setBusy($('importBtn'), false);
          state.editDay = C.todayStr();
          loadDay(state.editDay);
          renderToday(); renderAnalysis(); renderCalendar();
          toast('백업을 가져왔습니다.');
        } else {
          const norm = normalizeImport(data.goals, data.days);
          state.goals = norm.goals; state.days = norm.days;
          sortedGoals();
          persistCache();
          state.editDay = C.todayStr();
          loadDay(state.editDay);
          renderManage(); renderToday(); renderAnalysis(); renderCalendar();
          toast('백업을 가져왔습니다.');
        }
      } catch (err) { setBusy($('importBtn'), false); handleErr(err); }
    };
    reader.readAsText(file);
  }

  async function onDemoReset() {
    if (!window.confirm('이 기기의 데모 자료를 처음 상태(가짜 기록 30일)로 되돌릴까요? 지금 데모에 저장한 내용은 지워집니다.')) return;
    const seeded = S.demoSeed();
    applyData({ goals: seeded.goals, days: seeded.days, chant: seeded.chant, prayerFamilies: seeded.prayerFamilies, prayerPeople: seeded.prayerPeople });
    persistCache();
    state.editDay = C.todayStr(); state.calMonth = C.todayStr().slice(0, 7); state.calSelDay = C.todayStr(); state.chantDay = C.todayStr();
    loadDay(state.editDay); renderToday(); renderChantContent(); renderCalendar(); renderAnalysis(); renderManage();
    toast('데모 자료를 처음 상태로 되돌렸습니다.');
  }
  async function onDemoClear() {
    if (!window.confirm('이 기기의 데모 기록을 모두 비울까요? 목표는 처음 예시 4개로 돌아갑니다.')) return;
    const cleared = S.demoClear();
    applyData({ goals: cleared.goals, days: cleared.days, chant: cleared.chant, prayerFamilies: cleared.prayerFamilies, prayerPeople: cleared.prayerPeople });
    persistCache();
    state.editDay = C.todayStr(); state.calMonth = C.todayStr().slice(0, 7); state.calSelDay = C.todayStr(); state.chantDay = C.todayStr();
    loadDay(state.editDay); renderToday(); renderChantContent(); renderCalendar(); renderAnalysis(); renderManage();
    toast('데모 기록을 비웠습니다.');
  }

  // ==========================================================================
  // 이벤트 연결
  // ==========================================================================
  function flushDraftOnLeave() { if (dirty) flushDraft(); }

  function bindEvents() {
    // ----- 상단 / 하단 내비게이션 -----
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
    });
    $('backTodayBtn').addEventListener('click', function () { switchView('today'); window.scrollTo(0, 0); });
    window.addEventListener('scroll', onScroll, { passive: true });

    // ----- 오늘 -----
    $('todayQuick').addEventListener('click', function (e) {
      const tg = e.target.closest('[data-quick-toggle]');
      if (tg) { toggleChant(C.todayStr(), tg.getAttribute('data-quick-toggle')); return; }
      const op = e.target.closest('[data-quick-open]');
      if (op) { openChant(op.getAttribute('data-quick-open'), C.todayStr()); return; }
    });
    $('todayWriteBtn').addEventListener('click', function () { openJournal(C.todayStr()); });

    // ----- 독송: 갈래 탭 · 단계 탭 · 글씨 크기 -----
    $('chantModeTabs').addEventListener('click', function (e) {
      const b = e.target.closest('[data-cmode]'); if (!b) return;
      state.chantMode = b.getAttribute('data-cmode');
      renderChantContent();
      window.scrollTo(0, 0);
    });
    $('chantTabs').addEventListener('click', function (e) {
      const b = e.target.closest('[data-stage]'); if (!b) return;
      state.chantStage = b.getAttribute('data-stage');
      renderChantContent();
      window.scrollTo(0, 0);
    });
    $('chantFsGroup').addEventListener('click', function (e) {
      const b = e.target.closest('[data-fs]'); if (!b) return;
      applyFontSize(b.getAttribute('data-fs'));
    });

    // ----- 독송 본문 (위임) -----
    const chantBox = $('chantContent');
    chantBox.addEventListener('click', function (e) {
      const st = e.target.closest('[data-sutra]');
      if (st) { openSutra(st.getAttribute('data-sutra')); return; }
      if (e.target.closest('[data-sutra-back]')) {
        state.sutraId = null;
        renderChantContent();
        window.scrollTo(0, 0);
        return;
      }
      const csc = e.target.closest('[data-cs-script]');
      if (csc) {
        state.csScript = csc.getAttribute('data-cs-script');
        renderChantContent();
        return;
      }
      const ssc = e.target.closest('[data-sutra-script]');
      if (ssc) {
        state.sutraScript = ssc.getAttribute('data-sutra-script');
        renderChantContent();
        return;
      }
      // ----- 금강경 v30 (데이터 속성 위임) -----
      const dmt = e.target.closest('[data-dm-tab]');
      if (dmt) {
        state.dmTab = dmt.getAttribute('data-dm-tab');
        renderChantContent();
        window.scrollTo(0, 0);
        return;
      }
      // 빠른 이동 — 송경의식 · 회향으로 부드럽게 점프(숨기는 탭이 아니다)
      const dmjump = e.target.closest('[data-dm-jump]');
      if (dmjump) { dmScrollToId('dm-sec-' + dmjump.getAttribute('data-dm-jump')); return; }
      if (e.target.closest('[data-dm-toc-toggle]')) {
        state.dmToc = !state.dmToc;
        const wrap = document.querySelector('#chantContent .dm-toc-wrap');
        if (wrap) wrap.hidden = !state.dmToc;
        const tb = document.querySelector('#chantContent [data-dm-toc-toggle]');
        if (tb) tb.setAttribute('aria-pressed', state.dmToc ? 'true' : 'false');
        if (state.dmToc) dmTocCurPaint();
        return;
      }
      const dmc = e.target.closest('[data-dm-ch]');
      if (dmc) {
        // 한 분을 누르면 목차를 닫고 그 분으로 부드럽게 스크롤
        const v = dmChOf(dmc.getAttribute('data-dm-ch'));
        state.dmCh = v; state.dmToc = false;
        const wrap = document.querySelector('#chantContent .dm-toc-wrap');
        if (wrap) wrap.hidden = true;
        const tb = document.querySelector('#chantContent [data-dm-toc-toggle]');
        if (tb) tb.setAttribute('aria-pressed', 'false');
        dmTocCurPaint();
        dmScrollToId('dm-bun-' + v);
        return;
      }
      const dmr = e.target.closest('[data-dm-resume]');
      if (dmr) { dmScrollToId('dm-bun-' + dmChOf(dmr.getAttribute('data-dm-resume'))); return; }
      const dmm = e.target.closest('[data-dm-mode]');
      if (dmm) { dmSetMode(dmm.getAttribute('data-dm-mode')); return; }
      const dmtog = e.target.closest('[data-dm-toggle]');
      if (dmtog) {
        // 번역 토글 — 화면을 다시 그리지 않고 제자리에서 보이거나 숨긴다
        state.dmKor = !state.dmKor;
        dmPrefsSave();
        const root = document.querySelector('#chantContent .dm');
        if (root) root.setAttribute('data-kor', state.dmKor ? '1' : '0');
        dmtog.setAttribute('aria-pressed', state.dmKor ? 'true' : 'false');
        return;
      }
      if (e.target.closest('[data-dm-awake]')) { dmAwakeToggle(); return; }
      const dmclk = e.target.closest('[data-dm-clock]');
      if (dmclk) {
        if (dmclk.getAttribute('data-dm-clock') === 'reset') dmClockReset();
        else if (dmClockRun) dmClockStop(); else dmClockStart();
        return;
      }
      const dmb = e.target.closest('[data-dm-bead]');
      if (dmb) {
        const p = dmb.getAttribute('data-dm-bead').split(':');
        const ri = Number(p[0]), bi = Number(p[1]);
        const cur = dmBeadCount(ri);
        dmBeads[ri] = bi < cur ? bi : bi + 1;
        dmBeadsPaint(ri);
        return;
      }
      const dmbr = e.target.closest('[data-dm-bead-reset]');
      if (dmbr) {
        const ri = Number(dmbr.getAttribute('data-dm-bead-reset'));
        dmBeads[ri] = 0; dmBeadsPaint(ri);
        return;
      }
      if (e.target.closest('[data-dm-done]')) { dmToggleDone(); return; }
      const jump = e.target.closest('[data-mn10-jump]');
      if (jump) {
        const idx = jump.getAttribute('data-mn10-jump');
        const sec = $('mn10-ch-' + idx);
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const tg = e.target.closest('[data-chant-toggle]');
      if (tg) { toggleChant(state.chantDay, tg.getAttribute('data-chant-toggle')); return; }
      const backToday = e.target.closest('#chantBackToday');
      if (backToday) {
        state.chantDay = C.todayStr();
        renderChantContent();
        return;
      }
      const ptab = e.target.closest('[data-ptab]');
      if (ptab) {
        const t = ptab.getAttribute('data-ptab') === 'memorial' ? 'memorial' : 'alive';
        if (state.chantPrayerTab !== t) {
          state.chantPrayerTab = t;
          prayerUi = null;   // 탭을 바꾸면 진행 중인 편집·삭제 선택 상태는 깨끗이 초기화
          renderChantContent();
        }
        return;
      }
      const paction = e.target.closest('[data-paction]');
      if (paction) {
        const act = paction.getAttribute('data-paction');
        if (act === 'add') { startPrayerAdd(); return; }
        if (act === 'edit') { startPrayerEditAll(); return; }
        if (act === 'del') { startPrayerDelete(); return; }
        if (act === 'cancel') { cancelPrayerMode(); return; }
        if (act === 'save') { if (prayerUi && prayerUi.mode === 'add') savePrayerAdd(); else savePrayerEditAll(); return; }
        if (act === 'bulkdel') { deleteSelectedPrayerCards(); return; }
        if (act === 'selall') { togglePrayerSelectAll(); return; }
      }
      if (e.target.closest('[data-pe-addrow]')) {
        const cardEl = e.target.closest('.prayer-card--edit');
        if (!cardEl || !prayerUi) return;
        const idx = Number(cardEl.getAttribute('data-pedit-idx'));
        const card = prayerUi.cards[idx];
        if (!card) return;
        card.rows.push({ id: null, date: '', name: '', relation: '' });
        card.error = '';
        const er = cardEl.querySelector('[data-pe-error]'); if (er) er.hidden = true;
        renderPrayerEditRows(idx, true);
        return;
      }
      const peDel = e.target.closest('[data-pe-del]');
      if (peDel) {
        const cardEl = peDel.closest('.prayer-card--edit');
        if (!cardEl || !prayerUi) return;
        const idx = Number(cardEl.getAttribute('data-pedit-idx'));
        const card = prayerUi.cards[idx];
        if (!card) return;
        const di = Number(peDel.getAttribute('data-pe-del'));
        if (isNaN(di) || !card.rows[di]) return;
        syncPrayerCardFromDom(idx);
        const gone = card.rows.splice(di, 1)[0];
        if (gone && gone.id) card.deletedIds.push(gone.id);
        card.error = '';
        const er = cardEl.querySelector('[data-pe-error]'); if (er) er.hidden = true;
        renderPrayerEditRows(idx, false);
        return;
      }
      const pdelCard = e.target.closest('[data-pdel-card]');
      if (pdelCard) { togglePrayerDeleteSelect(pdelCard.getAttribute('data-pdel-card')); return; }
      const pd = e.target.closest('[data-pdone]');
      if (pd) { toggleChant(state.chantDay, CHANT_FAM + pd.getAttribute('data-pdone')); return; }
    });
    chantBox.addEventListener('input', function (e) {
      if (!prayerUi || (prayerUi.mode !== 'add' && prayerUi.mode !== 'edit') || !e.target) return;
      const t = e.target;
      const cardEl = t.closest ? t.closest('.prayer-card--edit') : null;
      if (!cardEl) return;
      const idx = Number(cardEl.getAttribute('data-pedit-idx'));
      const card = prayerUi.cards[idx];
      if (!card) return;
      const field = t.getAttribute ? t.getAttribute('data-pe-field') : null;
      if (field) {
        card[field] = t.value;
        if (card.error) { card.error = ''; const er = cardEl.querySelector('[data-pe-error]'); if (er) er.hidden = true; }
        return;
      }
      const key = t.getAttribute ? t.getAttribute('data-pe-key') : null;
      const rowEl = t.closest ? t.closest('[data-pe-row]') : null;
      if (rowEl && key) {
        const ri = Number(rowEl.getAttribute('data-pe-row'));
        if (card.rows[ri]) card.rows[ri][key] = t.value;
        if (card.error) { card.error = ''; const er = cardEl.querySelector('[data-pe-error]'); if (er) er.hidden = true; }
      }
    });
    chantBox.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (!e.target || !e.target.closest) return;
      const c = e.target.closest('[data-pdel-card]');
      if (!c || e.target.closest('input, button, a')) return;
      e.preventDefault();
      togglePrayerDeleteSelect(c.getAttribute('data-pdel-card'));
    });

    // ----- 달력 -----
    $('calPrev').addEventListener('click', function () {
      if (state.calMonth <= '1900-01') return;
      state.calMonth = shiftMonth(state.calMonth, -1);
      renderCalendar();
    });
    $('calNext').addEventListener('click', function () {
      if (state.calMonth >= '2050-12') return;
      state.calMonth = shiftMonth(state.calMonth, 1);
      renderCalendar();
    });
    $('calGrid').addEventListener('click', function (e) {
      const b = e.target.closest('[data-cal-day]'); if (!b) return;
      state.calSelDay = b.getAttribute('data-cal-day');
      renderCalendar();
      const d = $('calDetail');
      if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('calDetail').addEventListener('click', function (e) {
      const ed = e.target.closest('[data-cal-edit]');
      if (ed) { openJournal(ed.getAttribute('data-cal-edit')); return; }
      const ch = e.target.closest('[data-cal-chant]');
      if (ch) { openChant(null, ch.getAttribute('data-cal-chant')); return; }
      const cy = e.target.closest('[data-cal-cycle]');
      if (cy) { const cday = cy.getAttribute('data-cal-cycle'); setCycle(cday, !getCycle(cday)); return; }
    });

    // ----- 일지 서브 탭 · 독송 칩 -----
    $('journalTabs').addEventListener('click', function (e) {
      const b = e.target.closest('[data-jtab]'); if (!b) return;
      state.jtab = b.getAttribute('data-jtab');
      renderJournalSub();
      window.scrollTo(0, 0);
    });
    $('journalChantChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-jchant]'); if (!b) return;
      if (dirty) flushDraft();
      openChant(b.getAttribute('data-jchant'), state.editDay);
    });

    // ----- 날짜 이동 -----
    $('prevDay').addEventListener('click', function () { loadDay(C.addDays(state.editDay, -1)); });
    $('nextDay').addEventListener('click', function () {
      if (state.editDay >= C.todayStr()) return;
      loadDay(C.addDays(state.editDay, 1));
    });
    $('dayInput').addEventListener('change', function () {
      let v = $('dayInput').value;
      if (!v) { $('dayInput').value = state.editDay; return; }
      if (v > C.todayStr()) v = C.todayStr();
      if (v === state.editDay) return;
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
    $('goSettingsLink').addEventListener('click', function () { switchView('manage'); });

    // ----- 주요사건 -----
    $('fEvent').addEventListener('input', function () {
      form.mainEvent = $('fEvent').value;
      markDirty();
    });
    $('tagChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      const t = b.getAttribute('data-tag');
      if (tagEditMode) { deleteTagEverywhere(t); return; }
      const i = form.tags.indexOf(t);
      if (i >= 0) form.tags.splice(i, 1); else form.tags.push(t);
      b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
      markDirty();
    });
    $('tagEditBtn').addEventListener('click', function () {
      tagEditMode = !tagEditMode;
      renderTagChips();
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
      // 전에 지웠던 태그 이름을 다시 적으면 숨김 표식을 풀어 목록에 다시 나오게 한다.
      if (hiddenTagSet()[t]) setTagHidden(t, false);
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
    $('swellChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-swell]'); if (!b) return;
      form.swellLevel = Number(b.getAttribute('data-swell')) || 0;
      syncPressed('swellChips', 'swell', function (v) { return String(form.swellLevel) === v; });
      markDirty();
    });
    $('bowelChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-bowel]'); if (!b) return;
      const v = b.getAttribute('data-bowel');
      form.bowel = (form.bowel === v) ? null : v;
      syncPressed('bowelChips', 'bowel', function (x) { return form.bowel === x; });
      markDirty();
    });
    $('sleepQChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-sleep-q]'); if (!b) return;
      const v = Number(b.getAttribute('data-sleep-q')) || null;
      form.sleepQ = (form.sleepQ === v) ? null : v;
      syncPressed('sleepQChips', 'sleep-q', function (x) { return form.sleepQ != null && String(form.sleepQ) === x; });
      markDirty();
    });
    $('stressChips').addEventListener('click', function (e) {
      const b = e.target.closest('[data-stress]'); if (!b) return;
      const v = Number(b.getAttribute('data-stress')) || null;
      form.stress = (form.stress === v) ? null : v;
      syncPressed('stressChips', 'stress', function (x) { return form.stress != null && String(form.stress) === x; });
      markDirty();
    });
    $('cycleToggleBtn').addEventListener('click', function () {
      setCycle(state.editDay, !getCycle(state.editDay));
    });
    $('medTaken').addEventListener('change', function () { form.medTaken = $('medTaken').checked; markDirty(); });
    $('medMemo').addEventListener('input', function () { form.medMemo = $('medMemo').value; markDirty(); });

    // ----- 수면·카페인 (같은 크기의 숫자 입력 칸) -----
    $('sleepHours').addEventListener('input', function () { form.sleep = $('sleepHours').value; markDirty(); });
    $('caffeineCups').addEventListener('input', function () { form.caffeine = $('caffeineCups').value; markDirty(); });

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

    // ----- 분석: 달성률 낮은 날 카드 → 그날 기록 -----
    $('anLow').addEventListener('click', function (e) {
      const b = e.target.closest('[data-low-day]'); if (!b) return;
      openJournal(b.getAttribute('data-low-day'));
    });

    // ----- 관리: 동기화 -----
    $('syncNowBtn').addEventListener('click', function () { syncNow(); });
    $('changeCodeBtn').addEventListener('click', openCodeModal);
    $('logoutBtn').addEventListener('click', doLogout);

    // ----- 관리: 축원 대상 -----
    $('addPrayerFamilyBtn').addEventListener('click', function () { openFamilyModal(null); });
    $('prayerSearch').addEventListener('input', function () {
      state.prayerMgrQuery = $('prayerSearch').value;
      renderPrayerMgrList();
    });
    $('prayerMgrList').addEventListener('click', function (e) {
      const ap = e.target.closest('[data-pfamily-addperson]');
      if (ap) { openPersonModal(ap.getAttribute('data-pfamily-addperson'), null); return; }
      const fe = e.target.closest('[data-pfamily-edit]');
      if (fe) { openFamilyModal(fe.getAttribute('data-pfamily-edit')); return; }
      const fd = e.target.closest('[data-pfamily-del]');
      if (fd) { deleteFamily(fd.getAttribute('data-pfamily-del')); return; }
      const pe = e.target.closest('[data-pperson-edit]');
      if (pe) {
        const id = pe.getAttribute('data-pperson-edit');
        const p = state.prayerPeople.find(function (x) { return x.id === id; });
        if (p) openPersonModal(p.family_id, id);
        return;
      }
      const pd = e.target.closest('[data-pperson-del]');
      if (pd) { deletePerson(pd.getAttribute('data-pperson-del')); return; }
    });
    $('exportPrayerJsonBtn').addEventListener('click', exportPrayerJson);
    $('exportPrayerCsvBtn').addEventListener('click', exportPrayerCsv);

    // ----- 축원 가족 모달 -----
    $('pfTypeGroup').addEventListener('click', function (e) {
      const b = e.target.closest('[data-ptype]'); if (!b) return;
      setPfType(b.getAttribute('data-ptype'));
    });
    $('pfCancel').addEventListener('click', closeFamilyModal);
    $('pfSave').addEventListener('click', saveFamilyModal);
    $('modalPrayerFamily').addEventListener('click', function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute('data-close') === 'pfam') closeFamilyModal();
    });

    // ----- 축원 구성원 모달 -----
    $('ppKindGroup').addEventListener('click', function (e) {
      const b = e.target.closest('[data-kind]'); if (!b) return;
      setPpKind(b.getAttribute('data-kind'));
    });
    $('ppAddRow').addEventListener('click', function () {
      const box = $('ppBatchRows');
      const next = box.querySelectorAll('.pp-batch-row').length + 1;
      box.insertAdjacentHTML('beforeend', makeBatchRowHtml(next));
      const rows = box.querySelectorAll('.pp-batch-row');
      const last = rows[rows.length - 1];
      if (last) last.querySelector('[data-bname]').focus();
    });
    $('ppCancel').addEventListener('click', closePersonModal);
    $('ppSave').addEventListener('click', savePersonModal);
    $('modalPrayerPerson').addEventListener('click', function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute('data-close') === 'ppers') closePersonModal();
    });

    // ----- 관리: 목표 관리 -----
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

    // ----- 관리: 백업 -----
    $('exportBtn').addEventListener('click', exportData);
    $('importBtn').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', onImportFile);

    // ----- 관리: 글씨 크기 -----
    $('fsGroup').addEventListener('click', function (e) {
      const b = e.target.closest('[data-fs]'); if (!b) return;
      applyFontSize(b.getAttribute('data-fs'));
    });

    // ----- 관리: 접속 코드 / 데모 -----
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
      if (!$('modalPrayerFamily').hidden) closeFamilyModal();
      if (!$('modalPrayerPerson').hidden) closePersonModal();
    });

    // ----- 앱을 떠날 때 임시 초안 확정 저장 -----
    window.addEventListener('pagehide', flushDraftOnLeave);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushDraftOnLeave();
      dmOnVisible();
    });

    // ----- 연결 상태 변화 -----
    window.addEventListener('online', function () {
      if (state.mode === 'cloud' && state.code && state.ready && state.sync.status === 'offline') {
        syncNow();
      }
    });
    window.addEventListener('offline', function () {
      if (state.mode === 'cloud') { state.sync.status = 'offline'; updateSyncUi(); }
    });
  }

  function init() {
    let fs = '100';
    try { fs = localStorage.getItem(FS_KEY) || '100'; } catch (e) { fs = '100'; }
    applyFontSize(fs);
    pending = S.loadPending();
    bindEvents();
    S.requestPersist();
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
