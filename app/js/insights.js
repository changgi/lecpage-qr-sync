// insights.js — 청중이 보낸 글에서 키워드와 요약을 뽑는다(발표자 라이브 보드·리포트 공용).
// 형태소 분석기 없이도 한국어에서 쓸 만한 결과가 나오도록 조사 꼬리만 떼어 낸다.

const PARTICLES = [
  '으로서', '으로써', '에서는', '에게서', '이라고', '라고는', '이라도', '에서도', '에게는',
  '부터', '까지', '처럼', '보다', '마다', '조차', '밖에', '이나', '라도', '으로', '에서',
  '에게', '라고', '라는', '한테', '께서', '에는', '에도', '이랑', '든지', '이란', '란',
  '이', '가', '을', '를', '은', '는', '의', '에', '로', '도', '만', '과', '와', '께', '랑',
];

const STOPWORDS = new Set([
  '그리고', '그러나', '하지만', '그래서', '때문', '때문에', '있습니다', '합니다', '됩니다', '입니다',
  '했습니다', '입니다만', '이런', '저런', '그런', '우리', '저는', '제가', '너무', '정말', '많이',
  '조금', '가장', '대한', '관한', '통해', '대해', '하고', '하는', '되는', '있는', '없는', '같은',
  '따라', '위해', '이것', '저것', '그것', '것은', '것을', '수가', '등등', '및', '더', '잘', '못',
  '안', '좀', '네', '예', '어', '음', '와', '과', '은', '는', '이', '가', '을', '를', '의', '에',
  '로', '도', '만', '수', '등', '때', '거', '것', '분', '중', '더', '왜', '뭐', '어떻게', '언제',
  '누가', '어디', '지금', '오늘', '내일', '다시', '아주', '진짜', '완전', '계속', '역시', '혹시',
  '어디서', '무엇', '어떤', '어떻게', '누구', '여기', '거기', '저기', '좋았',
]);

/** 서술어 어미로 끝나는 말은 키워드가 아니다("됐어요", "합니다"). */
const VERB_ENDING = /(니다|습니|어요|아요|여요|해요|에요|예요|세요|나요|가요|네요|군요|지요|까요|래요|대요|한다|된다|이다|였다|하다|되다|있다|없다|같다|보입니다|주세요|합니다|했습니다|됩니다)$/;

/** 조사 꼬리를 떼어 낸다. 두 글자 이상이 남을 때만. */
export function stripParticle(word) {
  for (const particle of PARTICLES) {
    if (word.length > particle.length + 1 && word.endsWith(particle)) {
      return word.slice(0, word.length - particle.length);
    }
  }
  return word;
}

/** 글 목록에서 키워드 빈도를 센다. */
export function extractKeywords(texts, { limit = 14, minCount = 1 } = {}) {
  const counts = new Map();
  for (const raw of texts || []) {
    const cleaned = String(raw || '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[^0-9A-Za-z가-힣#\s]/g, ' ');
    for (const token of cleaned.split(/\s+/)) {
      const hash = /^#[^\s#]+/.exec(token);
      // #해시태그는 청중이 스스로 고른 키워드다 — 조사·서술어 필터를 건너뛴다.
      let word = hash ? hash[0].replace(/^#+/g, '') : token;
      if (!word) continue;
      if (!hash) word = stripParticle(word.trim());
      if (!word) continue;
      if (!hash && /^[\d.]+$/.test(word)) continue;
      if (!hash && STOPWORDS.has(word)) continue;
      if (word.length < 2) continue;
      if (word.length > 14) continue;
      if (!hash && VERB_ENDING.test(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= minCount)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

export const REACTION_LABELS = {
  like: '이해됐어요',
  lost: '헷갈려요',
  fast: '빨라요',
  slow: '천천히',
  clap: '좋아요',
};

/** 반응 합계 → 사람이 읽는 목록. */
export function reactionList(reactions = {}) {
  return Object.entries(REACTION_LABELS)
    .map(([key, label]) => ({ key, label, count: reactions[key] || 0 }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
}

/** 퀴즈 장 하나의 응답 분포 → 비율 포함 행. */
export function quizRows(slide, counts = {}) {
  const options = slide?.quiz?.options || [];
  const total = options.reduce((n, _opt, i) => n + (counts[String(i)] || 0), 0);
  return options.map((text, i) => {
    const count = counts[String(i)] || 0;
    return {
      key: String.fromCharCode(65 + i),
      text,
      count,
      percent: total ? Math.round((count / total) * 100) : 0,
    };
  });
}

/** 발표 세션을 리포트·보드가 쓰는 하나의 모델로 정리한다. */
export function summarizeSession({ deck, room, reactions, checks, quiz, questions, notes, audiencePeak, startedAt, endedAt }) {
  const all = [...(questions || []), ...(notes || [])];
  const keywords = extractKeywords(all.map((item) => item.text));
  const answered = (questions || []).filter((q) => q.answered).length;
  return {
    deckTitle: deck?.title || '이름 없는 강의',
    room: room || '',
    slides: deck?.slides?.length || 0,
    startedAt,
    endedAt,
    audiencePeak: audiencePeak || 0,
    reactions: reactions || {},
    reactionRows: reactionList(reactions),
    checks: checks || {},
    quiz: quiz || {},
    quizSlides: (deck?.slides || []).filter((slide) => slide.kind === 'quiz' && slide.quiz),
    questions: questions || [],
    notes: notes || [],
    answered,
    keywords,
  };
}
