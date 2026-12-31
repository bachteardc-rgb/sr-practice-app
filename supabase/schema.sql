-- ============================================================================
--  수행기록(개인용) — Supabase(PostgreSQL) 스키마 + sr_api RPC
-- ----------------------------------------------------------------------------
--  · 비로자나 교육신청앱과 같은 프로젝트에 두되, 표는 모두 sr_* 로 새로 만들어
--    완전히 분리합니다. bea_* 표·함수·자료는 이 파일이 건드리지 않습니다.
--  · 표 4개: sr_settings / sr_goals / sr_days / sr_logs
--  · 모든 표는 RLS 켜짐 + 외부 정책 없음 + anon/authenticated 권한 회수.
--    외부에는 public.sr_api(p_code, p_action, p_payload) 단일 RPC(SECURITY DEFINER)만
--    열립니다. 함수 안에서 접속 코드 해시(SHA-256 + 소금값)를 검증합니다.
--  · 접속 코드는 첫 설정(bootstrap) 때 sr_settings.code_hash 가 비어 있을 때만
--    정해집니다. 코드 원문은 어디에도 저장하지 않습니다(소금값 + SHA-256 해시만).
--  · 비밀값(service_role 키·DB 비밀번호)은 이 파일에 없습니다.
--  · 데이터 시드는 넣지 않습니다(사용자 실제 기록이 들어갈 표).
--  · 반복 실행해도 안전합니다(표는 if not exists, 함수는 create or replace,
--    설정 행은 on conflict do nothing). 이미 쌓인 기록을 지우지 않습니다.
--
--  실행 방법
--    Supabase Dashboard → SQL Editor → 이 파일 전체를 붙여 넣고 Run.
--    그 뒤 app/config.js 의 SUPABASE_URL·SUPABASE_KEY 두 곳을 채우면
--    앱이 로컬 데모 대신 Supabase 저장으로 동작합니다.
--
--  [참고] 처음부터 다시 비우기 (정말 필요할 때만 주석을 풀어 실행)
--    delete from public.sr_logs;
--    delete from public.sr_days;
--    delete from public.sr_goals;
--    update public.sr_settings set code_hash = '', code_salt = '', code_updated_at = null where id = 1;
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. 표 4개
-- ----------------------------------------------------------------------------
create table if not exists public.sr_settings (
  id              integer primary key default 1 check (id = 1),
  code_hash       text not null default '',          -- 세션 코드 SHA-256(hex). 비어 있으면 아직 코드를 정하지 않은 상태
  code_salt       text not null default '',          -- 코드 해시에 섞는 무작위 소금값(hex)
  code_updated_at timestamptz,
  created_at      timestamptz not null default now()
);

insert into public.sr_settings (id) values (1) on conflict (id) do nothing;

-- 수행/목표 항목 (기본 예시: 좌선·108배·염불·기도·경전 읽기 — 앱에서 편집)
create table if not exists public.sr_goals (
  id           text primary key,                     -- g_ + 무작위 12자리
  name         text not null,
  unit         text not null default '',             -- 분 / 회 / 권 등 자유
  target_value numeric not null check (target_value > 0),
  period_type  text not null default 'daily' check (period_type in ('daily', 'range')),
  start_date   date,                                 -- period_type = 'range' 일 때만
  end_date     date,
  active       boolean not null default true,        -- 삭제 대신 비활성화(기록은 남김)
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint sr_goals_range_chk check (
    period_type <> 'range'
    or (start_date is not null and end_date is not null and end_date >= start_date)
  )
);
create index if not exists sr_goals_sort_idx on public.sr_goals (active, sort_order, created_at);

