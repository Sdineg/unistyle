import {
  Math as DocxMath,
  MathAngledBrackets,
  MathComponent,
  MathCurlyBrackets,
  MathFraction,
  MathIntegral,
  MathRadical,
  MathRoundBrackets,
  MathRun,
  MathSquareBrackets,
  MathSubScript,
  MathSubSuperScript,
  MathSum,
  MathSuperScript,
} from 'docx';

const LATEX_SYMBOLS: Record<string, string> = {
  cdot: '·',
  times: '×',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  in: '∈',
  notin: '∉',
  ni: '∋',
  subset: '⊂',
  subseteq: '⊆',
  supset: '⊃',
  supseteq: '⊇',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  forall: '∀',
  exists: '∃',
  neg: '¬',
  land: '∧',
  lor: '∨',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  mapsto: '↦',
  ldots: '…',
  cdots: '⋯',
  dots: '…',
  degree: '°',
  circ: '∘',
  // Greek lowercase
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  varpi: 'ϖ',
  rho: 'ρ',
  varrho: 'ϱ',
  sigma: 'σ',
  varsigma: 'ς',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  // Greek uppercase
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
};

const IGNORED_COMMANDS = new Set([
  'left',
  'right',
  'big',
  'Big',
  'bigg',
  'Bigg',
  'bigl',
  'bigr',
  'Bigl',
  'Bigr',
  'displaystyle',
  'textstyle',
  'scriptstyle',
  'limits',
  'nolimits',
]);

const TEXT_WRAPPERS = new Set(['text', 'mathrm', 'mathbf', 'textbf', 'mathit', 'operatorname', 'mbox']);

const KNOWN_FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'lg',
  'exp',
  'max',
  'min',
  'sup',
  'inf',
  'lim',
  'arg',
  'det',
  'dim',
  'ker',
  'softmax',
  'mean',
]);

const BINARY_BREAK_CHARS = new Set(['+', '-', '=', '<', '>', ',', ';', '≤', '≥', '≠', '≈']);

class LatexParser {
  private pos = 0;

  constructor(private readonly src: string) {}

  parseAll(): MathComponent[] {
    return this.parseSequence(null);
  }

  private skipSpaces(): void {
    while (this.pos < this.src.length && /\s/.test(this.src[this.pos])) {
      this.pos++;
    }
  }

  private peek(): string {
    return this.src[this.pos] || '';
  }

  private peekWordAfterSlash(): string {
    if (this.src[this.pos] !== '\\') return '';
    let end = this.pos + 1;
    while (end < this.src.length && /[A-Za-z]/.test(this.src[end])) {
      end++;
    }
    return this.src.slice(this.pos + 1, end);
  }

  private parseSequence(stopChar: string | null, stopAtRightDelim = false): MathComponent[] {
    const out: MathComponent[] = [];
    while (this.pos < this.src.length) {
      this.skipSpaces();
      if (this.pos >= this.src.length) break;

      const ch = this.peek();
      if (stopChar && ch === stopChar) {
        this.pos++;
        break;
      }
      if (stopAtRightDelim && this.peekWordAfterSlash() === 'right') {
        break;
      }

      const next = this.parseTerm();
      if (next.length === 0) break;
      out.push(...next);
    }
    return out;
  }

  private parseArg(): MathComponent[] {
    this.skipSpaces();
    if (this.pos >= this.src.length) {
      return [new MathRun('\u200b')];
    }
    if (this.peek() === '{') {
      this.pos++;
      const items = this.parseSequence('}');
      return items.length > 0 ? items : [new MathRun('\u200b')];
    }
    const atom = this.parseAtom();
    return atom.length > 0 ? atom : [new MathRun('\u200b')];
  }

  private parseBracketOptionalArg(): MathComponent[] | undefined {
    this.skipSpaces();
    if (this.peek() !== '[') return undefined;
    this.pos++;
    const items = this.parseSequence(']');
    return items.length > 0 ? items : undefined;
  }

