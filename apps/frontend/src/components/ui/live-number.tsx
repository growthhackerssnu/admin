import type { ReactNode } from "react";
import "./live-number.css";

/**
 * 데이터에서 그때그때 세거나 계산하는 숫자(명단 인원, 백서 수, 벌금 합계, 예상 잔액 등).
 * 평소에는 주변 글자와 같고, 마우스를 올리면 점선 밑줄이 나타난다. 정해진 문구 안의 숫자(예: '3기', '25MB까지')에는 쓰지 않는다.
 * <data> 요소라 주변 CSS의 span 규칙(작은 라벨 글씨 등)에 걸리지 않는다. children이 있으면 그 글자(이미 서식을 입힌 금액 등)를 그대로 감싼다.
 */
export function LiveNumber({ value, unit = "", title = "지금 데이터 기준", children }: { value?: number; unit?: string; title?: string; children?: ReactNode }) {
  return (
    <data className="live-number" title={title}>
      {children ?? `${(value ?? 0).toLocaleString("ko-KR")}${unit}`}
    </data>
  );
}
