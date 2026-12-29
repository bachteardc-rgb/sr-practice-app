-- ============================================================================
--  수행일지 v2 — Supabase(PostgreSQL) 마이그레이션 SQL
--  (기존 supabase/schema.sql 위에 이어서 한 번 실행)
-- ----------------------------------------------------------------------------
--  · 새 표 3개만 추가합니다:
--      sr_prayer_families (축원 가족) / sr_prayer_people (생존·영가 구성원)
--      sr_chant_logs (독송 단계 완료 기록)
--  · 기존 sr_settings / sr_goals / sr_days / sr_logs 의 표·자료·구조는 그대로 둡니다.
--  · bea_* (비로자나 교육신청앱)·teh_* 등 다른 앱의 표·함수에는 손대지 않습니다.
--  · sr_do_load() 와 sr_api() 를 CREATE OR REPLACE 로 확장해
--      기존 요청 10가지(status·bootstrap·verify·load·save_day·delete_day·
--      save_goal·set_goal_active·change_code·import_all)는 100% 그대로 두고
--      새 요청 5가지(save_chant·save_prayer_family·delete_prayer_family·
--      save_prayer_person·delete_prayer_person)를 더합니다.
--  · 새 표 3개도 RLS 켜기 + 외부 권한 회수 → 외부에는 sr_api() 한 곳만 열립니다.
--  · 반복 실행해도 안전합니다(표는 if not exists, 함수는 create or replace).
--  · 데이터 시드는 넣지 않습니다(사용자 실제 이름·기일이 들어갈 표).
--  · 비밀값(service_role 키·DB 비밀번호·접속 코드)은 이 파일에 없습니다.
--
--  실행 방법
--    Supabase Dashboard → SQL Editor → 이 파일 전체를 붙여 넣고 Run.
--    실행 전에 앱은 이미 새 코드로 배포되어도 안전합니다:
--    이 SQL 전에는 앱이 새 기능(독송·축원)을 이 기기에만 저장하고
--    「DB 업데이트 필요 (로컬 저장 중)」 안내를 띄우며, 기존 일지 동기화는 그대로 됩니다.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. 새 표 3개
-- ----------------------------------------------------------------------------

