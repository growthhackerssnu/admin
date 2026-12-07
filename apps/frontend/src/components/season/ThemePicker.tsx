import { useState } from "react";
import { Ban, Cake, Flag, Flower2, Gift, Leaf, Rabbit, Sparkles, Sun, TreePine, type LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { THEME_LABEL, useSeason, type ThemeId } from "@/lib/season";
import { BirthdayPicker } from "./BirthdayPicker";
import "./theme-picker.css";

// 사이드바 아래 장식 테마 버튼: 아이콘 하나를 누르면 위로 아이콘들이 도로록 올라온다(글자 없이, 마우스를 대면 이름).
// 목록엔 이 브라우저에서 한 번이라도 켜진 테마만 보인다(lib/season.ts gh-deco-seen). 마스터는 전부.
// 마스터 계정에는 맨 위에 '누구의 생일 테마 켜기'가 하나 더 있다.
const ICON: Record<ThemeId, LucideIcon> = {
  birthday: Cake,
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
  christmas: TreePine,
  seollal: Gift,
  chuseok: Rabbit, // 달 아이콘은 다크 모드 버튼과 겹친다
  liberation: Flag,
};

export function ThemePicker({ master, className }: { master: boolean; className: string }) {
  const season = useSeason();
  const [open, setOpen] = useState(false);
  const [pickingBirthday, setPickingBirthday] = useState(false);
  const Current = season.theme && season.theme !== "birthday" ? ICON[season.theme] : Sparkles;
  const items: Array<{ key: string; label: string; Icon: LucideIcon; active: boolean; onPick: () => void }> = [
    ...(master
      ? [{ key: "pick-birthday", label: "누구의 생일 테마 켜기", Icon: Cake, active: false, onPick: () => setPickingBirthday(true) }]
      : []),
    ...(master ? season.allOptions : season.options).map((id) => ({
      key: id,
      label: THEME_LABEL[id],
      Icon: ICON[id],
      active: season.theme === id,
      onPick: () => season.choose(id),
    })),
    { key: "off", label: "장식 끄기", Icon: Ban, active: !season.theme, onPick: () => season.choose("off") },
  ];
  // 써 본 테마가 하나도 없고 켜진 것도 없으면 버튼을 두지 않는다(마스터는 늘).
  if (!master && !season.theme && season.options.length === 0) return null;
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={className}
            title={season.theme ? `장식 테마: ${THEME_LABEL[season.theme]}` : "장식 테마"}
            aria-label="장식 테마 고르기"
          >
            <Current aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="center" sideOffset={6} className="theme-picker">
          {/* 아래(버튼 쪽)부터 하나씩 올라온다 */}
          {items.map((item, i) => (
            <button
              key={item.key}
              type="button"
              className="theme-picker__item"
              style={{ animationDelay: `${(items.length - 1 - i) * 28}ms` }}
              aria-pressed={item.active}
              aria-label={item.label}
              title={item.label}
              onClick={() => {
                item.onPick();
                setOpen(false);
              }}
            >
              <item.Icon aria-hidden />
            </button>
          ))}
        </PopoverContent>
      </Popover>
      {master && <BirthdayPicker open={pickingBirthday} onOpenChange={setPickingBirthday} />}
    </>
  );
}
