import type { Prisma } from "@/generated/prisma";
import { ApiError } from "@/dh/lib/errors";
import { companyKey, matchCompany, nameCandidates, type CompanyRef } from "./notionPipelineMap";

type Tx = Prisma.TransactionClient;

// 기업을 가리키는 테이블(= Company의 관계 필드). 합칠 때 전부 대상 기업으로 옮긴다.
// 새 관계를 Company에 추가하면 여기에도 넣어야 한다 — merge.test.ts가 Prisma 스키마와 대조해 빠진 것을 잡는다.
export const companyRelations = [
  "contacts",
  "contactEndpoints",
  "prelaunchContacts",
  "outreaches",
  "pastProjects",
  "evidence",
  "researches",
  "candidates",
  "collectedCompanies",
  "nameKeys",
  "engagements",
] as const;
export type CompanyRelation = (typeof companyRelations)[number];
export type MergeCounts = Record<CompanyRelation, number> & {
  /** 같은 주소의 연락 수단이 이미 대상 기업에 있어 그쪽으로 합친 수. contactEndpoints에는 넣지 않는다. */
  duplicateEndpoints: number;
  activities: number;
};

type ByCompany = { where: { companyId: string } };
type Delegate = {
  count(args: ByCompany): Promise<number>;
  updateMany(args: ByCompany & { data: { companyId: string } }): Promise<unknown>;
};
// 관계 이름 → Prisma delegate. 모두 company_id 컬럼 하나로 기업을 가리킨다.
const delegates = (tx: Tx) => ({
  contacts: tx.contact,
  contactEndpoints: tx.contactEndpoint,
  prelaunchContacts: tx.prelaunchContact,
  outreaches: tx.outreach,
  pastProjects: tx.pastProject,
  evidence: tx.evidence,
  researches: tx.companyResearch,
  candidates: tx.candidate,
  collectedCompanies: tx.collectedCompany,
  nameKeys: tx.companyNameKey,
  engagements: tx.engagement,
}) satisfies Record<CompanyRelation, unknown> as unknown as Record<CompanyRelation, Delegate>;

const companySelect = {
  id: true,
  name: true,
  aliases: true,
  legalName: true,
  websiteUrl: true,
  canonicalDomain: true,
  product: true,
  domain: true,
  emailDomains: true,
  industryCodes: true,
  pipelineStage: true,
  pipelineStageSetAt: true,
  pipelineStageSetById: true,
} as const;

const normalize = (name: string) => name.replace(/\s+/g, "").toLocaleLowerCase();

type DomainsOf = { canonicalDomain: string | null; domain: string | null; emailDomains: string[] };
const domainsOf = (c: DomainsOf) => [c.canonicalDomain, c.domain, ...c.emailDomains].map((d) => (d ?? "").trim().toLowerCase()).filter(Boolean);
/** 합친 뒤 메일 도메인: 남는 기업의 것 + 없어지는 기업의 모든 도메인. 남는 기업의 대표 도메인과 같은 것은 뺀다. */
export function mergedEmailDomains(target: DomainsOf, source: DomainsOf) {
  const primary = new Set([target.canonicalDomain, target.domain].map((d) => (d ?? "").trim().toLowerCase()));
  return [...new Set([...target.emailDomains, ...domainsOf(source)].map((d) => d.trim().toLowerCase()))].filter((d) => d && !primary.has(d));
}

/** 대상의 별칭에 원래 기업 이름·별칭을 더한다. 대상 이름과 같거나 이미 있는 이름(공백·대소문자 무시)은 뺀다. */
export function mergedAliases(target: { name: string; aliases: string[] }, source: { name: string; aliases: string[] }) {
  const seen = new Set([normalize(target.name)]);
  const out: string[] = [];
  for (const alias of [...target.aliases, source.name, ...source.aliases]) {
    const key = normalize(alias);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(alias.trim());
  }
  return out;
}

async function load(tx: Tx, targetId: string, sourceId: string) {
  if (targetId === sourceId) throw new ApiError("VALIDATION_ERROR", "같은 기업끼리는 합칠 수 없습니다.");
  const [target, source] = await Promise.all([
    tx.company.findUnique({ where: { id: targetId }, select: companySelect }),
    tx.company.findUnique({ where: { id: sourceId }, select: companySelect }),
  ]);
  if (!target || !source) throw new ApiError("NOT_FOUND", "기업을 찾을 수 없습니다.");
  return { target, source };
}

