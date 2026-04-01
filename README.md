# 🩷 PINK SMM Panel

**Node.js + Express + SQLite 기반 완전 동작 SMM 패널**

---

## 📦 설치 및 실행

```bash
# 1. 의존성 설치
npm install

# 2. 서버 시작
npm start

# 3. 브라우저에서 접속
http://localhost:3000
```

---

## 🔑 기본 계정

| 역할 | 이메일 | 비밀번호 |
|------|--------|---------|
| **관리자** | admin@pink-smm.kr | admin1234 |

---

## ⚙️ 초기 설정 (중요)

1. **관리자 로그인** → 사이드바 **⚙️ 관리자** 클릭
2. **설정** 탭 → API 키 입력 (smmfollows.com에서 발급)
3. 마진율 설정 (기본 50%)
4. 환율 설정 (기본 1,380원)
5. **🔄 API 동기화** 버튼 클릭 → 서비스 자동 불러오기

---

## 📁 프로젝트 구조

```
pink-smm/
├── server.js          # Express 서버 + API 전체
├── package.json
├── pink_smm.db        # SQLite DB (자동 생성)
└── public/
    └── index.html     # SPA 프론트엔드 전체
```

---

## 🚀 기능 목록

### 고객 기능
- ✅ 회원가입 / 로그인 / 로그아웃
- ✅ 대시보드 (잔액, 주문 통계)
- ✅ 서비스 목록 (플랫폼별 필터)
- ✅ 서비스 주문 (smmfollows API 자동 전달)
- ✅ 주문 내역 확인
- ✅ 잔액 충전 요청

### 관리자 기능
- ✅ 주문 목록 (상태별 필터 + 상태 변경)
- ✅ 회원 목록 + 잔액 수동 수정
- ✅ 충전 요청 승인/거절 (자동 잔액 추가)
- ✅ 서비스 추가/수정/비활성화
- ✅ smmfollows API 서비스 자동 동기화
- ✅ 마진율 / 환율 설정

---

## 🌐 배포 (Render.com 무료)

1. GitHub에 코드 업로드
2. render.com → New Web Service
3. Build: `npm install`
4. Start: `npm start`
5. 환경변수 설정 (선택)

---

## 💡 가격 구조

```
판매가 = 원가(USD) × 환율(KRW) × (1 + 마진율/100)

예시) 원가 $0.50/K × 1380 × 1.5 = ₩1,035/K
```
