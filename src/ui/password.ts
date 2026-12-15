import { translate } from '../i18n';

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/',
} as const;

const COMMON = [
  'password',
  'qwerty',
  '123456',
  '123456789',
  '111111',
  'letmein',
  'admin',
  'welcome',
  'monkey',
  'dragon',
  'iloveyou',
  'football',
  'master',
  'sunshine',
];

export interface PasswordOptions {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
}

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
};

function randomIndex(max: number): number {
  if (max <= 0) throw new RangeError('max must be positive');
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0]! < limit) return buffer[0]! % max;
  }
}

function shuffle(chars: string[]): string[] {
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars;
}

export function generatePassword(options: PasswordOptions): string {
  const enabled = (Object.keys(SETS) as (keyof typeof SETS)[]).filter((key) => options[key]);
  if (enabled.length === 0) throw new Error(translate('Выберите хотя бы один набор символов'));

  const length = Math.max(enabled.length, Math.min(128, Math.round(options.length)));
  const pool = enabled.map((key) => SETS[key]).join('');
  const chars: string[] = enabled.map((key) => SETS[key][randomIndex(SETS[key].length)]!);

  while (chars.length < length) {
    chars.push(pool[randomIndex(pool.length)]!);
  }
  return shuffle(chars).join('');
}

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  hint: string;
}

export function passwordStrength(password: string): Strength {
  if (!password) {
    return { score: 0, label: translate('Пусто'), hint: translate('Введите пароль') };
  }
  const lower = password.toLowerCase();
  if (COMMON.some((common) => lower.includes(common))) {
    return {
      score: 0,
      label: translate('Очень слабый'),
      hint: translate('Этот пароль есть в списке частых'),
    };
  }

  const classes =
    Number(/[a-z]/.test(password)) +
    Number(/[A-Z]/.test(password)) +
    Number(/[0-9]/.test(password)) +
    Number(/[^a-zA-Z0-9]/.test(password));

  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (password.length >= 16) score += 1;
  if (classes >= 3) score += 1;
  if (password.length >= 20 && classes >= 3) score = 4;

  const labels = ['Очень слабый', 'Слабый', 'Средний', 'Хороший', 'Надёжный'];
  const hints = [
    'Увеличьте длину и разнообразие символов',
    'Добавьте длину или спецсимволы',
    'Минимум 12 символов и 3 класса символов',
    'Хорошо, но можно длиннее',
    'Отлично',
  ];
  const clamped = Math.max(0, Math.min(4, score)) as Strength['score'];
  return {
    score: clamped,
    label: translate(labels[clamped]!),
    hint: translate(hints[clamped]!),
  };
}
