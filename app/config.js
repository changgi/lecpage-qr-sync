// config.js — 배포 위치에 따라 릴레이 주소를 정한다.
// GitHub Pages처럼 정적 호스팅에서는 릴레이 서버가 따로 필요하다.
// 같은 서버(Render·교내 PC)에서 열었다면 비워 두면 그 주소를 그대로 쓴다.
window.LECPAGE_RELAY = /github\.io$/i.test(location.hostname)
  ? 'https://lecpage-relay.onrender.com'
  : (window.LECPAGE_RELAY || '');