// 한 기업에 한 건만 허용하는 행(후보, 수주 회차별 outreach)이 양쪽에 다 있으면 합칠 수 없다.
async function blockers(tx: Tx, targetId: string, sourceId: string) {
  const [candidates, rounds] = await Promise.all([
    tx.candidate.findMany({ where: { companyId: { in: [targetId, sourceId] } }, select: { companyId: true } }),
    tx.outreach.findMany({
      where: { companyId: { in: [targetId, sourceId] }, acquisitionRoundId: { not: null } },
      select: { companyId: true, acquisitionRoundId: true },
    }),
  ]);
  const out: string[] = [];
  if (new Set(candidates.map((c) => c.companyId)).size === 2)
    out.push("두 기업 모두 신규 발굴 후보 기록이 있습니다. 한쪽 후보를 정리한 뒤 합쳐주세요.");
  const targetRounds = new Set(rounds.filter((r) => r.companyId === targetId).map((r) => r.acquisitionRoundId));
  if (rounds.some((r) => r.companyId === sourceId && targetRounds.has(r.acquisitionRoundId)))
    out.push("두 기업이 같은 수주 회차에 각각 대협봇 작업을 갖고 있습니다.");
  return out;
}

async function duplicateEndpoints(tx: Tx, targetId: string, sourceId: string) {
  const [targetEndpoints, sourceEndpoints] = await Promise.all([
    tx.contactEndpoint.findMany({ where: { companyId: targetId }, select: { id: true, channel: true, address: true } }),
    tx.contactEndpoint.findMany({ where: { companyId: sourceId }, select: { id: true, channel: true, address: true } }),
  ]);
  const byKey = new Map(targetEndpoints.map((e) => [`${e.channel}:${e.address}`, e.id]));
  return sourceEndpoints.flatMap((e) => {
    const keep = byKey.get(`${e.channel}:${e.address}`);
    return keep ? [{ from: e.id, to: keep }] : [];
  });
}

async function counts(tx: Tx, sourceId: string, duplicates: number): Promise<MergeCounts> {
  const d = delegates(tx);
  const entries = await Promise.all(
    companyRelations.map(async (relation) => {
      return [relation, await d[relation].count({ where: { companyId: sourceId } })] as const;
    }),
  );
  const result = Object.fromEntries(entries) as Record<CompanyRelation, number>;
  const activities = await tx.engagementActivity.count({ where: { engagement: { companyId: sourceId } } });
  return { ...result, contactEndpoints: result.contactEndpoints - duplicates, duplicateEndpoints: duplicates, activities };
}

/** 합치기 전에 무엇이 옮겨지는지와 막는 이유를 보여 준다. 읽기만 한다. */
export async function previewCompanyMerge(tx: Tx, targetId: string, sourceId: string) {
  const { target, source } = await load(tx, targetId, sourceId);
  const [blocked, duplicates] = await Promise.all([blockers(tx, targetId, sourceId), duplicateEndpoints(tx, targetId, sourceId)]);
  return {
    target: { id: target.id, name: target.name },
    source: { id: source.id, name: source.name },
    aliases: mergedAliases(target, source),
    counts: await counts(tx, sourceId, duplicates.length),
    blockers: blocked,
  };
}

/**
 * source 기업을 target 기업으로 합친다. 반드시 트랜잭션 안에서 부른다.
 * - source를 가리키는 모든 행(연락처·연락 수단·대협봇 작업·프로젝트·후보·조사·근거·이름 키·컨택 등)을 target으로 옮긴다.
 * - 같은 주소의 연락 수단은 target 쪽 하나로 합치고, source 쪽을 가리키던 발송·초안·후보 기록을 target 쪽으로 돌린다.
 * - source의 이름과 별칭은 target의 별칭으로 남긴다(Notion 재가져오기·검색이 옛 이름으로도 찾게).
 * - target에 비어 있는 기업 정보는 source 값으로 채운다. 그 뒤 source를 지운다.
 */
