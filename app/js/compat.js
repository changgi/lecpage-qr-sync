// compat.js — 옛 릴레이(v1/v2)와도 하이라이트·인트로가 통하도록 만드는 호환 신호.
// 공개 릴레이가 예전 빌드로 떠 있어도(spot 이벤트를 모른다) 발표장이 멈추지 않게 한다.
// v1이 확실히 중계하는 것은 발표자의 `say`(전체 공지)뿐이라, 그 통로에 작은 표식을 실어 보낸다.
// 새 릴레이(v3)는 `spot`·`intro`를 직접 중계하고, 이 호환 신호는 청중이 알아보고 같은 동작을 한다.

export const MARK = '⟦LEC⟧';

/** 짚은 줄 — 페이지와 번호만. 이름(라벨)은 청중이 자기 화면에서 읽는다. */
export function packSpot(page, index) {
  return `${MARK}spot|${Math.max(0, Math.round(Number(page) || 0))}|${index === null || index === undefined ? -1 : Math.round(Number(index))}`;
}

/** 인트로 — 초와 제목(릴레이가 120자로 자르므로 짧게). */
export function packIntro(seconds, title = '') {
  return `${MARK}intro|${Math.max(3, Math.min(10, Number(seconds) || 5))}|${String(title || '').slice(0, 70)}`;
}

/** 받은 공지 글에서 호환 신호를 꺼낸다. 아니면 null. */
export function unpack(text) {
  if (typeof text !== 'string' || !text.startsWith(MARK)) return null;
  const parts = text.slice(MARK.length).split('|');
  const type = parts[0];
  if (type === 'spot') {
    const page = Number(parts[1]);
    const index = Number(parts[2]);
    if (!Number.isFinite(page) || !Number.isFinite(index)) return null;
    return { kind: 'spot', page: Math.max(0, page), index };
  }
  if (type === 'intro') {
    const seconds = Number(parts[1]);
    if (!Number.isFinite(seconds)) return null;
    return { kind: 'intro', seconds: Math.max(3, Math.min(10, seconds)), title: parts.slice(2).join('|') };
  }
  return null;
}
