export const routes = [
  ['Descenso infinito', 'Supera tu marca sin perder las tres vidas.'],
  ['Expedición', 'Vence al Leviatán a 3000 m. +1 vida por zona y cada 5 plancton.'],
  ['Contrarreloj', 'Suma puntos en 120 s. Nueva ruta cada lunes.'],
  ['Arrecife tranquilo', 'Sin daño. Reúne 15 plancton para volver a casa.'],
  ['Desafío diario', 'Alcanza 1000 m con la mitad de recarga.']
] as const;

export const forms = [
  ['Resonador', 'Doble eco', 'El sonar ilumina más tiempo.'],
  ['Caparazón', 'Onda de choque', 'Absorbe un golpe por zona.'],
  ['Anguilín', 'Turbo', 'Acelera y atrae plancton cercano.']
] as const;
export const hints = [
  'Corrientes suaves',
  'Corriente oscilante',
  'Pulso térmico',
  'Eco retardado',
  'Reflejo lateral',
  'Usa el sonar para abrir las puertas'
];
export const coatings = ['#56ebff', '#ffbd72', '#c298ff', '#8affb0', '#ff84b1', '#fff492', '#ffffff'];
export const finishDepth = 3000;
export const seasonLevel = (xp: number) => Math.min(30, Math.floor(xp / 100));

export function routeSeed(route: number, time = Date.now()) {
  const day = Math.floor(time / 86400000);
  if (route === 4) return day;
  if (route === 2) return Math.floor((day + 3) / 7);
  return route === 1 ? 73129 : null;
}

export function goalReached(route: number, depth: number, seconds: number, food: number) {
  switch (route) {
    case 1:
      return depth >= finishDepth;
    case 2:
      return seconds >= 120;
    case 3:
      return food >= 15;
    case 4:
      return depth >= 1000;
    default:
      return false;
  }
}

const key = 'amphiber.voyages.v1';
export function freshProfile() {
  return {
    route: 0,
    form: 0,
    tint: 0,
    xp: 0,
    discovered: 0,
    daily: -1,
    week: -1,
    weeklyBest: 0,
    victories: 0
  };
}
export type Profile = ReturnType<typeof freshProfile>;
export function parseProfile(raw: string): Profile {
  const p = freshProfile();
  try {
    const saved = JSON.parse(raw);
    for (const k of Object.keys(p) as (keyof Profile)[]) {
      if (Number.isSafeInteger(saved?.[k]) && saved[k] >= 0) p[k] = saved[k];
    }
    if (p.route >= routes.length) p.route = 0;
    if (p.form >= forms.length) p.form = 0;
    if (p.tint > Math.floor(seasonLevel(p.xp) / 5)) p.tint = 0;
  } catch {
    /* Ignore damaged data without touching the station save. */
  }
  return p;
}
export function readProfile() {
  try {
    return parseProfile(localStorage.getItem(key) || '{}');
  } catch {
    return freshProfile();
  }
}
export const profile = readProfile();
export function saveProfile() {
  try {
    localStorage.setItem(key, JSON.stringify(profile));
  } catch {
    /* Session-only in private mode. */
  }
}

export function settle(
  p: Profile,
  route: number,
  seed: number,
  depth: number,
  score: number,
  food: number,
  won: boolean
) {
  let xp = Math.floor(depth / 10) + food * 4;
  let label = won ? 'Objetivo cumplido' : 'Fin de inmersión';
  if (route === 2) {
    p.weeklyBest = Math.max(p.week === seed ? p.weeklyBest : 0, score);
    p.week = seed;
    label = score >= 3500 ? 'Oro' : score >= 2200 ? 'Plata' : score >= 1000 ? 'Bronce' : label;
  }
  if (won && route === 4 && p.daily !== seed) {
    p.daily = seed;
    xp += 100;
  }
  if (won && route === 1) {
    p.victories++;
    xp += 200;
    label = 'Expedición completada';
  }
  if (won && route === 3) xp += 25;
  const before = seasonLevel(p.xp);
  p.xp += xp;
  const level = seasonLevel(p.xp);
  return {
    label,
    xp,
    level,
    points: (level - before) * 50,
    progress: level === 30 ? 'Pase completo' : 100 - (p.xp % 100) + ' XP para el nivel ' + (level + 1)
  };
}