-- 축원 가족(세대) — 독송 「축원」 탭의 큰 글씨 축원카드 단위
create table if not exists public.sr_prayer_families (
  id           text primary key,                     -- pf_ + 무작위 12자리
  family_name  text not null,                        -- 가족 이름 (예: 김선주 가족)
  dharma_name  text not null default '',             -- 대표 법명(선택)
  pray_type    text not null default '생존축원'
               check (pray_type in ('생존축원', '영가축원', '복합')),
  wish_text    text not null default '',             -- 축원 내용·소원
  address      text not null default '',             -- 주소(선택, 축원카드에는 표시 안 함)
  memo         text not null default '',
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists sr_prayer_families_sort_idx
  on public.sr_prayer_families (is_active, sort_order, created_at);

-- 축원 가족 구성원 — 생존(alive) 또는 영가(memorial, 기일 포함)
create table if not exists public.sr_prayer_people (
  id           text primary key,                     -- pp_ + 무작위 12자리
  family_id    text not null references public.sr_prayer_families(id) on delete cascade,
  kind         text not null default 'alive' check (kind in ('alive', 'memorial')),
  relation     text not null default '',             -- 관계 (본인·배우자·어머니·할머니 …)
  name         text not null,
  dharma_name  text not null default '',
  lunar_solar  text not null default 'lunar' check (lunar_solar in ('lunar', 'solar')),
  birth_or_memorial_month integer check (birth_or_memorial_month is null or (birth_or_memorial_month between 1 and 12)),
  birth_or_memorial_day   integer check (birth_or_memorial_day is null or (birth_or_memorial_day between 1 and 31)),
  is_leap      boolean not null default false,       -- 음력 윤달
  memo         text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists sr_prayer_people_family_idx
  on public.sr_prayer_people (family_id);

-- 독송 단계 완료 기록 — 완료한 것만 한 줄. 취소하면 그 줄을 지운다.
--   stage: sangui(삼귀의) / ogye(오계) / mn10(대념처경) / chuwon(축원) / balwon(발원)
--          chuwon_fam:<가족id> = 그 가족 축원카드 「축원 완료」
create table if not exists public.sr_chant_logs (
  day        date not null,
  stage      text not null check (length(stage) between 1 and 60),
  done_at    timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (day, stage)
);
create index if not exists sr_chant_logs_day_idx on public.sr_chant_logs (day);

-- ----------------------------------------------------------------------------
-- 2. JSON 도우미 (sr_api 안에서만 쓰임)
-- ----------------------------------------------------------------------------
create or replace function public.sr_prayer_family_json(f public.sr_prayer_families) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', f.id,
    'family_name', f.family_name,
    'dharma_name', f.dharma_name,
    'pray_type', f.pray_type,
    'wish_text', f.wish_text,
    'address', f.address,
    'memo', f.memo,
    'sort_order', f.sort_order,
    'is_active', f.is_active,
    'created_at', f.created_at,
    'updated_at', f.updated_at
  );
$$;

create or replace function public.sr_prayer_person_json(p public.sr_prayer_people) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', p.id,
    'family_id', p.family_id,
    'kind', p.kind,
    'relation', p.relation,
    'name', p.name,
    'dharma_name', p.dharma_name,
    'lunar_solar', p.lunar_solar,
    'birth_or_memorial_month', p.birth_or_memorial_month,
    'birth_or_memorial_day', p.birth_or_memorial_day,
    'is_leap', p.is_leap,
    'memo', p.memo,
    'created_at', p.created_at,
    'updated_at', p.updated_at
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. 쓰기 처리 (새 기능)
-- ----------------------------------------------------------------------------
create or replace function public.sr_upsert_prayer_family(p jsonb) returns public.sr_prayer_families
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id     text := btrim(coalesce(p->>'id', ''));
  v_name   text := btrim(coalesce(p->>'family_name', ''));
  v_type   text := coalesce(nullif(btrim(coalesce(p->>'pray_type', '')), ''), '생존축원');
  v_sort   integer;
  v_row    public.sr_prayer_families;
begin
  v_name := left(v_name, 40);
  if v_name = '' then perform public.sr_fail('가족 이름을 적어 주세요.', 'VALID'); end if;
  if v_type not in ('생존축원', '영가축원', '복합') then
    perform public.sr_fail('축원 종류가 올바르지 않습니다.', 'VALID');
  end if;

  if v_id = '' then
    v_id := 'pf_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  elsif v_id !~ '^[A-Za-z0-9_:-]{1,40}$' then
    perform public.sr_fail('축원 가족 식별자가 올바르지 않습니다.', 'VALID');
  end if;

  select * into v_row from public.sr_prayer_families f where f.id = v_id for update;
  if found then
    update public.sr_prayer_families f
       set family_name = v_name,
           dharma_name = left(btrim(coalesce(p->>'dharma_name', f.dharma_name)), 30),
           pray_type = v_type,
           wish_text = left(btrim(coalesce(p->>'wish_text', f.wish_text)), 1000),
           address = left(btrim(coalesce(p->>'address', f.address)), 100),
           memo = left(btrim(coalesce(p->>'memo', f.memo)), 200),
           is_active = case when p ? 'is_active' then coalesce(public.sr_bool(p->'is_active'), f.is_active) else f.is_active end,
           updated_at = now()
     where f.id = v_id
     returning * into v_row;
  else
    v_sort := case when coalesce(p->>'sort_order', '') ~ '^-?\d+$' then (p->>'sort_order')::integer
                   else (select coalesce(max(sort_order), 0) + 1 from public.sr_prayer_families) end;
    insert into public.sr_prayer_families
      (id, family_name, dharma_name, pray_type, wish_text, address, memo, sort_order, is_active)
    values
      (v_id, v_name, left(btrim(coalesce(p->>'dharma_name', '')), 30), v_type,
       left(btrim(coalesce(p->>'wish_text', '')), 1000),
       left(btrim(coalesce(p->>'address', '')), 100),
       left(btrim(coalesce(p->>'memo', '')), 200),
       v_sort, coalesce(public.sr_bool(p->'is_active'), true))
    returning * into v_row;
  end if;
  return v_row;
end $$;

create or replace function public.sr_do_delete_prayer_family(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text := btrim(coalesce(p->>'id', ''));
begin
  if v_id = '' then perform public.sr_fail('지울 축원 가족을 찾을 수 없습니다.', 'VALID'); end if;
  -- 구성원(sr_prayer_people)은 on delete cascade 로 함께 지워진다
  delete from public.sr_prayer_families f where f.id = v_id;
  return jsonb_build_object('id', v_id, 'deleted', true);
end $$;

create or replace function public.sr_upsert_prayer_person(p jsonb) returns public.sr_prayer_people
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id     text := btrim(coalesce(p->>'id', ''));
  v_fam    text := btrim(coalesce(p->>'family_id', ''));
  v_kind   text := coalesce(nullif(btrim(coalesce(p->>'kind', '')), ''), 'alive');
  v_name   text := btrim(coalesce(p->>'name', ''));
  v_ls     text := coalesce(nullif(btrim(coalesce(p->>'lunar_solar', '')), ''), 'lunar');
  v_month  integer;
  v_day    integer;
  v_n      numeric;
  v_leap   boolean;
  v_row    public.sr_prayer_people;
begin
  if v_fam = '' then perform public.sr_fail('축원 가족을 먼저 정해 주세요.', 'VALID'); end if;
  if not exists (select 1 from public.sr_prayer_families f where f.id = v_fam) then
    perform public.sr_fail('축원 가족을 찾을 수 없습니다.', 'NOT_FOUND');
  end if;
  if v_kind not in ('alive', 'memorial') then
    perform public.sr_fail('구분은 생존(alive) 또는 영가(memorial)입니다.', 'VALID');
  end if;
  if v_ls not in ('lunar', 'solar') then
    perform public.sr_fail('음력/양력 구분이 올바르지 않습니다.', 'VALID');
  end if;
  v_name := left(v_name, 30);
  if v_name = '' then perform public.sr_fail('이름을 적어 주세요.', 'VALID'); end if;

  if nullif(btrim(coalesce(p->>'birth_or_memorial_month', '')), '') is not null then
    v_n := public.sr_num(p->'birth_or_memorial_month');
    if v_n is null or v_n <> floor(v_n) or v_n < 1 or v_n > 12 then
      perform public.sr_fail('월은 1~12 사이 숫자로 적어 주세요.', 'VALID');
    end if;
    v_month := v_n::integer;
  end if;
  if nullif(btrim(coalesce(p->>'birth_or_memorial_day', '')), '') is not null then
    v_n := public.sr_num(p->'birth_or_memorial_day');
    if v_n is null or v_n <> floor(v_n) or v_n < 1 or v_n > 31 then
      perform public.sr_fail('일은 1~31 사이 숫자로 적어 주세요.', 'VALID');
    end if;
    v_day := v_n::integer;
  end if;
  if (v_month is null) <> (v_day is null) then
    perform public.sr_fail('월과 일을 함께 적어 주세요.', 'VALID');
  end if;
  if v_month is not null and v_day is not null then
    if v_ls = 'lunar' and v_day > 30 then
      perform public.sr_fail('음력 날짜는 1~30일 사이여야 합니다.', 'VALID');
    end if;
    if v_ls = 'solar' and v_day > (array[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])[v_month] then
      perform public.sr_fail('날짜가 올바르지 않습니다.', 'VALID');
    end if;
  end if;
  v_leap := case when v_ls = 'lunar' then coalesce(public.sr_bool(p->'is_leap'), false) else false end;

  if v_id = '' then
    v_id := 'pp_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  elsif v_id !~ '^[A-Za-z0-9_:-]{1,40}$' then
    perform public.sr_fail('구성원 식별자가 올바르지 않습니다.', 'VALID');
  end if;

  select * into v_row from public.sr_prayer_people pp where pp.id = v_id for update;
  if found then
    update public.sr_prayer_people pp
       set family_id = v_fam,
           kind = v_kind,
           relation = left(btrim(coalesce(p->>'relation', pp.relation)), 20),
           name = v_name,
           dharma_name = left(btrim(coalesce(p->>'dharma_name', pp.dharma_name)), 30),
           lunar_solar = v_ls,
           birth_or_memorial_month = v_month,
           birth_or_memorial_day = v_day,
           is_leap = v_leap,
           memo = left(btrim(coalesce(p->>'memo', pp.memo)), 200),
           updated_at = now()
     where pp.id = v_id
     returning * into v_row;
  else
    insert into public.sr_prayer_people
      (id, family_id, kind, relation, name, dharma_name, lunar_solar, birth_or_memorial_month, birth_or_memorial_day, is_leap, memo)
    values
      (v_id, v_fam, v_kind, left(btrim(coalesce(p->>'relation', '')), 20), v_name,
       left(btrim(coalesce(p->>'dharma_name', '')), 30), v_ls, v_month, v_day, v_leap,
       left(btrim(coalesce(p->>'memo', '')), 200))
    returning * into v_row;
  end if;
  return v_row;
end $$;

create or replace function public.sr_do_delete_prayer_person(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text := btrim(coalesce(p->>'id', ''));
begin
  if v_id = '' then perform public.sr_fail('지울 구성원을 찾을 수 없습니다.', 'VALID'); end if;
  delete from public.sr_prayer_people pp where pp.id = v_id;
  return jsonb_build_object('id', v_id, 'deleted', true);
end $$;

create or replace function public.sr_do_save_chant(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day_text text := btrim(coalesce(p->>'day', ''));
  v_day      date;
  v_stage    text := btrim(coalesce(p->>'stage', ''));
  v_done     boolean := coalesce(public.sr_bool(p->'done'), true);
  v_at       timestamptz := now();
  v_at_text  text;
  v_row      public.sr_chant_logs;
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
  v_stage := left(v_stage, 60);
  if v_stage = '' then perform public.sr_fail('독송 단계가 올바르지 않습니다.', 'VALID'); end if;

  if v_done then
    v_at_text := btrim(coalesce(p->>'done_at', ''));
    if v_at_text <> '' then
      begin
        v_at := v_at_text::timestamptz;
      exception when others then
        v_at := now();
      end;
    end if;
    insert into public.sr_chant_logs (day, stage, done_at, updated_at)
    values (v_day, v_stage, v_at, now())
    on conflict (day, stage) do update set
      done_at = excluded.done_at,
      updated_at = now()
    returning * into v_row;
    return jsonb_build_object(
      'day', to_char(v_day, 'YYYY-MM-DD'),
      'stage', v_stage,
      'done', true,
      'done_at', v_row.done_at
    );
  else
    delete from public.sr_chant_logs c where c.day = v_day and c.stage = v_stage;
    return jsonb_build_object('day', to_char(v_day, 'YYYY-MM-DD'), 'stage', v_stage, 'done', false);
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4. 불러오기 확장 — 기존 goals·days 는 그대로, 새 세 목록을 더해 돌려준다
-- ----------------------------------------------------------------------------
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
    ), '[]'::jsonb),
    'chant_logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', to_char(c.day, 'YYYY-MM-DD'),
        'stage', c.stage,
        'done_at', c.done_at
      ) order by c.day, c.stage)
      from public.sr_chant_logs c
    ), '[]'::jsonb),
    'prayer_families', coalesce((
      select jsonb_agg(public.sr_prayer_family_json(f) order by f.sort_order, f.created_at, f.id)
      from public.sr_prayer_families f
    ), '[]'::jsonb),
    'prayer_people', coalesce((
      select jsonb_agg(public.sr_prayer_person_json(pp) order by pp.family_id, pp.created_at, pp.id)
      from public.sr_prayer_people pp
    ), '[]'::jsonb)
  );
