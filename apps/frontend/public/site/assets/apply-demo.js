// 온라인 지원서 데모. Vercel 미리보기 주소에서만 apply.js가 부른다 — 운영(ghsnu.com)과 staging은 이 파일을 쓰지 않는다.
// 서버 대신 이 탭(sessionStorage) 안에서만 답한다. 아무것도 서버로 보내지 않고 메일도 보내지 않는다.
// SPEC은 apps/backend/src/hr/lib/recruitFormSpec.ts의 사본, problems()는 recruitForm.ts submitProblems의 사본이다. 문항을 고치면 둘 다 고친다.
(function () {
  "use strict";

  var SPEC = {
    "cohort": 21,
    "open": true,
    "preview": true,
    "opensAt": "2027-02-04T00:00:00+09:00",
    "closesAt": "2027-03-03T23:59:59+09:00",
    "tracks": [
      {
        "id": "DA",
        "label": "Data Analyst"
      },
      {
        "id": "DS",
        "label": "Data Scientist"
      }
    ],
    "profile": [
      {
        "id": "name",
        "label": "성명",
        "type": "text",
        "required": true,
        "max": 40
      },
      {
        "id": "gender",
        "label": "성별",
        "type": "select",
        "options": [
          "여성",
          "남성"
        ],
        "required": true,
        "max": 20
      },
      {
        "id": "birthdate",
        "label": "생년월일",
        "type": "date",
        "required": true,
        "max": 10
      },
      {
        "id": "phone",
        "label": "연락처",
        "type": "tel",
        "required": true,
        "max": 13,
        "hint": "010-1234-5678 형식으로 적어 주세요."
      },
      {
        "id": "admissionYear",
        "label": "입학연도",
        "type": "number",
        "required": true,
        "max": 4
      },
      {
        "id": "completedSemesters",
        "label": "수료 학기 수",
        "type": "number",
        "required": true,
        "max": 2
      },
      {
        "id": "remainingSemesters",
        "label": "남은 학기 수",
        "type": "number",
        "required": true,
        "max": 2
      },
      {
        "id": "major",
        "label": "주전공",
        "type": "text",
        "required": true,
        "max": 60
      },
      {
        "id": "secondMajor",
        "label": "복수·부·연합전공",
        "type": "text",
        "required": false,
        "max": 100
      }
    ],
    "extra": [
      {
        "id": "courses",
        "label": "학교에서 혹은 개인적으로 수강한 Data Science(통계, 머신러닝, 딥러닝 등) / Business 관련 과목이 있다면 과목명과 수강 일시를 적어주세요.",
        "type": "textarea",
        "required": false
      },
      {
        "id": "experience",
        "label": "Growth Hackers의 주요 역량은 데이터를 분석/해석함으로써 비즈니스적인 관점에서 문제를 정의하고 해결하는 것입니다. 학회 활동에 도움이 될 수 있는 비즈니스 데이터 분석과 관련된 경험이 있다면 자유롭게 작성해 주세요. 예를 들어, 컨설팅 RA, 인턴십, 공모전, 비즈니스 문제 해결 경험 등이 포함될 수 있습니다.",
        "type": "textarea",
        "required": false,
        "hint": "작성 예시) 00공모전 – 00 주제에 대한 분석 진행"
      },
      {
        "id": "absences",
        "label": "예정된 학회 기간 중 참여하지 못하는 날이 있다면 사유와 함께 적어주시기 바랍니다. 학회 활동 시간에 중대한 사유가 아닌 불참 및 지각의 경우, 벌금 및 벌점이 부과됩니다.",
        "type": "textarea",
        "required": false
      }
    ],
    "essays": [
      {
        "id": "motivation",
        "label": "Growth Hackers에 지원하게 된 동기 및 목적을 작성해 주세요.",
        "type": "textarea",
        "required": true,
        "max": 200
      },
      {
        "id": "project",
        "label": "수업이나 대외활동, 인턴 등을 통해 데이터 분석/비즈니스 관련하여 진행하였던 프로젝트 중 가장 인상 깊었던 경험에 대해서 적어주세요. 자신이 수행했던 역할은 무엇이었는지, 어떤 문제를 마주했고 이를 어떻게 극복하였는지 상세히 적어주세요. 해당 주제 관련 프로젝트 경험이 없다면 다른 주제의 프로젝트나 팀 프로젝트 등에 대해 적으면 됩니다.",
        "type": "textarea",
        "required": true,
        "max": 500
      },
      {
        "id": "passion",
        "label": "2번 답변을 제외하고, 다양한 분야의 경험 중 본인이 지금까지 가장 열정을 가지고 몰두했던 일을 한 가지만 작성해 주세요. 해당 활동으로 어떤 성장을 이룰 수 있었는지도 작성해 주세요.",
        "type": "textarea",
        "required": true,
        "max": 500
      }
    ],
    "questions": {
      "source": {
        "label": "Growth Hackers를 알게 된 경로",
        "options": [
          "Growth Hackers 공식 홈페이지",
          "Growth Hackers 인스타그램 계정",
          "에브리타임 게시글",
          "카카오톡 단톡방 홍보물",
          "교내에 부착된 포스터",
          "지인 소개 및 추천",
          "기타"
        ],
        "other": "기타",
        "otherMax": 100,
        "otherHint": "어떤 경로인지 적어 주세요."
      },
      "interviewInPerson": {
        "label": "21기 면접의 경우, 대면으로 면접을 진행합니다.",
        "confirm": "확인했습니다."
      },
      "interviewUnavailable": {
        "label": "면접 '불가능' 시간 모두 체크해주세요",
        "emphasis": "'불가능'",
        "days": [
          {
            "id": "day1",
            "date": "2027-03-06",
            "label": "3월 6일 토요일",
            "hours": [
              10,
              11,
              12,
              13,
              14,
              15,
              16,
              17,
              18,
              19,
              20,
              21
            ]
          },
          {
            "id": "day2",
            "date": "2027-03-07",
            "label": "3월 7일 일요일",
            "hours": [
              10,
              11,
              12,
              13,
              14,
              15,
              16,
              17,
              18,
              19,
              20,
              21
            ]
          },
          {
            "id": "day3",
            "date": "2027-03-08",
            "label": "3월 8일 월요일",
            "hours": [
              18,
              19,
              20,
              21
            ]
          }
        ],
        "parts": [
          {
            "start": "00",
            "end": "20",
            "label": "0분~20분"
          },
          {
            "start": "20",
            "end": "40",
            "label": "20분~40분"
          },
          {
            "start": "40",
            "end": "60",
            "label": "40분~"
          }
        ]
      },
      "noticeConfirmed": {
        "paragraphs": [
          {
            "text": "Growth Hackers에 보내주신 지원자님의 큰 관심과 애정에 깊은 감사의 말씀을 드립니다."
          },
          {
            "text": "※ 마지막으로 유의 사항 전달 드립니다. 가장 중요한 부분이니 꼼꼼히 읽고 확인 부탁드립니다!",
            "bold": true
          },
          {
            "text": "1. 지원서와 퀘스트 (1페이지)\n2. 면접 시간과 개인정보 동의 (2페이지)"
          },
          {
            "text": "1, 2번 모두 기한{due} 내에 작성하고 '최종 제출'까지 눌러주셔야 지원이 성공적으로 마무리됩니다. 매년 실수로 안타깝게 떨어지는 분들이 계시니 제출 전에 꼭 한 번씩 파일은 제대로 첨부되었는지, 답변은 제대로 작성되었는지 확인해주시기 바랍니다!"
          },
          {
            "text": "최종 제출하시면 화면에 접수번호가 나오고, 인증하신 이메일로 <지원 완료> 확인 메일을 보내 드립니다. 혹시 제출 후 확인 메일을 받지 못하셨다면 제출 여부를 재확인해주시고, 문제가 있다면 카카오톡 플러스 친구 Growth Hackers(@ghsnu)를 통하여 문의해주시기 바랍니다."
          }
        ],
        "confirm": "유의사항을 100% 이해하고 확인했습니다."
      }
    },
    "slots": [
      {
        "id": "quest1",
        "label": "Quest 1 코드",
        "track": null,
        "extensions": [
          "ipynb"
        ],
        "hint": "Quest_1.ipynb에 답을 작성해 올려 주세요."
      },
      {
        "id": "quest2-da",
        "label": "Quest 2 코드",
        "track": "DA",
        "extensions": [
          "ipynb"
        ],
        "hint": "DA_Quest_2.ipynb에 코드를 작성해 올려 주세요."
      },
      {
        "id": "quest2-da-report",
        "label": "Quest 2 답안",
        "track": "DA",
        "extensions": [
          "pdf"
        ],
        "hint": "PDF로 올려 주세요. 4페이지 이내를 권장하고, 최대 6페이지까지예요. 7페이지부터는 채점에 반영되지 않아요."
      },
      {
        "id": "quest2-ds",
        "label": "Quest 2 코드",
        "track": "DS",
        "extensions": [
          "ipynb"
        ],
        "hint": "DS_Quest_2.ipynb에 답을 작성해 올려 주세요."
      }
    ],
    "materialsUrl": "https://drive.google.com/drive/folders/1jIFwE6Xpfp5gNjS5lN7WrdEhsslb3HNq",
    "maxFileBytes": 20971520
  };
  var KEY = "ghs-apply-demo";
  var TOKEN = "demo";
  var contents = {}; // 파일 내용은 새로고침하면 사라진다(이름과 크기만 남는다)

  var store = { email: null, forms: {} };
  try { store = JSON.parse(sessionStorage.getItem(KEY)) || store; } catch (e) { /* 저장을 막은 브라우저: 새로고침하면 처음부터 */ }
  function keep() { try { sessionStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* 위와 같다 */ } }

  function fail(code, message, fields) {
    var error = new Error(message);
    error.code = code;
    error.fields = fields || {};
    return error;
  }
  function slotsFor(track) { return SPEC.slots.filter(function (s) { return !s.track || s.track === track; }); }
  function filesKey(form) {
    var ids = slotsFor(form.draft.track).map(function (s) { return s.id; });
    return form.files.filter(function (f) { return ids.indexOf(f.slot) >= 0; }).map(function (f) { return f.id; }).sort().join();
  }
  function view(form) {
    return JSON.parse(JSON.stringify({
      email: form.email, version: form.version, draft: form.draft, files: form.files, savedAt: form.savedAt,
      submitted: form.done && { at: form.done.at, receiptNo: form.done.receiptNo, mailed: false, changed: form.done.version !== form.version || form.done.files !== filesKey(form) },
    }));
  }

  function problems(form) {
    var draft = form.draft, out = {};
    if (!draft.track) out.track = "전형을 골라 주세요.";
    SPEC.profile.concat(SPEC.extra, SPEC.essays).forEach(function (field) {
      var value = draft[field.id] || "", n = Array.from(value).length;
      if (field.required && !value.trim()) out[field.id] = "입력해 주세요.";
      else if (field.max && n > field.max) out[field.id] = field.max + "자까지 쓸 수 있어요. 지금 " + n + "자예요.";
      else if (value && field.options && field.options.indexOf(value) < 0) out[field.id] = "목록에서 골라 주세요.";
      else if (value && field.type === "number" && !/^\d+$/.test(value.trim())) out[field.id] = "숫자로 입력해 주세요.";
    });
    if (draft.birthdate && !out.birthdate) {
      var day = new Date(draft.birthdate + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.birthdate) || isNaN(day) || day > new Date() || day.getUTCFullYear() < 1940) out.birthdate = "생년월일을 확인해 주세요.";
    }
    if (draft.admissionYear && !out.admissionYear && !/^(19[5-9]\d|20\d\d)$/.test(draft.admissionYear.trim())) out.admissionYear = "네 자리 연도로 입력해 주세요.";
    if (draft.phone && draft.phone.trim() && !/^010-\d{4}-\d{4}$/.test(draft.phone)) out.phone = "010-1234-5678 형식으로 입력해 주세요.";
    if (draft.track) slotsFor(draft.track).forEach(function (slot) { if (!form.files.some(function (f) { return f.slot === slot.id; })) out[slot.id] = "파일을 올려 주세요."; });
    if (draft.consent !== "yes") out.consent = draft.consent === "no" ? "개인정보 수집·이용에 동의해야 지원할 수 있어요." : "동의 여부를 골라 주세요.";
    var second = SPEC.questions, other = (draft.sourceOther || "").trim(), times = second.interviewUnavailable;
    if (second.source.options.indexOf(draft.source) < 0) out.source = "하나를 골라 주세요.";
    else if (draft.source === second.source.other && !other) out.source = "어떤 경로인지 적어 주세요.";
    else if (draft.source === second.source.other && Array.from(other).length > second.source.otherMax) out.source = second.source.otherMax + "자까지 쓸 수 있어요. 지금 " + Array.from(other).length + "자예요.";
    if (draft.interviewInPerson !== "yes") out.interviewInPerson = "확인해 주세요.";
    if ((draft.interviewUnavailable || "").split(",").some(function (t) {
      return t && !times.days.some(function (d) { return d.hours.some(function (h) { return times.parts.some(function (p) { return t === d.id + " " + h + ":" + p.start; }); }); });
    })) out.interviewUnavailable = "시간을 다시 골라 주세요.";
    if (draft.noticeConfirmed !== "yes") out.noticeConfirmed = "확인해 주세요.";
    return out;
  }

  function slotFile(query) { return new URLSearchParams(query).get("name") || ""; }
  function putFile(form, slot, query, file) {
    return file.text().then(function (text) {
      var pdf = /\.pdf$/i.test(slotFile(query)), ok = pdf && text.slice(0, 1024).indexOf("%PDF-") >= 0;
      if (!pdf) try { var book = JSON.parse(text.replace(/^\uFEFF/, "")); ok = Array.isArray(book.cells) ? book.cells.length > 0 : Array.isArray(book.worksheets); } catch (e) { /* 아래에서 알린다 */ }
      if (!file.size) throw fail("VALIDATION_ERROR", "빈 파일이에요.");
      if (!ok) throw fail("VALIDATION_ERROR", pdf ? "PDF 파일이 아니거나 깨진 파일이에요." : "노트북(.ipynb)이 아니거나 깨진 파일이에요. 주피터·코랩에서 다시 내려받아 주세요.");
      contents[form.email + slot] = file;
      form.files = form.files.filter(function (f) { return f.slot !== slot; }).concat({ id: String(Date.now()) + Math.random(), slot: slot, name: slotFile(query), size: file.size });
      keep();
      return view(form);
    });
  }

  function answer(method, path, options) {
    var at = path.indexOf("?"), query = at < 0 ? "" : path.slice(at + 1);
    var route = method + " " + (at < 0 ? path : path.slice(0, at));
    var json = options.json || {};
    if (route === "GET ") return SPEC;
    if (route === "POST /code") return { sent: true };
    if (route === "POST /session") {
      var email = json.email.trim().toLowerCase();
      store.email = email;
      if (!store.forms[email]) store.forms[email] = { email: email, version: 0, draft: {}, files: [], savedAt: new Date().toISOString(), done: null };
      keep();
      return { token: TOKEN, application: view(store.forms[email]) };
    }
    if (route === "DELETE /session") { store.email = null; keep(); return { closed: true }; }

    var form = store.forms[store.email];
    if (!form) throw fail("UNAUTHENTICATED", "다시 인증해 주세요.");
    if (route === "GET /me") return view(form);
    if (route === "PUT /me") {
      form.draft = JSON.parse(JSON.stringify(json.draft));
      form.version += 1;
      form.savedAt = new Date().toISOString();
      keep();
      return view(form);
    }
    if (route === "POST /me/submit") {
      var found = problems(form);
      if (json.check) delete found.noticeConfirmed;
      if (Object.keys(found).length) throw fail("VALIDATION_ERROR", "아직 채우지 않았거나 고칠 칸이 있어요.", found);
      if (json.check) return { ok: true };
      form.done = { at: new Date().toISOString(), receiptNo: "DEMO-" + form.draft.track + "-000000", version: form.version, files: filesKey(form) };
      keep();
      return view(form);
    }
    var slot = (/ \/me\/files\/([\w-]+)$/.exec(route) || [])[1];
    if (slot && method === "PUT") return putFile(form, slot, query, options.body);
    if (slot && method === "DELETE") {
      form.files = form.files.filter(function (f) { return f.slot !== slot; });
      delete contents[form.email + slot];
      keep();
      return view(form);
    }
    if (slot && method === "GET") {
      var file = contents[form.email + slot];
      if (!file) throw fail("NOT_FOUND", "데모에서는 새로고침하면 파일 내용이 남지 않아요. 다시 올려 주세요.");
      var link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 10000);
      return { url: "#ap-files" };
    }
    throw fail("NOT_FOUND", "데모에서는 쓸 수 없어요.");
  }

  /** apply.js의 request와 같은 모양으로 답한다. */
  window.applyDemo = function (method, path, options) {
    return new Promise(function (resolve) { setTimeout(resolve, 250); }).then(function () { return answer(method, path, options); });
  };
})();