  private parseTerm(): MathComponent[] {
    this.skipSpaces();
    if (this.pos >= this.src.length) return [];

    // Handle \sum, \int, \prod with subscript/superscript limits + summand body
    const cmd = this.peekWordAfterSlash();
    if (cmd === 'sum' || cmd === 'int' || cmd === 'iint' || cmd === 'prod') {
      this.pos += 1 + cmd.length;
      const { sub, sup } = this.parseSubSupArgs();
      const body = this.parseNaryBody();
      const safeBody = body.length > 0 ? body : [new MathRun('\u200b')];
      if (cmd === 'sum') {
        return [new MathSum({ children: safeBody, subScript: sub, superScript: sup })];
      }
      if (cmd === 'int' || cmd === 'iint') {
        return [new MathIntegral({ children: safeBody, subScript: sub, superScript: sup })];
      }
      const prodHead: MathComponent =
        sub && sup
          ? new MathSubSuperScript({ children: [new MathRun('∏')], subScript: sub, superScript: sup })
          : sub
          ? new MathSubScript({ children: [new MathRun('∏')], subScript: sub })
          : sup
          ? new MathSuperScript({ children: [new MathRun('∏')], superScript: sup })
          : new MathRun('∏');
      return [prodHead, ...safeBody];
    }

    const base = this.parseAtom();
    if (base.length === 0) return [];

    const { sub, sup } = this.parseSubSupArgs();
    if (sub && sup) {
      return [new MathSubSuperScript({ children: base, subScript: sub, superScript: sup })];
    }
    if (sub) {
      return [new MathSubScript({ children: base, subScript: sub })];
    }
    if (sup) {
      return [new MathSuperScript({ children: base, superScript: sup })];
    }
    return base;
  }

  private parseSubSupArgs(): { sub?: MathComponent[]; sup?: MathComponent[] } {
    let sub: MathComponent[] | undefined;
    let sup: MathComponent[] | undefined;

    for (let pass = 0; pass < 2; pass++) {
      this.skipSpaces();
      const ch = this.peek();
      if (ch === '_' && !sub) {
        this.pos++;
        sub = this.parseArg();
      } else if (ch === '^' && !sup) {
        this.pos++;
        sup = this.parseArg();
      } else {
        break;
      }
    }
    return { sub, sup };
  }

  private parseNaryBody(): MathComponent[] {
    const body: MathComponent[] = [];
    while (this.pos < this.src.length) {
      this.skipSpaces();
      if (this.pos >= this.src.length) break;

      const ch = this.peek();
      if (ch === '}' || ch === ')' || ch === ']' || BINARY_BREAK_CHARS.has(ch)) {
        break;
      }
      const word = this.peekWordAfterSlash();
      if (word === 'right' || word === 'le' || word === 'leq' || word === 'ge' || word === 'geq' || word === 'neq' || word === 'approx') {
        break;
      }

      const next = this.parseTerm();
      if (next.length === 0) break;
      body.push(...next);
    }
    return body;
  }

  private readDelimiterToken(): string {
    this.skipSpaces();
    if (this.pos >= this.src.length) return '';
    if (this.src[this.pos] === '\\') {
      const rest = this.src.slice(this.pos);
      if (rest.startsWith('\\{') || rest.startsWith('\\}')) {
        this.pos += 2;
        return rest[1];
      }
      if (rest.startsWith('\\langle')) {
        this.pos += 7;
        return '⟨';
      }
      if (rest.startsWith('\\rangle')) {
        this.pos += 7;
        return '⟩';
      }
      if (rest.startsWith('\\|')) {
        this.pos += 2;
        return '∥';
      }
      const w = this.peekWordAfterSlash();
      if (w) {
        this.pos += 1 + w.length;
        return LATEX_SYMBOLS[w] || w;
      }
    }
    return this.src[this.pos++];
  }

