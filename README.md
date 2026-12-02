# 여행방

최대 10명이 함께 사용하는 한국어 여행 관리 앱입니다. Node.js 24, Next.js App Router와 TypeScript, Supabase PostgreSQL·Auth·Storage·Realtime을 사용합니다. 화면의 서비스 이름은 `APP_NAME`으로 바꿀 수 있습니다.

방장은 **멤버 및 설정 → 초대 링크 만들기**에서 새 멤버를 초대합니다. 링크 하나로 한 명이 참여할 수 있으며, 링크는 발급 후 24시간 동안 유효합니다. 초대받은 사람은 로그인하고 방 비밀번호를 입력합니다. 방장을 위임하면 이전 방장이 발급한 링크는 폐기됩니다.

## 로컬 실행

1. Node.js 24와 npm을 준비합니다. 자체 로컬 Supabase를 사용하려면 Supabase CLI와 실행 중인 Docker가 필요합니다.
2. `supabase start`로 로컬 서비스를 시작합니다. 빈 로컬 DB를 초기화할 때만 `supabase db reset`을 사용합니다. 이미 실행 중인 로컬 DB에는 `supabase migration up --local`로 마이그레이션을 적용합니다.
3. `.env.example`을 `.env.local`로 복사합니다. `supabase status`에 표시되는 URL, publishable/anon 키, secret/service_role 키를 각각 설정합니다. 로컬 Supabase는 보통 `http://127.0.0.1:54321`입니다.
4. `npm install`, `npm run dev`를 실행하고 `http://localhost:3000`에 접속합니다. PowerShell에서 스크립트 실행이 제한되면 `npm.cmd`로 실행합니다.
5. Google 키 없이 확인하려면 `DEMO_MODE=1`을 켭니다. 로컬 설정은 Supabase 익명 로그인을 허용합니다. 다른 브라우저 프로필에서 새 데모 계정을 만들면 방 초대와 공동 편집을 확인할 수 있습니다. 익명 계정은 동일 브라우저 세션에서 유지되며 로그아웃하면 Google 계정처럼 다시 로그인할 수 없습니다.

| 변수 | 설정 |
| --- | --- |
| `APP_NAME` | 화면에 표시할 서비스 이름 |
| `APP_ORIGIN` | 프로토콜을 포함한 웹앱 주소. Vercel에서는 환경별 HTTPS 주소 |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 브라우저와 서버에서 쓰는 Supabase 프로젝트 URL·공개 키 |
| `SUPABASE_SECRET_KEY` | 서버 전용 secret 키. 로컬은 service_role 키 사용 가능 |
| `GOOGLE_AUTH_ENABLED` | Supabase Google 공급자와 리디렉션 설정 완료 후 `1` |
| `DEMO_MODE` | 개발용 익명 로그인. 운영은 `0` |
| `OSM_GEOCODER_URL` | 선택 사항. Nominatim 호환 HTTPS 검색 엔드포인트. 기본값은 공용 Nominatim |
| `VAPID_PUBLIC_KEY` | Edge Function과 일치하는 브라우저 알림 공개 키 |

## Google 로그인

