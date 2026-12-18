// Логика Pong без DOM: поле шириной W условных единиц, высота зависит от экрана.
// Сторона 0 — верхняя ракетка, сторона 1 — нижняя.

export const W = 360;
export const STEP = 1 / 120;
export const WIN_SCORE = 7;
export const PADDLE_W = 76;
export const PADDLE_H = 12;
export const BALL_R = 7;
// Отступ ракетки от края: место для пальца, вырез камеры и полоска «Домой».
export const PADDLE_INSET = 84;

const HALF = PADDLE_W / 2;
const REACH = HALF + BALL_R * 0.7;
const SERVE_DELAY = 0.9;
const BASE_SPEED = 300;
const MAX_SPEED = 780;
const SPEEDUP = 1.05;
const MAX_ANGLE = Math.PI / 3;
const HUMAN_SPEED = 2400;

// speed — скорость ракетки, error — промах прицеливания,
// react — с какой доли поля (считая от себя) компьютер замечает мяч.
export const LEVELS = {
  easy: { speed: 190, error: 68, react: 0.6 },
  medium: { speed: 290, error: 54, react: 0.8 },
  hard: { speed: 430, error: 47, react: 1 },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const approach = (from, to, max) => from + clamp(to - from, -max, max);

/** Координата x после отражений от боковых стен. */
export function foldX(x) {
  const lo = BALL_R;
  const span = W - 2 * BALL_R;
  const t = (((x - lo) % (2 * span)) + 2 * span) % (2 * span);
  return lo + (t <= span ? t : 2 * span - t);
}

export class Game {
  /** mode: 'solo' — против компьютера, 'duo' — вдвоём, 'demo' — компьютер сам с собой. */
  constructor({ mode, level = 'medium', height, random = Math.random }) {
    const ai = LEVELS[level];
    this.random = random;
    this.ai = { solo: [ai, null], duo: [null, null], demo: [ai, ai] }[mode];
    this.height = height;
    this.paddles = [0, 1].map(() => ({ x: W / 2, target: W / 2 }));
    this.score = [0, 0];
    this.winner = null;
    this.serve(random() < 0.5 ? 0 : 1);
  }

  /** Линия, от которой отскакивает мяч. */
  faceY(side) {
    return side === 0 ? PADDLE_INSET : this.height - PADDLE_INSET;
  }

  setTarget(side, x) {
    this.paddles[side].target = clamp(x, HALF, W - HALF);
  }

  resize(height) {
    this.ball.y *= height / this.height;
    this.height = height;
  }

  serve(toSide) {
    const angle = (this.random() - 0.5) * (Math.PI / 3.5);
    this.speed = BASE_SPEED;
    this.delay = SERVE_DELAY;
    this.ball = { x: W / 2, y: this.height / 2, vx: 0, vy: 0 };
    this.launch(toSide, angle);
  }

  /** Направляет мяч к стороне toSide под углом angle к вертикали. */
  launch(toSide, angle) {
    this.ball.vx = Math.sin(angle) * this.speed;
    this.ball.vy = Math.cos(angle) * this.speed * (toSide === 0 ? -1 : 1);
    if (this.ai[toSide]) this.aim(toSide);
  }

  aim(side) {
    const { x, y, vx, vy } = this.ball;
    const time = Math.abs((this.faceY(side) - y) / vy);
    const miss = (this.random() * 2 - 1) * this.ai[side].error;
    this.setTarget(side, foldX(x + vx * time) + miss);
  }

  /** Один шаг длиной STEP. Возвращает события: 'hit', 'wall', 'score', 'win'. */
  step() {
    const events = [];
    if (this.winner !== null) return events;

    this.movePaddles();
    if (this.delay > 0) {
      this.delay -= STEP;
      return events;
    }

    const b = this.ball;
    const from = { x: b.x, y: b.y };
    b.x += b.vx * STEP;
    b.y += b.vy * STEP;

    if (b.x < BALL_R || b.x > W - BALL_R) {
      b.x = foldX(b.x);
      b.vx = -b.vx;
      events.push('wall');
    }

    const side = b.vy < 0 ? 0 : 1;
    if (this.tryHit(side, from)) events.push('hit');

    if (b.y < -BALL_R || b.y > this.height + BALL_R) {
      const scorer = 1 - side;
      this.score[scorer] += 1;
      if (this.score[scorer] >= WIN_SCORE) {
        this.winner = scorer;
        events.push('win');
      } else {
        this.serve(side);
        events.push('score');
      }
    }
    return events;
  }

  movePaddles() {
    this.paddles.forEach((p, side) => {
      const ai = this.ai[side];
      if (!ai) {
        p.x = approach(p.x, p.target, HUMAN_SPEED * STEP);
        return;
      }
      const incoming = side === 0 ? this.ball.vy < 0 : this.ball.vy > 0;
      const distance = Math.abs(this.ball.y - this.faceY(side)) / this.height;
      if (!incoming) p.x = approach(p.x, W / 2, ai.speed * 0.5 * STEP);
      else if (distance < ai.react) p.x = approach(p.x, p.target, ai.speed * STEP);
    });
  }

  /** Проверка по пересечению линии ракетки: быстрый мяч не проскочит насквозь. */
  tryHit(side, from) {
    const b = this.ball;
    const dir = side === 0 ? -1 : 1;
    const line = this.faceY(side) - dir * BALL_R;
    if ((line - from.y) * dir < 0 || (line - b.y) * dir > 0) return false;

    const t = b.y === from.y ? 1 : (line - from.y) / (b.y - from.y);
    const offset = from.x + (b.x - from.x) * t - this.paddles[side].x;
    if (Math.abs(offset) > REACH) return false;

    b.y = line;
    this.speed = Math.min(MAX_SPEED, this.speed * SPEEDUP);
    this.launch(1 - side, clamp(offset / REACH, -1, 1) * MAX_ANGLE);
    return true;
  }
}
