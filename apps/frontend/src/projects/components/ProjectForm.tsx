import { useEffect, useMemo, useState } from "react";
import { App as AntApp, Form, Input, Modal, Select, Switch } from "antd";
import { getPeople, type PersonSummary } from "../../hr/lib/api";
import {
  createProject,
  getProjectOptions,
  searchCompanies,
  updateProject,
  type CompanyOption,
  type ProjectDetail,
  type ProjectOptions,
} from "../api";
import { parseQuarterLabel, quarterChoices } from "../lib/quarters";

// 프로젝트 만들기(목록)·고치기(상세) 창. 서버에서 Notion 백서 페이지에 바로 쓰고(역반영)
// 대협 프로젝트 행·백서 캐시까지 맞춘다. 사람은 그핵드인 명단에서만 고른다.

const NEW_COMPANY = "new:";

// 그핵드인 명단에서 사람 고르기. 고른 사람은 칩으로 보이고 ×로 뺀다.
function PeopleSelect({
  people,
  value,
  onChange,
  placeholder,
}: {
  people: PersonSummary[] | undefined;
  value: string[];
  onChange: (ids: string[]) => void;
  placeholder: string;
}) {
  const options = useMemo(
    () =>
      (people ?? []).map((p) => ({
        value: p.notionPageId,
        label: `${p.name} (${p.cohort}기)`,
      })),
    [people],
  );
  return (
    <Select
      mode="multiple"
      loading={!people}
      value={value}
      onChange={onChange}
      options={options}
      optionFilterProp="label"
      placeholder={placeholder}
      allowClear
    />
  );
}

function usePeopleAndOptions(token: string, userId: string) {
  const { message } = AntApp.useApp();
  const [people, setPeople] = useState<PersonSummary[]>();
  const [options, setOptions] = useState<ProjectOptions>({ technology: [], industry: [] });
  useEffect(() => {
    getPeople(token, userId)
      .then(setPeople)
      .catch(() => message.error("그핵드인 명단을 불러오지 못했습니다."));
    getProjectOptions()
      .then(setOptions)
      .catch(() => {}); // 선택지가 없어도 직접 입력할 수 있다
  }, [token, userId]);
  return { people, options };
}

const toOptions = (values: string[]) => values.map((v) => ({ value: v, label: v }));

