# 수행일지 (구 수행기록) — 개인용 수행일지 웹앱

하루 한 장씩 수행·목표·기분·몸 상태·수면·시간대·장소·날씨를 남기고, 달성률과 요인별 경향을 돌아보는 1인 전용 모바일 웹앱입니다.
(선주 관장 개인용 · 외부 라이브러리·CDN 없음 · 바닐라 HTML/CSS/JS · 연한 초록(세이지) 톤)

- **라이브**: https://bachteardc-rgb.github.io/sr-practice-app/?v=18
- **저장소**: https://github.com/bachteardc-rgb/sr-practice-app (public, GitHub Pages `main` 루트)
- **백엔드**: Supabase `pjdkywfchwyxtsdepglb` 프로젝트의 `sr_*` 표 4개 + `public.sr_api` RPC (다른 `bea_*`·`teh_*` 표는 건드리지 않음)

## v18 추가 (2026-12-30)

- **배변 상태 5단계**: `일지 → 기록`의 `붓기 정도` 아래에 `없음 · 딱딱 · 양호 · 무름 · 설사`(브리스톨 대변 척도 단순화, 왼쪽→오른쪽 순서 고정) 칩을 둔다. 칩마다 색상 점으로 구분하고 이모지는 쓰지 않는다. 칩을 고르고 `저장`을 누를 때 기존 `sr_chant_logs` 표의 숨김 표식 `__bowel_none`·`__bowel_hard`·`__bowel_ok`·`__bowel_soft`·`__bowel_diarrhea` 중 1개로 함께 저장하며, 이미 고른 칩을 다시 누르면 해제(`null`)된다. 표식이 없는 날은 **미기록**이고, `없음`을 직접 누른 날만 `__bowel_none`이 된다. 임시 초안에도 `bowel` 값이 함께 남는다.
- **표시**: `오늘` 일지 요약과 `달력` 날짜 상세의 `붓기` 아래에 배변이 기록된 날만 `배변` 줄(`없음·딱딱·양호·무름·설사` 색상 배지)을 보여 준다. 달력 칸 마커는 추가하지 않는다.
- **분석**: 영향 큰 요인·조건별 달성률에 16번째 요인 `배변 상태`, 피어슨 r에 `장 불편도(0~2)`(양호 0 · 딱딱/무름/단독 없음 1 · 설사/연속 없음 2, 미기록은 제외)를 더하고, `주기별 비교 분석` 아래에 `장·배변 상태 분석` 카드(기록 일수·양호 %·현재/최장 연속 없음, 5단계 건수, 상태별 평균 달성률·통증·붓기·수면, 주기 2회 이상이면 `주기 중·주기 전 7일·평소`별 양호·딱딱·무름·설사·없음 건수)를 추가한다.
- **분리**: `__bowel_*` 표식은 독송 5단계 집계(오늘 독송 0/5)·독송 통계·사건 태그·축원 CSV·`sr_days`·달성률 계산과 완전히 분리된다. 분석용 사본(`_bowel_status`, `_bowel_discomfort`)만 계산에 쓰고 원본 `state.days`는 건드리지 않는다.

## v17 추가 (2026-12-30)

- **주기**: `일지 → 기록`의 「주기 기록」 버튼 또는 `달력` 날짜 상세의 「주기 기록」 버튼으로 그날을 주기로 표시한다(다시 누르면 해제). 기존 `sr_chant_logs` 표에 숨김 표식 `__cycle`로 저장하므로 SQL 변경이 필요 없고, 독송 5단계 집계·`sr_days` 일지 행과 분리된다.
- **붓기 정도**: `일지 → 기록`의 `통증 강도` 아래에 `0 없음 · 1 약간 · 2 중간 · 3 심함` 선택 칩을 둔다. `저장`을 누를 때 숨김 표식 `__swell_1..3`으로 함께 저장하고, `0 없음`은 표식을 모두 지운다(표식이 없으면 0 없음).
- **달력·오늘 알림**: 달력에 기록일 `주기` 배지(연한 장미색)와 다음 예상 기간 `예상` 배지(점선), 범례를 추가한다. 오늘 화면에는 `주기 중 · N일째`, `예상 주기 D-N`, `주기 예상일`, `예상 주기 +N일 경과` 배너가 조건에 맞을 때만 뜬다.
- **분석**: 영향 큰 요인·조건별 달성률에 `주기`(14번째)·`붓기 정도`(15번째), 피어슨 r에 `붓기 정도(0~3)`를 더하고, `주기별 비교 분석` 카드(평균 주기·평균 기간·다음 예상 + `주기 중 · 주기 전 7일 · 평소`별 평균 달성률·통증·붓기·수면·자주 나온 기분/컨디션)를 추가한다.
- **설계 메모**: 주기·붓기 표식은 `state.days`(일지)에 들어가지 않으므로 일지가 없는 날을 주기로 표시해도 `sr_days` 행이 생기거나 달성률 평균이 0%로 오염되지 않는다. JSON 백업(기록·목표)은 기존처럼 `goals`·`days`만 담고, 사건 태그·축원 CSV에 숨김 표식은 들어가지 않는다.

