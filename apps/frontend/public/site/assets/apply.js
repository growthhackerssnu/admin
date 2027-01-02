// 온라인 지원서(APPLY.html). 문항·파일 칸·기간은 GET /api/v1/apply가 주는 대로 그린다(백엔드 src/hr/lib/recruitFormSpec.ts).
// 쓰는 대로 서버에 저장한다. 공용 컴퓨터에 남지 않게 내용은 브라우저에 저장하지 않고, 세션 토큰만 이 탭(sessionStorage)에 둔다.
(function () {
  "use strict";

  var host = location.hostname;
  var RUN = "admin-backend-ebyvikzkma-du.a.run.app";
  var API =
    (/^(localhost|127\.0\.0\.1)$/.test(host)
      ? "http://localhost:3000"
      : host === "staging.ghsnu.com"
        ? "https://staging---" + RUN
        : /\.vercel\.app$/.test(host)
          ? "https://preview---" + RUN
          : "https://" + RUN) + "/api/v1/apply";
  // 데모: 서버 없이 화면만 눌러 본다(apply-demo.js). Vercel 미리보기 주소에서만 켜지고, 주소에 ?server를 붙이면 preview 백엔드를 쓴다.
  var query = new URLSearchParams(location.search);
  var DEMO = /\.vercel\.app$/.test(host) ? !query.has("server") : /^(localhost|127\.0\.0\.1)$/.test(host) && query.has("demo");
  var TOKEN = "ghs-apply-token";
  var root = document.getElementById("apply");

  var spec, app, draft = {};
  var token = null;
  try { token = sessionStorage.getItem(TOKEN); } catch (e) { /* 저장을 막은 브라우저: 새로고침하면 다시 인증한다 */ }

  // ---------- 도구 ----------
  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      if (key === "class") node.className = props[key];
      else if (key === "text") node.textContent = props[key];
      else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), props[key]);
      else if (props[key] === true) node.setAttribute(key, "");
      else if (props[key] !== false && props[key] != null) node.setAttribute(key, props[key]);
    });
    (children || []).forEach(function (child) { if (child) node.appendChild(typeof child === "string" ? document.createTextNode(child) : child); });
    return node;
  }
  function $(id) { return document.getElementById(id); }
  /** 인증하기 전에는 검은 상자에 "지원하기", 인증한 뒤에는 "지원서". */
  function gate(on) {
    $("ap-hero").classList.toggle("is-gate", on);
    $("ap-title").textContent = "Growth Hackers " + (spec ? spec.cohort + "기 " : "") + (on ? "지원하기" : "지원서");
  }
  if (token) gate(false); // 이미 인증한 탭: 새로고침해도 상자가 잠깐 보이지 않게
  function count(text) { return Array.from(text || "").length; }
  function fileSize(bytes) { return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(bytes / 1024)) + "KB"; }
  function when(iso, withDate) {
    return new Date(iso).toLocaleString("ko-KR", withDate ? { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" } : { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
  }

  /** "3월 3일 (수) 23:59" */
  function deadline(iso) {
    var d = new Date(new Date(iso).getTime() + 9 * 3600000);
    return d.getUTCMonth() + 1 + "월 " + d.getUTCDate() + "일 (" + "일월화수목금토"[d.getUTCDay()] + ") " + ("0" + d.getUTCHours()).slice(-2) + ":" + ("0" + d.getUTCMinutes()).slice(-2);
  }

  function request(method, path, options) {
    options = options || {};
    if (DEMO) return window.applyDemo(method, path, options);
    var headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    if (options.json) headers["Content-Type"] = "application/json";
    else if (options.body) headers["Content-Type"] = "application/octet-stream";
    return fetch(API + path, { method: method, headers: headers, body: options.json ? JSON.stringify(options.json) : options.body, keepalive: !!options.keepalive, cache: "no-store" }).then(
      function (response) {
        return response.json().catch(function () { return null; }).then(function (payload) {
          if (response.ok && payload && payload.data) return payload.data;
          var info = (payload && payload.error) || {};
          var error = new Error(info.message || "잠시 문제가 생겼어요. 다시 시도해 주세요.");
          error.code = info.code;
          error.fields = info.fieldErrors || {};
          throw error;
        });
      },
      function () {
        var error = new Error("인터넷 연결을 확인해 주세요.");
        error.code = "NETWORK";
        throw error;
      },
    );
  }
  function setToken(value) {
    token = value;
    try { value ? sessionStorage.setItem(TOKEN, value) : sessionStorage.removeItem(TOKEN); } catch (e) { /* 위와 같다 */ }
  }

  // ---------- 저장 ----------
  var edits = 0; // 고칠 때마다 1씩
  var savedEdits = 0; // 서버에 들어간 데까지
  var timer = null, saving = null, blocked = false;

  function state(text, bad) {
    var node = $("ap-state");
    if (!node) return;
    node.textContent = text;
    node.classList.toggle("is-bad", !!bad);
  }
  function changed() {
    edits += 1;
    if (blocked) return;
    state("저장 중…");
    clearTimeout(timer);
    timer = setTimeout(function () { save().catch(function () {}); }, 800);
  }
  /** 고친 게 모두 저장되면 끝난다. 한 번에 하나만 보낸다. */
  function save() {
    clearTimeout(timer);
    if (saving) return saving.then(save);
    if (savedEdits === edits) return Promise.resolve();
    if (blocked) return Promise.reject(blocked);
    var upTo = edits;
    saving = request("PUT", "/me", { json: { version: app.version, draft: draft } }).then(
      function (next) {
        saving = null;
        savedEdits = upTo;
        accept(next);
        if (savedEdits === edits) state("저장됨 " + when(next.savedAt));
        else return save();
      },
      function (error) {
        saving = null;
        if (error.code === "UNAUTHENTICATED") signedOut();
        else if (error.code === "CONFLICT") { blocked = error; state(error.message, true); showIfSubmitted(); }
        else if (error.code === "FORBIDDEN" || error.code === "VALIDATION_ERROR") state(error.message, true);
        else { state("저장하지 못했어요. 다시 시도하는 중이에요.", true); timer = setTimeout(function () { save().catch(function () {}); }, 4000); }
        throw error;
      },
    );
    return saving;
  }
  /** 다른 창이나 기기에서 이미 최종 제출했으면 접수 안내로 바꾼다. */
  function showIfSubmitted() {
    request("GET", "/me").then(function (next) {
      if (!next.submitted) return;
      savedEdits = edits;
      accept(next);
    }, function () { /* 상태 줄에 이유가 이미 보인다 */ });
  }
  function accept(next) {
    app = next;
    if (app.submitted) { drawReceipt(); return; }
    drawButtons();
    drawFiles();
  }
  window.addEventListener("beforeunload", function (event) { if (app && (savedEdits !== edits || uploading)) { event.preventDefault(); event.returnValue = ""; } });
  document.addEventListener("visibilitychange", function () {
    // 탭을 떠나는 순간 아직 안 보낸 내용을 바로 보낸다.
    if (document.visibilityState === "hidden" && app && savedEdits !== edits && !saving) save().catch(function () {});
  });
  window.addEventListener("online", function () { if (app) save().catch(function () {}); });

  // ---------- 본인 확인 ----------
  function drawAuth(message) {
    var email = el("input", { id: "ap-email", type: "email", autocomplete: "email", inputmode: "email", maxlength: "200", required: true, "aria-describedby": "ap-email-hint" });
    var cells = [0, 1, 2, 3, 4, 5].map(function () { return el("span"); });
    var code = el("input", { id: "ap-code", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", pattern: "[0-9]{6}" });
    var error = el("p", { class: "ap-error", role: "alert", text: message || "" });
    var send = el("button", { class: "ap-button", type: "submit", text: "인증 코드 받기" });
    var sent = el("p", { class: "ap-hint", role: "status" });
    var other = el("button", { class: "ap-link", type: "button", text: "다른 이메일 쓰기", onclick: function () {
      codeBox.hidden = true; emailBox.hidden = false; error.textContent = ""; email.value = ""; setCode(""); email.focus();
    } });
    var resend = el("button", { class: "ap-link", type: "button", text: "코드 다시 받기", onclick: function () { sendCode(true); } });
    var codeBox = el("form", { hidden: true, novalidate: true }, [
      el("label", { class: "ap-label", for: "ap-code", text: DEMO ? "데모: 아무 숫자 6자리나 입력하세요" : "메일로 받은 6자리 코드" }), sent,
      el("div", { class: "ap-digits" }, [el("div", { class: "ap-cells", "aria-hidden": "true" }, cells), code]),
      el("button", { class: "ap-button", type: "submit", text: "확인" }),
      el("div", { class: "ap-auth-links" }, [other, resend]),
    ]);
    var emailBox = el("form", { novalidate: true }, [el("label", { class: "ap-label", for: "ap-email", text: "이메일" }), email, send, el("p", { id: "ap-email-hint", class: "ap-hint", text: "같은 이메일로 인증하면 지원서를 이어서 작성할 수 있습니다." })]);
    emailBox.addEventListener("submit", function (event) {
      event.preventDefault();
      error.textContent = "";
      if (!email.value.trim() || !email.checkValidity()) { error.textContent = "이메일 주소를 확인해 주세요."; email.focus(); return; }
      sendCode(false);
    });
    /** 처음 받기와 다시 받기. 다시 받기는 이 화면에 머문 채 같은 주소로 새 코드를 보낸다. */
    function sendCode(again) {
      error.textContent = sent.textContent = "";
      send.disabled = other.disabled = resend.disabled = true;
      request("POST", "/code", { json: { email: email.value } })
        .then(function () {
          emailBox.hidden = true; codeBox.hidden = false; setCode(""); code.focus();
          sent.textContent = DEMO
            ? "데모: " + email.value.trim() + (again ? "로 코드를 다시 보내는 단계예요." : "로 코드를 보내는 단계예요.") + " 실제로는 보내지 않아요."
            : email.value.trim() + (again ? "로 코드를 다시 보냈어요. 새 코드를 입력해 주세요." : "로 코드를 보냈어요.");
        })
        .catch(function (e) { error.textContent = e.fields && e.fields.email ? e.fields.email : e.message; })
        .then(function () { send.disabled = other.disabled = resend.disabled = false; });
    }
    /** 입력 칸은 하나고, 숫자는 그 뒤의 여섯 칸에 보인다(붙여 넣기와 메일 코드 자동 입력이 그대로 된다). */
    function drawCode() {
      cells.forEach(function (cell, i) {
        cell.textContent = code.value[i] || "";
        cell.classList.toggle("is-next", i === Math.min(code.value.length, 5));
      });
    }
    function setCode(value) { code.value = value; drawCode(); }
    var checking = false;
    function check(event) {
      if (event) event.preventDefault();
      if (checking) return;
      error.textContent = "";
      if (!/^\d{6}$/.test(code.value.trim())) { error.textContent = "숫자 6자리를 입력해 주세요."; return; }
      checking = true;
      request("POST", "/session", { json: { email: email.value, code: code.value } })
        .then(function (data) { setToken(data.token); opened(data.application); })
        .catch(function (e) { error.textContent = e.message; setCode(""); code.focus(); })
        .then(function () { checking = false; });
    }
    codeBox.addEventListener("submit", check);
    code.addEventListener("input", function () { setCode(code.value.replace(/\D/g, "")); if (/^\d{6}$/.test(code.value)) check(); });
    drawCode();
    if (app) email.value = app.email;
    return el("div", { class: "ap-auth" }, [emailBox, codeBox, error]);
  }
  /** 세션이 끝났다. 쓰던 글은 이 탭에 그대로 있고, 다시 인증하면 이어서 저장한다. */
  function signedOut() {
    setToken(null);
    var auth = $("ap-auth");
    auth.textContent = "";
    auth.appendChild(el("h3", { text: "다시 인증해 주세요" }));
    auth.appendChild(drawAuth());
    auth.hidden = false;
    gate(true);
    $("ap-form").hidden = true;
    $("ap-hero").scrollIntoView({ block: "center" });
  }
  function opened(next) {
    if (app && app.email === next.email && edits !== savedEdits && !next.submitted) {
      // 쓰던 글이 남아 있다: 그 사이 다른 곳에서 안 고쳤으면 이어서 저장한다.
      var same = app.version === next.version;
      $("ap-auth").hidden = true;
      gate(false);
      $("ap-form").hidden = false;
      if (same) { app = next; save().catch(function () {}); }
      else { blocked = new Error("다른 창이나 기기에서 먼저 고쳤어요. 쓰던 글을 복사해 두고 새로고침해 주세요."); state(blocked.message, true); }
      return;
    }
    app = next;
    draft = Object.assign({}, next.draft);
    edits = savedEdits = 0;
    blocked = false;
    drawForm();
  }

  // ---------- 지원서 ----------
  function problem(id, message) {
    var box = root.querySelector('[data-field="' + id + '"]');
    if (!box) return;
    box.classList.toggle("is-invalid", !!message);
    var node = box.querySelector(".ap-error");
    if (node) node.textContent = message || "";
    var input = box.querySelector("input, select, textarea");
    if (input) message ? input.setAttribute("aria-invalid", "true") : input.removeAttribute("aria-invalid");
  }

  /** 숫자만 남겨 010-1234-5678 꼴로. 가운데를 고쳐도 커서가 제자리에 있게 한다. */
  function formatPhone(input) {
    var digits = function (text) { return text.replace(/^\s*\+82[\s-]*0?/, "0").replace(/\D/g, ""); };
    var before = digits(input.value.slice(0, input.selectionStart)).length;
    var all = digits(input.value).slice(0, 11);
    var next = [all.slice(0, 3), all.slice(3, 7), all.slice(7)].filter(Boolean).join("-");
    if (next === input.value) return;
    input.value = next;
    before = Math.min(before, all.length);
    var at = before + (before > 7 ? 2 : before > 3 ? 1 : 0);
    input.setSelectionRange(at, at);
  }

  function drawField(field, wide) {
    var id = "ap-" + field.id, input;
    var value = draft[field.id] || "";
    var props = { id: id, "aria-describedby": (field.hint ? id + "-hint " : "") + id + "-error", "aria-required": field.required ? "true" : null };
    if (field.type === "textarea") input = el("textarea", Object.assign(props, { rows: !field.max || field.max > 200 ? 9 : 5 }));
    else if (field.type === "select")
      input = el("select", props, [el("option", { value: "", text: "" })].concat(field.options.map(function (o) { return el("option", { value: o, text: o }); })));
    else input = el("input", Object.assign(props, { type: field.type === "number" ? "text" : field.type, inputmode: field.type === "number" ? "numeric" : null, maxlength: field.type === "date" || field.type === "tel" ? null : field.max, autocomplete: { name: "name", phone: "tel", birthdate: "bday" }[field.id] || "off" }));
    input.value = value;
    var counter = field.type === "textarea" && el("span", { class: "ap-count" });
    function recount() {
      if (!counter) return;
      var n = count(input.value);
      counter.textContent = n.toLocaleString() + (field.max ? " / " + field.max.toLocaleString() : "") + "자";
      counter.classList.toggle("is-over", !!field.max && n > field.max);
    }
    recount();
    input.addEventListener("input", function () { if (field.type === "tel") formatPhone(input); draft[field.id] = input.value; recount(); problem(field.id, ""); changed(); });
    return el("div", { class: "ap-field" + (wide ? " ap-wide" : ""), "data-field": field.id }, [
      el("label", { class: "ap-label", for: id }, [field.label, field.required && star()]),
      field.hint && el("p", { class: "ap-hint", id: id + "-hint", text: field.hint }),
      input,
      el("div", { class: "ap-meta" }, [el("span", { class: "ap-error", id: id + "-error" }), counter || null]),
    ]);
  }

  /** 필수 항목 표시 */
  function star() { return el("span", { class: "ap-star", "aria-hidden": "true", text: "*" }); }
  function section(title, children) { return el("section", {}, [el("h3", { text: title })].concat(children)); }

  function clearForm() {
    var form = $("ap-form");
    form.textContent = "";
    $("ap-auth").hidden = true;
    gate(false);
    $("ap-intro").hidden = true;
    form.hidden = false;
    return form;
  }
  function account() { return el("p", { class: "ap-sub" }, [app.email + " ", el("button", { class: "ap-link", type: "button", text: "나가기", onclick: leave })]); }
  function showSaved() {
    if (blocked) state(blocked.message, true);
    else if (edits !== savedEdits) state("저장 중…");
    else state(app.version ? "저장됨 " + when(app.savedAt, true) : "지원서 자동 저장 중");
  }
  function focusTop(id) {
    $(id).focus({ preventScroll: true });
    root.scrollIntoView();
  }

  /** 첫 단계: 전형. 고르기 전에는 나머지를 보이지 않는다. */
  function drawTrack() {
    var form = clearForm(), chosen = draft.track;
    var next = el("button", { class: "ap-button", type: "submit", text: "다음", disabled: !chosen });
    var step = el("form", { novalidate: true }, [
      el("h3", { id: "ap-track-title", tabindex: "-1", text: "전형을 골라 주세요" }),
      el("p", { text: "퀘스트는 DA(Data Analyst)와 DS(Data Scientist) 두 전형으로 구분되며, 하나를 선택해서 지원해주시면 됩니다." }),
      el("div", { class: "ap-tracks", role: "radiogroup", "aria-labelledby": "ap-track-title" }, spec.tracks.map(function (track) {
        var input = el("input", { type: "radio", name: "track", value: track.id });
        input.checked = chosen === track.id;
        input.addEventListener("change", function () { chosen = track.id; next.disabled = false; });
        return el("label", { class: "ap-track" }, [input, el("b", { text: track.id }), track.label]);
      })),
      el("div", { class: "ap-bar ap-next" }, [
        el("span", { id: "ap-state", class: "ap-state", role: "status" }),
        draft.track && el("button", { class: "ap-link", type: "button", text: "돌아가기", onclick: function () { drawForm(); focusTop("ap-form-track"); } }),
        next,
      ]),
    ]);
    step.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!chosen) return;
      var moved = draft.track !== chosen;
      draft.track = chosen;
      drawForm();
      focusTop("ap-form-track");
      if (moved) { changed(); save().catch(function () {}); }
    });
    form.appendChild(account());
    form.appendChild(step);
    showSaved();
  }
  function changeTrack() {
    if (uploading || submitting) { state(uploading ? "파일이 끝난 뒤 전형을 바꿀 수 있어요." : "제출이 끝난 뒤 전형을 바꿀 수 있어요.", true); return; }
    drawTrack();
    focusTop("ap-track-title");
  }

  function checkConsent() { problem("consent", draft.consent === "no" ? "개인정보 수집·이용에 동의해야 지원할 수 있어요." : ""); }

  function drawForm() {
    if (app.submitted) { drawReceipt(); return; }
    if (!draft.track) { drawTrack(); focusTop("ap-track-title"); return; }
    var form = clearForm();
    var track = spec.tracks.filter(function (t) { return t.id === draft.track; })[0];
    [
      account(),
      el("div", { id: "ap-page-1" }, [
      el("p", { id: "ap-page-1-title", class: "ap-sub", tabindex: "-1", text: "1 / 2 페이지" }),
      el("p", { class: "ap-form-track" }, [
        el("span", { id: "ap-form-track", tabindex: "-1", text: "전형: " + track.id + " · " + track.label }),
        el("button", { class: "ap-link", type: "button", text: "전형 바꾸기", onclick: changeTrack }),
      ]),
      section("1. 기본 인적 사항", [el("div", { class: "ap-grid" }, spec.profile.map(function (f) { return drawField(f); }))]),
      section("2. 지원 경로", [drawSource(spec.questions.source)]),
      section("3. 추가 사항", [el("p", { class: "ap-sub", text: "지원서 당락에는 영향이 없지만, 면접 시 질의 사항이 될 수 있습니다." })].concat(spec.extra.map(function (f) { return drawField(f, true); }))),
      section("4. 자기소개서", spec.essays.map(function (f, i) { return drawField(Object.assign({}, f, { label: i + 1 + ". " + f.label }), true); })),
      section("5. 퀘스트", [
        el("p", {}, [el("a", { href: spec.materialsUrl, target: "_blank", rel: "noopener", text: "퀘스트 안내문·데이터·답안 양식 받기" })]),
        el("div", { id: "ap-files" }),
      ]),
      ]),
      el("div", { id: "ap-page-2", hidden: true }, drawSecondPage()),
      el("div", { id: "ap-page-3", hidden: true }, drawNotice()),
      el("div", { class: "ap-bar ap-pages" }, [
        el("button", { id: "ap-prev", class: "ap-button is-plain", type: "button", text: "이전 페이지", onclick: function () { turnPage(page - 1); } }),
        el("span", { id: "ap-state", class: "ap-state", role: "status" }),
        el("button", { id: "ap-next", class: "ap-button", type: "button", text: "다음 페이지", onclick: function () { turnPage(2); } }),
        el("button", { id: "ap-save", class: "ap-button is-plain", type: "button", text: "저장", onclick: saveNow }),
        el("button", { id: "ap-check", class: "ap-button", type: "button", text: "제출", onclick: check }),
        el("button", { id: "ap-submit", class: "ap-button", type: "button", text: "최종 제출", onclick: submit }),
      ]),
    ].forEach(function (node) { form.appendChild(node); });
    showPage(1);
    drawFiles();
    checkConsent();
    showSaved();
  }

  // 1·2페이지와 유의 사항(3)을 모두 그려 두고 하나만 보인다. 넘겨도 쓰던 내용과 올리던 파일이 그대로다.
  var page = 1;
  function showPage(next) {
    page = next;
    [1, 2, 3].forEach(function (n) { $("ap-page-" + n).hidden = n !== page; });
    $("ap-next").hidden = page !== 1;
    $("ap-check").hidden = page !== 2;
    $("ap-submit").hidden = page !== 3;
    $("ap-prev").hidden = page === 1;
    $("ap-save").hidden = page !== 2;
    drawButtons();
  }
  /** 비워도 제출되지만 깜빡하기 쉬운 것을 마지막 화면에서 알린다. 막지는 않는다. */
  function drawEmpty() {
    var names = spec.essays.map(function (f, i) { return !(draft[f.id] || "").trim() && "자기소개서 " + (i + 1) + "번"; })
      .concat(spec.slots.map(function (slot) { return (!slot.track || slot.track === draft.track) && !fileOf(slot.id) && slot.label; }))
      .filter(Boolean);
    var box = $("ap-empty");
    box.textContent = "";
    box.hidden = !names.length;
    $("ap-not-yet").textContent = (names.length ? "아직 제출되지 않은 항목이 있어요." : "아직 제출되지 않았어요.") + " 아래 내용을 확인하고 최종 제출을 눌러 주세요.";
    box.appendChild(el("ul", {}, names.map(function (name) { return el("li", { text: name }); })));
  }
  function turnPage(next) {
    if (next === 3) drawEmpty();
    showPage(next);
    focusTop("ap-page-" + next + "-title");
    save().catch(function () {});
  }
  function saveNow() {
    save().then(function () { state("저장됨 " + when(app.savedAt)); }, function () { /* 상태 줄에 이유가 보인다 */ });
  }

  function confirmBox(id, text) {
    var input = el("input", { type: "checkbox", "aria-required": "true", "aria-describedby": "ap-" + id + "-error" });
    input.checked = draft[id] === "yes";
    input.addEventListener("change", function () { if (input.checked) draft[id] = "yes"; else delete draft[id]; problem(id, ""); changed(); });
    return [el("label", { class: "ap-consent" }, [input, text, id === "noticeConfirmed" && star()]), el("div", { class: "ap-meta" }, [el("span", { class: "ap-error", id: "ap-" + id + "-error" })])];
  }
  function drawSource(question) {
    var other = el("input", { type: "text", maxlength: question.otherMax, "aria-label": question.otherHint, "aria-describedby": "ap-source-error", placeholder: question.otherHint });
    other.value = draft.sourceOther || "";
    other.hidden = draft.source !== question.other;
    other.addEventListener("input", function () { draft.sourceOther = other.value; problem("source", ""); changed(); });
    return el("div", { "data-field": "source" }, [
      el("p", { id: "ap-source-title", class: "ap-label" }, [question.label, star()]),
      el("div", { role: "radiogroup", "aria-required": "true", "aria-labelledby": "ap-source-title", "aria-describedby": "ap-source-error" }, question.options.map(function (option) {
        var input = el("input", { type: "radio", name: "source", value: option });
        input.checked = draft.source === option;
        input.addEventListener("change", function () {
          draft.source = option;
          other.hidden = option !== question.other;
          problem("source", "");
          changed();
        });
        return el("label", { class: "ap-consent" }, [input, option]);
      })),
      el("div", { class: "ap-other" }, [other]),
      el("div", { class: "ap-meta" }, [el("span", { class: "ap-error", id: "ap-source-error" })]),
    ]);
  }
  /** 불가능 시간 표(면접일마다 하나). "day1 10:00,day1 10:20"처럼 20분 칸의 시작 시각을 이어 저장한다. */
  function drawTimes(question) {
    var picked = (draft.interviewUnavailable || "").split(",").filter(Boolean);
    var words = question.label.split(question.emphasis);
    return el("div", { class: "ap-times", "data-field": "interviewUnavailable" }, question.days.map(function (day) {
      var title = "ap-times-" + day.id;
      return el("div", {}, [
        el("p", { id: title, class: "ap-label" }, [day.label + " " + words[0], el("span", { class: "ap-no", text: question.emphasis }), words[1]]),
        el("table", { "aria-labelledby": title }, [
          el("thead", {}, [el("tr", {}, [el("td", {})].concat(question.parts.map(function (part) { return el("th", { scope: "col", text: part.label }); })))]),
          el("tbody", {}, day.hours.map(function (hour) {
            return el("tr", {}, [el("th", { scope: "row", text: hour + "시" })].concat(question.parts.map(function (part) {
              var key = day.id + " " + hour + ":" + part.start;
              var input = el("input", { type: "checkbox", "aria-label": day.label + " " + hour + "시 " + part.label + " 불가능" });
              input.checked = picked.indexOf(key) >= 0;
              input.addEventListener("change", function () {
                picked = picked.filter(function (k) { return k !== key; });
                if (input.checked) picked.push(key);
                draft.interviewUnavailable = picked.sort().join(",");
                problem("interviewUnavailable", "");
                changed();
              });
              return el("td", {}, [el("label", {}, [input])]);
            })));
          })),
        ]),
      ]);
    }).concat(el("div", { class: "ap-meta" }, [el("span", { class: "ap-error" })])));
  }
  function drawSecondPage() {
    var questions = spec.questions;
    return [
      el("p", { id: "ap-page-2-title", class: "ap-sub", tabindex: "-1", text: "2 / 2 페이지" }),
      section("6. 면접", [
        el("div", { "data-field": "interviewInPerson" }, [el("p", { class: "ap-label" }, [questions.interviewInPerson.label, star()])].concat(confirmBox("interviewInPerson", questions.interviewInPerson.confirm))),
        drawTimes(questions.interviewUnavailable),
      ]),
      section("7. 개인정보 수집·이용 동의", [
        el("ul", { class: "ap-notes" }, [
          el("li", { text: "수집 항목: 지원서에 적은 인적 사항과 답변, 퀘스트 파일" }),
          el("li", { text: "이용 목적: 서류·면접 전형 진행, 합격 여부 안내" }),
          el("li", { text: "보유 기간: 작성하신 지원서와 퀘스트 결과물 등은 모든 선발 절차가 완료될 때까지만 보유하며, 선발 절차가 완료되면 즉시 폐기됩니다." }),
        ]),
        el("p", { class: "ap-refuse", text: "※ 지원자는 개인정보 수집·이용에 동의하지 않을 권리가 있으며, 동의 거부 시 학회 지원 및 선발 전형(서류·면접) 참여가 제한됩니다." }),
        el("div", { "data-field": "consent" }, [
          el("p", { id: "ap-consent-title", class: "ap-label" }, ["위 내용을 확인하였으며, 개인정보 수집·이용에 동의하십니까?", star()]),
          el("div", { role: "radiogroup", "aria-required": "true", "aria-labelledby": "ap-consent-title", "aria-describedby": "ap-consent-error" }, [["yes", "동의합니다"], ["no", "동의하지 않습니다"]].map(function (choice) {
            var input = el("input", { type: "radio", name: "consent", value: choice[0] });
            input.checked = draft.consent === choice[0];
            input.addEventListener("change", function () { draft.consent = choice[0]; checkConsent(); changed(); });
            return el("label", { class: "ap-consent" }, [input, choice[1]]);
          })),
          el("div", { class: "ap-meta" }, [el("span", { class: "ap-error", id: "ap-consent-error" })]),
        ]),
      ]),
    ];
  }
  /** "제출"을 누르면 나오는 마지막 화면. 페이지 수에는 넣지 않는다. */
  function drawNotice() {
    var notice = spec.questions.noticeConfirmed;
    var due = spec.closesAt ? "(" + deadline(spec.closesAt).replace(/\((.)\)/, "$1요일") + ")" : "";
    return [
      el("section", {}, [el("h3", { id: "ap-page-3-title", tabindex: "-1", text: "유의 사항" }), el("p", { id: "ap-not-yet", class: "ap-warn" }), el("div", { id: "ap-empty", class: "ap-empty", hidden: true })].concat(
        notice.paragraphs.map(function (p) { return el("p", { class: "ap-lines" }, [el(p.bold ? "b" : "span", { text: p.text.replace("{due}", due) })]); }),
        el("p", { class: "ap-once", text: "최종 제출한 뒤에는 내용을 고치거나 다시 제출할 수 없습니다." }),
        el("div", { "data-field": "noticeConfirmed" }, confirmBox("noticeConfirmed", notice.confirm)),
      )),
    ];
  }

  // ---------- 파일 ----------
  var uploading = 0;
  function drawFiles() {
    var box = $("ap-files");
    if (!box || uploading) return;
    var errors = {};
    box.querySelectorAll("[data-field]").forEach(function (node) { var e = node.querySelector(".ap-error"); if (e && e.textContent) errors[node.getAttribute("data-field")] = e.textContent; });
    box.textContent = "";
    spec.slots.filter(function (slot) { return !slot.track || slot.track === draft.track; }).forEach(function (slot) {
      box.appendChild(drawSlot(slot));
      if (errors[slot.id] && !fileOf(slot.id)) problem(slot.id, errors[slot.id]);
    });
  }
  function fileOf(slotId) { return app.files.filter(function (f) { return f.slot === slotId; })[0]; }

  function drawSlot(slot) {
    var file = fileOf(slot.id);
    var accept = slot.extensions.map(function (x) { return "." + x; }).join(",");
    var input = el("input", { type: "file", accept: accept, "aria-label": slot.label + " 파일", "aria-describedby": slot.hint ? "ap-" + slot.id + "-hint" : null });
    input.addEventListener("change", function () { if (input.files[0]) upload(slot, input.files[0]); });
    var row = el("div", { class: "ap-file" + (file ? " is-filled" : "") }, [
      el("div", { class: "ap-file-name" }, file ? [file.name + " ", el("span", { class: "ap-sub", text: fileSize(file.size) })] : [el("span", { class: "ap-sub", text: accept + " 파일을 끌어다 놓거나 골라 주세요." })]),
      el("div", { class: "ap-file-actions" }, [
        file && el("button", { class: "ap-link", type: "button", text: "다운로드", onclick: function () { download(slot); } }),
        el("label", { class: "ap-pick" }, [input, file ? "변경" : "파일 고르기"]),
        file && el("button", { class: "ap-link", type: "button", text: "삭제", onclick: function () { remove(slot); } }),
      ]),
    ]);
    ["dragenter", "dragover"].forEach(function (type) { row.addEventListener(type, function (e) { e.preventDefault(); row.classList.add("is-over"); }); });
    row.addEventListener("dragleave", function () { row.classList.remove("is-over"); });
    row.addEventListener("drop", function (e) { e.preventDefault(); row.classList.remove("is-over"); if (e.dataTransfer.files[0]) upload(slot, e.dataTransfer.files[0]); });
    return el("div", { class: "ap-slot", "data-field": slot.id }, [el("span", { class: "ap-label", text: slot.label }), slot.hint && el("p", { class: "ap-hint", id: "ap-" + slot.id + "-hint", text: slot.hint }), row, el("div", { class: "ap-meta" }, [el("span", { class: "ap-error", role: "alert" })])]);
  }
  // 칸 밖에 떨어뜨리면 브라우저가 파일을 열며 페이지를 떠나지 않게.
  ["dragover", "drop"].forEach(function (type) { window.addEventListener(type, function (e) { if (app) e.preventDefault(); }); });

  function fileStep(slot, text, work) {
    if (uploading) { problem(slot.id, "다른 파일이 끝난 뒤 다시 해 주세요."); return; }
    uploading = 1;
    problem(slot.id, "");
    var name = root.querySelector('[data-field="' + slot.id + '"] .ap-file-name');
    if (name) name.textContent = text;
    $("ap-submit").disabled = $("ap-check").disabled = $("ap-next").disabled = true;
    var failed = null;
    work()
      .then(function (next) {
        // 그 사이 저장이 진행됐을 수 있으니 파일만 가져온다.
        app.files = next.files;
      }, function (error) { failed = error; })
      .then(function () {
        uploading = 0;
        drawFiles();
        drawButtons();
        $("ap-next").disabled = false;
        if (failed && failed.code === "UNAUTHENTICATED") signedOut();
        else if (failed && failed.code === "CONFLICT") { problem(slot.id, failed.message); showIfSubmitted(); }
        else if (failed) problem(slot.id, failed.code === "NETWORK" ? "올리지 못했어요. 인터넷 연결을 확인하고 다시 올려 주세요." : failed.message);
      });
  }
  function upload(slot, file) {
    var extension = (/\.([a-z0-9]+)$/i.exec(file.name) || [])[1] || "";
    if (slot.extensions.indexOf(extension.toLowerCase()) < 0) return problem(slot.id, slot.extensions.map(function (x) { return "." + x; }).join(", ") + " 파일만 올릴 수 있어요.");
    if (file.size > spec.maxFileBytes) return problem(slot.id, "파일이 너무 커요. " + spec.maxFileBytes / 1048576 + "MB까지 올릴 수 있어요.");
    fileStep(slot, file.name + " 올리는 중…", function () { return request("PUT", "/me/files/" + slot.id + "?name=" + encodeURIComponent(file.name), { body: file }); });
  }
  function remove(slot) { fileStep(slot, "삭제하는 중…", function () { return request("DELETE", "/me/files/" + slot.id); }); }
  function download(slot) {
    request("GET", "/me/files/" + slot.id)
      .then(function (data) { location.href = data.url; })
      .catch(function (error) { error.code === "UNAUTHENTICATED" ? signedOut() : problem(slot.id, error.message); });
  }

  // ---------- 제출 ----------
  function drawButtons() {
    if ($("ap-submit")) $("ap-submit").disabled = $("ap-check").disabled = !!(uploading || submitting);
  }
  /** 최종 제출한 지원서: 접수 안내만 보인다. 더는 고칠 수 없다. */
  function drawReceipt() {
    var form = clearForm(), done = app.submitted;
    form.appendChild(el("div", { id: "ap-done", class: "ap-done", tabindex: "-1" }, [
      el("h3", { text: DEMO ? "데모: 접수되면 이렇게 보여요" : "지원서가 접수됐어요" }),
      el("p", { class: "ap-receipt", text: done.receiptNo }),
      el("p", { class: "ap-sub", text: when(done.at, true) + " 접수" }),
      DEMO
        ? el("p", { class: "ap-warn", text: "실제로 접수되지 않았고 메일도 보내지 않았어요. 실제로는 " + app.email + "로 접수 확인 메일이 가요." })
        : done.mailed
        ? el("p", { text: app.email + "로 접수 확인 메일을 보냈어요." })
        : el("p", {}, [el("span", { class: "ap-warn", text: "접수는 끝났지만 확인 메일을 보내지 못했어요. " }), el("button", { class: "ap-link", type: "button", text: "메일 다시 받기", onclick: resend })]),
      el("p", { text: "최종 제출한 지원서는 고치거나 다시 제출할 수 없어요. 문의는 카카오톡 플러스친구 Growth Hackers(@ghsnu)로 해 주세요." }),
    ]));
    form.appendChild(account());
  }
  function resend(event) {
    var button = event.target;
    button.disabled = true;
    request("POST", "/me/receipt").then(accept, function (error) {
      button.disabled = false;
      if (error.code === "UNAUTHENTICATED") signedOut();
      else if (!$("ap-resend-error")) button.parentNode.appendChild(el("span", { id: "ap-resend-error", class: "ap-error", role: "alert", text: " " + error.message }));
    });
  }

  var submitting = false;
  /** 2페이지의 "제출": 빠진 칸이 없으면 유의 사항으로 간다. 아직 제출하지 않는다. */
  function check() { send(true); }
  function submit() { send(false); }
  function send(checking) {
    if (submitting || uploading) return;
    submitting = true;
    $("ap-submit").disabled = $("ap-check").disabled = true;
    root.querySelectorAll("[data-field]").forEach(function (node) { problem(node.getAttribute("data-field"), ""); });
    save()
      .then(function () { state(checking ? "확인하는 중…" : "제출하는 중…"); return request("POST", "/me/submit", { json: checking ? { version: app.version, check: true } : { version: app.version } }); })
      .then(
        function (next) {
          submitting = false;
          if (checking && !next.submitted) { drawButtons(); showSaved(); turnPage(3); return; }
          accept(next);
          $("ap-done").scrollIntoView({ block: "center" });
          $("ap-done").focus({ preventScroll: true });
        },
        function (error) {
          submitting = false;
          $("ap-submit").disabled = $("ap-check").disabled = false;
          if (error.code === "UNAUTHENTICATED") { if (token) signedOut(); return; }
          if (error.code === "NETWORK") { state(checking ? "확인하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요." : "제출됐는지 확인하지 못했어요. 버튼을 다시 눌러 주세요.", true); return; }
          state(error.message, true);
          if (error.code === "CONFLICT") showIfSubmitted();
          var ids = Object.keys(error.fields || {});
          ids.forEach(function (id) { problem(id, error.fields[id]); });
          // 화면에서 가장 위에 있는 칸으로
          var first = root.querySelector(".is-invalid");
          if (first) {
            showPage([1, 2, 3].filter(function (n) { return $("ap-page-" + n).contains(first); })[0]);
            if (page === 1) state("1페이지에 채우지 않았거나 고칠 칸이 있어요.", true);
            first.scrollIntoView({ block: "center" });
            var input = first.querySelector("input, select, textarea");
            if (input) input.focus({ preventScroll: true });
          }
        },
      );
  }

  function leave() {
    save().then(function () {
      return request("DELETE", "/session").catch(function () {});
    }).then(function () {
      setToken(null);
      savedEdits = edits;
      location.reload();
    }, function () { /* 저장을 못 했으면 나가지 않는다(상태 줄에 이유가 보인다) */ });
  }

  // ---------- 시작 ----------
  function ready() {
    if (!DEMO) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      document.head.appendChild(el("script", { src: "/site/assets/apply-demo.js", onload: resolve, onerror: function () { reject(new Error("데모를 불러오지 못했어요. 새로고침해 주세요.")); } }));
    });
  }
  ready().then(function () { return request("GET", ""); }).then(function (data) {
    spec = data;
    gate(!spec.open || !token);
    $("ap-preview").hidden = !spec.preview;
    if (DEMO) $("ap-preview").textContent = "데모예요. 입력한 내용과 파일은 서버로 보내지 않고 이 탭에만 있다가 탭을 닫으면 사라져요. 메일도 가지 않아요.";
    if (spec.closesAt) { $("ap-deadline").textContent = deadline(spec.closesAt) + " 마감"; $("ap-deadline").hidden = false; }
    if (!spec.open) {
      var now = new Date();
      if (spec.opensAt && now < new Date(spec.opensAt)) $("ap-closed").textContent = deadline(spec.opensAt) + "부터 지원할 수 있어요.";
      else if (spec.closesAt && now >= new Date(spec.closesAt)) $("ap-closed").textContent = "지원이 마감됐어요.";
      $("ap-closed").hidden = false;
      return;
    }
    function start(message) { $("ap-auth").appendChild(drawAuth(message)); $("ap-auth").hidden = false; }
    if (!token) return start();
    return request("GET", "/me").then(opened, function (error) {
      if (error.code === "UNAUTHENTICATED") { setToken(null); gate(true); start(); }
      else throw error;
    });
  }).catch(function (error) {
    $("ap-failed").textContent = error.code === "NETWORK" ? "지원서를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요." : error.message;
    $("ap-failed").hidden = false;
  });
})();