export function ProjectCreateModal({
  token,
  userId,
  onClose,
  onCreated,
}: {
  token: string;
  userId: string;
  onClose: () => void;
  onCreated: (notionPageId: string) => void;
}) {
  const { message } = AntApp.useApp();
  const { people, options } = usePeopleAndOptions(token, userId);
  const quarters = useMemo(() => quarterChoices(), []);
  const [companyQuery, setCompanyQuery] = useState("");
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [company, setCompany] = useState<string>();
  const [quarter, setQuarter] = useState(quarters[1]?.value);
  const [side, setSide] = useState(false);
  const [pageName, setPageName] = useState("");
  const [title, setTitle] = useState("");
  const [technology, setTechnology] = useState<string[]>([]);
  const [industry, setIndustry] = useState<string[]>([]);
  const [pmIds, setPmIds] = useState<string[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const query = companyQuery.trim();
    if (!query) return;
    const timer = setTimeout(() => {
      searchCompanies(query)
        .then(setCompanies)
        .catch(() => setCompanies([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [companyQuery]);

  const query = companyQuery.trim();
  const companyOptions = [
    ...companies.map((c) => ({ value: c.id, label: c.name })),
    ...(query && !companies.some((c) => c.name === query)
      ? [{ value: `${NEW_COMPANY}${query}`, label: `+ 새 기업 "${query}" 만들기` }]
      : []),
  ];
  const chosenQuarter = quarters.find((q) => q.value === quarter);
  const companyName = company?.startsWith(NEW_COMPANY)
    ? company.slice(NEW_COMPANY.length)
    : companies.find((c) => c.id === company)?.name;
  const autoName =
    companyName && chosenQuarter
      ? `${companyName} (${chosenQuarter.label.replace("-", ".")}${side ? "-S" : ""})`
      : "기업 (26.4Q)";

  async function submit() {
    if (!company || !chosenQuarter || !title.trim()) {
      message.warning("기업, 분기, 한줄설명을 입력하세요.");
      return;
    }
    setSaving(true);
    try {
      const result = await createProject({
        company: company.startsWith(NEW_COMPANY)
          ? { name: company.slice(NEW_COMPANY.length) }
          : { id: company },
        pageName: pageName.trim() || undefined,
        title: title.trim(),
        year: chosenQuarter.year,
        quarter: chosenQuarter.quarter,
        side,
        technology,
        industry,
        pmIds,
        memberIds,
      });
      if (result.templateCopied) message.success("프로젝트를 만들었습니다. Notion 백서 페이지도 생겼어요.");
      else message.warning("프로젝트를 만들었지만 백서 템플릿 본문은 복사하지 못했습니다. Notion에서 채워 주세요.");
      onCreated(result.notionPageId);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "프로젝트를 만들지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      title="프로젝트 만들기"
      okText="만들기"
      cancelText="취소"
      confirmLoading={saving}
      onOk={() => void submit()}
      onCancel={onClose}
      width={640}
      destroyOnHidden
    >
      <Form layout="vertical">
        <Form.Item label="기업" required extra="대협봇 기업 목록에서 고릅니다. 없으면 새로 만듭니다.">
          <Select
            showSearch
            filterOption={false}
            value={company}
            onSearch={setCompanyQuery}
            onChange={setCompany}
            options={companyOptions}
            placeholder="기업 이름으로 검색"
            notFoundContent={query ? "검색 중…" : "기업 이름을 입력하세요"}
          />
        </Form.Item>
        <Form.Item label="분기" required>
          <Select value={quarter} onChange={setQuarter} options={quarters} style={{ width: 160 }} />{" "}
          <Switch checked={side} onChange={setSide} /> Side 프로젝트
        </Form.Item>
        <Form.Item label="제목" extra="비워 두면 기존 백서처럼 '기업 (분기)'로 만듭니다.">
          <Input value={pageName} onChange={(e) => setPageName(e.target.value)} placeholder={autoName} maxLength={200} />
        </Form.Item>
        <Form.Item label="한줄설명" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
        </Form.Item>
        <Form.Item label="산업 분류" extra="대협 기록에만 남습니다(Notion의 산업 분류는 기업 DB에서 자동으로 옵니다).">
          <Select mode="tags" value={industry} onChange={setIndustry} options={toOptions(options.industry)} />
        </Form.Item>
        <Form.Item label="기술분류">
          <Select mode="tags" value={technology} onChange={setTechnology} options={toOptions(options.technology)} />
        </Form.Item>
        <Form.Item label="PM">
          <PeopleSelect people={people} value={pmIds} onChange={setPmIds} placeholder="이름으로 검색" />
        </Form.Item>
        <Form.Item label="참여인원" extra="PM은 참여인원에 자동으로 들어갑니다.">
          <PeopleSelect people={people} value={memberIds} onChange={setMemberIds} placeholder="이름으로 검색" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v) => b.includes(v));

export function ProjectEditModal({
  project,
  token,
  userId,
  onClose,
  onSaved,
}: {
  project: ProjectDetail;
  token: string;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = AntApp.useApp();
  const { people, options } = usePeopleAndOptions(token, userId);
  const quarters = useMemo(() => quarterChoices(), []);
  const initial = useMemo(
    () => ({
      quarter: parseQuarterLabel(project.quarter)?.value,
      side: /-S\)\s*$/.test(project.title),
      oneLiner: project.oneLiner ?? "",
      technology: project.technology,
      pmIds: project.members.filter((m) => m.isPm).map((m) => m.notionPageId),
      memberIds: project.members.filter((m) => !m.isPm).map((m) => m.notionPageId),
    }),
    [project],
  );
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  async function submit() {
    const chosen = quarters.find((q) => q.value === form.quarter) ?? parseQuarterLabel(project.quarter);
    const peopleChanged = !sameSet(form.pmIds, initial.pmIds) || !sameSet(form.memberIds, initial.memberIds);
    const quarterChanged = form.quarter !== initial.quarter || form.side !== initial.side;
    const patch = {
      ...(peopleChanged ? { pmIds: form.pmIds, memberIds: form.memberIds } : {}),
      ...(form.oneLiner.trim() && form.oneLiner !== initial.oneLiner ? { oneLiner: form.oneLiner.trim() } : {}),
      ...(!sameSet(form.technology, initial.technology) ? { technology: form.technology } : {}),
      ...(quarterChanged && chosen ? { year: chosen.year, quarter: chosen.quarter, side: form.side } : {}),
    };
    if (!Object.keys(patch).length) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await updateProject(project.notionPageId, userId, patch);
      message.success("저장했습니다. Notion에도 반영됐어요.");
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      title="프로젝트 정보·사람 연결"
      okText="저장"
      cancelText="취소"
      confirmLoading={saving}
      onOk={() => void submit()}
      onCancel={onClose}
      width={640}
      destroyOnHidden
    >
      <Form layout="vertical">
        <Form.Item label="PM">
          <PeopleSelect people={people} value={form.pmIds} onChange={(v) => set("pmIds", v)} placeholder="이름으로 검색해 추가" />
        </Form.Item>
        <Form.Item label="참여인원" extra="PM은 참여인원에 자동으로 들어갑니다.">
          <PeopleSelect people={people} value={form.memberIds} onChange={(v) => set("memberIds", v)} placeholder="이름으로 검색해 추가" />
        </Form.Item>
        <Form.Item label="한줄설명">
          <Input value={form.oneLiner} onChange={(e) => set("oneLiner", e.target.value)} maxLength={300} />
        </Form.Item>
        <Form.Item label="기술분류">
          <Select mode="tags" value={form.technology} onChange={(v) => set("technology", v)} options={toOptions(options.technology)} />
        </Form.Item>
        <Form.Item label="분기" extra="바꾸면 Notion 제목의 '(분기)'도 함께 바뀝니다.">
          <Select value={form.quarter} onChange={(v) => set("quarter", v)} options={quarters} style={{ width: 160 }} />{" "}
          <Switch checked={form.side} onChange={(v) => set("side", v)} /> Side 프로젝트
        </Form.Item>
      </Form>
    </Modal>
  );
}