## v2 개편 (2026-12-29, 로컬 제작·검수 완료 · 배포 전)

- 이름 `수행기록` → **`수행일지`**, 색감은 기존 연초록 톤 그대로.
- 하단 5탭 **오늘 · 독송 · 달력 · 일지 · 관리**
  - **오늘**: 오늘 양력·음력, 재일/명절·영가 기일 안내 배지, 다음 재일 D-day, 독송 5단계 빠른 체크, 오늘 일지 요약.
  - **독송**: `삼귀의 → 오계 → 대념처경 → 축원 → 발원` 5단계 · 글자 크기 3단계(보통/크게/아주 크게) · 단계별 「읽음 완료」 체크 · 대념처경(SuttaCentral MN 10 케마짜라 빅쿠 한글 번, 비상업 법보시 공개본) 장 바로가기·접기/펼치기 · 축원카드(가족/축원/영가/오늘 기일 필터·검색·축원 완료) · 발원문 2편 + 원본 이미지 보기.
  - **달력**: 음력 변환(1900~2050, KASI 기준 표) + 불교 재일·명절 8종(초하루·보름·지장재일·초파일·백중·성도재일·열반재일·동지) + 영가 기일 + 일지/독송 기록 점, 날짜를 누르면 그날 기록 전체 조회·편집 이동.
  - **일지**: `기록`(기존 입력 폼 전체 + 독송 완료 칩 + 자동 임시 저장) · `분석`(기존 13종 분석·영향 요인 Top 3·피어슨 r 6종·낮은 날 5일 + 독송 통계).
  - **관리**: 축원 가족/구성원 관리(JSON·CSV 내보내기), 글씨 크기, 수행 목표, 자료 백업, 동기화·로그인 상태(연결됨/오프라인/DB 업데이트 필요).
- **자동 로그인 안정화**: 네트워크 오류·타임아웃·5xx 에서는 저장 코드를 지우지 않고 백오프 재시도 후 로컬 캐시로 이어감. 서버가 `BAD_CODE` 또는 HTTP 401/403을 명시적으로 돌려줄 때만 코드를 지우고 로그인 창을 띄움. 기록은 localStorage + IndexedDB 이중 저장, 변경은 대기열에 쌓아 연결되면 자동 동기화.
- **새 파일**: `data/lunar.js`(음력·24절기 동지), `data/texts.js`(삼귀의·오계·발원), `data/mn10.js`(대념처경 전문), `assets/balwon-1.jpg`·`balwon-2.jpg`, `supabase/migration_v2_journal.sql`.
- **DB**: `supabase/migration_v2_journal.sql`을 실행해야 새 표 3개(`sr_prayer_families`, `sr_prayer_people`, `sr_chant_logs`)와 확장 `sr_api`가 켜짐. 실행 전에도 기존 일지 동기화는 그대로이고 독송·축원은 이 기기에만 저장되며 관리 탭에 「DB 업데이트 필요 (로컬 저장 중)」이 뜸(DB 적용 후 첫 동기화 때 로컬 분을 자동으로 올림).
- 아래 문서의 v1 설명(입력 폼·분석 계산·날씨 등)은 그대로 유효합니다. 화면 구성은 위 5탭으로 읽으세요.

## 파일 구성