-- 하루 1장 기록
create table if not exists public.sr_days (
  day           date primary key,
  main_event    text not null,                       -- 주요사건(앱에서는 선택 — 비우면 앱이 채움 문자 U+200B 를 보내 채움)
  event_tags    jsonb not null default '[]'::jsonb,  -- ["법회","외출"] 등 태그 배열
  mood          text not null default '',            -- 평온 / 기쁨 / 산만 / 졸림 / 불안 / 짜증
  condition     text not null default '',            -- 좋음 / 보통 / 피곤 / 아픔
  pain_level    integer not null default 0 check (pain_level between 0 and 3),
  pain_parts    jsonb not null default '[]'::jsonb,  -- 통증 부위 배열
  med_taken     boolean not null default false,      -- 약 복용 여부
  med_memo      text not null default '',            -- 약 이름 등
  sleep_hours   numeric check (sleep_hours is null or (sleep_hours >= 0 and sleep_hours <= 24)),
  caffeine_cups integer check (caffeine_cups is null or (caffeine_cups >= 0 and caffeine_cups <= 50)),
  times         jsonb not null default '[]'::jsonb,  -- ["새벽","오전"] 복수 선택
  place         text not null default '',            -- 선원 / 집 / 이동 / 그 밖의 직접 입력
  weather       jsonb not null default '{}'::jsonb,  -- 저장 시점 날씨 스냅샷(기온·날씨·습도·미세먼지·동네)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- 목표별 그날 실제값
create table if not exists public.sr_logs (
  day      date not null references public.sr_days(day) on delete cascade,
  goal_id  text not null references public.sr_goals(id) on delete restrict,
  value    numeric not null default 0 check (value >= 0),
  primary key (day, goal_id)
);
create index if not exists sr_logs_goal_idx on public.sr_logs (goal_id);

-- ----------------------------------------------------------------------------
-- 2. 내부 도우미 함수 (sr_api 안에서만 쓰임 — 외부 실행 권한은 아래에서 회수)
-- ----------------------------------------------------------------------------
create or replace function public.sr_fail(p_message text, p_code text default 'ERR') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  raise exception using
    message = coalesce(nullif(p_message, ''), '처리하지 못했습니다.'),
    detail  = coalesce(nullif(p_code, ''), 'ERR');
end $$;

create or replace function public.sr_hash_code(p_code text, p_salt text) returns text
language sql immutable security definer set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(p_salt || ':' || coalesce(p_code, ''), 'UTF8')), 'hex');
$$;

