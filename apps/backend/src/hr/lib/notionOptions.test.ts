import { expect, it } from "vitest";
import { periodColor, withOptions } from "./notionOptions";

it("기수·분기 색은 쓰던 순서를 잇는다", () => {
  expect(["15", "19기", "20기", "21기", "22"].map(periodColor)).toEqual(["red", "blue", "purple", "pink", "red"]);
  expect(["26-4Q", "27-1Q", "27-2Q", "27-3Q"].map(periodColor)).toEqual(["red", "blue", "yellow", "green"]);
  expect(periodColor("13기 이전")).toBeUndefined();
});

it("최신이 위인 DB는 위에, 아래인 DB는 아래에 넣고 있던 선택지는 그대로 둔다", () => {
  const o = (id: string, name: string) => ({ id, name, color: "gray" });
  expect(withOptions([o("a", "27-1Q"), o("b", "26-4Q")], ["27-2Q", "27-1Q"])!.map((x) => x.name)).toEqual(["27-2Q", "27-1Q", "26-4Q"]);
  expect(withOptions([o("x", "13기 이전"), o("a", "19기"), o("b", "20기")], ["21기"])).toEqual([o("x", "13기 이전"), o("a", "19기"), o("b", "20기"), { name: "21기", color: "pink" }]);
  expect(withOptions([o("a", "20")], ["20"])).toBeNull();
});