| 파일 | 역할 |
|---|---|
| `index.html` | 화면 뼈대 (오늘 · 기록 · 분석 · 설정 4탭, 모달 2종, 접속 코드 화면, 하단 내비게이션) |
| `style.css` | 연한 초록색 톤 모바일 맞춤 스타일 (`work/design-references/mobile-design-playbook.md` 기준 적용) |
| `calc.js` | 날짜·달성률·연속 달성(스트릭)·기간 진행·묶음별 분석 13종·영향 큰 요인 Top 3·피어슨 r 상관관계·낮은 날 5일 계산 (순수 함수 모음 `window.Calc`) |
| `store.js` | 저장소(`window.Store`) — Supabase 단일 RPC(시간 제한·오류 구분), 로컬 캐시(localStorage+IndexedDB)·동기화 대기열·날짜별 임시 초안, 데모 가짜 30일 자료, 날씨/위치 API |
| `app.js` | 화면 렌더링·이벤트·저장/삭제/백업·접속 코드 흐름 |
| `config.js` | 연동 설정 — Supabase URL과 **공개 publishable 키**가 채워져 있어 기본이 클라우드 모드입니다. 두 값을 비우면 데모(체험) 모드. |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA(홈 화면 설치형) — `display: standalone`, 네트워크 우선 서비스 워커(`sr-practice-v2`), 아이콘 192/512/180(연한 초록 톤) |
| `supabase/schema.sql` | Supabase 표 4개 + `public.sr_api` RPC + 잠금(RLS·권한 회수) SQL |
| `supabase/verify.sql` | 적용 확인용 읽기 전용 SQL (`sr_*` 표·RLS·`sr_api` 권한·`sr_settings` 공란·기존 `bea_*`/`teh_*` 행 수) |

## 로컬에서 열어 보기

```bash
cd work/sr-practice-app
python3 -m http.server 8123
# 브라우저에서 http://127.0.0.1:8123/ 열기 (모바일 크기 390×844 권장)
```

`config.js`에 Supabase 값이 있으면 **클라우드 모드**(첫 화면에서 개인 접속 코드를 정함), 두 값을 비우면 **데모 모드**(상단에 「데모 데이터」 표시)로 켜집니다.
데모 자료는 이 브라우저의 `localStorage`(`sr_demo_v1`)에만 저장되며, 오늘을 뺀 최근 30일의 가짜 기록(가명·가짜 날씨)이 들어 있습니다.
(설정 → 데모 자료: 「데모 자료 되돌리기」·「데모 기록 비우기」)

## 화면 구성

- **오늘** — 날짜 이동(‹ 날짜 ›), 날씨 카드(자동 확인·다시 확인·위치 지정), 수행·목표 실제값 입력(항목별 달성률·진행 바, 실시간 오늘 달성률), 주요사건(필수)+태그, 기분·컨디션, 통증(부위·강도 0~3)·약(체크·메모), 수면(시간)·카페인(잔 스테퍼), 시간대(복수)·장소, 저장·삭제.
- **기록** — 달 이동(‹ ›), 달 요약(기록 일수·평균 달성률), 날짜별 카드 목록(탭하면 그날 기록을 「오늘」에서 편집).
- **분석** — 아래 순서.
  1. 이번 달 항목별 달성률·진행 바·연속 달성·기간 목표 진행
  2. **영향 큰 요인 Top 3** — 13개 조건 묶음 각각에서 표본 5일 이상인 하위 그룹이 2개 이상일 때 최고 평균 − 최저 평균 격차(%p)를 구해 큰 순서대로 3개 (최고 그룹·최저 그룹의 달성률·n 병기, "연관·경향이며 원인으로 단정할 수 없습니다." 한 줄)
  3. 최근 30일 막대그래프(SVG, 직접 구현 — 일반 막대 `#78A58B`, 오늘 막대 `#1F5A3F`)
  4. **조건별 달성률 13종** — 요일 · 시간대 · 날씨 · 미세먼지 · 수면 시간 · 카페인 · 기분 · 컨디션 · 사건 태그에 **장소 · 기온 구간 · 통증 강도 · 약 복용** 4종을 더함. 모두 `n=` 표본 수 병기, 5일 미만은 「표본 적음」.
  5. **숫자 항목 상관관계 (피어슨 r)** — 수면 시간 · 카페인(잔) · 기온(℃) · 습도(%) · 미세먼지(PM2.5) · 통증 강도(0~3). 표본 7일 이상이면 `r`(소수 2자리) + 쉬운 말(뚜렷한/약한 양·음의 관계, 거의 없음), 7일 미만이면 `표본 부족 (n=X)`.
  6. **달성률 낮은 날 5일** — 달성률 하위 5일(오름차순) 카드(날짜·달성률·주요사건·태그). 카드를 누르면 그날 「오늘」 편집 화면으로 이동.
