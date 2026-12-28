// 수행기록 — 연동 설정
//
// 아래 두 값이 모두 비어 있으면 이 브라우저(localStorage)에만 저장하는
// '데모(체험) 모드'로 동작합니다. 화면 위쪽에 「데모 데이터」 표시가 뜹니다.
//
// Supabase에 연결하려면:
//   1) Supabase Dashboard → SQL Editor 에서 supabase/schema.sql 전체를 실행
//   2) 아래 두 값을 채우고 다시 올리기 (기존 비로자나 교육신청앱과 같은 프로젝트,
//      표·함수는 모두 sr_* 로 새로 만들어 완전히 분리되어 있습니다)
//
// · SUPABASE_KEY 에 넣는 것은 브라우저에 공개해도 되는 publishable(anon) 키입니다.
//   service_role 키나 DB 비밀번호 같은 비밀 값은 절대 여기에 적지 마세요.
//
// 예)
//   SUPABASE_URL: 'https://pjdkywfchwyxtsdepglb.supabase.co',
//   SUPABASE_KEY: 'sb_publishable_...'

window.SR_CONFIG = {
  SUPABASE_URL: 'https://pjdkywfchwyxtsdepglb.supabase.co',
  SUPABASE_KEY: 'sb_publishable_6TDIhK6-3NI0ITlTb5aJUg_Fo3TxFgA'
};
