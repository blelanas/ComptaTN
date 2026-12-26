/**
 * Calculator: evaluates « 1000 + 19 % » or « (250,5 - 20) × 3 ».
 * A percentage after + or − applies to what is on its left, as on a desk calculator.
 */
type Token = { t: 'n'; v: number } | { t: 'op'; v: string };

function tokens(input: string): Token[] | null {
  const s = input.replace(/[×x]/gi, '*').replace(/[÷:]/g, '/').replace(/[−–]/g, '-').replace(/,/g, '.').replace(/\s/g, '');
  const out: Token[] = [];
  const re = /(\d+\.?\d*|\.\d+)|([-+*/()%])/y;
  while (re.lastIndex < s.length) {
    const m = re.exec(s);
    if (!m) return null;
    out.push(m[1] ? { t: 'n', v: Number(m[1]) } : { t: 'op', v: m[2] });
  }
  return out;
}

/** Null when the expression is empty, incomplete or impossible (division by zero). */
export function calculer(input: string): number | null {
  const list = tokens(input);
  if (!list || list.length === 0) return null;
  let i = 0;
  const op = (...v: string[]) => {
    const k = list[i];
    return k?.t === 'op' && v.includes(k.v) ? k.v : null;
  };

  // Returns the value, and whether it was written as a percentage.
  const facteur = (): { v: number; pct: boolean } | null => {
    if (op('-')) {
      i++;
      const f = facteur();
      return f && { v: -f.v, pct: f.pct };
    }
    let v: number;
    if (op('(')) {
      i++;
      const inner = somme();
      if (inner === null || !op(')')) return null;
      i++;
      v = inner;
    } else {
      const k = list[i];
      if (k?.t !== 'n') return null;
      i++;
      v = k.v;
    }
    if (op('%')) {
      i++;
      return { v: v / 100, pct: true };
    }
    return { v, pct: false };
  };

  const produit = (): { v: number; pct: boolean } | null => {
    let left = facteur();
    for (let o = op('*', '/'); left && o; o = op('*', '/')) {
      i++;
      const right = facteur();
      if (!right || (o === '/' && right.v === 0)) return null;
      left = { v: o === '*' ? left.v * right.v : left.v / right.v, pct: false };
    }
    return left;
  };

  const somme = (): number | null => {
    const first = produit();
    if (!first) return null;
    let total = first.v;
    for (let o = op('+', '-'); o; o = op('+', '-')) {
      i++;
      const right = produit();
      if (!right) return null;
      const v = right.pct ? total * right.v : right.v;
      total = o === '+' ? total + v : total - v;
    }
    return total;
  };

  const result = somme();
  return result === null || i < list.length || !Number.isFinite(result) ? null : result;
}

/** 1191 → « 1 191,000 » (three decimals, like every amount in Raqib). */
export function formatResultat(value: number): string {
  const abs = Math.round(Math.abs(value) * 1000) / 1000;
  const [int, dec] = abs.toFixed(3).split('.');
  return `${value < 0 && abs > 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+$)/g, ' ')},${dec}`;
}