export async function mergeCompanies(tx: Tx, targetId: string, sourceId: string) {
  const { target, source } = await load(tx, targetId, sourceId);
  const blocked = await blockers(tx, targetId, sourceId);
  if (blocked.length) throw new ApiError("STATE_CONFLICT", blocked.join(" "), { details: { blockers: blocked } });

  const duplicates = await duplicateEndpoints(tx, targetId, sourceId);
  const result = await counts(tx, sourceId, duplicates.length);
  for (const { from, to } of duplicates) {
    await tx.outreach.updateMany({ where: { recipientEndpointId: from }, data: { recipientEndpointId: to } });
    await tx.sentMessage.updateMany({ where: { recipientEndpointId: from }, data: { recipientEndpointId: to } });
    await tx.messageDraftRevision.updateMany({ where: { recipientEndpointId: from }, data: { recipientEndpointId: to } });
    await tx.candidate.updateMany({ where: { selectedEndpointId: from }, data: { selectedEndpointId: to } });
    await tx.candidateReviewDecision.updateMany({ where: { endpointId: from }, data: { endpointId: to } });
    await tx.contactOptionAssessment.updateMany({ where: { endpointId: from }, data: { endpointId: to } });
    await tx.contactEndpoint.delete({ where: { id: from } });
  }

  const d = delegates(tx);
  for (const relation of companyRelations)
    await d[relation].updateMany({ where: { companyId: sourceId }, data: { companyId: targetId } });

  const takeSourceStage = !target.pipelineStage && source.pipelineStage;
  await tx.company.update({
    where: { id: targetId },
    data: {
      aliases: mergedAliases(target, source),
      legalName: target.legalName ?? source.legalName,
      websiteUrl: target.websiteUrl ?? source.websiteUrl,
      canonicalDomain: target.canonicalDomain ?? source.canonicalDomain,
      product: target.product ?? source.product,
      domain: target.domain ?? source.domain,
      // 없어지는 기업의 도메인도 메일 도메인으로 남겨, 그쪽 주소로 오는 회신이 남는 기업에 이어지게 한다.
      emailDomains: mergedEmailDomains(target, source),
      industryCodes: [...new Set([...target.industryCodes, ...source.industryCodes])],
      ...(takeSourceStage
        ? {
            pipelineStage: source.pipelineStage,
            pipelineStageSetAt: source.pipelineStageSetAt,
            pipelineStageSetById: source.pipelineStageSetById,
          }
        : {}),
      version: { increment: 1 },
    },
  });
  await tx.company.delete({ where: { id: sourceId } });
  return { target: { id: target.id, name: target.name }, source: { id: source.id, name: source.name }, counts: result };
}

/**
 * 이름으로 고른 두 기업 합치기 계획(스크립트용, 읽기만). 이름 비교는 노션 동기화와 같은 companyKey(공백·대소문자·법인 표기 무시).
 *  merge  원래 기업이 따로 있다 → mergeCompanies(대상, 원래). 원래 이름은 별칭으로 남는다.
 *  alias  원래 기업은 없고(이미 합쳤거나 노션이 대상에 붙였다) 대상 별칭에 원래 이름이 없다 → 별칭만 더한다.
 *  done   이미 대상의 이름·별칭으로 찾힌다.
 */
export type NamedMergePlan =
  | { kind: "merge"; target: CompanyRef; source: CompanyRef }
  | { kind: "alias"; target: CompanyRef }
  | { kind: "done"; target: CompanyRef }
  | { kind: "missing"; reason: string };
export function planNamedMerge(companies: CompanyRef[], targetName: string, sourceName: string): NamedMergePlan {
  const targets = companies.filter((c) => companyKey(c.name) === companyKey(targetName));
  if (targets.length !== 1) return { kind: "missing", reason: `"${targetName}" 기업이 ${targets.length}곳입니다.` };
  const target = targets[0]!;
  const sources = companies.filter(
    (c) => c.id !== target.id && [c.name, ...c.aliases].some((n) => companyKey(n) === companyKey(sourceName)),
  );
  if (sources.length > 1) return { kind: "missing", reason: `"${sourceName}" 기업이 ${sources.length}곳입니다.` };
  if (sources[0]) return { kind: "merge", target, source: sources[0] };
  return matchCompany(nameCandidates(sourceName), [target]) ? { kind: "done", target } : { kind: "alias", target };
}
