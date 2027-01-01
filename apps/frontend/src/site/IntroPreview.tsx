import { Monitor, Smartphone } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPublicSite, type PublicSite } from "./api";
import { projectsFromRecords, type PublicProject } from "./content";
import { DESKTOP_WIDTH, MOBILE_WIDTH, useFit } from "./useFit";
import "./editor.css";

// 공개 소개 한 건을 진짜 홈페이지 프로젝트 상세(public/site/project-view.html)로 보여 준다.
// 페이지는 미리보기 모드(?preview=1)라 API를 부르지 않고 여기서 보내는 데이터로 그린다(site.js startEditing(readonly)):
//   페이지 → 여기: ghs-ready(떴음)
//   여기 → 페이지: ghs-data(ghsnu.com 공개 내용 + 이 소개는 쓰는 중인 내용으로 바꿔 끼운 목록)
// 페이지 안 링크(다른 프로젝트·메뉴)로 옮겨 가도 미리보기 모드는 유지되고, 뜰 때마다 같은 데이터를 다시 보낸다.

const norm = (id: string) => id.replace(/-/g, "");

// "예시": 잘 쓴 공개 소개(26-2Q 더브이씨)를 ghsnu.com에 올라간 그대로 보여 준다.
const EXAMPLE_ID = "3ae40bd10676808e9256d1b52a1f8915";

export function IntroPreview({ record }: { record: PublicProject }) {
  const [site, setSite] = useState<PublicSite | null>(null);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [view, setView] = useState<"example" | "mine">("mine");
  const example = site?.projects.find((p) => norm(p.id) === EXAMPLE_ID) ?? null;
  const showExample = view === "example" && !!example;
  const fit = useFit(device === "desktop" ? DESKTOP_WIDTH : MOBILE_WIDTH);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    fetchPublicSite().then(setSite, () => setSite({ content: null, projects: [], people: [], leaders: null }));
  }, []);

  const send = useCallback(() => {
    if (!site) return;
    if (showExample) {
      frame.current?.contentWindow?.postMessage(
        { type: "ghs-data", content: site.content, stats: site.stats, projects: site.projects, people: site.people, leaders: site.leaders, recent: site.recent, internal: site.internal },
        window.location.origin,
      );
      return;
    }
    const mine = projectsFromRecords([record], [])[0]!;
    const at = site.projects.findIndex((p) => norm(p.id) === norm(mine.id));
    const projects = at < 0 ? [mine, ...site.projects] : site.projects.map((p, i) => (i === at ? mine : p));
    frame.current?.contentWindow?.postMessage(
      { type: "ghs-data", content: site.content, stats: site.stats, projects, people: site.people, leaders: site.leaders, recent: site.recent, internal: site.internal },
      window.location.origin,
    );
  }, [site, record, showExample]);

  // 쓰는 중엔 잠깐 모아서 보낸다(글자마다 페이지를 다시 그리지 않게).
  useEffect(() => {
    const timer = setTimeout(send, 150);
    return () => clearTimeout(timer);
  }, [send]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if ((event.data as { type?: string })?.type === "ghs-ready") send();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);

  return (
    <section className="pi-preview" aria-label="홈페이지 미리보기">
      <div className="pr-editor__toolbar">
        <div className="pr-editor__devices" role="radiogroup" aria-label="미리볼 프로젝트">
          {(
            [
              ["example", "예시"],
              ["mine", "내 프로젝트"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={(value === "example") === showExample}
              disabled={value === "example" && !example}
              title={value === "example" ? "더브이씨 소개 보기" : "쓰는 중인 소개 보기"}
              onClick={() => setView(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="pi-preview__spacer" />
        <div className="pr-editor__devices" role="radiogroup" aria-label="미리보기 크기">
          {(
            [
              ["desktop", "데스크톱", Monitor],
              ["mobile", "모바일", Smartphone],
            ] as const
          ).map(([value, label, Icon]) => (
            <button key={value} type="button" role="radio" aria-checked={device === value} title={`${label}로 보기`} onClick={() => setDevice(value)}>
              <Icon size={14} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>
      <div ref={fit.stage} className={`pr-editor__stage pi-preview__stage is-${device}`}>
        <iframe
          ref={frame}
          className="pr-editor__preview"
          title="홈페이지 미리보기"
          src={`/site/project-view.html?id=${encodeURIComponent(showExample ? example.id : record.notionPageId)}&preview=1`}
          style={{
            width: device === "desktop" ? DESKTOP_WIDTH : MOBILE_WIDTH,
            height: fit.height || undefined,
            transform: fit.scale < 1 ? `scale(${fit.scale})` : undefined,
          }}
        />
      </div>
    </section>
  );
}
