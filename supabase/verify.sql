-- ============================================================================
--  수행기록 sr_* 적용 확인 (읽기 전용 · 아무것도 바꾸지 않음)
--  Supabase Dashboard → SQL Editor 에 붙여 넣고 Run → 결과를 CSV로 내려받아 확인.
--  · sr_table    : sr_* 표 4개와 RLS 켜짐 여부
--  · sr_fn       : sr_api 함수 + anon/authenticated 실행 권한·인자
--  · sr_settings : 행 수(1) · 접속 코드가 정해진 행 수(configured_rows, 0이어야 정상)
--  · sr_rows     : sr_goals / sr_days / sr_logs 행 수 (새 표라 0/0/0에서 시작)
--  · keep_count  : 기존 bea_* · teh_* 표의 정확한 행 수 (SQL 적용 전후 비교용)
-- ============================================================================
select 'sr_table' as kind, c.relname as name, c.relrowsecurity::text as info
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'sr\_%'
union all
select 'sr_fn', p.proname,
       'anon=' || has_function_privilege('anon', p.oid, 'execute')::text
       || ' auth=' || has_function_privilege('authenticated', p.oid, 'execute')::text
       || ' args=' || pg_get_function_identity_arguments(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'sr_api'
union all
select 'sr_settings', count(*)::text,
       'configured_rows=' || (count(*) filter (where coalesce(code_hash, '') <> ''))::text
from public.sr_settings
union all
select 'sr_rows', 'goals/days/logs',
       (select count(*) from public.sr_goals)::text || '/' || (select count(*) from public.sr_days)::text || '/' || (select count(*) from public.sr_logs)::text
union all
select 'keep_count', table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE'
  and (table_name like 'bea\_%' or table_name like 'teh\_%')
order by 1, 2;