- **설정** — 수행 목표 추가·수정·중지(비활성화)·되살리기, JSON 내보내기/가져오기, 글씨 크기(보통 100%·크게 125%·아주 크게 150%), 접속 코드 변경(클라우드 모드), 데모 자료 관리, 앱 정보.
- 모든 화면 하단에 `화엄세계 — 복지계 DX·AX 경험 공유` 링크(`https://bachteardc-rgb.github.io/hwaeom/`)가 있습니다.

### 연한 초록색 팔레트 (WCAG AA 대비 확인)

| 역할 | 색 | 대비 |
|---|---|---|
| 바탕 `--paper` | `#F2F6F2` | 본문 `#1F2B23` 13.47:1 · 보조 `#4E6054` 6.16:1 |
| 카드 `--card` | `#FFFFFF` | 테두리 `#D6E2D7` |
| 주 포인트 `--accent` | `#2E6A4E` (hover `#24553E`) | 흰 글씨 6.39:1 · 바탕 위 5.85:1 |
| 연한 강조 바탕 `--accent-soft` | `#E2EDE4` / `#DCEADF` | 위 글씨 `#2E6A4E` 5.31:1 · `#1F523A` 7.15:1 |
| 위험·오류 `--bad` | `#A94442` | 흰 바탕 5.85:1 · 바탕 5.36:1 |
| 막대그래프 | 일반 `#78A58B` · 오늘 `#1F5A3F` | — |

`<meta name="theme-color">`, `manifest.webmanifest`(`theme_color`·`background_color` `#F2F6F2`), `icons/icon-180/192/512.png`도 모두 같은 연한 초록 톤으로 통일했습니다.

### 모바일 기준서 적용
- 일반 문서 스크롤(`html`/`body` 높이 고정·숨김 없음) + `viewport-fit=cover` + `env(safe-area-inset-bottom)`.
- 상단 고정은 「수행기록 + 모드/저장 상태」 딱 1줄(52px). 하단 내비게이션 `오늘·기록·분석·설정` 4칸 균등, 아래로 스크롤하면 `transform: translateY(110%)`로 숨고 위로 스크롤·맨 위·맨 아래에서 다시 나타남.
- 본문 18px(100%) 기준, 최소 글씨 14px, 터치 버튼 44px 이상, 한 줄 버튼 그룹은 균등 너비(`repeat(N, minmax(0,1fr))`), 360·390px에서 100/125/150% 모두 가로 넘침 0.
- PWA: `manifest.webmanifest`(standalone) + `sw.js`(네트워크 우선) + `beforeinstallprompt` 자동 팝업 차단.

## 데이터 모델 (`supabase/schema.sql`)

| 표 | 내용 |
|---|---|
| `sr_settings` | 1행(id=1). `code_hash`(SHA-256 hex) · `code_salt` · `code_updated_at`. 코드 원문은 저장하지 않음. |
| `sr_goals` | 목표 항목: `id`(g_…), `name`, `unit`(분/회/권 자유), `target_value`, `period_type`(`daily` 매일 / `range` 기간 지정), `start_date`·`end_date`(range만), `active`(삭제 대신 비활성화), `sort_order`. |
| `sr_days` | 하루 1장: `day`(PK, date), `main_event`(필수), `event_tags`(jsonb 배열), `mood`, `condition`, `pain_level`(0~3), `pain_parts`(jsonb 배열), `med_taken`, `med_memo`, `sleep_hours`, `caffeine_cups`, `times`(jsonb 배열), `place`, `weather`(저장 시점 날씨 스냅샷 jsonb). |
| `sr_logs` | 그날 목표별 실제값: `(day, goal_id)` PK, `value`. `sr_days` 삭제 시 함께 삭제(`on delete cascade`), `sr_goals` 삭제는 막음(`restrict`). |

