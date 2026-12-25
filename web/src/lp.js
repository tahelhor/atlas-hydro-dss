// Small linear-program builder solved by HiGHS (WebAssembly), the solver the Python models use.
export class LP {
  constructor() { this.lb = []; this.ub = []; this.cost = []; this.rows = []; }
  variable(lb = 0, ub = Infinity) { this.lb.push(lb); this.ub.push(ub); this.cost.push(0); return this.lb.length - 1; }
  minimize(v, weight) { this.cost[v] += weight; }
  /** terms: [[variable, coefficient], ...]; op: '=', '<=' or '>='. */
  constrain(terms, op, rhs) { this.rows.push({ terms, op, rhs }); }

  text() {
    const sum = (terms) => {
      const merged = new Map();
      for (const [v, c] of terms) merged.set(v, (merged.get(v) ?? 0) + c);
      let out = '', n = 0;
      for (const [v, c] of merged) {
        if (c === 0) continue;
        out += `${c < 0 ? ' -' : ' +'} ${Math.abs(c)} v${v}`;
        if (++n % 8 === 0) out += '\n';
      }
      return out || ' 0 v0';
    };
    const lines = ['Minimize', ' obj:' + sum(this.cost.map((c, i) => [i, c])), 'Subject To'];
    this.rows.forEach((r, i) => lines.push(` c${i}:${sum(r.terms)} ${r.op} ${r.rhs}`));
    lines.push('Bounds');
    this.lb.forEach((lb, i) => lines.push(this.ub[i] === Infinity ? ` v${i} >= ${lb}` : ` ${lb} <= v${i} <= ${this.ub[i]}`));
    lines.push('End');
    return lines.join('\n');
  }

  /** Returns { status, objective, value(v) }; values are clipped at 0 like the Python models. */
  solve(highs) {
    const res = highs.solve(this.text(), {});
    const cols = res.Columns ?? {};
    return { status: res.Status, objective: res.ObjectiveValue, value: (v) => Math.max(cols[`v${v}`]?.Primal ?? 0, 0) };
  }
}
