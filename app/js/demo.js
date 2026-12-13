// demo.js — a built-in sample lecture so the app can be opened without a file.

export const DEMO_DECK = {
  id: 'demo-archive-ai',
  title: '기록관리 AI, 어디까지 쓸 수 있나',
  subtitle: '공공기록 업무에 생성형 AI를 붙이는 6가지 장면 · 예시 강의',
  source: { name: 'demo', type: 'outline', size: 0, stats: {} },
  createdAt: Date.now(),
  theme: { accent: '#C8452B', ink: '#171310', paper: '#FBF7F0' },
  slides: [
    {
      id: 's1', index: 0, kind: 'cover', layout: 'outline',
      title: '기록관리 AI, 어디까지 쓸 수 있나',
      subtitle: '공공기록 업무에 생성형 AI를 붙이는 6가지 장면',
      bullets: [], notes: '본 예시는 LecPage 체험용 강의입니다.', image: null,
    },
    {
      id: 's2', index: 1, kind: 'content', layout: 'outline',
      title: '왜 지금, 기록관리에 AI인가',
      bullets: [
        { text: '행정정보데이터세트 18,000여 개 — 사람이 다 읽을 수 없는 규모', emphasis: true },
        { text: '평가·분류·기술(記述) 업무가 여전히 수작업 중심' },
        { text: '검색은 되지만, 맥락을 읽고 판단하는 단계는 비어 있다' },
        { text: 'AI는 판단을 대신하지 않고, 판단할 수 있게 정리한다' },
      ],
      notes: '규모의 문제 → 판단의 문제 순서로 설명.', image: null,
    },
    {
      id: 's3', index: 2, kind: 'content', layout: 'outline',
      title: '장면 1 — 보존기간 판정 보조',
      bullets: [
        { text: '처분 기준 12종을 규칙으로 고정하고, 문서는 근거와 함께 분류' },
        { text: '판정 결과에는 항상 근거 문장·조항을 붙인다' },
        { text: '사람은 검토자, AI는 초안 작성자' },
        { text: '실습: 붙임 문서 3건을 도구에 넣고 근거 확인' },
      ],
      notes: 'archive-bm-tools 데모와 연결해 설명.', image: null,
    },
    {
      id: 's4', index: 3, kind: 'content', layout: 'outline',
      title: '장면 2 — 고문서 빈칸 추정',
      bullets: [
        { text: '훼손된 글자를 문맥·연대·서식 단서로 추정' },
        { text: '추정값은 신뢰도와 함께 제시, 확정하지 않는다' },
        { text: '학습 데이터·검증 기준을 함께 공개해야 신뢰가 생긴다' },
      ],
      notes: '', image: null,
    },
    {
      id: 's5', index: 4, kind: 'content', layout: 'outline',
      title: '장면 3 — 교육·연수 자료 만들기',
      bullets: [
        { text: '교재 PDF·한글 문서를 넣으면 참여형 강의 페이지로' },
        { text: 'QR로 청중과 화면을 맞추고, 반응·질문을 실시간으로' },
        { text: '강의 후에는 같은 페이지가 복습 자료가 된다' },
      ],
      notes: '지금 보고 있는 이 앱이 그 예시입니다.', image: null,
    },
    {
      id: 's6', index: 5, kind: 'quiz', layout: 'outline',
      title: '확인 문제',
      bullets: [],
      quiz: {
        question: '보존기간 판정을 자동화할 때 가장 중요한 것은?',
        answer: 1,
        options: [
          '판정 속도를 최대한 높이는 것',
          '결과에 근거와 검토자를 함께 남기는 것',
          '모델을 최신 것으로 바꾸는 것',
          '사람의 검토를 없애는 것',
        ],
      },
      notes: '정답 B. 근거 없는 자동 판정은 기록관리에서 쓸 수 없습니다.', image: null,
    },
    {
      id: 's7', index: 6, kind: 'content', layout: 'outline',
      title: '주의할 선',
      bullets: [
        { text: '개인정보·민감정보는 외부 모델로 보내지 않는다' },
        { text: '폐쇄망·내부망 모델, 또는 브라우저 안에서 끝나는 처리' },
        { text: '결과물에는 출처와 검토자 이름을 남긴다' },
        { text: '자동화의 마지막 칸은 언제나 사람의 결재' },
      ],
      notes: '', image: null,
    },
    {
      id: 's8', index: 7, kind: 'content', layout: 'outline',
      title: '정리',
      bullets: [
        { text: 'AI는 규모를 다루고, 사람은 기준을 다룬다', emphasis: true },
        { text: '도구는 근거를 남길 때만 기록관리의 도구가 된다' },
        { text: '다음 단계: 우리 기관 문서 3건으로 직접 해보기' },
      ],
      notes: '질문 받기.', image: null,
    },
  ],
};

export function demoDeck() {
  return JSON.parse(JSON.stringify(DEMO_DECK));
}