-- jsonb 값 → boolean (없으면 null)
create or replace function public.sr_bool(p jsonb) returns boolean
language plpgsql immutable security definer set search_path = public, pg_temp as $$
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  if jsonb_typeof(p) = 'boolean' then return (p #>> '{}')::boolean; end if;
  if jsonb_typeof(p) = 'number' then return (p #>> '{}')::numeric <> 0; end if;
  if jsonb_typeof(p) = 'string' then return lower(btrim(p #>> '{}')) in ('true', 't', '1', 'yes', 'y', 'on'); end if;
  return null;
end $$;

-- jsonb 값 → 숫자 (숫자나 숫자 문자열이 아니면 null)
create or replace function public.sr_num(p jsonb) returns numeric
language plpgsql immutable security definer set search_path = public, pg_temp as $$
declare v_txt text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  if jsonb_typeof(p) = 'number' then return (p #>> '{}')::numeric; end if;
  if jsonb_typeof(p) = 'string' then
    v_txt := btrim(p #>> '{}');
    if v_txt ~ '^-?\d+(\.\d+)?$' then return v_txt::numeric; end if;
  end if;
  return null;
end $$;

-- 문자열 배열 정리(공백 제거·중복 제거·길이 제한)
create or replace function public.sr_str_array(p jsonb, p_max_items integer default 20, p_max_len integer default 30)
returns jsonb
language plpgsql immutable security definer set search_path = public, pg_temp as $$
declare v_out jsonb := '[]'::jsonb; v_txt text; v_n integer := 0;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return v_out; end if;
  for v_txt in select btrim(x.t) from jsonb_array_elements_text(p) as x(t) loop
    continue when v_txt = '';
    v_txt := left(v_txt, p_max_len);
    if not (v_out ? v_txt) then
      v_out := v_out || to_jsonb(v_txt);
      v_n := v_n + 1;
      exit when v_n >= p_max_items;
    end if;
  end loop;
  return v_out;
end $$;

-- 접속 코드 검증 (틀리면 예외 → sr_api 가 {ok:false, code:'BAD_CODE'} 로 돌려줌)
create or replace function public.sr_require_code(p_code text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_hash text; v_salt text;
begin
  select s.code_hash, s.code_salt into v_hash, v_salt from public.sr_settings s where s.id = 1;
  if coalesce(v_hash, '') = '' then
    perform public.sr_fail('아직 접속 코드가 정해지지 않았습니다.', 'NOT_SET');
  end if;
  if public.sr_hash_code(coalesce(p_code, ''), v_salt) <> v_hash then
    perform public.sr_fail('코드가 맞지 않습니다.', 'BAD_CODE');
  end if;
end $$;

create or replace function public.sr_goal_json(g public.sr_goals) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', g.id,
    'name', g.name,
    'unit', g.unit,
    'target_value', g.target_value,
    'period_type', g.period_type,
    'start_date', case when g.start_date is null then null else to_char(g.start_date, 'YYYY-MM-DD') end,
    'end_date', case when g.end_date is null then null else to_char(g.end_date, 'YYYY-MM-DD') end,
    'active', g.active,
    'sort_order', g.sort_order,
    'created_at', g.created_at,
    'updated_at', g.updated_at
  );
$$;

create or replace function public.sr_day_json(d public.sr_days) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'day', to_char(d.day, 'YYYY-MM-DD'),
    'main_event', d.main_event,
    'event_tags', d.event_tags,
    'mood', d.mood,
    'condition', d.condition,
    'pain_level', d.pain_level,
    'pain_parts', d.pain_parts,
    'med_taken', d.med_taken,
    'med_memo', d.med_memo,
    'sleep_hours', d.sleep_hours,
    'caffeine_cups', d.caffeine_cups,
    'times', d.times,
    'place', d.place,
    'weather', d.weather,
    'values', coalesce((
      select jsonb_object_agg(l.goal_id, l.value) from public.sr_logs l where l.day = d.day
    ), '{}'::jsonb),
    'created_at', d.created_at,
    'updated_at', d.updated_at
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. 쓰기·읽기 내부 처리
-- ----------------------------------------------------------------------------
create or replace function public.sr_do_bootstrap(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text := btrim(coalesce(p->>'code', ''));
  v_salt text;
  v_hash text;
  v_rows integer := 0;
begin
  if v_code !~ '^\S{4,32}$' then
    perform public.sr_fail('접속 코드는 공백 없이 4~32자로 정해 주세요.', 'VALID');
  end if;
  v_salt := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_hash := public.sr_hash_code(v_code, v_salt);
  update public.sr_settings s
     set code_hash = v_hash, code_salt = v_salt, code_updated_at = now()
   where s.id = 1 and coalesce(s.code_hash, '') = '';
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    perform public.sr_fail('이미 접속 코드가 정해져 있습니다.', 'ALREADY_SET');
  end if;
  return jsonb_build_object('configured', true);
end $$;

create or replace function public.sr_do_change_code(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text := btrim(coalesce(p->>'new_code', ''));
  v_salt text;
begin
  if v_code !~ '^\S{4,32}$' then
    perform public.sr_fail('새 접속 코드는 공백 없이 4~32자로 정해 주세요.', 'VALID');
  end if;
  v_salt := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update public.sr_settings s
     set code_hash = public.sr_hash_code(v_code, v_salt), code_salt = v_salt, code_updated_at = now()
   where s.id = 1;
  return jsonb_build_object('changed', true);
end $$;

create or replace function public.sr_upsert_goal(p jsonb) returns public.sr_goals
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id     text := btrim(coalesce(p->>'id', ''));
  v_name   text := btrim(coalesce(p->>'name', ''));
  v_unit   text := btrim(coalesce(p->>'unit', ''));
  v_target numeric := public.sr_num(p->'target_value');
  v_type   text := coalesce(nullif(btrim(coalesce(p->>'period_type', '')), ''), 'daily');
  v_start  date;
  v_end    date;
  v_sort   integer;
  v_row    public.sr_goals;
begin
  if v_name = '' then perform public.sr_fail('목표 이름을 적어 주세요.', 'VALID'); end if;
  v_name := left(v_name, 24);
  v_unit := left(v_unit, 8);
  if v_target is null or v_target <= 0 then
    perform public.sr_fail('목표값은 0보다 큰 숫자로 적어 주세요.', 'VALID');
  end if;
  if v_target > 1000000 then perform public.sr_fail('목표값이 너무 큽니다.', 'VALID'); end if;

  if v_type = 'range' then
    if coalesce(p->>'start_date', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p->>'end_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      perform public.sr_fail('기간의 시작일과 종료일을 날짜로 적어 주세요.', 'VALID');
    end if;
    begin
      v_start := (p->>'start_date')::date;
      v_end := (p->>'end_date')::date;
    exception when others then
      perform public.sr_fail('기간의 시작일과 종료일을 날짜로 적어 주세요.', 'VALID');
    end;
    if v_end < v_start then perform public.sr_fail('종료일은 시작일보다 앞설 수 없습니다.', 'VALID'); end if;
    if v_end - v_start > 3660 then perform public.sr_fail('기간이 너무 깁니다.', 'VALID'); end if;
  elsif v_type = 'daily' then
    v_start := null;
    v_end := null;
  else
    perform public.sr_fail('기간 유형이 올바르지 않습니다.', 'VALID');
  end if;

  if v_id = '' then
    v_id := 'g_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  elsif v_id !~ '^[A-Za-z0-9_-]{1,40}$' then
    perform public.sr_fail('목표 식별자가 올바르지 않습니다.', 'VALID');
  end if;

  select * into v_row from public.sr_goals g where g.id = v_id for update;
  if found then
    update public.sr_goals g
       set name = v_name,
           unit = v_unit,
           target_value = v_target,
           period_type = v_type,
           start_date = v_start,
           end_date = v_end,
           active = case when p ? 'active' then coalesce(public.sr_bool(p->'active'), g.active) else g.active end,
           updated_at = now()
     where g.id = v_id
     returning * into v_row;
  else
    v_sort := case when coalesce(p->>'sort_order', '') ~ '^-?\d+$' then (p->>'sort_order')::integer
                   else (select coalesce(max(sort_order), 0) + 1 from public.sr_goals) end;
    insert into public.sr_goals (id, name, unit, target_value, period_type, start_date, end_date, active, sort_order)
    values (v_id, v_name, v_unit, v_target, v_type, v_start, v_end, coalesce(public.sr_bool(p->'active'), true), v_sort)
    returning * into v_row;
  end if;
  return v_row;
end $$;

create or replace function public.sr_do_set_goal_active(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text := btrim(coalesce(p->>'id', ''));
  v_active boolean := coalesce(public.sr_bool(p->'active'), false);
  v_row public.sr_goals;
begin
  update public.sr_goals g
     set active = v_active, updated_at = now()
   where g.id = v_id
   returning * into v_row;
  if not found then perform public.sr_fail('목표를 찾을 수 없습니다.', 'NOT_FOUND'); end if;
  return jsonb_build_object('goal', public.sr_goal_json(v_row));
end $$;

create or replace function public.sr_upsert_day(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day_text text := btrim(coalesce(p->>'day', ''));
  v_day      date;
  e          jsonb := coalesce(p->'entry', '{}'::jsonb);
  v_event    text;
  v_mood     text;
  v_cond     text;
  v_level    integer;
  v_sleep    numeric;
  v_caff     integer;
  v_n        numeric;
  v_memo     text;
  v_place    text;
  v_weather  jsonb;
  v_tags     jsonb;
  v_parts    jsonb;
  v_times    jsonb;
  v_key      text;
  v_val      jsonb;
  v_valnum   numeric;
  v_row      public.sr_days;
begin
  if v_day_text !~ '^\d{4}-\d{2}-\d{2}$' then
    perform public.sr_fail('날짜 형식이 올바르지 않습니다.', 'VALID');
  end if;
  begin
    v_day := v_day_text::date;
  exception when others then
    perform public.sr_fail('날짜 형식이 올바르지 않습니다.', 'VALID');
  end;
  if v_day < date '2020-01-01' or v_day > date '2100-12-31' then
    perform public.sr_fail('날짜 범위가 올바르지 않습니다.', 'VALID');
  end if;
  if jsonb_typeof(e) <> 'object' then
    perform public.sr_fail('기록 내용이 올바르지 않습니다.', 'VALID');
  end if;

  -- 주요사건은 앱에서 선택 항목이다. 앱은 빈 값을 U+200B(제로 폭 공백)로 채워 보내므로
  -- PostgreSQL btrim(공백만 지움)을 통과한다. (v21부터 빈 주요사건 검사 없음)
  v_event := btrim(left(coalesce(e->>'main_event', ''), 2000));

  v_mood := btrim(coalesce(e->>'mood', ''));
  if v_mood <> '' and v_mood not in ('평온', '기쁨', '산만', '졸림', '불안', '짜증') then
    perform public.sr_fail('기분 값이 올바르지 않습니다.', 'VALID');
  end if;
  v_cond := btrim(coalesce(e->>'condition', ''));
  if v_cond <> '' and v_cond not in ('좋음', '보통', '피곤', '아픔') then
    perform public.sr_fail('컨디션 값이 올바르지 않습니다.', 'VALID');
  end if;

  v_n := public.sr_num(e->'pain_level');
  v_level := coalesce(v_n, 0)::integer;
  if v_level < 0 or v_level > 3 then
    perform public.sr_fail('통증 강도는 0~3 중 하나입니다.', 'VALID');
  end if;

  if nullif(btrim(coalesce(e->>'sleep_hours', '')), '') is not null then
    v_sleep := public.sr_num(e->'sleep_hours');
    if v_sleep is null then perform public.sr_fail('수면 시간은 숫자로 적어 주세요.', 'VALID'); end if;
    if v_sleep < 0 or v_sleep > 24 then perform public.sr_fail('수면 시간은 0~24 사이여야 합니다.', 'VALID'); end if;
  end if;

  if nullif(btrim(coalesce(e->>'caffeine_cups', '')), '') is not null then
    v_n := public.sr_num(e->'caffeine_cups');
    if v_n is null or v_n < 0 or v_n > 50 or v_n <> floor(v_n) then
      perform public.sr_fail('카페인 잔 수는 0 이상의 정수로 적어 주세요.', 'VALID');
    end if;
    v_caff := v_n::integer;
  end if;

  v_memo := btrim(left(coalesce(e->>'med_memo', ''), 300));
  v_place := btrim(left(coalesce(e->>'place', ''), 40));
  v_weather := case when jsonb_typeof(e->'weather') = 'object' then e->'weather' else '{}'::jsonb end;
  if length(v_weather::text) > 4000 then v_weather := '{}'::jsonb; end if;

  v_tags := public.sr_str_array(e->'event_tags', 12, 16);
  v_parts := public.sr_str_array(e->'pain_parts', 10, 20);
  select coalesce(jsonb_agg(distinct x.t), '[]'::jsonb) into v_times
    from jsonb_array_elements_text(
      case when jsonb_typeof(e->'times') = 'array' then e->'times' else '[]'::jsonb end
    ) as x(t)
   where x.t in ('새벽', '오전', '오후', '저녁', '밤');

  insert into public.sr_days (day, main_event, event_tags, mood, condition, pain_level, pain_parts,
      med_taken, med_memo, sleep_hours, caffeine_cups, times, place, weather, created_at, updated_at)
  values (v_day, v_event, v_tags, v_mood, v_cond, v_level, v_parts,
      coalesce(public.sr_bool(e->'med_taken'), false), v_memo, v_sleep, v_caff, v_times, v_place, v_weather, now(), now())
  on conflict (day) do update set
      main_event = excluded.main_event,
      event_tags = excluded.event_tags,
      mood = excluded.mood,
      condition = excluded.condition,
      pain_level = excluded.pain_level,
      pain_parts = excluded.pain_parts,
      med_taken = excluded.med_taken,
      med_memo = excluded.med_memo,
      sleep_hours = excluded.sleep_hours,
      caffeine_cups = excluded.caffeine_cups,
      times = excluded.times,
      place = excluded.place,
      weather = excluded.weather,
      updated_at = now()
  returning * into v_row;

  -- 그날의 목표 실제값은 통째로 바꿔 쓴다(있는 목표 id 만 반영).
  delete from public.sr_logs l where l.day = v_day;
  if p ? 'values' and jsonb_typeof(p->'values') = 'object' then
    for v_key, v_val in select key, value from jsonb_each(p->'values') loop
      v_valnum := public.sr_num(v_val);
      if v_valnum is not null then
        if v_valnum < 0 then perform public.sr_fail('실적 값은 0 이상이어야 합니다.', 'VALID'); end if;
        if v_valnum > 1000000 then v_valnum := 1000000; end if;
        insert into public.sr_logs (day, goal_id, value)
        select v_day, g.id, v_valnum from public.sr_goals g where g.id = v_key
        on conflict (day, goal_id) do update set value = excluded.value;
      end if;
    end loop;
  end if;

  return public.sr_day_json(v_row);
end $$;

create or replace function public.sr_do_delete_day(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day_text text := btrim(coalesce(p->>'day', ''));
  v_day date;
begin
  if v_day_text !~ '^\d{4}-\d{2}-\d{2}$' then perform public.sr_fail('날짜 형식이 올바르지 않습니다.', 'VALID'); end if;
  begin
    v_day := v_day_text::date;
  exception when others then
    perform public.sr_fail('날짜 형식이 올바르지 않습니다.', 'VALID');
  end;
  delete from public.sr_days d where d.day = v_day;
  return jsonb_build_object('day', to_char(v_day, 'YYYY-MM-DD'), 'deleted', true);
end $$;

create or replace function public.sr_do_load() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return jsonb_build_object(
    'goals', coalesce((
      select jsonb_agg(public.sr_goal_json(g) order by g.sort_order, g.created_at, g.id)
      from public.sr_goals g
    ), '[]'::jsonb),
    'days', coalesce((
      select jsonb_agg(public.sr_day_json(d) order by d.day)
      from public.sr_days d
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.sr_do_import_all(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_g jsonb;
  v_d jsonb;
  v_gc integer := 0;
  v_dc integer := 0;
begin
  if jsonb_typeof(p->'goals') <> 'array' or jsonb_typeof(p->'days') <> 'array' then
    perform public.sr_fail('백업 파일 형식이 올바르지 않습니다.', 'VALID');
  end if;
  if jsonb_array_length(p->'goals') > 300 then perform public.sr_fail('목표가 너무 많습니다.', 'VALID'); end if;
  if jsonb_array_length(p->'days') > 5000 then perform public.sr_fail('기록이 너무 많습니다.', 'VALID'); end if;

  delete from public.sr_logs;
  delete from public.sr_days;
  delete from public.sr_goals;

  for v_g in select x.value from jsonb_array_elements(p->'goals') as x(value) loop
    perform public.sr_upsert_goal(v_g);
    v_gc := v_gc + 1;
  end loop;
  for v_d in select x.value from jsonb_array_elements(p->'days') as x(value) loop
    if jsonb_typeof(v_d) = 'object' and coalesce(v_d->>'day', '') <> '' then
      perform public.sr_upsert_day(jsonb_build_object(
        'day', v_d->>'day',
        'entry', v_d - 'day' - 'values' - 'created_at' - 'updated_at',
        'values', coalesce(v_d->'values', '{}'::jsonb)
      ));
      v_dc := v_dc + 1;
    end if;
  end loop;
  return jsonb_build_object('goals', v_gc, 'days', v_dc);
end $$;

-- ----------------------------------------------------------------------------
-- 4. 단일 진입점 RPC — public.sr_api(p_code, p_action, p_payload)
-- ----------------------------------------------------------------------------
create or replace function public.sr_api(p_code text, p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_action text := coalesce(btrim(p_action), '');
  p jsonb := case when jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) = 'object'
                  then coalesce(p_payload, '{}'::jsonb) else '{}'::jsonb end;
  res jsonb;
  v_msg text;
  v_detail text;
begin
  if v_action not in (
    'status', 'bootstrap', 'verify', 'load', 'save_day', 'delete_day',
    'save_goal', 'set_goal_active', 'change_code', 'import_all'
  ) then
    return jsonb_build_object('ok', false, 'code', 'ACTION', 'message', '알 수 없는 요청입니다.');
  end if;

  begin
    if v_action = 'status' then
      res := jsonb_build_object('configured',
        exists (select 1 from public.sr_settings s where s.id = 1 and coalesce(s.code_hash, '') <> ''));
    elsif v_action = 'bootstrap' then
      res := public.sr_do_bootstrap(p);
    else
      perform public.sr_require_code(p_code);
      res := case v_action
        when 'verify'          then jsonb_build_object('verified', true)
        when 'load'            then public.sr_do_load()
        when 'save_day'        then jsonb_build_object('day', public.sr_upsert_day(p))
        when 'delete_day'      then public.sr_do_delete_day(p)
        when 'save_goal'       then jsonb_build_object('goal', public.sr_goal_json(public.sr_upsert_goal(coalesce(p->'goal', '{}'::jsonb))))
        when 'set_goal_active' then public.sr_do_set_goal_active(p)
        when 'change_code'     then public.sr_do_change_code(p)
        when 'import_all'      then public.sr_do_import_all(p)
      end;
    end if;
    return jsonb_build_object('ok', true) || coalesce(res, '{}'::jsonb);
  exception when others then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    return jsonb_build_object(
      'ok', false,
      'code', coalesce(nullif(v_detail, ''), 'ERR'),
      'message', coalesce(nullif(v_msg, ''), '처리하지 못했습니다.'));
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 5. 잠금: RLS 켜기 + 외부 직접 접근 차단 + sr_api 만 열기
--    (bea_* 표·함수에는 손대지 않는다)
-- ----------------------------------------------------------------------------
alter table public.sr_settings enable row level security;
alter table public.sr_goals    enable row level security;
alter table public.sr_days     enable row level security;
alter table public.sr_logs     enable row level security;

revoke all on table public.sr_settings, public.sr_goals, public.sr_days, public.sr_logs
  from public, anon, authenticated;

revoke all on function public.sr_api(text, text, jsonb) from public;
grant execute on function public.sr_api(text, text, jsonb) to anon, authenticated;

-- 내부 함수(sr_fail, sr_hash_code, sr_upsert_day …)는 sr_api 안에서만 쓰이고
-- 외부에서는 직접 부를 수 없게 한다.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'sr\_%' and p.proname <> 'sr_api'
  loop
    execute 'revoke all on function ' || r.sig || ' from public, anon, authenticated';
  end loop;
end $$;

commit;
