import "./live-number.css";

/**
 * 데이터에서 그때그때 세는 숫자(명단 인원, 백서 수 등). 글 속에 섞여도 고정된 글자가 아니라 바뀌는 값이라는 걸
 * 알아볼 수 있게 작은 칩(점 + 숫자)으로 그린다. 정해진 문구 안의 숫자(예: '3기', '25MB까지')에는 쓰지 않는다.
 */
export function LiveNumber({ value, unit = "", title = "지금 데이터 기준으로 센 수" }: { value: number; unit?: string; title?: string }) {
  return (
    <span className="live-number" title={title}>
      <span className="live-number__dot" aria-hidden />
      {value.toLocaleString("ko-KR")}
      {unit}
    </span>
  );
}