### 단일 RPC `public.sr_api(p_code text, p_action text, p_payload jsonb)` (SECURITY DEFINER)

| action | 설명 |
|---|---|
| `status` | 코드 없이 호출. `{configured}` — 접속 코드가 정해졌는지 |
| `bootstrap` | **코드 해시가 비어 있을 때만** `{code}`로 접속 코드 설정(4~32자, 공백 없음) |
| `verify` | 저장된 코드인지 확인 |
| `load` | 목표·기록 전체 (`{goals, days}`) |
| `save_day` | `{day, entry, values}` 하루 기록 upsert + 그날 실제값 교체 |
| `delete_day` | `{day}` 기록 삭제 |
| `save_goal` | `{goal}` 목표 추가·수정 |
| `set_goal_active` | `{id, active}` 목표 중지·되살리기 |
| `change_code` | 현재 코드(p_code) 확인 뒤 `{new_code}`로 변경 |
| `import_all` | `{goals, days}` 백업으로 전체 교체 |

- 위 10개 외 action은 거절. `status`·`bootstrap`을 뺀 모든 action은 `p_code`를 검증하며, 틀리면 `{ok:false, code:'BAD_CODE', message:'코드가 맞지 않습니다.'}`를 돌려줍니다.
- 코드 검증: `sha256(convert_to(code_salt || ':' || p_code, 'UTF8'))` hex를 `sr_settings.code_hash`와 비교. 소금값(`code_salt`)은 `gen_random_uuid()` 두 개(64 hex)로 무작위 생성. pgcrypto 확장 없이 PG 내장 `sha256()`만 사용.
- 잠금: 4개 표 모두 `enable row level security` + 정책 없음 + `revoke all ... from public, anon, authenticated`. 함수 실행 권한은 `sr_api`만 `anon, authenticated`에 `grant execute`, 내부 함수(`sr_*`)는 모두 회수. `bea_*`·`teh_*` 표·함수는 건드리지 않음.
- 반복 실행 안전(`create table if not exists`, `create or replace function`, 설정 행 `on conflict do nothing`). 초기 데이터 시드 없음.

### Supabase 연결 상태
- SQL 적용 완료(2026-12-28, `schema.sql` sha256 `84d4d7d2…f2b6cf5` 그대로 실행 → Success).
- 확인 결과 (`supabase/verify.sql` 결과를 `work/sr-practice-app-qa/supabase_verify_after.csv`에 보관):
  - `sr_settings`·`sr_goals`·`sr_days`·`sr_logs` 4개 표 모두 `relrowsecurity = true`(RLS ON) · `sr_goals/sr_days/sr_logs` 행 수 0/0/0.
  - `sr_settings` 1행, `configured_rows=0` → `code_hash`가 비어 있음(`configured:false`).
  - `sr_api`: `anon=true`, `auth=true`, 인자 `p_code text, p_action text, p_payload jsonb`.
  - REST 확인: `POST /rest/v1/rpc/sr_api {p_action:'status'}` → `200 {ok:true, configured:false}`, `verify`(코드 없음) → `{ok:false, code:'NOT_SET'}`.
  - 직접 접근 차단: `GET /rest/v1/sr_days·sr_settings·sr_goals·sr_logs` 모두 `401 permission denied`, 내부 함수 `POST /rest/v1/rpc/sr_do_load` → `401`.
  - 기존 표 무변경: `bea_*` 8개·`teh_*` 8개 표의 정확한 행 수가 적용 전과 모두 일치(예: `bea_applications` 13, `bea_educations` 1, `teh_events` 4, `teh_apps` 20).
- `config.js`에 URL·publishable 키 반영 완료. 앱 첫 화면에서 **사용자가 직접 개인 접속 코드를 정하면**(`bootstrap`) 끝. 다른 기기에서는 같은 코드로 들어갑니다. 코드는 기기 `localStorage`(`sr_code`)에 기억됩니다.

## 날씨 · 위치