end $$;

-- ----------------------------------------------------------------------------
-- 5. 단일 진입점 RPC 확장 — public.sr_api(p_code, p_action, p_payload)
--    기존 10가지 요청은 글자 하나 바꾸지 않고 그대로 보존, 새 5가지 요청 추가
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
    'save_goal', 'set_goal_active', 'change_code', 'import_all',
    'save_chant', 'save_prayer_family', 'delete_prayer_family',
    'save_prayer_person', 'delete_prayer_person'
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
        when 'save_chant'      then public.sr_do_save_chant(p)
        when 'save_prayer_family'   then jsonb_build_object('family', public.sr_prayer_family_json(public.sr_upsert_prayer_family(coalesce(p->'family', '{}'::jsonb))))
        when 'delete_prayer_family' then public.sr_do_delete_prayer_family(p)
        when 'save_prayer_person'   then jsonb_build_object('person', public.sr_prayer_person_json(public.sr_upsert_prayer_person(coalesce(p->'person', '{}'::jsonb))))
        when 'delete_prayer_person' then public.sr_do_delete_prayer_person(p)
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
-- 6. 잠금: 새 표 3개 RLS 켜기 + 외부 직접 접근 차단 + sr_api 만 열기
--    (기존 sr_* 4표와 bea_* 표·함수에는 손대지 않는다)
-- ----------------------------------------------------------------------------
alter table public.sr_prayer_families enable row level security;
alter table public.sr_prayer_people   enable row level security;
alter table public.sr_chant_logs      enable row level security;

revoke all on table public.sr_prayer_families, public.sr_prayer_people, public.sr_chant_logs
  from public, anon, authenticated;

revoke all on function public.sr_api(text, text, jsonb) from public;
grant execute on function public.sr_api(text, text, jsonb) to anon, authenticated;

-- 내부 함수(sr_* 전체, sr_api 제외)는 sr_api 안에서만 쓰이고 외부에서는 직접 부를 수 없게 한다.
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
