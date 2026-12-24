import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlertIcon, CircleCheckIcon, MailIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ApiClientError,
  createSignupRequest,
  getMe,
  verifySignupRequest,
} from "../lib/api";
import { AuthLoading, AuthStage } from "../components/AuthStage";
import { signInWithGoogle, signOut, supabase } from "../../lib/supabase";
import { useSession } from "../../lib/useSession";

const RESEND_COOLDOWN_SECONDS = 60;

type Mode = "login" | "signup";
type SignupStep = "form" | "otp" | "done";

export function Login() {
  const session = useSession();
  const navigate = useNavigate();
  const [masterAsk, setMasterAsk] = useState(false);
  const masterTaps = useRef<number[]>([]);

  const [mode, setMode] = useState<Mode>("login");
  const [step, setStep] = useState<SignupStep>("form");
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  const [cohort, setCohort] = useState("");
  const [name, setName] = useState("");
  const [desiredEmail, setDesiredEmail] = useState("");
  // 같은 기수에 이름이 같은 사람이 있다고 서버가 알려 줄 때만 명단 이메일 칸을 연다.
  const [askListed, setAskListed] = useState(false);
  const [listedEmail, setListedEmail] = useState("");
  const [listedError, setListedError] = useState("");

  const [signupRequestId, setSignupRequestId] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState<string>();
  const [terminalFailure, setTerminalFailure] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // 이미 로그인된 세션으로 이 페이지(또는 OAuth 리다이렉트 대상인 "/")에
  // 도달하면 /me로 role을 물어본다.
  // - alumni는 갈 곳이 hr 하나뿐이라 바로 그리로 보낸다(기존과 동일).
  // - acting/admin은 갈 수 있는 곳이 여럿(dh·hr, admin은 +admin)이라 곧장
  //   보내지 않고, 고르게 해주는 /index로 보낸다(ARCHITECTURE_PORTAL.md §2).
  const [redirecting, setRedirecting] = useState(false);
  useEffect(() => {
    if (!session) return;
    setRedirecting(true);
    (async () => {
      try {
        const me = await getMe(session.access_token);
        // 로그인 전에 가던 곳(예: Claude 연결 허용 화면)이 있으면 그리로 돌아간다.
        let back: string | null = null;
        try {
          back = sessionStorage.getItem("gh-after-login");
          sessionStorage.removeItem("gh-after-login");
        } catch {
          /* 저장소를 못 쓰면 기본 경로 */
        }
        if (back?.startsWith("/mcp/connect")) return navigate(back, { replace: true });
        navigate(me.role === "alumni" ? me.redirectPath : "/index", {
          replace: true,
        });
      } catch (e) {
        setRedirecting(false);
        setLoginError(e instanceof ApiClientError ? e.message : "계정 정보를 확인하지 못했어요. 관리자에게 문의하세요.");
        // 명단에 없음(403)·서버 연결 실패 등 실제 이유를 보여준다.
        toast.error(
          e instanceof ApiClientError
            ? e.message
            : "계정 정보를 확인하지 못했어요. 관리자에게 문의하세요.",
        );
        // 명단에 없거나 인증이 안 될 때만 로그아웃한다. 서버 재시작·네트워크 끊김 같은 일시 오류로 세션을 버리지 않는다.
        if (e instanceof ApiClientError && e.code === "FORBIDDEN") await signOut();
        // 인증 실패는 대개 오래 켜 둔 창의 만료된 토큰이다 — 먼저 세션을 새로 받아 보고(성공하면 세션이 바뀌어 다시 확인한다),
        // Supabase가 세션 자체를 거절할 때만 로그아웃한다. 네트워크 오류로는 로그아웃하지 않는다.
        if (e instanceof ApiClientError && e.code === "UNAUTHENTICATED") {
          const { error } = await supabase.auth.refreshSession();
          if (error && error.name !== "AuthRetryableFetchError") await signOut();
        }
      }
    })();
  }, [session]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(
      () => setCooldown((c) => Math.max(0, c - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [cooldown]);

  // 기수·이름을 바꾸면 다른 사람이므로 명단 이메일은 다시 묻는다.
  function clearListed() {
    setAskListed(false);
    setListedEmail("");
    setListedError("");
  }

  function resetSignup() {
    clearListed();
    setStep("form");
    setSignupRequestId(undefined);
    setSentTo(undefined);
    setOtp("");
    setOtpError(undefined);
    setTerminalFailure(false);
    setCooldown(0);
  }

  async function submitSignupForm() {
    if (!cohort.trim() || !name.trim() || !desiredEmail.trim()) {
      toast.warning("기수·이름·이메일을 모두 입력해주세요.");
      return;
    }
    if (askListed && !listedEmail.trim()) {
      setListedError("학회 명단에 적힌 이메일을 입력해 주세요.");
      return;
    }
    setListedError("");
    setBusy(true);
    try {
      const result = await createSignupRequest({
        cohort: cohort.trim(),
        name: name.trim(),
        desiredEmail: desiredEmail.trim(),
        ...(askListed && listedEmail.trim() ? { listedEmail: listedEmail.trim() } : {}),
      });
      setSignupRequestId(result.signupRequestId);
      setSentTo(result.sentTo);
      setStep("otp");
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (e) {
      if (e instanceof ApiClientError && e.fieldErrors?.listedEmail) {
        setAskListed(true);
        setListedError(e.fieldErrors.listedEmail);
      } else if (e instanceof ApiClientError) toast.error(e.message);
      else toast.error("가입 신청 중 오류가 발생했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function resendOtp() {
    if (cooldown > 0) return;
    setBusy(true);
    try {
      const result = await createSignupRequest({
        cohort: cohort.trim(),
        name: name.trim(),
        desiredEmail: desiredEmail.trim(),
        ...(askListed && listedEmail.trim() ? { listedEmail: listedEmail.trim() } : {}),
      });
      setSignupRequestId(result.signupRequestId);
      setSentTo(result.sentTo);
      setOtp("");
      setOtpError(undefined);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success("인증코드를 다시 보냈어요.");
    } catch (e) {
      if (e instanceof ApiClientError) toast.error(e.message);
      else toast.error("재전송 중 오류가 발생했어요.");
    } finally {
      setBusy(false);
    }
  }

  async function submitOtp() {
    if (!signupRequestId || !otp.trim()) return;
    setBusy(true);
    setOtpError(undefined);
    try {
      await verifySignupRequest(signupRequestId, otp.trim());
      setStep("done");
    } catch (e) {
      const isExhausted =
        e instanceof ApiClientError &&
        (e.message.includes("만료") || e.message.includes("초과"));
      if (isExhausted) {
        setTerminalFailure(true);
      } else if (e instanceof ApiClientError) {
        setOtpError(e.message);
      } else {
        setOtpError("인증 중 오류가 발생했어요.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    setLoginError("");
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch {
      setLoginError("Google 로그인을 시작할 수 없어요.");
      toast.error("Google 로그인을 시작할 수 없어요.");
      setBusy(false);
    }
  }

  if (session === undefined || redirecting) {
    return (
      <AuthStage>
        <AuthLoading />
      </AuthStage>
    );
  }

  function tapForMaster() {
    const now = Date.now();
    masterTaps.current = masterTaps.current.filter((t) => now - t < 3000).concat(now);
    if (masterTaps.current.length >= 5) setMasterAsk(true);
  }

  return (
    <AuthStage>
      <div className="login-layout">
        {/* 왼쪽 브랜드 소개(휴대폰에선 카드 위로 올라온다) */}
        <section className="login-brand">
          {/* 마스터 키 칸은 숨겨 둔다: 이 줄을 빨리 다섯 번 누르면 열린다(주소창 없는 홈 화면 앱용, MasterLogin). */}
          <div className="login-eyebrow" onClick={tapForMaster}>
            GROWTH HACKERS IN SNU
          </div>
          <h1>
            그로스해커스
            <br />
            어드민
          </h1>
          <p>
            서울대 데이터 분석 학회 Growth Hackers의 운영과 네트워킹을 위한
            공간이에요. 기수와 이름을 확인한 학회원만 이용할 수 있어요.
          </p>
        </section>

        <div className="login-card">
          <div className="login-card-body">
            <h2 className="login-card-title">
              {mode === "login" ? "로그인" : "회원가입"}
            </h2>
            <p className="login-card-sub">
              {mode === "login"
                ? "가입한 Google 계정으로 입장해요."
                : "기수·이름 확인 후 Google 계정으로 가입해요."}
            </p>

            <ToggleGroup
              type="single"
              variant="outline"
              className="login-mode mb-5 w-full"
              value={mode}
              onValueChange={(v) => {
                if (!v) return;
                setMode(v as Mode);
                resetSignup();
              }}
            >
              <ToggleGroupItem value="login" className="flex-1">
                Google로 로그인
              </ToggleGroupItem>
              <ToggleGroupItem value="signup" className="flex-1">
                Google로 회원가입
              </ToggleGroupItem>
            </ToggleGroup>

            {mode === "login" && (
              <div className="stack">
                {loginError && (
                  <Alert variant="destructive">
                    <CircleAlertIcon />
                    <AlertTitle>{loginError}</AlertTitle>
                  </Alert>
                )}
                <p className="text-muted-foreground">
                  이미 가입한 계정으로 Google 로그인해요.
                </p>
                <Button
                  type="primary"
                  block
                  size="large"
                  loading={busy}
                  onClick={handleGoogleLogin}
                >
                  Google로 로그인
                </Button>
                <MasterLogin forceAsk={masterAsk} />
              </div>
            )}

            {mode === "signup" && step === "form" && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitSignupForm();
                }}
              >
                <Field>
                  <FieldLabel>기수 *</FieldLabel>
                  <Input
                    value={cohort}
                    onChange={(e) => {
                      setCohort(e.target.value);
                      clearListed();
                    }}
                    placeholder="예: 19"
                    disabled={busy}
                  />
                </Field>
                <Field>
                  <FieldLabel>이름 *</FieldLabel>
                  <Input
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearListed();
                    }}
                    placeholder="예: 박지윤"
                    disabled={busy}
                  />
                </Field>
                <Field>
                  <FieldLabel>사용할 구글 이메일 *</FieldLabel>
                  <Input
                    type="email"
                    value={desiredEmail}
                    onChange={(e) => setDesiredEmail(e.target.value)}
                    placeholder="앞으로 로그인에 쓸 구글 계정"
                    disabled={busy}
                  />
                </Field>
                {askListed && (
                  <Field>
                    <FieldLabel htmlFor="signup-listed-email">학회 명단에 적힌 이메일 *</FieldLabel>
                    <Input
                      id="signup-listed-email"
                      type="email"
                      autoFocus
                      value={listedEmail}
                      onChange={(e) => setListedEmail(e.target.value)}
                      aria-invalid={Boolean(listedError)}
                      aria-describedby={listedError ? "signup-listed-error" : undefined}
                      disabled={busy}
                    />
                    {listedError && <FieldError id="signup-listed-error">{listedError}</FieldError>}
                  </Field>
                )}
                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  size="large"
                  loading={busy}
                >
                  인증코드 받기
                </Button>
              </form>
            )}

            {mode === "signup" && step === "otp" && !terminalFailure && (
              <div className="stack">
                <Alert>
                  <MailIcon />
                  <AlertTitle>인증코드가 발송됐어요</AlertTitle>
                  <AlertDescription>
                    {`그로스해커스 홈페이지에 등록된 이메일(${sentTo})로 인증코드를 보냈어요. 메일함을 확인해 6자리 코드를 입력해주세요.`}
                  </AlertDescription>
                </Alert>
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitOtp();
                  }}
                >
                  <Field data-invalid={Boolean(otpError)}>
                    <FieldLabel>인증코드</FieldLabel>
                    <Input
                      value={otp}
                      onChange={(e) =>
                        setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      placeholder="6자리 숫자"
                      maxLength={6}
                      disabled={busy}
                      autoFocus
                      inputMode="numeric"
                      aria-invalid={Boolean(otpError)}
                    />
                    {otpError && <FieldError>{otpError}</FieldError>}
                  </Field>
                  <Button
                    type="primary"
                    htmlType="submit"
                    block
                    size="large"
                    loading={busy}
                    disabled={otp.length !== 6}
                  >
                    인증하기
                  </Button>
                </form>
                <Button
                  block
                  disabled={cooldown > 0 || busy}
                  onClick={resendOtp}
                >
                  {cooldown > 0
                    ? `인증코드 재전송 (${cooldown}초 후 가능)`
                    : "인증코드 재전송"}
                </Button>
                <Button type="link" onClick={resetSignup}>
                  ← 처음부터 다시
                </Button>
              </div>
            )}

            {mode === "signup" && terminalFailure && (
              <div className="stack">
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>인증에 실패했어요</AlertTitle>
                  <AlertDescription>관리자에게 문의하세요.</AlertDescription>
                </Alert>
                <Button block onClick={resetSignup}>
                  처음부터 다시 신청
                </Button>
              </div>
            )}

            {mode === "signup" && step === "done" && (
              <div className="stack">
                <Alert>
                  <CircleCheckIcon />
                  <AlertTitle>가입이 완료됐어요</AlertTitle>
                  <AlertDescription>
                    {`${desiredEmail} 계정으로 Google 로그인해주세요.`}
                  </AlertDescription>
                </Alert>
                <Button
                  type="primary"
                  block
                  size="large"
                  loading={busy}
                  onClick={handleGoogleLogin}
                >
                  Google로 로그인
                </Button>
              </div>
            )}
          </div>
          <div className="login-card-foot">
            <span>
              {mode === "login" ? "처음이신가요?" : "이미 가입하셨나요?"}
            </span>
            <button
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "signup" : "login");
                resetSignup();
              }}
            >
              {mode === "login" ? "회원가입" : "로그인"}
            </button>
          </div>
        </div>
      </div>
    </AuthStage>
  );
}