- **자동**: `navigator.geolocation` 현재 좌표 → Open-Meteo forecast(`temperature_2m`, `relative_humidity_2m`, `weather_code`) + Open-Meteo air-quality(`pm10`, `pm2_5`) 병렬 조회 (둘 다 무료·무키). 동네 이름은 BigDataCloud 역지오코딩(무료·무키, 실패 시 좌표 표시).
- **수동 대체**: 위치 권한 거부·실패·오프라인이면 「날씨 미확인」 표시. 「위치 지정」에서 시·군·구 이름 검색(Nominatim/OpenStreetMap 무료·무키, 실패 시 Open-Meteo 지오코딩)으로 좌표를 고르면 그 위치를 `localStorage`(`sr_manual_loc`)에 기억하고 다음부터 그 좌표로 조회. 「현재 위치 사용으로 되돌리기」 가능.
- **등급 기준(환경부)**: PM10 좋음 ≤30 / 보통 ≤80 / 나쁨 ≤150 / 매우 나쁨 >150, PM2.5 좋음 ≤15 / 보통 ≤35 / 나쁨 ≤75 / 매우 나쁨 >75.
- **스냅샷**: 저장할 때 그 시점 날씨(기온·날씨·습도·PM10/PM2.5와 등급·동네·시각)를 `sr_days.weather`에 통째로 저장. 나중에 날씨가 바뀌거나 위치를 바꿔도 이미 저장한 기록의 날씨는 그대로 유지되고, 다시 열면 「저장된 날씨」로 보입니다.

## 계산 규칙 (`calc.js`)

- **하루 기준 목표**: 매일 목표 = `target_value`, 기간 목표 = `target_value ÷ 기간 일수(시작~종료 포함)`.
- **항목 달성률(그날)**: `min(100, 실제값 ÷ 하루 기준 목표 × 100)` — 목표를 넘겨도 100%로 셈.
- **그날 달성률**: 그날 적용되는 활성 목표들(매일 목표 + 그날이 기간 안에 든 기간 목표)의 달성률 평균. 적용 목표가 없으면 집계에서 제외.
- **이번 달 항목별 달성률**: 그달 기록 중 그 목표가 적용되는 날의 항목 달성률 평균. 합계(예: 535 / 750분)와 기록 일수도 함께 표시.
- **연속 달성(스트릭)**: 매일 목표만. 오늘 달성했으면 오늘부터, 오늘 기록 전이면 어제부터 거슬러 연속으로 `실제값 ≥ 목표값`인 날 수. 오늘 기록이 있는데 목표에 못 미치면 0.
- **기간 목표 진행**: 기간 내 누적 ÷ `target_value` (%), 경과/총 일수, 남은 일수, 기간 페이스(누적 ÷ 오늘까지 기대치).
- **조건별 달성률(13종)**: 묶음에 속한 기록들의 그날 달성률 평균. 한 날이 여러 묶음에 들어갈 수 있음(시간대·태그). `n` = 묶음 표본 수, `n < 5`는 「표본 적음」.
  - 요일(월~일) · 시간대(새벽·오전·오후·저녁·밤) · 날씨(맑음/흐림/비/눈/미확인) · 미세먼지(나쁨: PM10>80 또는 PM2.5>35, 그 외 좋음·보통) · 수면(6시간 미만 / 6~7시간 / 7시간 이상) · 카페인(0잔 / 1잔 / 2잔 이상) · 기분 6종 · 컨디션 4종 · 사건 태그(많은 순)
  - **장소**: 나란다 / 복지관 / 이동 / 기타, 직접 입력한 장소(예: 절)는 표본 많은 순으로 뒤에 표시 (`place`가 있는 날만)
  - **통증 강도**: 0 없음 / 1 약함 / 2 중간 / 3 심함 (`pain_level` 있는 날만)
  - **약 복용**: 복용함 / 복용 안 함 (`med_taken === true / false`인 날만)
  - **기온 구간**: 영하(<0) / 0~10℃(<10) / 10~20℃(<20) / 20℃ 이상 (`weather.ok && temp != null`인 날만)
