import { theme, type ThemeConfig } from "antd";
import { token as baseToken } from "./tokens";
const px = (name: Parameters<typeof baseToken>[0]) =>
  Number.parseFloat(baseToken(name));
/** 두 hex 색을 섞는다(weight는 a의 비율). */
function mix(a: string, b: string, weight: number) {
  const ch = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) => Math.round(ch(a, i) * weight + ch(b, i) * (1 - weight)).toString(16).padStart(2, "0"))
    .join("")}`;
}
/** antd 테마. 다크면 antd darkAlgorithm 위에 tokens.ts의 다크 값을 얹는다. */
export function antdTheme(dark = false): ThemeConfig {
  const token = (name: Parameters<typeof baseToken>[0]) =>
    baseToken(name, dark);
  const soft = (name: Parameters<typeof baseToken>[0], weight: number) =>
    mix(token(name), token("--background"), weight);
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: token("--ds-action-primary"),
      colorLink: token("--ds-link"),
      colorInfo: token("--ds-info-foreground"),
      colorSuccess: token("--ds-success-foreground"),
      colorWarning: token("--ds-warning-foreground"),
      colorError: token("--ds-danger-foreground"),
      // 위 상태색은 글씨용으로 어두워서 antd가 만드는 옅은 바탕이 탁해진다(경고가 올리브색).
      // Alert·Result 바탕과 선은 상태색을 흰(다크는 짙은) 바탕에 옅게 섞어 직접 정한다.
      colorWarningBg: soft("--ds-warning-foreground", 0.08),
      colorWarningBorder: soft("--ds-warning-foreground", 0.3),
      colorSuccessBg: soft("--ds-success-foreground", 0.08),
      colorSuccessBorder: soft("--ds-success-foreground", 0.3),
      colorInfoBg: soft("--ds-info-foreground", 0.08),
      colorInfoBorder: soft("--ds-info-foreground", 0.3),
      colorErrorBg: soft("--ds-danger-foreground", 0.08),
      colorErrorBorder: soft("--ds-danger-foreground", 0.3),
      colorText: token("--ds-text-strong"),
      colorTextSecondary: token("--ds-gray-700"),
      colorBorder: token("--ds-gray-300"),
      colorBorderSecondary: token("--ds-gray-200"),
      colorBgLayout: token("--ds-surface-canvas"),
      colorBgContainer: token("--background"),
      colorBgElevated: token("--popover"),
      fontFamily: token("--ds-font-family"),
      fontSize: px("--ds-type-body-2"),
      fontSizeSM: px("--ds-type-caption"),
      fontSizeLG: px("--ds-type-body-1"),
      fontSizeHeading1: px("--ds-type-headline-4"),
      fontSizeHeading2: px("--ds-type-headline-5"),
      fontSizeHeading3: px("--ds-type-headline-6"),
      fontSizeHeading4: px("--ds-type-subtitle-1"),
      fontSizeHeading5: px("--ds-type-subtitle-2"),
      borderRadius: 8,
      borderRadiusLG: 8,
      controlHeight: 36,
      fontWeightStrong: 600,
    },
    components: {
      Button: { primaryShadow: "none", defaultShadow: "none", fontWeight: 500 },
      Card: {
        bodyPadding: px("--layout-inset"),
        headerFontSize: px("--ds-type-subtitle-1"),
      },
      Table: {
        headerBg: token("--ds-surface-canvas"),
        headerColor: token("--ds-text-strong"),
        rowHoverBg: token("--ds-surface-selected"),
        cellPaddingBlock: px("--layout-control-gap"),
        cellPaddingInline: px("--layout-field-gap"),
      },
      Descriptions: { labelBg: token("--ds-surface-canvas") },
      Segmented: {
        itemSelectedBg: token("--background"),
        itemSelectedColor: token("--ds-text-strong"),
        trackBg: token("--ds-gray-100"),
      },
      Tag: {
        defaultBg: token("--background"),
        defaultColor: token("--ds-text-strong"),
      },
    },
  };
}
export const adminTheme = antdTheme();