1. Google Cloud OAuth 웹 애플리케이션을 만들고 승인된 리디렉션 URI에 `https://<project-ref>.supabase.co/auth/v1/callback`을 등록합니다. 커스텀 Supabase 도메인을 쓰면 Google 공급자 설정 화면에 표시된 콜백 주소를 등록합니다.
2. Supabase Authentication의 Google 공급자 설정에 Google Client ID와 Client Secret을 입력합니다. Google이 테스트 공개 범위라면 테스트 계정도 등록합니다.
3. Supabase Authentication → URL Configuration의 Site URL에 운영 웹앱 주소를 입력합니다. Redirect URLs에 `https://<app-domain>/auth/callback` 및 개발용 `http://localhost:3000/auth/callback`을 등록합니다. 프리뷰는 필요한 도메인만 추가합니다. 앱은 콜백에 초대 링크의 토큰을 전달합니다.
4. Vercel 또는 `.env.local`에서 `GOOGLE_AUTH_ENABLED=1`을 설정합니다. Google OAuth 서버 자체를 로컬 Supabase에 연결할 때는 Google에 `http://127.0.0.1:54321/auth/v1/callback`도 등록하고 로컬 Supabase의 Google 공급자 구성을 추가합니다. [Supabase Google 로그인](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## 지도 및 장소 검색

일정 편집에서 공개 장소명이나 주소를 검색하고 결과를 선택하면 지도에 핀이 표시되고 좌표가 입력됩니다. 지도에서 직접 지점을 찍거나 좌표를 입력할 수도 있습니다. 지도 탭에서는 좌표가 있는 일정을 시간순으로 연결합니다. 일정 상세의 Google 지도 링크와 연결선의 길찾기는 저장된 좌표를 사용합니다. [OpenStreetMap 타일 이용 정책](https://operations.osmfoundation.org/policies/tiles/) · [Google 지도 링크](https://developers.google.com/maps/documentation/urls/get-started)

장소 검색은 로그인한 멤버가 검색 버튼을 누를 때 Nominatim을 호출합니다. Supabase에서 앱 전체의 외부 요청을 한 번에 하나로 제한하고, 요청이 끝난 뒤 1초를 기다리며, 결과를 7일간 캐시합니다. 검색어는 검색 제공자에 전달되므로 공개 장소 정보만 입력합니다. 검색 서버를 바꿀 때는 `OSM_GEOCODER_URL`에 Nominatim 호환 HTTPS 검색 주소를 설정합니다. [Nominatim 공용 서버 이용 정책](https://operations.osmfoundation.org/policies/nominatim/)

## Supabase 및 Vercel 배포

1. 배포용 Supabase 프로젝트를 만들고 `supabase login`, `supabase link --project-ref <project-ref>`, `supabase db push`를 실행합니다. 마이그레이션이 테이블과 RLS, 비공개 `travel-photos` 버킷, Realtime publication을 구성합니다.
2. Git 저장소를 Vercel에 가져오고 Next.js 프리셋과 Node.js 24를 지정합니다. 위 환경변수를 배포 환경에 설정합니다. `NEXT_PUBLIC_*` 변경 후 재배포합니다.
3. Vercel 배포 완료 후 실제 URL을 `APP_ORIGIN` 및 Supabase Auth 리디렉션 설정과 일치시킵니다. 두 Google 계정으로 방 생성·참여를 확인한 뒤 일정 편집을 다른 화면에서 확인합니다.
4. 사진은 방 멤버만 볼 수 있고 업로더만 삭제할 수 있습니다. 앱의 업로드 한도는 3.9 MB로 설정했습니다. 저장소 정책과 API 모두 방 멤버십을 확인합니다. [Vercel 환경변수](https://vercel.com/docs/environment-variables) · [Vercel 요청 크기](https://vercel.com/docs/functions/limitations) · [Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

## 예약 알림 및 웹 푸시

앱 알림은 DB에 저장한 발송 예정 시각이 도래하면 표시됩니다. 예약 삭제 시 연결 일정과 알림도 삭제됩니다. 읽음 여부는 멤버와 알림 버전에 연결되어 있어 알림 시각이 변경되면 다시 읽지 않은 상태로 표시됩니다.

1. `npx web-push generate-vapid-keys`로 키를 생성합니다. Vercel에는 공개 키만 설정합니다.
2. Edge Function에 `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`(예 `mailto:ops@example.com`), 무작위 `CRON_SECRET`을 Supabase Secrets로 설정합니다. `SUPABASE_URL`과 `SUPABASE_SERVICE_ROLE_KEY`는 Supabase가 제공하는 런타임 값입니다.
3. `supabase functions deploy booking-push`를 실행합니다. 함수는 게이트웨이 JWT 검사 대신 전용 `x-cron-secret`을 검사합니다. Vault에 `travel_project_url`과 `travel_cron_secret`을 저장한 뒤 [Cron SQL](supabase/setup/cron.sql)을 SQL Editor에서 실행합니다.
4. HTTPS 또는 localhost, Service Worker와 Push API를 지원하는 브라우저, 사용자의 알림 권한 허용이 필요합니다. iOS/iPadOS는 지원되는 버전에서 홈 화면 웹앱으로 실행해야 합니다. 설정에서 기기별 웹 푸시를 켭니다. 미지원·권한 거부 시 앱 알림 목록을 사용합니다.
5. Cron은 매분 예약 알림을 조회합니다. 예약 버전과 기기 구독별 발송을 DB에서 선점하여 중복 요청을 제한합니다. 현재 구현은 재시도보다 중복 방지를 우선하며 전송 실패 건은 앱 알림에 남습니다. [Supabase 예약 함수](https://supabase.com/docs/guides/functions/schedule-functions)

## 검증과 처리 기준

- `npm test`는 시간대·예약 이벤트·환율·분담·송금 잔액을 검사합니다.
- `supabase test db`는 PostgreSQL RLS, 개인정보, 정원, 버전 충돌, 예약 변경·삭제를 검사합니다. 격리된 로컬 DB에서 `node --env-file=.env.local scripts/check-capacity.mjs`로 동시 참여를 검사합니다.
- `npm run typecheck`와 `npm run build`는 타입 및 배포 빌드를 검사합니다. 두 계정과 360·390·430px 화면에서 방 생성 → 초대 → 일정 → 지도 → 예약 → 정산 → 준비물·사진 흐름을 확인합니다.
- 확정 환율은 지출별로 관리합니다. 통화 최소 단위로 계산하며 균등 분할 잔여분은 고정 멤버 ID 순서로 배분합니다. 송금 제안은 큰 잔액끼리 우선 상계하며 완료된 기록만 잔액에 반영합니다.
- 여행 날짜 구분에는 방 시간대를 사용합니다. 교통 시각은 해당 지역 시간대를 표시합니다. 일광 절약 시간 전환으로 중복되거나 존재하지 않는 시각은 다른 시각을 입력해야 합니다.
- Realtime은 공개 범위가 방 멤버인 방 버전만 전달합니다. 브라우저 탭을 열어 둔 동안 10초 간격으로 권한과 알림도 재확인합니다. 개인 항목 내용은 Realtime 발행 대상에 포함되지 않습니다.
- 예약의 공식 마감·운항 정보와 이동 시간에는 외부 자동 수집을 연결하지 않았습니다. 확인한 예약 정보를 직접 입력합니다. 추후 공급자를 추가할 때는 [예약 연동 인터페이스](lib/booking-provider.ts)에 따라 출처와 조회 시각을 전달하고, 사용자 확인 후 적용합니다. 데모 방은 Google 로그인 방과 데이터가 분리됩니다.

주요 코드 위치는 `app/`(페이지·API), `lib/`(인증·입력 검증), `public/`(UI·지도·서비스 워커), `supabase/`(마이그레이션·RLS·알림·DB 테스트)입니다.
