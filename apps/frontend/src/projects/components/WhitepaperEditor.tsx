import { useEffect, useState } from "react";
import { Alert, App as AntApp, Input, Modal, Skeleton, Typography } from "antd";
import { getWhitepaperBody, saveWhitepaperBody, type WhitepaperBodySource } from "../api";

// 백서 본문 편집 창. Notion 페이지 블록을 줄 글로 받아 고치고 그대로 Notion에 쓴다(서버 whitepaperBody.ts).
// 표·이미지처럼 글로 못 옮기는 블록은 [[보존 …]] 줄로 보이고, 그 줄은 지우거나 옮길 수 없다.
export function WhitepaperEditModal({
  notionPageId,
  userId,
  notionUrl,
  onClose,
  onSaved,
}: {
  notionPageId: string;
  userId: string;
  notionUrl?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = AntApp.useApp();
  const [loaded, setLoaded] = useState<WhitepaperBodySource>();
  const [error, setError] = useState<string>();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getWhitepaperBody(notionPageId)
      .then((body) => {
        if (!alive) return;
        setLoaded(body);
        setText(body.source);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "백서를 불러오지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [notionPageId]);

  async function save() {
    if (!loaded) return;
    if (text === loaded.source) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await saveWhitepaperBody(notionPageId, userId, loaded.source, text);
      message.success("저장했습니다. Notion 백서에도 반영됐어요.");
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
      title="백서 편집"
      okText="Notion에 저장"
      cancelText="취소"
      width="min(960px, 96vw)"
      style={{ top: 24 }}
      confirmLoading={saving}
      okButtonProps={{ disabled: !loaded }}
      onOk={() => void save()}
      onCancel={saving ? undefined : onClose}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary">
        한 줄이 Notion 블록 하나입니다. <code># 제목</code> <code>## 소제목</code> <code>- 목록</code>{" "}
        <code>1. 번호</code> <code>- [ ] 할 일</code> <code>&gt; 인용</code> <code>!&gt; 콜아웃</code> <code>---</code>{" "}
        · 표는 <code>| 칸 | 칸 |</code> 줄들(둘째 줄이 <code>|---|---|</code>면 머리글) · 글자는 <code>**굵게**</code>{" "}
        <code>*기울임*</code> <code>`코드`</code> <code>[글자](https://…)</code> · 블록 안 줄바꿈은 <code>&lt;br&gt;</code> ·
        기호를 글자 그대로 쓰려면 앞에 <code>\</code>
      </Typography.Paragraph>
      {error && <Alert type="error" showIcon message={error} />}
      {!loaded && !error && <Skeleton active paragraph={{ rows: 12 }} />}
      {loaded && (
        <>
          {loaded.keptCount > 0 && (
            <Alert
              type="warning"
              showIcon
              className="section-gap"
              message={`글로 옮길 수 없는 블록 ${loaded.keptCount}개는 [[보존 …]] 줄로 보입니다`}
              description={
                <>
                  이미지·단 나누기·토글·하위 블록이 있는 블록·멘션 등은 여기서 고칠 수 없어 그대로 둡니다. 그 줄은 지우거나
                  고치거나 순서를 바꾸면 저장되지 않아요. 그 블록은{" "}
                  {notionUrl ? (
                    <a href={notionUrl} target="_blank" rel="noreferrer">
                      Notion 원본
                    </a>
                  ) : (
                    "Notion 원본"
                  )}
                  에서 고쳐 주세요.
                </>
              }
            />
          )}
          <Input.TextArea
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoSize={{ minRows: 16, maxRows: 40 }}
            spellCheck={false}
            style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 }}
          />
          <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0 }}>
            바뀐 줄만 Notion에 새로 쓰고, 그 블록에 달린 Notion 댓글은 사라집니다.
          </Typography.Paragraph>
        </>
      )}
    </Modal>
  );
}
