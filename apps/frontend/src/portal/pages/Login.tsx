import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useState } from "react";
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

  const [mode, setMode] = useState<Mode>("login");
  const [step, setStep] = useState<SignupStep>("form");
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  const [cohort, setCohort] = useState("");
  const [name, setName] = useState("");
  const [desiredEmail, setDesiredEmail] = useState("");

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
        setLoginError(e instanceof ApiClientError ? e.message : "계정 정보를 확인하지 못했습니다. 관리자에게 문의하세요.");
        // 명단에 없음(403)·서버 연결 실패 등 실제 이유를 보여준다.
        toast.error(
          e instanceof ApiClientError
            ? e.message
            : "계정 정보를 확인하지 못했습니다. 관리자에게 문의하세요.",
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

  function resetSignup() {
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
    setBusy(true);
    try {
      const result = await createSignupRequest({
        cohort: cohort.trim(),
        name: name.trim(),
        desiredEmail: desiredEmail.trim(),
      });
      setSignupRequestId(result.signupRequestId);
      setSentTo(result.sentTo);
      setStep("otp");
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (e) {
      if (e instanceof ApiClientError) toast.error(e.message);
      else toast.error("가입 신청 중 오류가 발생했습니다.");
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
      });
      setSignupRequestId(result.signupRequestId);
      setSentTo(result.sentTo);
      setOtp("");
      setOtpError(undefined);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success("인증코드를 다시 보냈습니다.");
    } catch (e) {
      if (e instanceof ApiClientError) toast.error(e.message);
      else toast.error("재전송 중 오류가 발생했습니다.");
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
        setOtpError("인증 중 오류가 발생했습니다.");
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
      setLoginError("Google 로그인을 시작할 수 없습니다.");
      toast.error("Google 로그인을 시작할 수 없습니다.");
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

  return (
    <AuthStage>
      <div className="login-layout">
        {/* 왼쪽 브랜드 소개(휴대폰에선 카드 위로 올라온다) */}
        <section className="login-brand">
          <div className="login-eyebrow">GROWTH HACKERS IN SNU</div>
          <h1>
            그로스해커스
            <br />
            어드민
          </h1>
          <p>
            서울대 데이터 분석 학회 Growth Hackers의 운영과 네트워킹을 위한
            공간입니다. 기수와 이름을 확인한 학회원만 이용할 수 있어요.
          </p>
        </section>

        <div className="login-card">
          <div className="login-card-body">
            <h2 className="login-card-title">
              {mode === "login" ? "로그인" : "회원가입"}
            </h2>
            <p className="login-card-sub">
              {mode === "login"
                ? "가입한 Google 계정으로 입장합니다."
                : "기수·이름 확인 후 Google 계정으로 가입합니다."}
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
                  이미 가입한 계정으로 Google 로그인합니다.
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
                <MasterLogin />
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
                    onChange={(e) => setCohort(e.target.value)}
                    placeholder="예: 19"
                    disabled={busy}
                  />
                </Field>
                <Field>
                  <FieldLabel>이름 *</FieldLabel>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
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
                  <AlertTitle>인증코드가 발송됐습니다</AlertTitle>
                  <AlertDescription>
                    {`그로스해커스 홈페이지에 등록된 이메일(${sentTo})로 인증코드를 보냈습니다. 메일함을 확인해 6자리 코드를 입력해주세요.`}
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
                  <AlertTitle>인증에 실패했습니다</AlertTitle>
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
                  <AlertTitle>가입이 완료됐습니다</AlertTitle>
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
// 키가 저장된 기기에만 버튼이 보이고, 처음 한 번은 /login?master 에서 키를 넣는다. 키는 이 브라우저 localStorage에만 있다.
const MASTER_EMAIL = "master@ghsnu.invalid";
const MASTER_KEY = "gh-master-key";
function readMasterKey() {
  try {
    return localStorage.getItem(MASTER_KEY) ?? "";
  } catch {
    return "";
  }
}
function MasterLogin() {
  const [saved, setSaved] = useState(readMasterKey);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const asking = !saved && new URLSearchParams(window.location.search).has("master");
  if (!saved && !asking) return null;
  async function login(key: string) {
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: MASTER_EMAIL, password: key });
    setBusy(false);
    if (error) {
      toast.error("마스터 키가 맞지 않습니다.");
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