- **영향 큰 요인 Top 3**: 위 13개 묶음 각각에서 `n ≥ 5`인 하위 그룹이 2개 이상일 때 `최고 평균 − 최저 평균`(격차 %p)을 계산, 큰 순서대로 3개. n<5 그룹은 빼서 착시를 막음.
- **피어슨 r 상관관계**: 6개 숫자 항목(수면 시간·카페인 잔·기온·습도·PM2.5·통증 강도)과 그날 달성률의 피어슨 상관계수. 쌍 표본 `n ≥ 7`일 때만 계산(소수 2자리). `|r| ≥ 0.5` 뚜렷한 양·음의 관계, `0.2 ≤ |r| < 0.5` 약한 양·음의 관계, `|r| < 0.2` 거의 없음, 모든 값이 같으면 `값이 모두 같아 계산할 수 없음`. `n < 7`은 `표본 부족 (n=X)`.
- **달성률 낮은 날 5일**: 달성률이 있는 기록을 오름차순 정렬(같으면 날짜순)해 5일. `dayRate`가 null인 날은 제외.
- 비활성(중지) 목표는 「오늘」 입력·분석 집계에서 빠지며, 과거 기록에 남은 값은 지워지지 않습니다(저장 시 보존).

## 백업(JSON)

```json
{ "app": "sr-practice", "version": 1, "exported_at": "…", "goals": [ … ], "days": [ { "day": "2026-12-28", "main_event": "…", "values": { "g_…": 30 }, … } ] }
```
가져오기는 확인 대화상자 뒤 지금 목표·기록을 모두 이 파일로 바꿉니다(데모는 localStorage, Supabase 모드는 `import_all` RPC).

## 검증 (로컬 Playwright, `../sr-practice-app-qa/`)

| 스크립트 | 내용 |
|---|---|
| `check_schema_sql.py` | `schema.sql` 바깥 SQL·plpgsql 함수를 PG18 파서(pglast)로 파싱, `bea_*` 접근·비밀값·잠금/권한 회수 누락 점검 |
| `e2e_main.py` | 390×844 본 흐름 78개 항목(새 분석 4요소·Top 3·r·낮은 날 포함) + 글씨 125/150% 넘침 점검 + 계산 정확성(기존 + 새 분석 단위 검증) + 스크린샷 |
| `e2e_360.py` | 360×800 레이아웃 3단 글씨 크기 점검, 위치 권한 거부 → 수동 위치 대체 흐름 |
| `e2e_cloud_mock.py` | Supabase 모드를 가짜 `sr_api` 응답으로 점검 (실제 Supabase에는 아무것도 보내지 않음) |
| `make_green_shots.py` | 연한 초록 톤 최종 스크린샷(`browser/sr-green-*.png`) 캡처 |
| `live_check.py` | GitHub Pages 라이브 첫 화면·리소스 200·`status` RPC만 호출·`sr-green-live-setup.png` 캡처 (쓰기 요청 없음) |

마지막 결과 (2026-12-28):
- `e2e_main.py` — 검사 78개 모두 통과, 콘솔 오류 0, 125%·150% 넘침·잘림·작은 글씨·작은 터치 0.
- `e2e_360.py` — 100/125/150% × 4탭 + 목표 모달 모두 넘침·잘림 0, 위치 거부→수동 위치(종로구) 저장 확인.
- `e2e_cloud_mock.py` — 설정(bootstrap)·로그인·틀린 코드·목표·기록 저장·새로고침 자동 로그인·코드 변경, 모든 요청이 `sr_api` 단일 RPC + publishable 키 헤더임을 확인.
- `live_check.py` — 라이브 `?v=1` 14개 항목 통과: 첫 화면 「처음입니다 · 접속 코드 정하기」, `theme-color` `#F2F6F2`·`--accent` `#2E6A4E`, 새 분석 컨테이너 3개 존재, 로컬 리소스 모두 200, Supabase에는 `status` RPC 1회(`p_code` 빈 값)만 전송, 콘솔 오류 0, 실패 요청 0.
- `privacy_check.py --dirs work/sr-practice-app` → 0건.
- 스크린샷: `browser/sr-green-*.png`(오늘·분석 상단·조건별+상관관계+낮은 날·기록·설정·클라우드 첫 화면) 및 `browser/sr-01~19-*.png`, `browser/sr-green-live-setup.png`(라이브 첫 화면).

### 확인하지 못한 것
- 실제 Supabase와의 앱 동작(첫 접속 코드 정하기·저장·불러오기)은 **사용자가 첫 화면에서 직접 접속 코드를 정한 뒤** 확인해야 합니다(이 작업에서는 `bootstrap`을 호출하지 않음). SQL 적용 뒤 `status` 응답(`configured:false`)과 직접 표 접근 차단만 확인했습니다.
