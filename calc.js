// 수행기록 — 날짜·달성률·분석 계산 (화면과 분리된 순수 함수 모음, 외부 라이브러리 없음)
(function () {
  'use strict';

  // ---------- 날짜 도우미 ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function toStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDay(s) {
    const p = String(s || '').split('-').map(Number);
    return new Date(p[0] || 1970, (p[1] || 1) - 1, p[2] || 1);
  }
  function todayStr() { return toStr(new Date()); }
  function addDays(s, n) { const d = parseDay(s); d.setDate(d.getDate() + n); return toStr(d); }
  function diffDays(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
  function weekdayIdx(s) { return parseDay(s).getDay(); }
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  function weekdayName(s) { return WD[weekdayIdx(s)]; }
  function fmtKoreanDate(s) {
    const d = parseDay(s);
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WD[d.getDay()] + '요일';
  }
  function fmtMD(s) { const d = parseDay(s); return (d.getMonth() + 1) + '.' + d.getDate(); }
  function fmtMDD(s) { const d = parseDay(s); return d.getMonth() + 1 + '.' + d.getDate(); }

  function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }

  // ---------- 목표 ----------
  function rangeDays(g) {
    if (!g || g.period_type !== 'range' || !g.start_date || !g.end_date) return 1;
    return Math.max(1, diffDays(g.start_date, g.end_date) + 1);
  }
  // 하루 기준 목표값: 매일 목표는 목표값 그대로, 기간 목표는 목표값 ÷ 기간 일수
  function dayTarget(g) {
    return g.period_type === 'range' ? num(g.target_value) / rangeDays(g) : num(g.target_value);
  }
  function appliesOn(g, day) {
    if (g.period_type === 'range') return g.start_date <= day && day <= g.end_date;
    return true;
  }
  function dayGoals(goals, day) {
    return (goals || []).filter(function (g) { return g.active && appliesOn(g, day); });
  }
  function goalValue(entry, goalId) {
    return entry && entry.values && entry.values[goalId] != null ? num(entry.values[goalId]) : 0;
  }
  // 그날 그 목표의 달성률(0~100, 100 에서 자름)
  function goalRateOn(entry, g) {
    if (!entry) return 0;
    const t = dayTarget(g);
    if (!(t > 0)) return 0;
    return Math.max(0, Math.min(100, goalValue(entry, g.id) / t * 100));
  }
  // 그날의 달성률 = 그날 적용되는(활성) 목표들의 달성률 평균. 적용 목표가 없으면 null
  function dayRate(goals, entry) {
    if (!entry) return null;
    const gs = dayGoals(goals, entry.day);
    if (!gs.length) return null;
    let s = 0;
    gs.forEach(function (g) { s += goalRateOn(entry, g); });
    return s / gs.length;
  }
  // 연속 달성(매일 목표만): 오늘 달성했으면 오늘부터, 아직 기록 전이면 어제부터 거슬러 센다.
  function streak(goal, daysMap, today) {
    if (!goal || goal.period_type !== 'daily') return null;
    function hit(d) { const e = daysMap[d]; return !!e && goalValue(e, goal.id) >= num(goal.target_value); }
    if (daysMap[today] && !hit(today)) return 0;
    let d = hit(today) ? today : addDays(today, -1);
    let n = 0;
    while (hit(d) && n < 4000) { n++; d = addDays(d, -1); }
    return n;
  }

  // ---------- 월·기간 ----------
  function entriesInMonth(daysMap, ym) {
    return Object.keys(daysMap).filter(function (d) { return d.slice(0, 7) === ym; }).sort()
      .map(function (d) { return daysMap[d]; });
  }
  function monthGoalStats(goal, daysMap, ym) {
    const list = entriesInMonth(daysMap, ym).filter(function (e) { return appliesOn(goal, e.day); });
    const t = dayTarget(goal);
    let sum = 0, rateSum = 0, achieved = 0;
    list.forEach(function (e) {
      const v = goalValue(e, goal.id);
      sum += v;
      rateSum += Math.max(0, Math.min(100, t > 0 ? v / t * 100 : 0));
      if (v >= t) achieved++;
    });
    return { n: list.length, sum: sum, targetSum: list.length * t, rate: list.length ? rateSum / list.length : null, achieved: achieved };
  }
  function monthOverall(goals, daysMap, ym) {
    const list = entriesInMonth(daysMap, ym);
    let s = 0, n = 0;
    list.forEach(function (e) { const r = dayRate(goals, e); if (r != null) { s += r; n++; } });
    return { days: list.length, n: n, rate: n ? s / n : null };
  }
  function rangeProgress(goal, daysMap, today) {
    const total = rangeDays(goal);
    const start = goal.start_date, end = goal.end_date;
    let sum = 0;
    Object.keys(daysMap).forEach(function (d) {
      if (d >= start && d <= end) sum += goalValue(daysMap[d], goal.id);
    });
    const elapsed = Math.max(0, Math.min(total, diffDays(start, today) + 1));
    const remaining = Math.max(0, diffDays(today, end));
    const pct = num(goal.target_value) > 0 ? sum / num(goal.target_value) * 100 : 0;
    const paceTarget = num(goal.target_value) * (elapsed / total);
    return {
      total: total, elapsed: elapsed, remaining: remaining, sum: sum, pct: pct,
      paceTarget: paceTarget, pacePct: paceTarget > 0 ? sum / paceTarget * 100 : 0,
      before: today < start, finished: today > end
    };
  }
  function recentSeries(goals, daysMap, endDay, count) {
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const d = addDays(endDay, -i);
      const e = daysMap[d] || null;
      out.push({ day: d, entry: e, rate: e ? dayRate(goals, e) : null });
    }
    return out;
  }

  // ---------- 묶음별 분석 ----------
  // classify(entry) → 키 배열(한 날이 여러 묶음에 들어갈 수 있음. []면 제외)
  function groupStats(entries, goals, classify, orderKeys) {
    const acc = {};
    (orderKeys || []).forEach(function (k) { acc[k] = { key: k, n: 0, sum: 0 }; });
    entries.forEach(function (e) {
      const r = dayRate(goals, e);
      if (r == null) return;
      const keys = classify(e) || [];
      const seen = {};
      keys.forEach(function (k) {
        if (!k || seen[k]) return;
        seen[k] = true;
        if (!acc[k]) acc[k] = { key: k, n: 0, sum: 0 };
        acc[k].n++; acc[k].sum += r;
      });
    });
    let arr;
    if (orderKeys) {
      // 정해진 순서 먼저, 그 밖의 직접 입력값(예: 장소 '절')은 표본 많은 순으로 뒤에 붙인다
      const extras = Object.keys(acc).filter(function (k) { return orderKeys.indexOf(k) < 0; })
        .map(function (k) { return acc[k]; })
        .sort(function (a, b) { return b.n - a.n || (a.key < b.key ? -1 : 1); });
      arr = orderKeys.map(function (k) { return acc[k]; }).concat(extras);
    } else {
      arr = Object.keys(acc).map(function (k) { return acc[k]; });
      arr.sort(function (a, b) { return b.n - a.n || (a.key < b.key ? -1 : 1); });
    }
    return arr.map(function (a) { return { key: a.key, n: a.n, rate: a.n ? a.sum / a.n : null }; });
  }

  const WEEK_ORDER = ['월', '화', '수', '목', '금', '토', '일'];
  const TIME_ORDER = ['새벽', '오전', '오후', '저녁', '밤'];
  const WEATHER_ORDER = ['맑음', '흐림', '비', '눈', '미확인'];
  const DUST_ORDER = ['좋음·보통', '나쁨'];
  const SLEEP_ORDER = ['6시간 미만', '6~7시간', '7시간 이상'];
  const CAFFEINE_ORDER = ['0잔', '1잔', '2잔 이상'];
  const MOODS = ['평온', '기쁨', '산만', '졸림', '불안', '짜증'];
  const CONDITIONS = ['좋음', '보통', '피곤', '아픔'];
  const PLACE_ORDER = ['나란다', '복지관', '이동', '기타'];
  const PAIN_LABELS = ['0 없음', '1 약함', '2 중간', '3 심함'];
  const PAIN_ORDER = PAIN_LABELS.slice();
  const MED_ORDER = ['복용함', '복용 안 함'];
  const TEMP_ORDER = ['영하', '0~10℃', '10~20℃', '20℃ 이상'];
  const CYCLE_ORDER = ['주기 중', '주기 전 7일', '평소'];
  const SWELL_LABELS = ['0 없음', '1 약간', '2 중간', '3 심함'];
  const SWELL_ORDER = SWELL_LABELS.slice();
  const BOWEL_DEFS = [
    { key: 'none', label: '없음', stage: '__bowel_none' },
    { key: 'hard', label: '딱딱', stage: '__bowel_hard' },
    { key: 'ok', label: '양호', stage: '__bowel_ok' },
    { key: 'soft', label: '무름', stage: '__bowel_soft' },
    { key: 'diarrhea', label: '설사', stage: '__bowel_diarrhea' }
  ];
  const BOWEL_PREFIX = '__bowel_';
  const BOWEL_LABELS = BOWEL_DEFS.map(function (b) { return b.label; });
  const BOWEL_ORDER = BOWEL_LABELS.slice();
  const SLEEP_Q_DEFS = [
    { lv: 1, label: '1 매우 나쁨', stage: '__sleep_q_1' },
    { lv: 2, label: '2 나쁨', stage: '__sleep_q_2' },
    { lv: 3, label: '3 보통', stage: '__sleep_q_3' },
    { lv: 4, label: '4 좋음', stage: '__sleep_q_4' },
    { lv: 5, label: '5 매우 좋음', stage: '__sleep_q_5' }
  ];
  const SLEEP_Q_PREFIX = '__sleep_q_';
  const SLEEP_Q_LABELS = SLEEP_Q_DEFS.map(function (b) { return b.label; });
  const SLEEP_Q_ORDER = SLEEP_Q_LABELS.slice();
  const STRESS_DEFS = [
    { lv: 1, label: '1 없음', stage: '__stress_1' },
    { lv: 2, label: '2 약함', stage: '__stress_2' },
    { lv: 3, label: '3 보통', stage: '__stress_3' },
    { lv: 4, label: '4 강함', stage: '__stress_4' },
    { lv: 5, label: '5 매우 강함', stage: '__stress_5' }
  ];
  const STRESS_PREFIX = '__stress_';
  const STRESS_LABELS = STRESS_DEFS.map(function (b) { return b.label; });
  const STRESS_ORDER = STRESS_LABELS.slice();

  function wdKey(e) { return [weekdayName(e.day)]; }
  function timeKey(e) { return Array.isArray(e.times) ? e.times : []; }
  function weatherKey(e) { const w = e.weather || {}; return [w.ok && w.cat ? w.cat : '미확인']; }
  function dustKey(e) {
    const w = e.weather || {};
    if (!w.ok) return [];
    const has = w.pm10 != null || w.pm25 != null;
    if (!has) return [];
    const bad = (w.pm10 != null && num(w.pm10) > 80) || (w.pm25 != null && num(w.pm25) > 35);
    return [bad ? '나쁨' : '좋음·보통'];
  }
  function sleepKey(e) {
    if (e.sleep_hours == null || e.sleep_hours === '') return [];
    const h = num(e.sleep_hours);
    if (h < 6) return ['6시간 미만'];
    if (h < 7) return ['6~7시간'];
    return ['7시간 이상'];
  }
  function caffeineKey(e) {
    if (e.caffeine_cups == null || e.caffeine_cups === '') return [];
    const c = num(e.caffeine_cups);
    if (c < 1) return ['0잔'];
    if (c < 2) return ['1잔'];
    return ['2잔 이상'];
  }
  function moodKey(e) { return e.mood ? [e.mood] : []; }
  function conditionKey(e) { return e.condition ? [e.condition] : []; }
  function tagKey(e) { return Array.isArray(e.event_tags) ? e.event_tags : []; }
  function placeKey(e) { const p = String(e.place == null ? '' : e.place).trim(); return p ? [p] : []; }
  function painKey(e) {
    if (e.pain_level == null || e.pain_level === '') return [];
    const lv = Math.round(Number(e.pain_level));
    if (!(lv >= 0 && lv <= 3)) return [];
    return [PAIN_LABELS[lv]];
  }
  function medKey(e) {
    if (e.med_taken === true) return ['복용함'];
    if (e.med_taken === false) return ['복용 안 함'];
    return [];
  }
  function tempKey(e) {
    const w = e.weather || {};
    if (!w.ok || w.temp == null || w.temp === '') return [];
    const t = Number(w.temp);
    if (!isFinite(t)) return [];
    if (t < 0) return ['영하'];
    if (t < 10) return ['0~10℃'];
    if (t < 20) return ['10~20℃'];
    return ['20℃ 이상'];
  }

  // ---------- 주기(주기 중·주기 전 7일·평소) · 붓기 정도 계산 ----------
  function normCycleDays(cycleDays) {
    const seen = {};
    const out = [];
    let arr = [];
    if (Array.isArray(cycleDays)) arr = cycleDays;
    else if (cycleDays && typeof cycleDays === 'object') {
      arr = Object.keys(cycleDays).filter(function (k) { return cycleDays[k]; });
    }
    arr.forEach(function (d) {
      const s = typeof d === 'string' ? d : '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(s) && !seen[s]) { seen[s] = true; out.push(s); }
    });
    out.sort();
    return out;
  }
  function mean(list) {
    if (!list.length) return null;
    let s = 0;
    list.forEach(function (v) { s += v; });
    return s / list.length;
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  // 날짜 목록을 붙어 있는 날끼리 묶어 회차(run)로 만든다.
  function cycleRuns(cycleDays) {
    const days = normCycleDays(cycleDays);
    const runs = [];
    days.forEach(function (d) {
      const last = runs[runs.length - 1];
      if (last && diffDays(last.end, d) === 1) {
        last.end = d;
        last.len = diffDays(last.start, d) + 1;
      } else {
        runs.push({ start: d, end: d, len: 1 });
      }
    });
    return runs;
  }
  // 주기 요약: 회차 목록·평균 주기·평균 기간·다음 예상 기간·D-day/경과 일수·예상 날짜 집합
  function cycleSummary(cycleDays, today) {
    const days = normCycleDays(cycleDays);
    const runs = cycleRuns(days);
    const t = today || todayStr();
    const gaps = [];
    for (let i = 1; i < runs.length; i++) {
      const g = diffDays(runs[i - 1].start, runs[i].start);
      if (g >= 10 && g <= 90) gaps.push(g);
    }
    const avgCycleExact = gaps.length ? mean(gaps) : null;
    const avgCycle = avgCycleExact == null ? null : Math.round(avgCycleExact);
    const avgLenExact = runs.length ? mean(runs.map(function (r) { return r.len; })) : null;
    const avgLen = avgLenExact == null ? null : Math.max(1, Math.round(avgLenExact));
    const predictedSet = {};
    let nextStart = null, nextEnd = null, daysUntilNext = null, overdueDays = 0, inWindow = false;
    if (avgCycle != null && runs.length) {
      const lastRun = runs[runs.length - 1];
      let ws = addDays(lastRun.start, avgCycle);
      let we = addDays(ws, avgLen - 1);
      const over = diffDays(ws, t);
      if (t > we && over >= 1 && over <= 14) {
        // 예상일이 조금 지났으면 예상 기간을 그대로 두고 경과 일수로 알린다
        overdueDays = over;
      } else {
        let guard = 0;
        while (t > we && guard < 60) {
          ws = addDays(ws, avgCycle);
          we = addDays(ws, avgLen - 1);
          guard++;
        }
      }
      nextStart = ws;
      nextEnd = we;
      daysUntilNext = diffDays(t, ws);
      inWindow = (t >= ws && t <= we);
      for (let i = 0; i < avgLen; i++) predictedSet[addDays(ws, i)] = true;
    }
    return {
      days: days, runs: runs, count: runs.length,
      avgCycle: avgCycle, avgCycleExact: avgCycleExact,
      avgLen: avgLen, avgLenExact: avgLenExact,
      nextStart: nextStart, nextEnd: nextEnd,
      daysUntilNext: daysUntilNext, overdueDays: overdueDays, inWindow: inWindow,
      predictedSet: predictedSet
    };
  }
  // 그 날이 속한 회차와 몇 일째인지
  function activeRunOn(day, cycleDaysOrRuns) {
    let runs;
    if (Array.isArray(cycleDaysOrRuns) && cycleDaysOrRuns.length && cycleDaysOrRuns[0] && typeof cycleDaysOrRuns[0] === 'object') runs = cycleDaysOrRuns;
    else if (cycleDaysOrRuns && Array.isArray(cycleDaysOrRuns.runs)) runs = cycleDaysOrRuns.runs;
    else runs = cycleRuns(cycleDaysOrRuns);
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (day >= r.start && day <= r.end) return { run: r, dayNum: diffDays(r.start, day) + 1 };
    }
    return null;
  }
  // 분석에서 쓰는 3단계 분류: 주기 중 / 주기 전 7일 / 평소 (주기 기록이 없으면 null)
  function cycleStageOn(day, cycleDays, summary) {
    const days = normCycleDays(cycleDays);
    if (!days.length) return null;
    if (days.indexOf(day) >= 0) return '주기 중';
    const runs = (summary && Array.isArray(summary.runs)) ? summary.runs : cycleRuns(days);
    function nearStart(st) { const d = diffDays(day, st); return d >= 1 && d <= 7; }
    let pre = false;
    runs.forEach(function (r) { if (nearStart(r.start)) pre = true; });
    if (!pre && summary && summary.nextStart && nearStart(summary.nextStart)) pre = true;
    if (pre) return '주기 전 7일';
    return '평소';
  }
  function cycleKey(e) {
    const s = e && e._cycle_stage;
    return (s && CYCLE_ORDER.indexOf(s) >= 0) ? [s] : [];
  }
  function swellKey(e) {
    if (!e || e._swelling_level == null || e._swelling_level === '') return [];
    const lv = Math.round(Number(e._swelling_level));
    if (!(lv >= 0 && lv <= 3)) return [];
    return [SWELL_LABELS[lv]];
  }
  // ---------- 배변 상태(5단계: 없음·딱딱·양호·무름·설사) · 장 불편도 ----------
  // 하루의 독송 기록 표(state.chant[day])에서 __bowel_* 표식 1개를 찾아 상태 라벨로 돌려준다. 표식이 없으면 null(미기록).
  function bowelStatusFromMap(dayMap) {
    if (!dayMap || typeof dayMap !== 'object') return null;
    for (let i = 0; i < BOWEL_DEFS.length; i++) if (dayMap[BOWEL_DEFS[i].stage]) return BOWEL_DEFS[i].label;
    return null;
  }
  function bowelStageOf(label) {
    for (let i = 0; i < BOWEL_DEFS.length; i++) if (BOWEL_DEFS[i].label === label) return BOWEL_DEFS[i].stage;
    return '';
  }
  // 배변 기록이 있는 날만 날짜 오름차순으로 [{day, status}]
  function bowelRecordList(chant) {
    const out = [];
    Object.keys(chant || {}).sort().forEach(function (d) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const s = bowelStatusFromMap(chant[d]);
      if (s) out.push({ day: d, status: s });
    });
    return out;
  }
  // 장 불편도(0~2): 양호 0 / 딱딱·무름 1 / 설사 2 / 없음은 단독이면 1, 직전 날부터 이어진 연속 2일 이상이면 2.
  // 미기록 날은 넣지 않으며, 미기록 날이 끼면 연속 '없음'도 끊긴다.
  function bowelDiscomfortMap(chant) {
    const out = {};
    let prevNone = '';
    let run = 0;
    bowelRecordList(chant).forEach(function (it) {
      if (it.status === '없음') {
        run = (prevNone && diffDays(prevNone, it.day) === 1) ? (run + 1) : 1;
        prevNone = it.day;
        out[it.day] = run >= 2 ? 2 : 1;
      } else {
        prevNone = ''; run = 0;
        out[it.day] = it.status === '양호' ? 0 : (it.status === '설사' ? 2 : 1);
      }
    });
    return out;
  }
  // 연속 '없음' 일수: current(오늘 기록이 '없음'이면 오늘까지, 오늘 미기록이면 어제까지) · max(최장)
  function bowelNoneStreaks(chant, today) {
    const t = today || todayStr();
    const recs = bowelRecordList(chant);
    const runEnd = {};
    const statusByDay = {};
    let prev = ''; let run = 0; let max = 0;
    recs.forEach(function (it) {
      statusByDay[it.day] = it.status;
      if (it.status === '없음') {
        run = (prev && diffDays(prev, it.day) === 1) ? (run + 1) : 1;
        prev = it.day;
        runEnd[it.day] = run;
        if (run > max) max = run;
      } else { prev = ''; run = 0; }
    });
    let current = 0;
    if (statusByDay[t] === '없음') current = runEnd[t] || 0;
    else if (statusByDay[t] == null) current = runEnd[addDays(t, -1)] || 0;
    return { current: current, max: max };
  }
  function bowelKey(e) {
    const s = e && e._bowel_status;
    return (s && BOWEL_LABELS.indexOf(s) >= 0) ? [s] : [];
  }
  // ---------- 수면 질(1~5) · 스트레스 강도(1~5) — __sleep_q_* · __stress_* 숨김 표식 ----------
  // 하루의 독송 기록 표(state.chant[day])에서 표식 1개를 찾아 라벨로 돌려준다. 표식이 없으면 null(미기록).
  function sleepQFromMap(dayMap) {
    if (!dayMap || typeof dayMap !== 'object') return null;
    for (let i = 0; i < SLEEP_Q_DEFS.length; i++) if (dayMap[SLEEP_Q_DEFS[i].stage]) return SLEEP_Q_DEFS[i].label;
    return null;
  }
  function sleepQLevelFromMap(dayMap) {
    const label = sleepQFromMap(dayMap);
    for (let i = 0; i < SLEEP_Q_DEFS.length; i++) if (SLEEP_Q_DEFS[i].label === label) return SLEEP_Q_DEFS[i].lv;
    return null;
  }
  // 숫자 단계(1~5) 또는 라벨('1 매우 나쁨')을 숨김 표식으로 바꾼다. 0·null은 ''(해제)
  function sleepQStageOf(v) {
    const n = (v == null || v === '') ? NaN : Math.round(Number(v));
    for (let i = 0; i < SLEEP_Q_DEFS.length; i++) {
      if (SLEEP_Q_DEFS[i].label === v || (isFinite(n) && SLEEP_Q_DEFS[i].lv === n)) return SLEEP_Q_DEFS[i].stage;
    }
    return '';
  }
  function sleepQKey(e) {
    const lv = e && e._sleep_quality;
    if (lv == null || lv === '') return [];
    const n = Math.round(Number(lv));
    if (!(n >= 1 && n <= 5)) return [];
    return [SLEEP_Q_LABELS[n - 1]];
  }
  function stressFromMap(dayMap) {
    if (!dayMap || typeof dayMap !== 'object') return null;
    for (let i = 0; i < STRESS_DEFS.length; i++) if (dayMap[STRESS_DEFS[i].stage]) return STRESS_DEFS[i].label;
    return null;
  }
  function stressLevelFromMap(dayMap) {
    const label = stressFromMap(dayMap);
    for (let i = 0; i < STRESS_DEFS.length; i++) if (STRESS_DEFS[i].label === label) return STRESS_DEFS[i].lv;
    return null;
  }
  function stressStageOf(v) {
    const n = (v == null || v === '') ? NaN : Math.round(Number(v));
    for (let i = 0; i < STRESS_DEFS.length; i++) {
      if (STRESS_DEFS[i].label === v || (isFinite(n) && STRESS_DEFS[i].lv === n)) return STRESS_DEFS[i].stage;
    }
    return '';
  }
  function stressKey(e) {
    const lv = e && e._stress_level;
    if (lv == null || lv === '') return [];
    const n = Math.round(Number(lv));
    if (!(n >= 1 && n <= 5)) return [];
    return [STRESS_LABELS[n - 1]];
  }
  // 배변 분석: 기록 일수·양호 비율·5단계별(기록 일수·평균 달성률·평균 통증·평균 붓기·평균 수면)·주기 단계별 배변 건수
  function bowelAnalysis(entries, goals) {
    const list = (Array.isArray(entries) ? entries : []).filter(function (e) { return e && BOWEL_LABELS.indexOf(e._bowel_status) >= 0; });
    function avgOf(arr, get) {
      const vals = [];
      arr.forEach(function (e) { const v = get(e); if (v != null && v !== '' && isFinite(Number(v))) vals.push(Number(v)); });
      const m = mean(vals);
      return m == null ? null : round1(m);
    }
    const states = BOWEL_LABELS.map(function (label) {
      const arr = list.filter(function (e) { return e._bowel_status === label; });
      const rated = [];
      arr.forEach(function (e) { const r = dayRate(goals, e); if (r != null) rated.push(r); });
      return {
        key: label, n: arr.length,
        rate: rated.length ? mean(rated) : null,
        avgPain: avgOf(arr, function (e) { return e.pain_level; }),
        avgSwell: avgOf(arr, function (e) { return e._swelling_level; }),
        avgSleep: avgOf(arr, function (e) { return e.sleep_hours; }),
        avgSleepQ: avgOf(arr, function (e) { return e._sleep_quality; }),
        avgStress: avgOf(arr, function (e) { return e._stress_level; })
      };
    });
    const okN = (states.find(function (s) { return s.key === '양호'; }) || {}).n || 0;
    const stages = ['주기 중', '주기 전 7일', '평소'];
    const hasCycle = list.some(function (e) { return stages.indexOf(e._cycle_stage) >= 0; });
    const cycle = hasCycle ? stages.map(function (st) {
      const arr = list.filter(function (e) { return e._cycle_stage === st; });
      function cnt(labels) { return arr.filter(function (e) { return labels.indexOf(e._bowel_status) >= 0; }).length; }
      return { key: st, total: arr.length, ok: cnt(['양호']), hard: cnt(['딱딱']), softDiarrhea: cnt(['무름', '설사']), none: cnt(['없음']) };
    }) : null;
    return { recorded: list.length, goodPct: list.length ? Math.round(okN / list.length * 100) : null, states: states, cycle: cycle };
  }
  // 주기 3단계별 비교: 기록 일수·평균 달성률·평균 통증·평균 붓기·평균 수면·자주 나온 기분/컨디션
  function cycleCompare(entries, goals) {
    const list = Array.isArray(entries) ? entries : [];
    function modeOf(vals) {
      const counts = {}; let best = '', bestN = 0;
      vals.forEach(function (v) {
        const s = String(v == null ? '' : v).trim();
        if (!s) return;
        counts[s] = (counts[s] || 0) + 1;
        if (counts[s] > bestN) { bestN = counts[s]; best = s; }
      });
      return best;
    }
    function avgNum(arr, get) {
      const vals = [];
      arr.forEach(function (e) {
        const v = get(e);
        if (v != null && v !== '' && isFinite(Number(v))) vals.push(Number(v));
      });
      const m = mean(vals);
      return m == null ? null : round1(m);
    }
    return CYCLE_ORDER.map(function (stage) {
      const inStage = list.filter(function (e) { return e && e._cycle_stage === stage; });
      const rated = [];
      inStage.forEach(function (e) { const r = dayRate(goals, e); if (r != null) rated.push(r); });
      return {
        key: stage,
        n: rated.length,
        total: inStage.length,
        rate: rated.length ? mean(rated) : null,
        avgPain: avgNum(inStage, function (e) { return e.pain_level; }),
        avgSwell: avgNum(inStage, function (e) { return e._swelling_level; }),
        avgSleep: avgNum(inStage, function (e) { return e.sleep_hours; }),
        avgSleepQ: avgNum(inStage, function (e) { return e._sleep_quality; }),
        avgStress: avgNum(inStage, function (e) { return e._stress_level; }),
        topMood: modeOf(inStage.map(function (e) { return e.mood; })),
        topCond: modeOf(inStage.map(function (e) { return e.condition; }))
      };
    });
  }

  // ---------- 영향 큰 요인 (15개 조건 묶음의 최고−최저 격차) ----------
  function factorDefs() {
    return [
      { id: 'weekday', title: '요일', classify: wdKey, order: WEEK_ORDER },
      { id: 'time', title: '시간대', classify: timeKey, order: TIME_ORDER },
      { id: 'weather', title: '날씨', classify: weatherKey, order: WEATHER_ORDER },
      { id: 'dust', title: '미세먼지', classify: dustKey, order: DUST_ORDER },
      { id: 'sleep', title: '수면 시간', classify: sleepKey, order: SLEEP_ORDER },
      { id: 'caffeine', title: '카페인', classify: caffeineKey, order: CAFFEINE_ORDER },
      { id: 'mood', title: '기분', classify: moodKey, order: MOODS },
      { id: 'condition', title: '컨디션', classify: conditionKey, order: CONDITIONS },
      { id: 'tag', title: '사건 태그', classify: tagKey, order: null },
      { id: 'place', title: '장소', classify: placeKey, order: PLACE_ORDER },
      { id: 'temp', title: '기온 구간', classify: tempKey, order: TEMP_ORDER },
      { id: 'pain', title: '통증 강도', classify: painKey, order: PAIN_ORDER },
      { id: 'med', title: '약 복용', classify: medKey, order: MED_ORDER },
      { id: 'cycle', title: '주기', classify: cycleKey, order: CYCLE_ORDER },
      { id: 'swelling', title: '붓기 정도', classify: swellKey, order: SWELL_ORDER },
      { id: 'bowel', title: '배변 상태', classify: bowelKey, order: BOWEL_ORDER },
      { id: 'sleepq', title: '수면 질', classify: sleepQKey, order: SLEEP_Q_ORDER },
      { id: 'stress', title: '스트레스 강도', classify: stressKey, order: STRESS_ORDER }
    ];
  }
  // 하위 그룹이 minN일 이상인 묶음 중 최고 평균 − 최저 평균 격차가 큰 순서로 상위 limit개
  function topFactors(entries, goals, minN, limit) {
    const min = minN == null ? 5 : minN;
    const lim = limit == null ? 3 : limit;
    const out = [];
    factorDefs().forEach(function (f) {
      const stats = groupStats(entries, goals, f.classify, f.order).filter(function (s) {
        return s.n >= min && s.rate != null;
      });
      if (stats.length < 2) return;
      let hi = stats[0], lo = stats[0];
      stats.forEach(function (s) {
        if (s.rate > hi.rate) hi = s;
        if (s.rate < lo.rate) lo = s;
      });
      out.push({ id: f.id, title: f.title, hi: hi, lo: lo, gap: hi.rate - lo.rate });
    });
    out.sort(function (a, b) { return b.gap - a.gap; });
    return out.slice(0, lim);
  }

  // ---------- 숫자 항목 상관관계 (피어슨 r) ----------
  function pearson(pairs) {
    const n = pairs.length;
    if (n < 3) return null;
    let sx = 0, sy = 0;
    pairs.forEach(function (p) { sx += p[0]; sy += p[1]; });
    const mx = sx / n, my = sy / n;
    let sxx = 0, syy = 0, sxy = 0;
    pairs.forEach(function (p) {
      const dx = p[0] - mx, dy = p[1] - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    });
    const den = Math.sqrt(sxx * syy);
    if (!(den > 0)) return null;
    const r = sxy / den;
    return Math.max(-1, Math.min(1, r));
  }
  function corrLabel(r) {
    if (r == null) return '값이 모두 같아 계산할 수 없음';
    const a = Math.abs(r);
    if (a < 0.2) return '거의 없음';
    const dir = r > 0 ? '양' : '음';
    if (a >= 0.5) return '뚜렷한 ' + dir + '의 관계';
    return '약한 ' + dir + '의 관계';
  }
  const CORR_DEFS = [
    { id: 'sleep', label: '수면 시간', get: function (e) { return e.sleep_hours; } },
    { id: 'caffeine', label: '카페인(잔)', get: function (e) { return e.caffeine_cups; } },
    { id: 'temp', label: '기온(℃)', get: function (e) { const w = e.weather || {}; return (w.ok && w.temp != null) ? w.temp : null; } },
    { id: 'humidity', label: '습도(%)', get: function (e) { const w = e.weather || {}; return (w.ok && w.humidity != null) ? w.humidity : null; } },
    { id: 'pm25', label: '미세먼지(PM2.5)', get: function (e) { const w = e.weather || {}; return (w.ok && w.pm25 != null) ? w.pm25 : null; } },
    { id: 'pain', label: '통증 강도(0~3)', get: function (e) { return (e.pain_level != null && e.pain_level !== '') ? e.pain_level : null; } },
    { id: 'swelling', label: '붓기 정도(0~3)', get: function (e) { return (e && e._swelling_level != null && e._swelling_level !== '') ? e._swelling_level : null; } },
    { id: 'bowel', label: '장 불편도(0~2)', get: function (e) { return (e && e._bowel_discomfort != null && e._bowel_discomfort !== '') ? e._bowel_discomfort : null; } },
    { id: 'sleep_quality', label: '수면 질(1~5)', get: function (e) { return (e && e._sleep_quality != null && e._sleep_quality !== '') ? e._sleep_quality : null; } },
    { id: 'stress_level', label: '스트레스 강도(1~5)', get: function (e) { return (e && e._stress_level != null && e._stress_level !== '') ? e._stress_level : null; } }
  ];
  function correlations(entries, goals, minN) {
    const min = minN == null ? 7 : minN;
    return CORR_DEFS.map(function (d) {
      const pairs = [];
      entries.forEach(function (e) {
        const rate = dayRate(goals, e);
        if (rate == null) return;
        const v = d.get(e);
        if (v == null || v === '') return;
        const x = Number(v);
        if (!isFinite(x)) return;
        pairs.push([x, rate]);
      });
      const n = pairs.length;
      if (n < min) return { id: d.id, label: d.label, n: n, r: null, text: '표본 부족 (n=' + n + ')', enough: false };
      const r = pearson(pairs);
      return { id: d.id, label: d.label, n: n, r: r, text: corrLabel(r), enough: true };
    });
  }

  // ---------- 달성률 낮은 날 ----------
  function lowestDays(entries, goals, count) {
    const lim = count == null ? 5 : count;
    const list = [];
    entries.forEach(function (e) {
      const rate = dayRate(goals, e);
      if (rate == null) return;
      list.push({ day: e.day, rate: rate, main_event: String(e.main_event || '').replace(/\u200b/g, '').trim(), event_tags: Array.isArray(e.event_tags) ? e.event_tags : [] });
    });
    list.sort(function (a, b) { return a.rate - b.rate || (a.day < b.day ? -1 : 1); });
    return list.slice(0, lim);
  }

  window.Calc = {
    pad: pad, toStr: toStr, parseDay: parseDay, todayStr: todayStr, addDays: addDays, diffDays: diffDays,
    weekdayIdx: weekdayIdx, weekdayName: weekdayName, fmtKoreanDate: fmtKoreanDate, fmtMD: fmtMD, fmtMDD: fmtMDD,
    num: num,
    rangeDays: rangeDays, dayTarget: dayTarget, appliesOn: appliesOn, dayGoals: dayGoals,
    goalValue: goalValue, goalRateOn: goalRateOn, dayRate: dayRate, streak: streak,
    entriesInMonth: entriesInMonth, monthGoalStats: monthGoalStats, monthOverall: monthOverall,
    rangeProgress: rangeProgress, recentSeries: recentSeries, groupStats: groupStats,
    WEEK_ORDER: WEEK_ORDER, TIME_ORDER: TIME_ORDER, WEATHER_ORDER: WEATHER_ORDER, DUST_ORDER: DUST_ORDER,
    SLEEP_ORDER: SLEEP_ORDER, CAFFEINE_ORDER: CAFFEINE_ORDER, MOODS: MOODS, CONDITIONS: CONDITIONS,
    wdKey: wdKey, timeKey: timeKey, weatherKey: weatherKey, dustKey: dustKey,
    sleepKey: sleepKey, caffeineKey: caffeineKey, moodKey: moodKey, conditionKey: conditionKey, tagKey: tagKey,
    PLACE_ORDER: PLACE_ORDER, PAIN_ORDER: PAIN_ORDER, MED_ORDER: MED_ORDER, TEMP_ORDER: TEMP_ORDER,
    placeKey: placeKey, painKey: painKey, medKey: medKey, tempKey: tempKey,
    factorDefs: factorDefs, topFactors: topFactors,
    pearson: pearson, corrLabel: corrLabel, CORR_DEFS: CORR_DEFS, correlations: correlations,
    lowestDays: lowestDays,
    CYCLE_ORDER: CYCLE_ORDER, SWELL_LABELS: SWELL_LABELS, SWELL_ORDER: SWELL_ORDER,
    mean: mean, normCycleDays: normCycleDays, cycleRuns: cycleRuns, cycleSummary: cycleSummary,
    activeRunOn: activeRunOn, cycleStageOn: cycleStageOn, cycleKey: cycleKey, swellKey: swellKey,
    cycleCompare: cycleCompare,
    BOWEL_DEFS: BOWEL_DEFS, BOWEL_PREFIX: BOWEL_PREFIX, BOWEL_LABELS: BOWEL_LABELS, BOWEL_ORDER: BOWEL_ORDER,
    bowelStatusFromMap: bowelStatusFromMap, bowelStageOf: bowelStageOf, bowelRecordList: bowelRecordList,
    bowelDiscomfortMap: bowelDiscomfortMap, bowelNoneStreaks: bowelNoneStreaks, bowelKey: bowelKey,
    bowelAnalysis: bowelAnalysis,
    SLEEP_Q_DEFS: SLEEP_Q_DEFS, SLEEP_Q_PREFIX: SLEEP_Q_PREFIX, SLEEP_Q_LABELS: SLEEP_Q_LABELS, SLEEP_Q_ORDER: SLEEP_Q_ORDER,
    sleepQFromMap: sleepQFromMap, sleepQLevelFromMap: sleepQLevelFromMap, sleepQStageOf: sleepQStageOf, sleepQKey: sleepQKey,
    STRESS_DEFS: STRESS_DEFS, STRESS_PREFIX: STRESS_PREFIX, STRESS_LABELS: STRESS_LABELS, STRESS_ORDER: STRESS_ORDER,
    stressFromMap: stressFromMap, stressLevelFromMap: stressLevelFromMap, stressStageOf: stressStageOf, stressKey: stressKey
  };
})();