  private parseAtom(): MathComponent[] {
    this.skipSpaces();
    if (this.pos >= this.src.length) return [];

    const ch = this.peek();

    if (ch === '{') {
      this.pos++;
      return this.parseSequence('}');
    }

    if (ch === '\\') {
      const after = this.src[this.pos + 1] || '';
      if (after === ',' || after === ':' || after === ';' || after === ' ' || after === '!') {
        this.pos += 2;
        return after === '!' ? [] : [new MathRun(' ')];
      }
      if ('{}%$_&#'.includes(after)) {
        this.pos += 2;
        return [new MathRun(after)];
      }
      if (after === '|') {
        this.pos += 2;
        return [new MathRun('∥')];
      }

      const word = this.peekWordAfterSlash();
      if (!word) {
        this.pos += 2;
        return [new MathRun(after)];
      }
      this.pos += 1 + word.length;

      if (word === 'left') {
        const openDelim = this.readDelimiterToken();
        const inner = this.parseSequence(null, true);
        if (this.peekWordAfterSlash() === 'right') {
          this.pos += 6; // '\right'
          this.readDelimiterToken();
        }
        const safeInner = inner.length > 0 ? inner : [new MathRun('\u200b')];
        if (openDelim === '[') {
          return [new MathSquareBrackets({ children: safeInner })];
        }
        if (openDelim === '{') {
          return [new MathCurlyBrackets({ children: safeInner })];
        }
        if (openDelim === '⟨') {
          return [new MathAngledBrackets({ children: safeInner })];
        }
        if (openDelim === '(') {
          return [new MathRoundBrackets({ children: safeInner })];
        }
        if (openDelim === '.') {
          return safeInner;
        }
        return [new MathRun(openDelim), ...safeInner, new MathRun(openDelim === '|' ? '|' : '')];
      }

      if (word === 'right') {
        const closeDelim = this.readDelimiterToken();
        return closeDelim === '.' ? [] : [new MathRun(closeDelim)];
      }

      if (word === 'frac' || word === 'dfrac' || word === 'tfrac') {
        const numerator = this.parseArg();
        const denominator = this.parseArg();
        return [new MathFraction({ numerator, denominator })];
      }

      if (word === 'sqrt') {
        const degree = this.parseBracketOptionalArg();
        const children = this.parseArg();
        return [new MathRadical({ degree, children })];
      }

      if (TEXT_WRAPPERS.has(word)) {
        this.skipSpaces();
        if (this.peek() === '{') {
          const start = this.pos + 1;
          let depth = 1;
          let i = start;
          while (i < this.src.length && depth > 0) {
            if (this.src[i] === '{') depth++;
            else if (this.src[i] === '}') depth--;
            i++;
          }
          const raw = this.src.slice(start, Math.max(start, i - 1));
          this.pos = i;
          return raw ? [new MathRun(raw)] : [];
        }
        return this.parseArg();
      }

      if (IGNORED_COMMANDS.has(word)) {
        return [];
      }

      if (LATEX_SYMBOLS[word]) {
        return [new MathRun(LATEX_SYMBOLS[word])];
      }

      if (KNOWN_FUNCTIONS.has(word)) {
        return [new MathRun(word)];
      }

      return [new MathRun(word)];
    }

    // Consume plain number or single variable / operator character
    if (/[0-9]/.test(ch)) {
      let numEnd = this.pos + 1;
      while (numEnd < this.src.length && /[0-9.,]/.test(this.src[numEnd])) {
        numEnd++;
      }
      const num = this.src.slice(this.pos, numEnd);
      this.pos = numEnd;
      return [new MathRun(num)];
    }

    if (ch === '-') {
      this.pos++;
      return [new MathRun('−')];
    }

    if (BINARY_BREAK_CHARS.has(ch)) {
      this.pos++;
      return [new MathRun(` ${ch} `)];
    }

    this.pos++;
    return [new MathRun(ch)];
  }
}

/**
 * Strips document-level LaTeX wrappers (`\begin{equation}`, `\label{...}`, `\tag{...}`,
 * outer `$$...$$`, `\[...\]`, `$...$`) that users frequently paste from papers/editors.
 */
export function sanitizeLatexInput(raw: string): string {
  let cleaned = (raw || '').trim();
  if (!cleaned) return '';

  cleaned = cleaned
    .replace(/\\begin\{(?:equation|align|gather|multline)\*?\}/gi, '')
    .replace(/\\end\{(?:equation|align|gather|multline)\*?\}/gi, '')
    .replace(/\\label\{[^}]*\}/g, '')
    .replace(/\\tag\*?\{[^}]*\}/g, '')
    .trim();

  if (
    (cleaned.startsWith('$$') && cleaned.endsWith('$$') && cleaned.length >= 4) ||
    (cleaned.startsWith('\\[') && cleaned.endsWith('\\]') && cleaned.length >= 4)
  ) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (cleaned.startsWith('$') && cleaned.endsWith('$') && cleaned.length >= 2) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  return cleaned.replace(/\s*\n+\s*/g, ' ').trim();
}

export function latexToMathComponents(latex: string): MathComponent[] {
  const cleaned = sanitizeLatexInput(latex);
  if (!cleaned) return [new MathRun('\u200b')];
  try {
    const parsed = new LatexParser(cleaned).parseAll();
    return parsed.length > 0 ? parsed : [new MathRun(cleaned)];
  } catch {
    return [new MathRun(cleaned)];
  }
}

export function latexToDocxMath(latex: string): DocxMath {
  return new DocxMath({
    children: latexToMathComponents(latex),
  });
}