// 마스터 계정: 구글 연동 없이 이 기기에 저장한 키(= Supabase 비밀번호)로 로그인한다(core.members.is_master).
// 키가 저장된 기기에만 버튼이 보이고, 처음 한 번은 /login?master 에서 키를 넣는다(주소창 없는 홈 화면 앱은
// 로그인 화면 위 "GROWTH HACKERS IN SNU"를 빨리 다섯 번 누른다). 키는 이 브라우저 localStorage에만 있다.
const MASTER_EMAIL = "master@gh.snu";
const MASTER_KEY = "gh-master-key";
function readMasterKey() {
  try {
    return localStorage.getItem(MASTER_KEY) ?? "";
  } catch {
    return "";
  }
}
function MasterLogin({ forceAsk = false }: { forceAsk?: boolean }) {
  const [saved, setSaved] = useState(readMasterKey);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const asking = !saved && (forceAsk || new URLSearchParams(window.location.search).has("master"));
  if (!saved && !asking) return null;
  async function login(key: string) {
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: MASTER_EMAIL, password: key });
    setBusy(false);
    if (error) {
      toast.error("마스터 키가 맞지 않아요.");
      // 저장된 키가 틀렸으면(키를 바꾼 뒤 등) 지우고 다시 넣게 한다.
      try {
        localStorage.removeItem(MASTER_KEY);
      } catch {
        // 무시
      }
      return;
    }
    try {
      localStorage.setItem(MASTER_KEY, key);
    } catch {
      // 저장이 막힌 브라우저면 다음에 다시 넣는다.
    }
    setSaved(key);
  }
  if (saved)
    return (
      <Button block loading={busy} onClick={() => void login(saved)}>
        이 기기의 마스터 키로 로그인
      </Button>
    );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (input.trim()) void login(input.trim());
      }}
    >
      <Field>
        <FieldLabel>마스터 키</FieldLabel>
        <Input type="password" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} disabled={busy} />
      </Field>
      <Button htmlType="submit" block loading={busy}>
        이 기기에 저장하고 로그인
      </Button>
    </form>
  );
}
