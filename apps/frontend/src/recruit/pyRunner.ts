// 지원자 노트북을 브라우저에서 돌린다(Pyodide = WASM 파이썬, pandas·numpy·matplotlib·scikit-learn).
// 지원자 코드는 믿을 수 없으므로 sandbox="allow-scripts"(allow-same-origin 없음) iframe 안에서만 돈다:
// 출처가 따로라 이 앱의 로그인 토큰(localStorage)·쿠키에 손대지 못한다. 주고받는 건 postMessage(코드·결과)뿐이다.
// 퀘스트 데이터(CSV)는 iframe이 서명 URL에서 받아 작업 폴더에 둔다. 지원자 코드의 경로가 달라도
// (구글 드라이브 경로 등) 파일 이름이 같으면 찾도록 read_csv·open을 감싼다. google.colab은 빈 모듈로 대신한다.

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";

const PRELUDE = `
import sys, io, os, types, base64, builtins, ast, traceback, warnings
warnings.filterwarnings("ignore")
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
__figs = []
def __show(*a, **k):
    for n in plt.get_fignums():
        buf = io.BytesIO(); plt.figure(n).savefig(buf, format="png", bbox_inches="tight"); __figs.append(base64.b64encode(buf.getvalue()).decode())
    plt.close("all")
plt.show = __show
colab = types.ModuleType("google.colab"); colab.drive = types.SimpleNamespace(mount=lambda *a, **k: print("(구글 드라이브 연결은 건너뛰어요)"))
google = types.ModuleType("google"); google.colab = colab
sys.modules["google"] = google; sys.modules["google.colab"] = colab
def __find(p):
    if isinstance(p, (str, os.PathLike)) and not os.path.exists(p):
        name = os.path.basename(str(p))
        for root, _, files in os.walk("/home/pyodide"):
            if name in files: return os.path.join(root, name)
    return p
__open = builtins.open
builtins.open = lambda f, *a, **k: __open(__find(f), *a, **k)
try:
    import pandas as pd
    for fn in ("read_csv", "read_excel", "read_json", "read_parquet"):
        orig = getattr(pd, fn)
        setattr(pd, fn, (lambda o: lambda f, *a, **k: o(__find(f), *a, **k))(orig))
except Exception: pass
__displayed = []
def display(*objs):
    for o in objs: __displayed.append(o)
builtins.display = display
def __render(o):
    h = getattr(o, "_repr_html_", None)
    if callable(h):
        try:
            v = h()
            if v: return {"html": v}
        except Exception: pass
    return {"text": repr(o)}
def __run(code):
    global __figs, __displayed
    __figs, __displayed = [], []
    out, err = io.StringIO(), io.StringIO()
    so, se = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    result, error = None, None
    try:
        tree = ast.parse(code)
        last = tree.body[-1] if tree.body and isinstance(tree.body[-1], ast.Expr) else None
        if last: tree.body = tree.body[:-1]
        exec(compile(tree, "<cell>", "exec"), globals())
        if last:
            v = eval(compile(ast.Expression(last.value), "<cell>", "eval"), globals())
            if v is not None: __displayed.append(v)
        if plt.get_fignums(): __show()
    except Exception:
        error = traceback.format_exc(limit=-3)
    finally:
        sys.stdout, sys.stderr = so, se
    return {"stdout": out.getvalue(), "stderr": err.getvalue(), "images": list(__figs), "outputs": [__render(o) for o in __displayed], "error": error}
`;

export const SRCDOC = `<!doctype html><meta charset="utf-8"><script src="${PYODIDE}pyodide.js"></script><script>
let py;
const send = (m) => parent.postMessage(m, "*");
addEventListener("message", async (e) => {
  const m = e.data || {};
  try {
    if (m.type === "init") {
      py = await loadPyodide({ indexURL: "${PYODIDE}" });
      send({ type: "status", text: "패키지 받는 중" });
      await py.loadPackage(["pandas", "numpy", "matplotlib", "scikit-learn", "micropip"]);
      try { await py.pyimport("micropip").install("seaborn"); } catch (_) {}
      send({ type: "status", text: "데이터 받는 중" });
      for (const f of m.files) {
        const r = await fetch(f.url);
        py.FS.writeFile("/home/pyodide/" + f.name, new Uint8Array(await r.arrayBuffer()));
      }
      py.runPython(${JSON.stringify(PRELUDE)});
      send({ type: "ready" });
    } else if (m.type === "run") {
      py.globals.set("__code", m.code);
      const r = await py.runPythonAsync("__run(__code)");
      send({ type: "result", id: m.id, result: r.toJs({ dict_converter: Object.fromEntries }) });
      r.destroy();
    }
  } catch (err) {
    send({ type: m.type === "run" ? "result" : "error", id: m.id, result: { error: String(err), stdout: "", stderr: "", images: [], outputs: [] }, error: String(err) });
  }
});
send({ type: "loaded" });
<\/script>`;

export type RunResult = { stdout: string; stderr: string; images: string[]; outputs: ({ html: string } | { text: string })[]; error: string | null };

export class PyRunner {
  private frame: HTMLIFrameElement;
  private waiting = new Map<number, (r: RunResult) => void>();
  private seq = 0;
  private onMessage = (e: MessageEvent) => {
    if (e.source !== this.frame.contentWindow) return; // 우리가 만든 iframe의 메시지만
    const m = e.data ?? {};
    if (m.type === "loaded") this.frame.contentWindow?.postMessage({ type: "init", files: this.files }, "*");
    else if (m.type === "status") this.onStatus(m.text);
    else if (m.type === "ready") this.onStatus("ready");
    else if (m.type === "error") this.onStatus(`error:${m.error}`);
    else if (m.type === "result") {
      this.waiting.get(m.id)?.(m.result);
      this.waiting.delete(m.id);
    }
  };

  constructor(
    private files: { name: string; url: string }[],
    private onStatus: (s: string) => void,
  ) {
    this.frame = document.createElement("iframe");
    this.frame.setAttribute("sandbox", "allow-scripts");
    this.frame.style.display = "none";
    this.frame.srcdoc = SRCDOC;
    window.addEventListener("message", this.onMessage);
    document.body.appendChild(this.frame);
    onStatus("파이썬 받는 중");
  }

  run(code: string): Promise<RunResult> {
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.frame.contentWindow?.postMessage({ type: "run", id, code }, "*");
    });
  }

  dispose() {
    window.removeEventListener("message", this.onMessage);
    this.frame.remove();
  }
}
