# 센트럴 도그마 학습 · 세포 공장

고등학생이 공장장 AI와 대화하며 DNA → mRNA → 단백질 과정을 배우는 한국어 수업 앱입니다. 5E 단계와 미션 0–6, 표준 mRNA 코돈표, 사진·파일 첨부, DOCX 대화 다운로드를 제공합니다.

## Railway 배포

1. 압축을 풀고 이 폴더의 내용을 새 GitHub 저장소 루트에 올립니다.
2. Railway에서 **New Project → Deploy from GitHub repo**로 저장소를 연결합니다. 기존 AnythingLLM은 별도 서비스로 유지합니다. Node.js와 실행 명령은 이 프로젝트의 설정으로 감지되며, Railway가 지정한 포트와 '/health' 상태 확인 경로를 사용합니다.
3. 학습 앱의 **Variables**에 다음 세 값을 추가한 뒤 배포합니다.

   | 이름 | 값 |
   | --- | --- |
   | ANYTHINGLLM_URL | AnythingLLM 인스턴스의 기본 HTTPS 주소 |
   | ANYTHINGLLM_WORKSPACE_SLUG | 수업용 워크스페이스의 슬러그. AnythingLLM 내부 주소의 '/workspace/' 다음에 오는 값 |
   | ANYTHINGLLM_API_KEY | AnythingLLM의 **Settings → Developer API**에서 발급한 API 키 |

4. 학습 앱의 **Settings → Networking → Public Networking → Generate Domain**에서 학생용 주소를 만듭니다.

세 변수를 나중에 추가해도 화면, 코돈표, 상태 확인은 먼저 열립니다. API 키는 서버에서만 사용합니다. AnythingLLM 웹 로그인용 'AUTH_TOKEN'과 개발자 API 키는 서로 다른 값입니다.

## AnythingLLM 수업 설정

1. 수업 전용 워크스페이스를 만들고 대화용 LLM을 설정합니다.
2. 워크스페이스 설정의 **Chat Settings → Prompt**에 [workspace-prompt.ko.md](workspace-prompt.ko.md)의 내용을 붙여 넣습니다. 학생 화면에서 단계와 미션을 읽는 데 필요한 응답 형식과 5E 수업 진행 기준이 들어 있습니다.
3. 손글씨 사진을 받을 때는 이미지 입력을 지원하는 LLM을 선택하고, 사용 중인 AnythingLLM의 '/api/docs'에서 채팅 첨부 지원을 확인합니다. 앱은 PNG, JPG, WEBP, PDF, DOCX, TXT, MD를 한 번에 3개, 파일당 5 MB, 합계 12 MB까지 받습니다.

**수업 전 확인** · 첫 메시지는 **입사하기**를 누를 때 전송됩니다. 화면의 환영 문구는 브라우저에서만 표시됩니다. 답변 첫 줄의 '[탐색 | 미션 1]' 같은 태그를 읽어 단계 표시줄과 미션 목록을 갱신합니다. 개념 질문은 '[개념 질문]'을 붙여 전송합니다.

브라우저 프로필마다 무작위 세션 ID를 만들고 AnythingLLM의 'sessionId'로 전달합니다. 페이지를 새로고침해도 같은 프로필에서 대화를 이어갈 수 있습니다. 공용 컴퓨터에서는 학생마다 별도 브라우저 프로필이나 새 시크릿 세션을 사용하면 대화 기록을 분리할 수 있습니다. DOCX에는 대화 텍스트와 첨부 파일명이 포함됩니다.

## 로컬 실행

Node.js 22.9 이상에서 실행합니다. 실제 AnythingLLM에 연결할 때는 '.env.example'을 '.env'로 복사한 뒤 세 값을 채웁니다.

~~~sh
npm ci
npm start
~~~

브라우저에서 http://localhost:3000 을 엽니다.

API 요청 및 첨부 형식은 [AnythingLLM 개발자 API](https://docs.anythingllm.com/features/api)와 [v1.19.0 OpenAPI 정의](https://github.com/Mintplex-Labs/anything-llm/blob/v1.19.0/server/swagger/openapi.json)를 따릅니다.
