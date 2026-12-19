// FSRS 思路的轻量实现（非 Anki 完整拟合）：
// 用 stability（记忆稳定度，天）+ difficulty（1-10）+ retrievability（当前可提取率）
// 按每次答题等级与实际间隔调下一次间隔。存量卡无 stability 时由 interval/ease 播种。
const GRADES = ['again', 'hard', 'good', 'easy'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round2 = (v) => Math.round(v * 100) / 100;

const normalizeGrade = (body = {}) => {
  const g = String(body.grade || '').toLowerCase();
  if (GRADES.includes(g)) return g;
  if (body.correct === true || body.correct === 'true' || body.correct === 1) return 'good';
  return 'again';
};

// R = (1 + elapsed / (9*S))^-1，elapsed=S 时 R=0.9（目标保持率）
const retrievability = (elapsedDays, stability) => {
  const s = Math.max(0.1, Number(stability) || 1);
  const t = Math.max(0, Number(elapsedDays) || 0);
  return Math.pow(1 + t / (9 * s), -1);
};

const intervalForStability = (stability, targetRetention = 0.9) => {
  const s = Math.max(0.1, Number(stability) || 1);
  const days = 9 * s * (1 / targetRetention - 1); // = S 当 target=0.9
  return clamp(Math.round(days), 1, 365);
};

const seedFromLegacy = (card) => {
  const interval = Math.max(1, Number(card.interval_days) || 1);
  const ease = clamp(Number(card.ease) || 2.5, 1.3, 2.8);
  const accuracy = card.review_count ? card.correct_count / card.review_count : null;
  return {
    stability: interval,
    // ease 越高越容易；正确率低难度上调
    difficulty: clamp(11 - ease * 2.5 + (accuracy === null ? 0 : (0.85 - accuracy) * 4), 1, 10)
  };
};

/**
 * @param card 现有卡（可含 stability/difficulty/lapses/review_history/last_review_date）
 * @param grade again|hard|good|easy
 * @param elapsedDays 距上次复习天数（首次为 0）
 */
const schedule = (card, grade, elapsedDays = 0) => {
  const seeded = seedFromLegacy(card);
  let stability = Number(card.stability) > 0 ? Number(card.stability) : seeded.stability;
  let difficulty = Number(card.difficulty) > 0 ? clamp(Number(card.difficulty), 1, 10) : seeded.difficulty;
  const isNew = !card.review_count;
  const r = isNew ? 1 : retrievability(elapsedDays, stability);
  let lapses = Number(card.lapses) || 0;

  // 难度按等级漂移并向 5 均值回归（FSRS 思路）
  const gradeDelta = { again: 0.8, hard: 0.35, good: -0.15, easy: -0.5 }[grade];
  difficulty = clamp(difficulty + gradeDelta + (5 - difficulty) * 0.05, 1, 10);

  if (isNew) {
    stability = { again: 0.5, hard: 1.2, good: 2.5, easy: 5 }[grade];
    if (grade === 'again') lapses += 0; // 首次没记住不算 lapse
  } else if (grade === 'again') {
    lapses += 1;
    // 遗忘后稳定度大幅回落，但保留部分记忆痕迹（答对历史越多保留越多）
    const retention = clamp(0.25 + (card.correct_count || 0) * 0.02, 0.25, 0.45);
    stability = Math.max(0.5, stability * retention);
  } else {
    // 答对增长：越难的卡、间隔越久还记得（R 低）、等级越高，增长越多
    const gradeFactor = { hard: 0.55, good: 1, easy: 1.6 }[grade];
    const difficultyFactor = clamp((11 - difficulty) / 6, 0.35, 1.7);
    const recallBonus = 1 + (1 - r) * 1.2;
    // 提前复习（elapsed << stability）增长打折，避免刷间隔
    const earlyFactor = clamp(elapsedDays / Math.max(1, stability), 0.15, 1);
    const growth = 1 + 0.9 * gradeFactor * difficultyFactor * recallBonus * earlyFactor;
    stability = clamp(stability * growth, 0.5, 365);
  }

  const intervalDays = grade === 'again' ? 1 : intervalForStability(stability);
  return {
    grade,
    stability: round2(stability),
    difficulty: round2(difficulty),
    retrievability: round2(r),
    interval_days: intervalDays,
    lapses,
    // ease 兼容旧字段/旧客户端展示
    ease: round2(clamp(2.8 - (difficulty - 1) * 0.16, 1.3, 2.8))
  };
};

module.exports = { GRADES, normalizeGrade, retrievability, intervalForStability, schedule };
