// 코드 블록이 머메이드 다이어그램인지. 첫 줄(%% 주석·설정과 --- 머리말은 건너뜀)이 다이어그램 종류인지로 가른다.
// 서버가 저장해 둔 백서 본문에는 코드 언어가 없다. 잘못 골라도 그리지 못하면 코드로 보인다.
const KINDS =
  /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|sankey|xychart|block|packet|architecture|kanban|radar|treemap|C4(Context|Container|Component|Dynamic|Deployment))(-v2|-beta)?(\s|:|$)/;

export function isMermaid(code: string) {
  const body = code
    .replace(/^\s*---\n[\s\S]*?\n---/, "")
    .replace(/%%\{[\s\S]*?\}%%/g, "")
    .replace(/^\s*%%.*$/gm, "");
  return KINDS.test(body.trimStart());
}
