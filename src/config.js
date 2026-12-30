// 🍢 포장마차 주방 시뮬레이터 — 공용 설정값
export const BUILD = '2026-12-30.1';

export const MENUS = {
  tteok: { id: 'tteok', name: '떡볶이', station: 'tteok', price: 4000, color: '#e23a2c' },
  fish: { id: 'fish', name: '어묵탕', station: 'fish', price: 2500, color: '#e8a23a' },
  fry: { id: 'fry', name: '튀김', station: 'fry', price: 3000, color: '#d9a53a' },
};
export const STATION_KEYS = ['tteok', 'fish', 'fry'];
export const STATION_NAMES = { tteok: '떡볶이', fish: '어묵탕', fry: '튀김' };

export const FRY_VARIANTS = {
  gimmari: { id: 'gimmari', name: '김말이', price: 3000 },
  ojingeo: { id: 'ojingeo', name: '오징어', price: 3500 },
  mandu: { id: 'mandu', name: '만두', price: 3000 },
};
export const FRY_VARIANT_KEYS = ['gimmari', 'ojingeo', 'mandu'];

export const TTEQ_ING = ['rice', 'fish', 'onion'];
export const TTEQ_ING_NAMES = { rice: '떡', fish: '어묵', onion: '파' };

export const TUNE = {
  // 떡볶이
  stirTurnsFull: 1.25, // 한 바퀴 반 휘저으면 게이지 100%
  stirNeeded: 0.86,    // 이만큼 휘저으면 접시로 퍼 담을 수 있음
  stirLo: 0.86,
  pourSauceDur: 1.35,
  scoopDur: 1.0,
  // 익힘 (어묵·튀김)
  cookFish: 13.0,
  cookFry: 12.5,
  perfectLo: 0.70,
  perfectHi: 0.90,
  warnAt: 0.90,
  burnAt: 1.06,
  liftMin: 0.50,
  // 어묵
  dipSkewerDur: 0.45,
  liftDur: 0.55,
  cupDur: 0.45,
  brothDur: 1.0,
  // 튀김
  dipFryDur: 0.85,
  dropDur: 0.38,
  liftBasketDur: 0.6,
  plateFryDur: 0.8,
  shakesNeeded: 3,
  // 영업
  patience: [85, 82, 80, 78, 76],
  ordersPerDay: [6, 7, 8, 8, 8],
  maxActive: [2, 2, 3, 3, 3],
  firstDelay: 0.4,
  nextDelay: 2.2,
  settleDelay: 1.6,
  // 점수
  tipPerfect: 1000,
  tipGood: 500,
  gradePerfect: 0.88,
  gradeGood: 0.68,
};

export const STORE_KEY = 'pk_records_v1';
