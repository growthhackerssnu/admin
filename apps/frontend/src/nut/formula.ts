// 예산 계산식. 저장 형식은 서버(financeRepository의 evaluateFormula)와 같다: "80000 * summer-participants".
// 화면에서는 이름을 직접 치지 않고 드롭다운으로 고른다(계산식 만들기). 괄호·함수가 들어간 식은
// 만들기로 나타낼 수 없어서 '고급 편집'에서 글자로 고친다.

export type Op = "+" | "-" | "*" | "/";
export type Term = { type: "number"; value: number } | { type: "param"; id: string };
// 값 [연산 값]… 을 한 줄로 잇는다. 곱셈·나눗셈이 먼저인 건 서버 계산과 같다.
export type Chain = { first: Term; rest: Array<{ op: Op; term: Term }> };

export const opLabel: Record<Op, string> = { "*": "×", "/": "÷", "+": "+", "-": "−" };
const functions = new Set(["round", "ceil", "floor", "min", "max", "abs"]);

type Token =
  | { type: "number"; value: number }
  | { type: "name"; value: string }
  | { type: "op"; value: Op }
  | { type: "punct"; value: "(" | ")" | "," };

function tokenize(expression: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z][A-Za-z0-9_-]*)|([-+*/])|([(),]))/y;
  let index = 0;
  while (index < expression.length) {
    if (!expression.slice(index).trim()) break;
    pattern.lastIndex = index;
    const match = pattern.exec(expression);
    if (!match) {
      const char = expression.slice(index).trim()[0];
      throw new Error(`계산식에 쓸 수 없는 글자가 있습니다: ${char}`);
    }
    index = pattern.lastIndex;
    if (match[1]) tokens.push({ type: "number", value: Number(match[1]) });
    else if (match[2]) tokens.push({ type: "name", value: match[2] });
    else if (match[3]) tokens.push({ type: "op", value: match[3] as Op });
    else tokens.push({ type: "punct", value: match[4] as "(" | ")" | "," });
  }
  if (!tokens.length) throw new Error("계산식을 입력하세요.");
  return tokens;
}

// 괄호·함수 없이 "값 연산 값 …"이면 만들기로 바꾼다. 아니면 null.
export function parseChain(expression: string): Chain | null {
  let tokens: Token[];
  try {
    tokens = tokenize(expression);
  } catch {
    return null;
  }
  const term = (token: Token | undefined): Term | null =>
    token?.type === "number"
      ? { type: "number", value: token.value }
      : token?.type === "name" && !functions.has(token.value)
        ? { type: "param", id: token.value }
        : null;
  const first = term(tokens[0]);
  if (!first || tokens.length % 2 === 0) return null;
  const rest: Chain["rest"] = [];
  for (let index = 1; index < tokens.length; index += 2) {
    const op = tokens[index];
    const next = term(tokens[index + 1]);
    if (op?.type !== "op" || !next) return null;
    rest.push({ op: op.value, term: next });
  }
  return { first, rest };
}

const termText = (term: Term) => (term.type === "number" ? String(term.value) : term.id);

export function chainToExpression(chain: Chain) {
  return [termText(chain.first), ...chain.rest.flatMap(({ op, term }) => [op, termText(term)])].join(" ");
}

// 단가 × 수량: "숫자 * (숫자|설정)" 한 가지 모양.
export function asUnitPrice(chain: Chain | null) {
  if (!chain || chain.first.type !== "number" || chain.rest.length !== 1 || chain.rest[0]!.op !== "*") return null;
  return { price: chain.first.value, quantity: chain.rest[0]!.term };
}

// 설정에 없는 이름(함수 이름은 뺀다). 오타를 한 번에 모두 보여주려고 따로 센다.
export function unknownNames(expression: string, values: Map<string, number>) {
  let tokens: Token[];
  try {
    tokens = tokenize(expression);
  } catch {
    return [];
  }
  const names = tokens.flatMap((token, index) => {
    const next = tokens[index + 1];
    const isCall = next?.type === "punct" && next.value === "(";
    return token.type === "name" && !isCall && !values.has(token.value) ? [token.value] : [];
  });
  return [...new Set(names)];
}

// 서버와 같은 문법으로 계산한다(미리보기용, 원 단위 반올림).
export function evaluate(expression: string, values: Map<string, number>) {
  const tokens = tokenize(expression);
  let index = 0;
  const peek = () => tokens[index];
  const isPunct = (value: string) => {
    const token = peek();
    return token?.type === "punct" && token.value === value;
  };
  const expect = (value: ")" | ",") => {
    if (!isPunct(value)) throw new Error(`계산식에 '${value}'가 빠졌습니다.`);
    index += 1;
  };
  const sum = (): number => {
    let value = term();
    for (let token = peek(); token?.type === "op" && (token.value === "+" || token.value === "-"); token = peek()) {
      index += 1;
      value = token.value === "+" ? value + term() : value - term();
    }
    return value;
  };
  const term = (): number => {
    let value = unary();
    for (let token = peek(); token?.type === "op" && (token.value === "*" || token.value === "/"); token = peek()) {
      index += 1;
      const right = unary();
      if (token.value === "/" && right === 0) throw new Error("0으로 나눌 수 없습니다.");
      value = token.value === "*" ? value * right : value / right;
    }
    return value;
  };
  const unary = (): number => {
    const token = peek();
    if (token?.type === "op" && (token.value === "+" || token.value === "-")) {
      index += 1;
      return token.value === "-" ? -unary() : unary();
    }
    return primary();
  };
  const primary = (): number => {
    const token = tokens[index++];
    if (!token) throw new Error("계산식이 덜 끝났습니다. 마지막에 값이 필요합니다.");
    if (token.type === "number") return token.value;
    if (token.type === "punct" && token.value === "(") {
      const value = sum();
      expect(")");
      return value;
    }
    if (token.type !== "name") throw new Error("계산식에서 값(숫자나 설정)이 있어야 할 자리가 비었습니다.");
    if (isPunct("(")) {
      index += 1;
      const args = [sum()];
      while (isPunct(",")) {
        index += 1;
        args.push(sum());
      }
      expect(")");
      const one = args.length === 1 ? args[0]! : null;
      if (token.value === "round" && one !== null) return Math.round(one);
      if (token.value === "floor" && one !== null) return Math.floor(one);
      if (token.value === "ceil" && one !== null) return Math.ceil(one);
      if (token.value === "abs" && one !== null) return Math.abs(one);
      if (token.value === "min") return Math.min(...args);
      if (token.value === "max") return Math.max(...args);
      throw new Error(`지원하지 않는 함수입니다: ${token.value}`);
    }
    const value = values.get(token.value);
    if (value === undefined) throw new Error(`설정에 없는 이름입니다: ${token.value}`);
    return value;
  };
  const result = sum();
  if (index !== tokens.length || !Number.isFinite(result)) throw new Error("계산식을 해석할 수 없습니다.");
  return Math.round(result);
}

// 저장 전 확인: 금액이나 한글 오류 메시지.
export function checkFormula(expression: string, values: Map<string, number>): { value: number } | { error: string } {
  const unknown = unknownNames(expression, values);
  if (unknown.length)
    return { error: `설정에 없는 이름이 있습니다: ${unknown.join(", ")}. '설정' 탭에 있는 기준만 쓸 수 있습니다.` };
  try {
    return { value: evaluate(expression, values) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "계산식을 해석할 수 없습니다." };
  }
}
