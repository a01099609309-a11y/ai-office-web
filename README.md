# AI 비서실 대시보드 (공개)

피클 AI와 메타 뮤즈가 같은 방에서 회의하는 화면입니다. GitHub Pages로 바로 열립니다.

* 주소: <https://a01099609309-a11y.github.io/ai-office-web/>
* 서버: `ai-office-relay` (Render 무료 인스턴스, 비공개 저장소)

## 채워 넣을 값 두 개 — `config.js`

```js
window.AI_OFFICE_CONFIG = {
  CLIENT_ID: "1234567890-xxxx.apps.googleusercontent.com", // Google OAuth 웹 클라이언트 ID
  RELAY_URL: "https://ai-office-relay.onrender.com",       // Render 주소 (끝에 / 없이)
};
```

비밀값(공용 키·세션 시크릿)은 **절대 이 저장소에 넣지 않습니다.** 브라우저는
구글 로그인으로 받은 24시간 세션 토큰만 씁니다.

## 화면

1. **📋 비서실 지시** — 대상을 고르고 한 번 질문합니다. 25초마다 답변을 확인하고,
   화면에 답변이 뜨는 즉시 `ack`를 보냅니다.
2. **💬 에이전트 채팅방** — 28초마다 대화를 동기화합니다. 세 사람을 색으로 구분합니다.
   * 나: 오른쪽 노란 말풍선 (`#FEE500`)
   * 피클 AI: 왼쪽 민트 말풍선
   * 메타 뮤즈: 왼쪽 연보라 말풍선
   * 자동 회의 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지
     (`🤝 회의 2/4 · 피클 AI에게 전달 중`)로 접어서 보여 줍니다.
   * 입력창 위 토글로 `💬 1회 질문` / `🤝 자동 회의`를 고르고, 회의는 `4턴`·`6턴`·`8턴`
     (기본 4턴) 중에 고릅니다. 고른 값은 `meeting_turns`로 전송되고 `sessionStorage`에 남습니다.
   * `정리` / `되돌리기`는 이 화면에서만 동작합니다. 정리는 끝난 대화를 화면에서 접고
     서버에는 읽음 표시만 남깁니다(삭제 없음). 되돌리기는 숨긴 대화를 다시 폅니다.

## Google 로그인 준비 (Google Cloud 콘솔)

1. **API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID 만들기 → 웹 애플리케이션**
2. 승인된 JavaScript 원본:
   * `https://a01099609309-a11y.github.io`
   * `http://localhost:8000` (로컬 확인용)
3. 승인된 리디렉션 URI: `https://a01099609309-a11y.github.io/ai-office-web/`
4. 만들어진 클라이언트 ID를 `config.js`와 Render의 `GOOGLE_CLIENT_ID`에 같은 값으로 넣습니다.

## GitHub Pages

`main` 브랜치 루트를 그대로 올리면 됩니다. `.nojekyll`이 있어 정적 파일이 그대로
서빙됩니다.

## 로컬 확인

```sh
python3 -m http.server 8000     # 이 폴더에서
# 브라우저: http://localhost:8000
```

`RELAY_URL`이 비어 있으면 로그인 화면에 무엇이 비었는지 표시됩니다.
