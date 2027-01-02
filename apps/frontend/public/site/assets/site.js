// ghsnu.com 복제본(public/site/*.html)의 동작. 페이지 HTML은 scripts/snapshot-ghsnu.mjs가 원본에서 그대로 떠 온 것이고,
// 이 파일은 그 위에서 세 가지만 한다.
//   1. 메뉴 열기(원본 스크립트 대신)
//   2. 연동: 프로젝트 갤러리·상세는 공개 소개(/pr에서 씀), 멤버 갤러리는 acting 회원의 그핵드인 프로필로 바꿔 그린다.
//      인사말 회장 사진·이름과 첫 화면 연락처는 /pr에서 정한 운영 기수의 회장단으로 바꾼다.
//      /pr에서 고친 글자(블록 단위)도 덮어쓴다. 데이터는 GET /api/v1/site 하나.
//   3. 편집(?edit=1): /pr 탭의 iframe 안에서 글자를 바로 고치고, 이미지를 바꾸고, 바뀐 블록을 부모 창에 알린다.
//      편집 모드에선 API를 부르지 않고 부모 창이 보내 주는 데이터(저장 전 상태)를 쓴다.
//   4. 미리보기(?preview=1): /pr/publish의 iframe. 편집처럼 부모 창이 보내 주는 데이터(초안·공개본)로 그리되 고칠 수는 없다.
(function () {
  "use strict";

  var params = new URLSearchParams(location.search);
  var EDIT = params.get("edit") === "1" && window.parent !== window;
  var PREVIEW = !EDIT && params.get("preview") === "1" && window.parent !== window;
  // 다른 페이지로 옮겨 갈 때도 편집·미리보기를 유지하는 꼬리표.
  var MODE_PARAM = EDIT ? "edit=1" : PREVIEW ? "preview=1" : "";
  var file = location.pathname.split("/").pop() || "index.html";
  var PAGE = file === "index.html" ? "INTRO" : file.replace(/\.html$/, "");
  // staging.ghsnu.com(staging 브랜치)은 Cloud Run의 staging 태그 리비전(트래픽 0%)을 본다.
  var API =
    /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
      ? "http://localhost:3000"
      : location.hostname === "staging.ghsnu.com"
        ? "https://staging---admin-backend-ebyvikzkma-du.a.run.app"
        : "https://admin-backend-ebyvikzkma-du.a.run.app";

  function $$(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }
  function reveal() {
    document.documentElement.classList.remove("ghs-pending");
  }

  // ---------- 1. 메뉴 ----------
  $$(".navbar-nav > li.dropdown").forEach(function (li) {
    li.addEventListener("mouseenter", function () { li.classList.add("open"); });
    li.addEventListener("mouseleave", function () { li.classList.remove("open"); });
  });
  $$(".navbar-toggle").forEach(function (button) {
    button.addEventListener("click", function () {
      $$(".navbar-collapse").forEach(function (menu) { menu.classList.toggle("in"); });
    });
  });

  // ---------- 저장된 HTML 정리 ----------
  // /pr에서 고친 블록 HTML은 편집한 사람이 넣은 것이라, 공개 화면에 그리기 전에 DOMPurify(assets/purify.min.js)로 거른다.
  // 허용 목록 방식: HTML·SVG 기본 태그만(MathML·animate·foreignObject 없음), on* 속성·javascript: 주소·srcdoc은 빠진다.
  // iframe은 원본에 있는 영상(Vimeo·YouTube) 주소만 남긴다. DOMPurify가 없으면 덮어쓰지 않고 스냅샷 그대로 둔다.
  var ALLOWED_IFRAME = /^(https?:)?\/\/(player\.vimeo\.com|www\.youtube\.com|www\.youtube-nocookie\.com)\//;
  var purify = window.DOMPurify && window.DOMPurify.isSupported ? window.DOMPurify : null;
  if (purify) {
    purify.addHook("afterSanitizeAttributes", function (node) {
      if (node.nodeName === "IFRAME" && !ALLOWED_IFRAME.test(node.getAttribute("src") || "")) node.parentNode.removeChild(node);
    });
  }
  function sanitize(html) {
    if (!purify) return null;
    return purify.sanitize(html, {
      USE_PROFILES: { html: true, svg: true },
      ADD_TAGS: ["iframe"],
      ADD_ATTR: ["allow", "allowfullscreen", "frameborder", "target", "webkitallowfullscreen", "mozallowfullscreen"],
      FORBID_TAGS: ["style", "form", "textarea"],
      FORBID_ATTR: ["srcdoc", "contenteditable", "action", "formaction"],
    });
  }
  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function applyOverrides(content) {
    var blocks = (content && content.pages && content.pages[PAGE]) || {};
    Object.keys(blocks).forEach(function (id) {
      var el = document.querySelector('.element[data-id="' + id + '"]:not([data-linked])');
      var clean = el && typeof blocks[id] === "string" ? sanitize(blocks[id]) : null;
      if (clean === null) return;
      el.innerHTML = clean;
      // 원본 글에 박혀 있던 절대 주소(https://www.ghsnu.com/EDUCATION)가 고친 HTML에 남아 있으면 복제 페이지로.
      $$("a[href]", el).forEach(function (a) {
        var m = /^https?:\/\/(?:www\.)?ghsnu\.com\/([A-Z][A-Z -]*)$/.exec(a.getAttribute("href"));
        if (m) a.setAttribute("href", "/site/" + m[1].replace(/ /g, "-") + ".html");
      });
    });
  }

  // ---------- 검색엔진용 제목·설명·대표 주소 ----------
  // 상세 페이지(멤버·프로젝트·공지 글)는 HTML 틀 하나를 ?id로 나눠 쓰므로, 무엇을 보여 주는지 정해진 뒤 여기서 바꾼다.
  // 대표 주소(canonical)는 www·/site/X.html 없이 ghsnu.com의 깔끔한 주소다(vercel.json rewrite).
  var SITE_NAME = "서울대학교 Growth Hackers"; // 백엔드 src/pr/siteMeta.ts와 같은 규칙(첫 HTML의 <head>는 거기서 정한다)
  function setPageMeta(title, description, canonicalPath) {
    document.title = title;
    // 대표 제목(h1)은 검색 제목의 " | " 앞부분(멤버 이름, "회사 프로젝트 · 한 줄 소개", 공지 제목). _head.js pageHeading과 같은 규칙.
    var h1 = document.querySelector("h1.ghs-h1");
    var cut = title.lastIndexOf(" | ");
    if (h1) h1.textContent = cut > 0 ? title.slice(0, cut) : title;
    var head = document.head;
    var tag = function (selector, create) {
      var el = head.querySelector(selector);
      if (!el) {
        el = create();
        head.appendChild(el);
      }
      return el;
    };
    if (description) {
      tag('meta[name="description"]', function () {
        var m = document.createElement("meta");
        m.setAttribute("name", "description");
        return m;
      }).setAttribute("content", description);
    }
    if (canonicalPath) {
      tag('link[rel="canonical"]', function () {
        var l = document.createElement("link");
        l.setAttribute("rel", "canonical");
        return l;
      }).setAttribute("href", "https://ghsnu.com" + canonicalPath);
    }
  }
  function clip(text, max) {
    text = String(text || "").replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1).trim() + "…" : text;
  }

  // ---------- 2. 연동 갤러리 ----------
  // 원본 첫 항목을 틀로 복제해서 같은 디자인을 유지한다.
  function fillGallery(kind, items, fill) {
    var block = document.querySelector('[data-linked="' + kind + '"]');
    if (!block) return;
    var first = block.querySelector(".gallery-item");
    if (!first) return;
    if (!block._ghsTemplate) block._ghsTemplate = first.cloneNode(true);
    var parent = first.parentNode;
    $$(".gallery-item", parent).forEach(function (el) { el.remove(); });
    items.forEach(function (item, index) {
      var el = block._ghsTemplate.cloneNode(true);
      el.setAttribute("data-index", String(index));
      el.removeAttribute("data-seq");
      fill(el, item);
      parent.appendChild(el);
    });
    parent.setAttribute("data-view", String(items.length));
  }

  var BLANK_PHOTO =
    "data:image/svg+xml;utf8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 670 1005"><rect width="670" height="1005" fill="#e9ebee"/></svg>');

  function setImage(el, url) {
    $$("img", el).forEach(function (img) { img.src = url; });
    $$(".g-img", el).forEach(function (div) { div.style.backgroundImage = "url(" + url + ")"; });
  }

  function renderProjects(projects) {
    fillGallery("projects", projects, function (el, project) {
      var link = el.querySelector("a");
      if (link) {
        link.href = "/site/project-view.html?id=" + encodeURIComponent(project.id);
        link.setAttribute("data-title", project.title);
      }
      setImage(el, project.thumbnailUrl || BLANK_PHOTO);
      $$("img", el).forEach(function (img) { img.alt = project.title; });
      var title = el.querySelector("h5.figure");
      if (title) title.textContent = project.title;
    });
  }

  // INDUSTRIAL COLLABORATION의 Recent Projects: 서버가 고른 최근 두 분기(data.recent)의 프로젝트.
  // 원본처럼 두 장씩 한 줄이고, 그림이 왼쪽인 줄과 글이 왼쪽인 줄이 번갈아 나온다. 못 받으면 스냅샷 그대로 둔다.
  var SEMESTER = { 1: "겨울학기", 2: "1학기", 3: "여름학기", 4: "2학기" };
  function quarterName(quarter) {
    var m = /^(\d{2})-(\d)Q/.exec(quarter);
    return m ? "20" + m[1] + "년 " + SEMESTER[m[2]] : quarter;
  }
  // 소개 첫 문단에서 카드에 들어갈 만큼만, 문장 단위로.
  function introSummary(project, max) {
    var first = (project.blocks || []).find(function (b) { return b.type === "text" && !b.list && !b.quote && b.text; });
    var text = String((first && first.text) || "").replace(/\s+/g, " ").trim();
    var out = "";
    (text.match(/.+?[.!?](?=\s|$)/g) || [text]).every(function (sentence) {
      if (out && (out + sentence).length > max) return false;
      out += sentence;
      return true;
    });
    return clip(out, max + 40);
  }
  var recentRows = null; // [그림이 왼쪽인 줄, 글이 왼쪽인 줄]
  function renderRecent(recent, projects) {
    var blocks = $$('[data-linked="recent"]');
    if (!blocks.length || !recent || !recent.ids) return;
    var items = recent.ids
      .map(function (id) { return projects.find(function (p) { return p.id === id; }); })
      .filter(Boolean);
    if (!items.length) return;
    if (!recentRows) recentRows = [blocks[0].cloneNode(true), blocks[1].cloneNode(true)];
    var intro = document.querySelector('[data-recent="intro"]');
    if (intro) intro.textContent = recent.quarters.map(quarterName).join(" & ") + "에 Growth Hackers가 진행하였던 프로젝트에 대해 소개드립니다.";
    var anchor = blocks[0].previousSibling;
    var parent = blocks[0].parentNode;
    blocks.forEach(function (el) { el.remove(); });
    var before = anchor ? anchor.nextSibling : parent.firstChild;
    for (var i = 0; i < items.length; i += 2) {
      var row = recentRows[(i / 2) % 2].cloneNode(true);
      [".grid1", ".grid2"].forEach(function (selector, side) {
        var card = row.querySelector(selector);
        var project = items[i + side];
        if (!project) { card.remove(); return; }
        var img = card.querySelector("img");
        img.src = project.thumbnailUrl || BLANK_PHOTO;
        var name = project.title.split("|").slice(1).join("|").trim() || project.title;
        img.alt = name;
        card.querySelector(".cl_caption").innerHTML =
          '<a class="ghs-recent__name" href="/site/project-view.html?id=' + encodeURIComponent(project.id) + '">' + escapeHtml(name) + "</a>" +
          '<p class="ghs-recent__headline">' + escapeHtml(project.headline) + "</p>" +
          '<p class="ghs-recent__text">' + escapeHtml(introSummary(project, 140)) + "</p>";
      });
      parent.insertBefore(row, before);
    }
  }

  // 첫 화면 기업 로고 띠(원본 sync 블록, data-linked="logos"). 원본은 slick 캐러셀인데 스냅샷엔 멈춘 화면만 남아 있다.
  // slick이 붙인 복제·위치값·점 표시를 걷어내고, 항목을 두 벌 이어 붙여 직접 흘린다(마우스를 올리면 멈춤, 화살표로 한 칸씩).
  // 항목은 공개 프로젝트의 로고(thumbnailUrl, 최신순)로 다시 그리고 상세 페이지로 잇는다. API가 안 되면 스냅샷 로고 + 프로젝트 목록 링크.
  var LOGO_SPEED = 40; // px/s
  var logoStrip = (function () {
    var block = document.querySelector('[data-linked="logos"]');
    var track = block && block.querySelector(".slick-track");
    var first = track && track.querySelector(".sync-item:not(.slick-cloned)");
    if (!first) return null;
    $$(".slick-dots", block).forEach(function (el) { el.parentNode.removeChild(el); });
    var snapshot = $$(".sync-item:not(.slick-cloned)", track).map(function (el) {
      var img = el.querySelector("img");
      var name = el.querySelector(".name");
      return { href: "/site/PROJECT.html", src: img && img.getAttribute("src"), name: name ? name.textContent.trim() : "" };
    });
    // 스냅샷 로고는 위에서 주소만 챙기고 떼어 둔다. 붙여 두면 복제·주소 재설정 때 lazy가 무시돼 곧 버릴 그림을 받는다.
    $$("img", track).forEach(function (img) { img.removeAttribute("src"); });
    var template = first.cloneNode(true);
    template.className = "item sync-item";
    ["style", "data-slick-index", "aria-hidden", "tabindex"].forEach(function (a) { template.removeAttribute(a); });
    $$("[tabindex]", template).forEach(function (el) { el.removeAttribute("tabindex"); });
    track.removeAttribute("style");

    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var offset = 0, half = 0, nudge = 0, paused = false, last = 0, step = 0;
    function measure() {
      var mid = track.children[track.children.length / 2];
      half = mid ? mid.offsetLeft - track.children[0].offsetLeft : 0;
      step = track.children[0] ? track.children[0].offsetWidth : 0;
    }
    function fill(items) {
      // 한 벌이 화면보다 짧으면 이음매가 보이므로 12칸이 넘게 반복한다.
      var set = items;
      while (set.length && set.length < 12) set = set.concat(items);
      track.innerHTML = "";
      [0, 1].forEach(function (copy) {
        set.forEach(function (item) {
          var el = template.cloneNode(true);
          var a = el.querySelector("a");
          if (a) a.setAttribute("href", item.href);
          var img = el.querySelector("img");
          if (img) {
            img.loading = "lazy";
            img.decoding = "async";
            img.src = item.src || BLANK_PHOTO;
            img.alt = item.name;
          }
          var name = el.querySelector(".name");
          if (name) name.textContent = item.name;
          // 뒤 벌은 이음매용 — 스크린리더·탭 이동에선 뺀다.
          if (copy) {
            el.setAttribute("aria-hidden", "true");
            if (a) a.setAttribute("tabindex", "-1");
          }
          track.appendChild(el);
        });
      });
      offset = 0;
      measure();
    }
    function frame(now) {
      var dt = last ? Math.min(now - last, 100) : 0;
      last = now;
      if (!paused && !reduce) offset += (LOGO_SPEED * dt) / 1000;
      if (nudge) {
        var move = reduce || Math.abs(nudge) < 0.5 ? nudge : nudge * (1 - Math.exp(-dt / 90));
        offset += move;
        nudge -= move;
      }
      if (half > 0) {
        offset = ((offset % half) + half) % half;
        track.style.transform = "translate3d(" + -offset + "px,0,0)";
      }
      requestAnimationFrame(frame);
    }
    var list = block.querySelector(".slick-list") || track;
    list.addEventListener("mouseenter", function () { paused = true; });
    list.addEventListener("mouseleave", function () { paused = false; });
    list.addEventListener("focusin", function () { paused = true; });
    list.addEventListener("focusout", function () { paused = false; });
    $$(".slick-prev, .slick-next", block).forEach(function (button) {
      var dir = button.classList.contains("slick-next") ? 1 : -1;
      button.setAttribute("aria-label", dir > 0 ? "Next" : "Previous");
      button.addEventListener("click", function (event) {
        event.preventDefault();
        nudge += dir * step;
      });
    });
    window.addEventListener("resize", function () {
      var ratio = half ? offset / half : 0;
      measure();
      offset = ratio * half;
    });
    // 스냅샷 로고(정적 HTML, lazy)는 API 썸네일로 곧 바뀌므로 처음엔 다시 그리지 않는다.
    // API가 안 되거나 보여 줄 프로젝트가 없을 때만 스냅샷으로 채운다.
    requestAnimationFrame(frame);
    return {
      fill: fill,
      fallback: function () { fill(snapshot); },
    };
  })();

  function renderLogos(projects, internal) {
    if (!logoStrip) return;
    var items = projects
      .filter(function (p) { return !p.hidden && p.thumbnailUrl && internal.indexOf(p.id) < 0; })
      .map(function (p) {
        return { href: "/site/project-view.html?id=" + encodeURIComponent(p.id), src: p.thumbnailUrl, name: p.title };
      });
    if (items.length) logoStrip.fill(items);
    else logoStrip.fallback();
  }

  // 멤버: 원본처럼 기수 탭(All·20기·19기…)과 더보기(27명씩)가 있다. All은 acting이 맨 앞.
  // 옛 사이트 캡션처럼 "서울대학교 지리학과 21" 다음 줄에 나머지 학과.
  var departmentLines = function (person) {
    var depts = person.department.slice();
    var id = person.studentId == null ? "" : " " + String(person.studentId).padStart(2, "0");
    if (!depts.length) return id ? ["서울대학교" + id + "학번"] : [];
    depts[0] = "서울대학교 " + depts[0] + id;
    return depts;
  };
  // 멤버 사진: 세로 원본(hr-profile-photos/site/…)을 먼저, 없으면 정사각형 사진.
  function setPortrait(imgs, person) {
    var square = person.photo || BLANK_PHOTO;
    var portrait = person.photo ? person.photo.replace(/\/hr-profile-photos\/([^/?]+)/, "/hr-profile-photos/site/$1") : square;
    imgs.forEach(function (img) {
      img.alt = person.name;
      img.onerror = function () { img.onerror = null; img.src = square; };
      img.src = portrait;
    });
  }
  // 멤버 목록은 기수 단위로 끊어 보여 준다: 처음 두 기수, LOAD MORE마다 두 기수씩 더(목록 순서 = acting 기수 → 최근 알럼나이 기수).
  var COHORTS_PER_PAGE = 2;
  var memberState = { people: [], cohort: null, shown: COHORTS_PER_PAGE };
  function renderPeople(people) {
    var block = document.querySelector('[data-linked="members"]');
    if (!block) return;
    var loadMore = block.querySelector(".gallery-loadmore");
    memberState.people = people;
    memberState.shown = COHORTS_PER_PAGE;

    var list = block.querySelector(".cl-gcate-list");
    if (list && !list._ghsTemplate) {
      list._ghsTemplate = list.querySelector("li").cloneNode(true);
      list.addEventListener("click", function (event) {
        var a = event.target.closest && event.target.closest("a[data-cohort]");
        if (!a) return;
        event.preventDefault();
        memberState.cohort = a.getAttribute("data-cohort") ? Number(a.getAttribute("data-cohort")) : null;
        memberState.shown = COHORTS_PER_PAGE;
        drawTabs();
        drawPeople();
      });
    }
    if (loadMore && !loadMore._ghsBound) {
      loadMore._ghsBound = true;
      loadMore.addEventListener("click", function () {
        memberState.shown += COHORTS_PER_PAGE;
        drawPeople();
      });
    }
    function drawTabs() {
      if (!list) return;
      var cohorts = people
        .map(function (p) { return p.cohort; })
        .filter(function (c, i, all) { return all.indexOf(c) === i; })
        .sort(function (a, b) { return b - a; });
      list.innerHTML = "";
      [null].concat(cohorts).forEach(function (cohort) {
        var li = list._ghsTemplate.cloneNode(true);
        li.classList.toggle("active", cohort === memberState.cohort);
        var a = li.querySelector("a");
        a.textContent = cohort === null ? "All" : cohort + "기";
        a.setAttribute("data-cohort", cohort === null ? "" : String(cohort));
        a.setAttribute("href", "#");
        list.appendChild(li);
      });
    }
    function drawPeople() {
      var filtered = memberState.people.filter(function (p) {
        return memberState.cohort === null || p.cohort === memberState.cohort;
      });
      var order = [];
      filtered.forEach(function (p) { if (order.indexOf(p.cohort) === -1) order.push(p.cohort); });
      var shownCohorts = order.slice(0, memberState.shown);
      var visible = filtered.filter(function (p) { return shownCohorts.indexOf(p.cohort) !== -1; });
      fillGallery("members", visible, function (el, person) {
        var link = el.querySelector("a");
        if (link) {
          link.href = "/site/member-view.html?id=" + encodeURIComponent(person.id);
          link.setAttribute("data-title", person.name);
        }
        setPortrait($$("img", el), person);
        var title = el.querySelector("h5.figure");
        if (title) title.textContent = person.position ? person.name + " | " + person.cohort + "대 " + person.position : person.name;
        var caption = el.querySelector("p.figure.caption");
        if (caption) caption.innerHTML = departmentLines(person).map(escapeHtml).join("<br>");
      });
      if (loadMore) {
        loadMore.style.display = visible.length < filtered.length ? "" : "none";
        loadMore.innerHTML = 'LOAD MORE &nbsp;(<span class="display">' + visible.length + "</span> / " + filtered.length + ")";
      }
    }
    drawTabs();
    drawPeople();
  }

  // 프로젝트 상세: 원본 상세 페이지의 제목·본문 블록을 틀로 공개 소개를 그린다(소제목마다 구분선 + 본문 블록 하나).
  function renderProjectDetail(projects) {
    var titleBlock = document.querySelector('[data-linked="project-title"]');
    var bodyBlock = document.querySelector('[data-linked="project-body"]');
    var divider = document.querySelector('[data-linked="project-divider"]');
    if (!titleBlock || !bodyBlock) return;
    if (!bodyBlock._ghsTemplate) {
      bodyBlock._ghsTemplate = bodyBlock.cloneNode(true);
      bodyBlock._ghsDivider = divider && divider.cloneNode(true);
      // 원본(워프스페이스) 상세의 나머지 블록은 지운다.
      var next = bodyBlock.nextElementSibling;
      while (next && !next.classList.contains("el-footer") && !next.querySelector(".el-footer")) {
        var remove = next;
        next = next.nextElementSibling;
        if (remove.classList.contains("element") || remove.querySelector(".element")) remove.remove();
      }
    }
    $$("[data-ghs-section]").forEach(function (el) { el.remove(); });

    var id = params.get("id");
    var index = projects.findIndex(function (p) { return p.id === id; });
    var project = projects[index];
    var titleDesc = titleBlock.querySelector(".desc");
    if (!project) {
      if (titleDesc) titleDesc.innerHTML = '<div style="text-align:center"><span class="fsize25">프로젝트를 찾을 수 없습니다.</span></div>';
      bodyBlock.style.display = "none";
      if (divider) divider.style.display = "none";
      return;
    }
    var parts = project.title.split("|");
    var company = (parts[1] || parts[0]).trim();
    var firstText = project.blocks.filter(function (b) { return b.type === "text" && b.text; })[0];
    setPageMeta(
      company + " 프로젝트" + (project.headline ? " · " + project.headline : "") + " | " + SITE_NAME,
      clip((project.headline ? project.headline + ". " : "") + (firstText ? firstText.text : ""), 150),
      "/project-view?id=" + encodeURIComponent(project.id),
    );
    if (titleDesc)
      titleDesc.innerHTML =
        '<div style="text-align:center"><span style="color:#000"><span style="font-family:Pretendard;font-weight:700" class="fsize60">' +
        escapeHtml(company) +
        "</span>" +
        (project.nameEn ? '<span style="font-family:Pretendard;font-weight:400" class="fsize25">&nbsp;| ' + escapeHtml(project.nameEn) + "</span>" : "") +
        "</span></div><div><br></div>" +
        '<div style="text-align:center"><span style="color:#000"><span style="font-family:Pretendard;font-weight:400" class="fsize22">' +
        escapeHtml(project.headline) +
        "</span></span></div>";

    // 소제목 단위로 나눈다.
    var sections = [];
    project.blocks.forEach(function (block) {
      if (block.type === "heading" || sections.length === 0) sections.push([]);
      sections[sections.length - 1].push(block);
    });
    // 구역 하나를 읽기 좋은 글(.ghs-intro)로 그린다. 서식은 site.css의 .ghs-intro.
    // 옛 소개는 "• "·"· "·"- "를 글자로 박아 둔 줄이 많아, 그런 줄도 목록으로 묶는다. 이어진 목록 줄은 <ul> 하나로.
    var BULLET = /^\s*[•·∙◦▪‣\-–]\s+/;
    // "주제 1." · "주제 1-1." 줄은 문단이지만 소제목이다. 둘 다 같은 굵은 문단이면 단계가 안 보여서
    // 주제 N.은 h3, 주제 N-M.은 h4로 그린다(프로젝트 앱 PublicBlocks.tsx topicLevel과 같은 규칙).
    function topicLevel(text) {
      if (/^\s*주제\s*\d+\s*-\s*\d+/.test(text)) return 2;
      if (/^\s*주제\s*\d+\s*[.:)]/.test(text)) return 1;
      return 0;
    }
    function sectionHtml(section) {
      var out = [];
      var listOpen = false;
      section.forEach(function (block) {
        var isList = block.type === "text" && !block.quote && (block.list || BULLET.test(block.text));
        if (listOpen && !isList) { out.push("</ul>"); listOpen = false; }
        if (block.type === "heading") return out.push("<h2>" + escapeHtml(block.text) + "</h2>");
        if (block.type === "image") {
          // 주소 끝 "#w=50"(작게)·"#w=75"(보통)은 관리자 공개 소개 편집기가 붙이는 크기, "&a=left|right"는 정렬(없으면 가운데).
          // 크기 표시가 없으면 꽉 차게.
          var size = /#w=(50|75)(?:&a=(left|right))?$/.exec(block.url);
          var src = size ? block.url.slice(0, size.index) : block.url;
          var cls = size ? "ghs-w" + size[1] + (size[2] ? " ghs-" + size[2] : "") : "";
          return out.push("<figure" + (cls ? ' class="' + cls + '"' : "") + '><img src="' + escapeHtml(src) + '" alt="" loading="lazy"></figure>');
        }
        if (block.type === "mermaid") {
          // 다 그리기 전과 문법이 틀렸을 때는 코드를 보인다. 그림은 붙인 뒤 drawDiagrams가 채운다.
          return out.push('<figure class="ghs-diagram" data-code="' + escapeHtml(block.code) + '">' + ((diagram && diagram.drawnDiagram(block.code)) || "<pre>" + escapeHtml(block.code) + "</pre>") + "</figure>");
        }
        var text = escapeHtml(isList ? block.text.replace(BULLET, "") : block.text).replace(/\n/g, "<br>");
        if (isList) {
          if (!listOpen) { out.push("<ul>"); listOpen = true; }
          return out.push(block.bold ? "<li><strong>" + text + "</strong></li>" : "<li>" + text + "</li>");
        }
        if (block.quote) return out.push("<blockquote>" + text + "</blockquote>");
        var level = topicLevel(block.text);
        if (level) return out.push("<h" + (level + 2) + ">" + text + "</h" + (level + 2) + ">");
        out.push(block.bold ? '<p class="ghs-lead">' + text + "</p>" : "<p>" + text + "</p>");
      });
      if (listOpen) out.push("</ul>");
      return '<div class="ghs-intro">' + out.join("") + "</div>";
    }
    var anchor = bodyBlock;
    bodyBlock.style.display = "none";
    sections.forEach(function (section, i) {
      if (i > 0 && bodyBlock._ghsDivider) {
        var line = bodyBlock._ghsDivider.cloneNode(true);
        line.setAttribute("data-ghs-section", "");
        line.removeAttribute("data-linked");
        anchor.after(line);
        anchor = line;
      }
      var el = bodyBlock._ghsTemplate.cloneNode(true);
      el.setAttribute("data-ghs-section", "");
      el.removeAttribute("data-linked");
      el.style.display = "";
      var desc = el.querySelector(".desc");
      if (desc) desc.innerHTML = sectionHtml(section);
      anchor.after(el);
      anchor = el;
    });
    drawDiagrams();

    var projectHref = function (p) { return "/site/project-view.html?id=" + encodeURIComponent(p.id); };
    bindDetailNav("project", projects, index, projectHref, "/site/PROJECT.html");
    renderBottomList(projects, index, projectHref, function (p) { return p.thumbnailUrl; }, function (p) { return p.title; });
  }

  // 공개 소개의 머메이드 다이어그램(diagram.js). 다이어그램이 있을 때만 불러온다.
  var diagram = null;
  function drawDiagrams() {
    var figures = $$(".ghs-diagram").filter(function (el) { return el.querySelector("pre"); });
    if (!figures.length) return;
    import("/site/assets/diagram.js").then(function (module) {
      diagram = module;
      figures.forEach(function (el) {
        module.drawDiagram(el.getAttribute("data-code")).then(
          function (svg) { el.innerHTML = svg; },
          function (error) { console.warn("다이어그램을 그리지 못했습니다", error); },
        );
      });
    }, function (error) { console.warn("다이어그램 도구를 불러오지 못했습니다", error); });
  }

  // 상세 페이지 아래 "다른 항목" 목록(원본 page_bottom). 지금 항목 다음 4개를 원본 항목 틀로 그린다.
  function renderBottomList(items, currentIndex, hrefOf, imageOf, labelOf) {
    var block = document.querySelector('[data-linked="bottom-list"]');
    if (!block) return;
    var first = block.querySelector(".blitem");
    if (!first && !block._ghsTemplate) return;
    if (!block._ghsTemplate) block._ghsTemplate = first.cloneNode(true);
    var parent = first ? first.parentNode : block._ghsParent;
    block._ghsParent = parent;
    $$(".blitem", parent).forEach(function (el) { el.remove(); });
    var count = Math.min(4, items.length - 1);
    for (var i = 1; i <= count; i++) {
      var item = items[(currentIndex + i) % items.length];
      var el = block._ghsTemplate.cloneNode(true);
      el.removeAttribute("data-seq");
      var a = el.querySelector("a");
      if (a) a.href = hrefOf(item);
      var img = el.querySelector("img");
      if (img) {
        img.src = imageOf(item) || BLANK_PHOTO;
        img.alt = labelOf(item); // 이 페이지 주인 사진으로 오인되지 않게 누구 사진인지 적어 둔다.
      }
      var label = el.querySelector(".over-wrap span");
      if (label) label.textContent = labelOf(item);
      parent.appendChild(el);
    }
  }

  function bindDetailNav(kind, items, index, hrefOf, listPage) {
    var nav = document.querySelector('[data-linked="' + kind + '-nav"]');
    if (!nav || nav._ghsBound) return;
    nav._ghsBound = true;
    var suffix = MODE_PARAM ? (listPage.indexOf("?") === -1 ? "?" : "&") + MODE_PARAM : "";
    var go = function (target) { if (target) location.href = hrefOf(target) + (MODE_PARAM ? "&" + MODE_PARAM : ""); };
    var back = nav.querySelector(".data-page-back");
    var prev = nav.querySelector(".data-page-prev");
    var next = nav.querySelector(".data-page-next");
    if (back) back.addEventListener("click", function () { location.href = listPage + suffix; });
    if (prev) prev.addEventListener("click", function () { go(items[index - 1]); });
    if (next) next.addEventListener("click", function () { go(items[index + 1]); });
    if (prev) prev.classList.toggle("active", index > 0);
    if (next) next.classList.toggle("active", index < items.length - 1);
  }

  var memberHref = function (p) { return "/site/member-view.html?id=" + encodeURIComponent(p.id); };
  var memberLabel = function (p) { return p.position ? p.name + " | " + p.cohort + "대 " + p.position : p.name; };

  // 멤버 상세: 원본 상세(사진 + 오른쪽 글)를 틀로 그핵드인 프로필을 그린다.
  function renderMemberDetail(people) {
    var body = document.querySelector('[data-linked="member-body"]');
    if (!body) return;
    var id = params.get("id");
    var index = people.findIndex(function (p) { return p.id === id; });
    var caption = body.querySelector(".caption");
    var img = body.querySelector("img");
    bindDetailNav("member", people, index, memberHref, "/site/MEMBERS.html");
    renderBottomList(people, Math.max(index, 0), memberHref, function (p) { return p.photo; }, memberLabel);
    if (index === -1) {
      if (caption) caption.innerHTML = '<div><span class="fsize16">멤버를 찾을 수 없습니다.</span></div>';
      if (img) img.style.visibility = "hidden";
      return;
    }
    var person = people[index];
    // 검색 제목: "홍길동 | 서울대학교 Growth Hackers 19대 PR팀장" / "… 19기 PR팀". 직책이 있으면 "N대 직책"(이름표와 같다),
    // 없으면 "N기 소속팀", 둘 다 없으면 기수까지. 백엔드 src/pr/siteMeta.ts memberMeta와 같은 규칙.
    var teams = (person.teams || []).join("·");
    var affiliation = person.position
      ? SITE_NAME + " " + person.cohort + "대 " + person.position
      : SITE_NAME + " " + person.cohort + "기" + (teams ? " " + teams : "");
    setPageMeta(
      person.name + " | " + affiliation,
      clip(
        affiliation + " " + person.name + "." +
          (departmentLines(person).length ? " " + departmentLines(person).join(", ") + "." : ""),
        150,
      ),
      "/member-view?id=" + encodeURIComponent(person.id),
    );
    if (img) setPortrait([img], person);
    if (!caption) return;
    var bold = function (text, size) {
      return '<div><span style="font-weight:700;color:rgb(0,0,0)" class="fsize' + size + '">' + escapeHtml(text) + "</span></div>";
    };
    var head =
      bold(person.name, 30) +
      "<div><br></div>" +
      departmentLines(person).map(function (d) { return bold(d, 16); }).join("") +
      '<div><br></div><hr class="fr-hr" style="width:100%;margin-top:10px;margin-bottom:10px;border-bottom:1px solid #ccc;border-top:none">';
    caption.innerHTML = head + '<div class="ghs-member-sections"><div><br></div></div>';
    // 경력 등은 상세 API에서 따로 온다(목록 응답엔 없다).
    fetch(API + "/api/v1/site/people/" + encodeURIComponent(person.id))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (payload) {
        var detail = payload && payload.data;
        if (!detail) return;
        // links: 원래 줄 순서("\n"으로 나눈 그대로)마다 공개 소개 프로젝트 {id, logo} 또는 null(Projects만).
        // 이어진 줄은 노션 링크 멘션처럼 작은 기업 로고 + 밑줄 이름으로 프로젝트 상세에 잇는다(.ghs-mention, site.css).
        var section = function (title, text, links) {
          var lines = String(text || "")
            .split("\n")
            .map(function (line, i) { return { text: line.replace(/^\s*[-•·*]\s*/, "").trim(), link: links && links[i] }; })
            .filter(function (line) { return line.text; });
          if (!lines.length) return "";
          var lineHtml = function (line) {
            if (!line.link) return escapeHtml(line.text);
            var icon = line.link.logo
              ? '<img class="ghs-mention__icon" src="' + escapeHtml(line.link.logo) + '" alt="">'
              : "";
            return (
              '<a class="ghs-mention" href="/site/project-view.html?id=' + encodeURIComponent(line.link.id) + '">' +
              icon + "<span>" + escapeHtml(line.text) + "</span></a>"
            );
          };
          return (
            "<div>" + title + "</div>" +
            lines.map(function (line) { return "<div>&nbsp;• " + lineHtml(line) + "</div>"; }).join("") +
            "<div><br></div>"
          );
        };
        // 원본처럼 Contacts 아래 이메일(mailto) 다음 LinkedIn.
        var contacts = [];
        if (detail.email)
          contacts.push('<a href="mailto:' + escapeHtml(detail.email) + '">' + escapeHtml(detail.email) + "</a>");
        // LinkedIn은 주소를 그대로 보이지 않고 "LinkedIn | 멤버 이름" 글자를 새 창 링크로.
        // (주소 /in/ 뒤 아이디는 "수정-이-97002a30b"처럼 지저분할 때가 있어 쓰지 않는다.)
        if (detail.linkedin)
          contacts.push(
            '<a href="' +
              escapeHtml(detail.linkedin.indexOf("http") === 0 ? detail.linkedin : "https://" + detail.linkedin) +
              '" target="_blank" rel="noopener noreferrer">LinkedIn' +
              (person.name ? " | " + escapeHtml(person.name) : "") + "</a>",
          );
        var contactsHtml = contacts.length
          ? "<div>Contacts</div>" + contacts.map(function (c) { return "<div>&nbsp;• " + c + "</div>"; }).join("")
          : "";
        var target = caption.querySelector(".ghs-member-sections");
        if (target)
          target.innerHTML =
            "<div><br></div>" +
            section("Projects", detail.projectsText, detail.projectsTextLinks) +
            section("Careers", detail.careersText) +
            section("Activities", detail.activitiesText) +
            contactsHtml;
      })
      .catch(function () {});
  }

  // 회장단(/pr의 "운영 기수"): 인사말(GREETINGS)의 회장 사진·"N대 회장"·이름, 첫 화면 연락처 줄.
  // 두 블록은 /pr에서 글을 고칠 수 있어 data-linked가 아니라 data-ghs-leader로 표시돼 있다(snapshot-ghsnu.mjs의 LEADERS).
  // 고친 HTML로 덮어써도 찾도록 블록 안은 구조로 찾는다.
  function renderLeaders(leaders) {
    if (!leaders) return;
    var president = leaders.president;
    var greeting = document.querySelector('[data-ghs-leader="greeting"]');
    if (greeting && president) {
      var photo = greeting.querySelector(".img-wrapper img");
      // 사진이 없으면 지난 회장 사진을 남기지 않고 빈 칸으로.
      if (photo) {
        photo.src = president.photo || BLANK_PHOTO;
        photo.alt = president.name;
      }
      var caption = greeting.querySelector(".cl_caption");
      var name = caption && caption.querySelector("strong");
      if (name) name.textContent = president.name;
      $$("span", caption || greeting).some(function (span) {
        if (!/^\s*\d+\s*대\s*회장\s*$/.test(span.textContent)) return false;
        span.textContent = leaders.cohort + "대 회장";
        return true;
      });
    }
    var contactBlock = document.querySelector('[data-ghs-leader="contacts"]');
    var lines =
      contactBlock && $$(".content-text", contactBlock).filter(function (el) { return /회장/.test(el.textContent); })[0];
    ensureBusinessRow(contactBlock, lines);
    var entries = (president ? [["회장", president]] : []).concat(
      leaders.vicePresidents.map(function (v) { return ["부회장", v]; }),
    );
    if (!lines || !entries.length) return;
    // 원본 첫 줄(<div><span class="fsize16" …>)을 틀로 한 사람에 한 줄.
    if (!lines._ghsTemplate) lines._ghsTemplate = lines.querySelector("div");
    if (!lines._ghsTemplate) return;
    lines.innerHTML = "";
    entries.forEach(function (entry) {
      var line = lines._ghsTemplate.cloneNode(true);
      var span = line.querySelector("span") || line;
      var phone = entry[1].phone;
      span.textContent = entry[0] + " " + entry[1].name + (phone ? " | " : "");
      // 휴대폰에서 눌러 바로 걸 수 있게 tel: 링크로.
      if (phone) {
        var call = document.createElement("a");
        call.setAttribute("href", "tel:" + phone.replace(/\D/g, ""));
        call.textContent = phone;
        span.appendChild(call);
      }
      lines.appendChild(line);
    });
  }

  // 연락처 아래 사업자등록번호 줄. 스냅샷(index.html)에 있지만 /pr에서 고친 HTML(이 줄이 생기기 전 저장본)로 덮어쓰면 사라지므로,
  // 없으면 연락처 줄을 틀로 하나 만든다.
  var BUSINESS_NUMBER = "601-82-82039";
  function ensureBusinessRow(block, phoneLines) {
    if (!block || /사업자등록번호/.test(block.textContent)) return;
    var item = phoneLines && phoneLines.closest(".item");
    if (!item) return;
    var row = item.cloneNode(true);
    var caption = row.querySelector(".caption-text span");
    var content = row.querySelector(".content-text");
    var first = content && content.querySelector("div");
    if (!caption || !first) return;
    caption.textContent = "사업자등록번호";
    content.textContent = "";
    var span = first.querySelector("span") || first;
    span.textContent = BUSINESS_NUMBER;
    content.appendChild(first);
    item.after(row);
  }

  // ---------- 움직임 ----------
  // 화면에 들어올 때마다 다시 움직인다. 반쯤 걸친 채 오르내릴 땐 다시 부르지 않고, 완전히 나갔다 들어와야 또 부른다.
  // 움직임 줄이기(prefers-reduced-motion)면 움직이지 않고 최종 상태로 그린다.
  // 편집 모드에선 아무것도 붙이지 않는다(저장되는 HTML에 움직임 상태가 섞이지 않게).
  var REDUCE = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var CAN_MOVE = !EDIT && !REDUCE && "IntersectionObserver" in window;

  // ratio: 얼마나 보여야 부르는지(기본 0.4). 키 큰 상자를 지켜볼 땐 낮춘다.
  function onEachEnter(el, enter, leave, ratio) {
    ratio = ratio || 0.4;
    var armed = true;
    new IntersectionObserver(function (entries) {
      var entry = entries[0];
      if (!entry.isIntersecting) { if (!armed && leave) leave(); armed = true; return; }
      if (!armed || entry.intersectionRatio < ratio) return;
      armed = false;
      enter();
    }, { threshold: [0, ratio] }).observe(el);
  }

  // 0부터 target까지 처음엔 빠르게, 끝에서 천천히 멈춘다. suffix는 끝에 붙는 글자("+").
  function countUp(el, target, suffix) {
    suffix = suffix || "";
    if (!CAN_MOVE) { el.textContent = target + suffix; return; }
    el.textContent = "0" + suffix;
    el.style.fontVariantNumeric = "tabular-nums";
    var frame = 0;
    onEachEnter(el, function () {
      var start = performance.now();
      (function tick(now) {
        var t = Math.min(1, (now - start) / 1800);
        el.textContent = Math.round(target * (1 - Math.pow(1 - t, 4))) + suffix;
        if (t < 1) frame = requestAnimationFrame(tick);
      })(start);
    }, function () {
      cancelAnimationFrame(frame);
      el.textContent = "0" + suffix;
    });
  }

  // INTRODUCTION Members·Projects: 화면에 들어올 때마다 0부터 최종 숫자까지 룰렛처럼 돌다가 멈춘다.
  // 문장 속 숫자(소개 글의 "총 N개의 기업", data-ghs-stat-inline)는 돌리지 않고 숫자만 바꾼다.
  function renderStats(stats) {
    if (!stats) return;
    $$("[data-ghs-stat]").forEach(function (el) {
      var target = stats[el.getAttribute("data-ghs-stat")];
      if (typeof target !== "number") return;
      if (el.hasAttribute("data-ghs-stat-inline")) el.textContent = String(target);
      else countUp(el, target);
    });
  }

  // ---------- JOIN US 게시판(공지·FAQ)·내려받기 파일 ----------
  // 예전엔 크리에이터링크 게시판이었다. 글은 /pr에서 고치는 content.boards, 파일은 content.files.
  // boards가 아직 없으면(옮기기 전) 스냅샷 그대로 둔다.
  var BOARD_PAGE_SIZE = 10;

  // 원본 쪽 번호 줄(ul.tpl-forum-pagination)을 다시 그린다. 누르면 go(쪽).
  function drawPager(ul, page, pages, go) {
    if (!ul) return;
    var nav = ul.closest("nav") || ul;
    nav.style.display = pages > 1 ? "" : "none";
    var li = function (target, label, active) {
      return '<li class="tpl-forum-page' + (active ? " active" : "") + '"><a href="#" data-go="' + target + '">' + label + "</a></li>";
    };
    var html = li(Math.max(1, page - 1), '<i class="fa fa-angle-left"></i>');
    for (var n = 1; n <= pages; n++) html += li(n, String(n), n === page);
    ul.innerHTML = html + li(Math.min(pages, page + 1), '<i class="fa fa-angle-right"></i>');
    if (ul._ghsBound) { ul._ghsGo = go; return; }
    ul._ghsBound = true;
    ul._ghsGo = go;
    ul.addEventListener("click", function (event) {
      var a = event.target.closest && event.target.closest("a[data-go]");
      if (!a) return;
      event.preventDefault();
      ul._ghsGo(Number(a.getAttribute("data-go")));
    });
  }

  function boardHtml(html) {
    var clean = sanitize(html || "");
    return clean === null ? escapeHtml(String(html || "").replace(/<[^>]*>/g, " ")) : clean;
  }

  function renderAnnouncements(items) {
    var block = document.querySelector('[data-linked="announcements"]');
    var table = block && block.querySelector(".table[data-loop]");
    var first = table && table.querySelector(".item");
    if (!table || (!first && !block._ghsTemplate)) return;
    if (!block._ghsTemplate) block._ghsTemplate = first.cloneNode(true);
    var wrap = table.closest(".table-wrap");
    var search = block.querySelector(".search-box");
    var pager = block.querySelector(".tpl-forum-pagination");
    var view = block.querySelector(".ghs-board-view");
    // 편집·미리보기에선 페이지 안 링크를 누를 때 꼬리표(edit=1 등)가 붙는다(startEditing).
    var listHref = "/site/ANNOUNCEMENT.html";

    var id = params.get("id");
    if (id) {
      // 글 하나: 목록·검색·쪽 번호를 숨기고 그 자리에 본문.
      var item = items.filter(function (a) { return a.id === id; })[0];
      [wrap, search, pager && pager.closest("nav")].forEach(function (el) { if (el) el.style.display = "none"; });
      if (!view) {
        view = document.createElement("div");
        view.className = "col-xs-12 ghs-board-view";
        (wrap || table).after(view);
      }
      if (item)
        setPageMeta(
          item.title + " | " + SITE_NAME,
          clip(new DOMParser().parseFromString(String(item.html).replace(/<[^>]*>/g, " "), "text/html").body.textContent, 150),
          "/ANNOUNCEMENT?id=" + encodeURIComponent(item.id),
        );
      view.innerHTML = item
        ? '<h2 class="ghs-board-title">' + escapeHtml(item.title) + "</h2>" +
          '<p class="ghs-board-date">' + escapeHtml(item.date.replace(/-/g, ".")) + "</p><hr>" +
          '<div class="ghs-board-body">' + boardHtml(item.html) + "</div><hr>" +
          '<p class="ghs-board-back"><a href="' + listHref + '">목록으로</a></p>'
        : '<p class="ghs-board-date">글을 찾을 수 없습니다.</p><p class="ghs-board-back"><a href="' + listHref + '">목록으로</a></p>';
      return;
    }

    var state = block._ghsState || (block._ghsState = { page: 1, query: "", field: "all" });
    var draw = function () {
      var q = state.query.toLowerCase();
      var matched = items.filter(function (a) {
        if (!q) return true;
        var title = a.title.toLowerCase().indexOf(q) !== -1;
        var body = String(a.html).replace(/<[^>]*>/g, " ").toLowerCase().indexOf(q) !== -1;
        return state.field === "title" ? title : state.field === "content" ? body : title || body;
      });
      var pages = Math.max(1, Math.ceil(matched.length / BOARD_PAGE_SIZE));
      state.page = Math.min(state.page, pages);
      $$(".item", table).forEach(function (el) { el.remove(); });
      matched.slice((state.page - 1) * BOARD_PAGE_SIZE, state.page * BOARD_PAGE_SIZE).forEach(function (a, i) {
        var el = block._ghsTemplate.cloneNode(true);
        var href = "/site/ANNOUNCEMENT.html?id=" + encodeURIComponent(a.id);
        $$("a", el).forEach(function (link) { link.setAttribute("href", href); });
        $$("[data-id]", el).forEach(function (node) { node.setAttribute("data-id", a.id); });
        var img = el.querySelector(".tpl-forum-list-thumb img");
        if (img) {
          if (a.thumbnail) { img.src = a.thumbnail; img.alt = a.title; img.style.visibility = ""; }
          else { img.removeAttribute("src"); img.style.visibility = "hidden"; }
        }
        var title = el.querySelector(".tpl-forum-list-title a");
        if (title) title.textContent = a.title;
        var date = el.querySelector(".tpl-forum-list-date");
        if (date) date.textContent = a.date.replace(/-/g, ".");
        // 조회수는 크리에이터링크 때 숫자라 더는 세지 않는다.
        var hit = el.querySelector(".tpl-forum-list-hit");
        if (hit) hit.style.display = "none";
        var num = el.querySelector("[data-fm-num]");
        if (num) num.setAttribute("data-fm-num", String(matched.length - (state.page - 1) * BOARD_PAGE_SIZE - i));
        table.appendChild(el);
      });
      table.setAttribute("data-view", String(BOARD_PAGE_SIZE));
      drawPager(pager, state.page, pages, function (n) { state.page = n; draw(); });
    };
    if (search && !search._ghsBound) {
      search._ghsBound = true;
      var input = search.querySelector("#stx");
      var field = search.querySelector("#sfl");
      var run = function () {
        state.query = input ? input.value.trim() : "";
        state.field = field ? field.value : "all";
        state.page = 1;
        draw();
      };
      var button = search.querySelector(".search-btn");
      if (button) button.addEventListener("click", run);
      if (input) input.addEventListener("keydown", function (event) { if (event.key === "Enter") run(); });
    }
    draw();
  }

  function renderFaq(items) {
    var block = document.querySelector('[data-linked="faq"]');
    var row = block && block.querySelector(".row[data-loop]");
    var first = row && row.querySelector(".item");
    if (!row || (!first && !block._ghsTemplate)) return;
    if (!block._ghsTemplate) {
      block._ghsTemplate = first.cloneNode(true);
      block._ghsTemplate.classList.remove("open");
      // 질문을 누르면 답이 열리고 닫힌다(원본 스크립트가 하던 일).
      row.addEventListener("click", function (event) {
        var question = event.target.closest && event.target.closest(".question");
        if (!question) return;
        event.preventDefault();
        question.parentNode.classList.toggle("open");
      });
    }
    var state = block._ghsState || (block._ghsState = { page: 1 });
    var pages = Math.max(1, Math.ceil(items.length / BOARD_PAGE_SIZE));
    state.page = Math.min(state.page, pages);
    var draw = function () {
      $$(".item", row).forEach(function (el) { el.remove(); });
      items.slice((state.page - 1) * BOARD_PAGE_SIZE, state.page * BOARD_PAGE_SIZE).forEach(function (f) {
        var el = block._ghsTemplate.cloneNode(true);
        $$("[data-id]", el).forEach(function (node) { node.setAttribute("data-id", f.id); });
        var q = el.querySelector(".tpl-forum-list-title a");
        if (q) q.textContent = f.question;
        var a = el.querySelector(".tpl-forum-list-cont");
        if (a) a.innerHTML = boardHtml(f.html);
        row.appendChild(el);
      });
      drawPager(block.querySelector(".tpl-forum-pagination"), state.page, pages, function (n) {
        state.page = n;
        draw();
        block.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    };
    draw();
  }

  // 내려받기 버튼(data-ghs-file="키"): 글자·주소를 content.files[키]로. 저장한 적이 없으면 HTML에 적힌 값.
  function applyFiles(files) {
    if (!files) return;
    $$("[data-ghs-file]").forEach(function (link) {
      var file = files[link.getAttribute("data-ghs-file")];
      if (!file || !/^https:\/\//.test(file.url)) return;
      link.setAttribute("href", file.url);
      var label = link.querySelector("span") || link;
      if (file.label) label.textContent = file.label;
    });
  }

  function renderBoards(content) {
    var boards = content && content.boards;
    applyFiles(content && content.files);
    if (!boards) return;
    if (PAGE === "ANNOUNCEMENT") renderAnnouncements(boards.announcements || []);
    if (PAGE === "FAQ") renderFaq(boards.faq || []);
  }

  // ABOUT US·VISION·ORGANIZATION·ALUMNI의 큰 글씨 줄(굵게 친 문장이 든 줄): 화면에 들어올 때 왼쪽에서 오른쪽으로 쓱 드러난다.
  function revealTaglines() {
    if (!CAN_MOVE) return;
    $$(".txt-column .cl_caption > div").forEach(function (line) {
      if (!line.querySelector(".fsize25") || line.classList.contains("ghs-reveal")) return;
      line.classList.add("ghs-reveal");
      // 두 줄짜리 문장은 아래 줄을 조금 늦게.
      var prev = line.previousElementSibling;
      if (prev && prev.classList.contains("ghs-reveal")) line.style.transitionDelay = ".18s";
      // 줄 자체를 지켜보면 clip-path로 가린 탓에 IntersectionObserver가 늘 0으로 봐서 영영 안 드러난다. 그래서 감싼 글 상자를 본다.
      var box = line.parentNode;
      onEachEnter(box, function () { line.classList.add("ghs-reveal--in"); }, function () { line.classList.remove("ghs-reveal--in"); }, 0.15);
    });
  }

  // INTRODUCTION의 움직임. 진로 표(data-ghs-motion="stats-grid")는 INTRODUCTION.html에 HTML로 들어 있고,
  // 여기선 움직임만 붙인다(모양은 site.css의 .ghs-outcomes). 세 원은 원래 이미지 그대로 둔다(회전은 폐기).
  function enhanceIntroduction() {
    // 편집 모드에선 아무것도 붙이지 않는다(저장되는 HTML에 움직임 상태가 섞이지 않게).
    if (PAGE !== "INTRODUCTION" || EDIT) return;
    // 진로 표: 가운데 숫자(200+)가 화면에 들어올 때마다 0부터 올라간다(칸 확대는 CSS :hover).
    // 숫자는 /pr에서 고칠 수 있어 적힌 글자에서 읽는다. 숫자가 없으면 글자 그대로 둔다.
    $$('[data-ghs-motion="stats-grid"] .ghs-outcomes__total span').forEach(function (el) {
      if (el.hasAttribute("data-ghs-bound")) return;
      el.setAttribute("data-ghs-bound", "");
      var match = el.textContent.trim().match(/^(\d+)(.*)$/);
      if (match) countUp(el, Number(match[1]), match[2]);
    });
    revealTaglines();
  }

  function renderLinked(data) {
    renderBoards(data.content);
    renderStats(data.stats);
    renderLeaders(data.leaders);
    renderProjects(data.projects || []);
    renderLogos(data.projects || [], data.internal || []);
    renderRecent(data.recent, data.projects || []);
    renderPeople(data.people || []);
    if (PAGE === "project-view") renderProjectDetail(data.projects || []);
    if (PAGE === "member-view") renderMemberDetail(data.people || []);
    // 덮어쓴 글자(applyOverrides)가 이미지를 되돌려 놓았을 수 있어 그 뒤에 붙인다.
    enhanceIntroduction();
  }

  // ---------- 3. 편집 모드 ----------
  function editableBlocks() {
    return $$(".element[data-id]:not([data-linked]):not(.el-footer):not([data-ghs-section])");
  }

  // readonly: 미리보기 — 데이터만 받아 그리고, 글자·이미지는 고칠 수 없게 둔다.
  function startEditing(readonly) {
    if (!readonly) document.documentElement.classList.add("ghs-editing");
    var post = function (message) { window.parent.postMessage(message, location.origin); };
    var report = function (block) {
      post({ type: "ghs-edit", page: PAGE, id: block.getAttribute("data-id"), html: cleanForSave(block) });
    };
    // 저장할 HTML에선 편집용 속성을 뺀다.
    function cleanForSave(block) {
      var copy = block.cloneNode(true);
      $$("[contenteditable]", copy).forEach(function (el) { el.removeAttribute("contenteditable"); });
      $$(".ghs-image-target", copy).forEach(function (el) { el.classList.remove("ghs-image-target"); });
      return copy.innerHTML;
    }

    // 덮어쓴 HTML로 블록 내용이 바뀌므로, 편집 표시·이미지 클릭은 덮어쓴 뒤에 한 번 붙인다.
    function bindBlocks() {
    if (readonly) return;
    editableBlocks().forEach(function (block) {
      // 원본이 "편집 가능한 글자"로 표시해 둔 곳(data-edit)만 연다. 레이아웃은 건드리지 않는다.
      // 원본 편집기 밖에서 손으로 만든 HTML은 data-edit이 없어 글자 칸을 직접 고른다:
      //   첫 화면 ACTIVITIES 타임라인(EDUCATION 등) — 제목과 설명 링크의 글자(링크 자체는 남는다)
      //   첫 화면 Partner Feedback — 후기 문장과 회사 이름
      //   INTRODUCTION 진로 표 — 칸마다 분야·회사, 가운데 숫자(200+)
      $$([
        '[data-edit="true"]',
        ".timeline-title",
        ".timeline-content > a",
        ".feedback-box > p",
        ".feedback-box strong",
        ".ghs-outcomes__box > strong",
        ".ghs-outcomes__box > span",
        ".ghs-outcomes__total > span",
      ].join(", "), block).forEach(function (el) {
        el.setAttribute("contenteditable", "true");
      });
      var timer;
      block.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () { report(block); }, 300);
      });
      // 이미지 클릭 → 부모 창에 새 주소를 물어본다.
      $$("img", block).forEach(function (img, index) {
        // 인사말 회장 사진은 운영 기수에서 자동으로 온다 — 여기서 바꾸지 않는다.
        if (block.matches('[data-ghs-leader="greeting"]') && img.closest(".img-wrapper")) return;
        img.classList.add("ghs-image-target");
        img.addEventListener("click", function (event) {
          event.preventDefault();
          event.stopPropagation();
          post({ type: "ghs-image", page: PAGE, id: block.getAttribute("data-id"), index: index, src: img.getAttribute("src") });
        });
      });
    });
    }

    // 링크는 따라가지 않는다. 다른 복제 페이지로 가는 링크만 편집 모드를 유지해서 옮긴다.
    document.addEventListener(
      "click",
      function (event) {
        var link = event.target.closest && event.target.closest("a[href]");
        if (!link) return;
        if (link.closest("[contenteditable]")) { event.preventDefault(); return; }
        var href = link.getAttribute("href");
        event.preventDefault();
        if (href && href.indexOf("/site/") === 0)
          location.href = href + (href.indexOf("?") === -1 ? "?" : "&") + MODE_PARAM;
      },
      true,
    );

    var overridesApplied = false;
    window.addEventListener("message", function (event) {
      if (event.origin !== location.origin || !event.data) return;
      var message = event.data;
      if (message.type === "ghs-data") {
        if (!overridesApplied) {
          applyOverrides(message.content);
          overridesApplied = true;
          bindBlocks();
        }
        renderLinked(message);
        linkifyButtons();
        reveal();
      } else if (message.type === "ghs-image-set") {
        var block = document.querySelector('.element[data-id="' + message.id + '"]');
        var img = block && $$("img", block)[message.index];
        if (img) {
          img.setAttribute("src", message.src);
          report(block);
        }
      } else if (message.type === "ghs-reset-block") {
        location.reload();
      }
    });
    post({ type: "ghs-ready", page: PAGE, id: params.get("id") });
  }

  // 원본 편집기의 버튼(fr-custom-button)은 a가 아니라 div·button에 href/data-href만 달려 있어 원본 JS 없이는 눌러도 안 갔다
  // (메인 ABOUT US의 Read More, PROCESS의 설명회 자료 버튼). 진짜 링크(a)로 바꾼다 — 키보드·가운데 클릭·검색엔진도 링크로 본다.
  // 블록 HTML을 덮어쓴 뒤에도 다시 부른다. 이미 a인 것은 건너뛴다.
  function linkifyButtons() {
    if (EDIT) return;
    $$(".fr-custom-button").forEach(function (el) {
      if (el.tagName === "A") return;
      var url = el.getAttribute("data-href") || el.getAttribute("href");
      if (!url) return;
      var a = document.createElement("a");
      if (el.getAttribute("class")) a.setAttribute("class", el.getAttribute("class"));
      var style = el.getAttribute("style") || "";
      if (!/text-decoration/.test(style)) style += (style && !/;\s*$/.test(style) ? ";" : "") + " text-decoration: none;";
      a.setAttribute("style", style.trim());
      a.setAttribute("href", url);
      if (/^https?:\/\//.test(url) && url.indexOf(location.origin) !== 0) {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener");
      }
      while (el.firstChild) a.appendChild(el.firstChild);
      el.parentNode.replaceChild(a, el);
    });
  }
  linkifyButtons();

  // 원본 편집기가 이미지에 단 바깥 링크(푸터 SNS 아이콘 등). 원본 JS가 없어 눌러도 안 열리던 것을 연다.
  if (!EDIT && !PREVIEW)
    document.addEventListener("click", function (event) {
      var img = event.target && event.target.closest && event.target.closest("img[data-external-link]");
      var url = img && img.getAttribute("data-external-link");
      if (url && /^https?:\/\//.test(url)) window.open(url, "_blank", "noopener");
    });

  // 푸터 "© 2027 Growth Hackers."의 연도는 늘 올해(한국 시각). HTML에 적힌 연도는 처음 값일 뿐이다.
  (function () {
    var year = new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCFullYear();
    $$(".el-footer, footer").forEach(function (footer) {
      var walker = document.createTreeWalker(footer, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) walker.currentNode.data = walker.currentNode.data.replace(/(©\s*)\d{4}/, "$1" + year);
    });
  })();

  // ---------- 시작 ----------
  if (EDIT || PREVIEW) {
    startEditing(PREVIEW);
  } else {
    // staging.ghsnu.com은 공개 전 초안을 보여 준다(관리자 '미리보기·공개' 탭의 미리보기).
    fetch(API + "/api/v1/site" + (location.hostname === "staging.ghsnu.com" ? "?draft=1" : ""))
      .then(function (response) { return response.json(); })
      .then(function (payload) {
        var data = (payload && payload.data) || {};
        applyOverrides(data.content);
        renderLinked(data);
        linkifyButtons();
      })
      .catch(function () {
        // API가 안 되면 스냅샷 그대로 보여준다
        if (logoStrip) logoStrip.fallback();
        enhanceIntroduction();
        linkifyButtons();
      })
      .then(reveal);
  }
})();
