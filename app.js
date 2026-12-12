/* AI 비서실 대시보드 — 피클 AI + 메타 뮤즈 */
(function () {
  "use strict";

  var CONFIG = window.AI_OFFICE_CONFIG || {};
  var CLIENT_ID = (CONFIG.CLIENT_ID || "").trim();
  var RELAY_URL = (CONFIG.RELAY_URL || "").trim().replace(/\/+$/, "");

  var KEYS = {
    session: "aioffice.session",
    email: "aioffice.email",
    turns: "aioffice.turns",
    mode: "aioffice.mode",
  };

  var SPEAKERS = {
    me: { name: "나", avatar: "나", cls: "me" },
    muse: { name: "메타 뮤즈", avatar: "🎨", cls: "muse" },
    pickle: { name: "피클 AI", avatar: "🥒", cls: "pickle" },
  };

  var state = {
    session: sessionStorage.getItem(KEYS.session) || "",
    email: sessionStorage.getItem(KEYS.email) || "",
    target: "web",
    mode: sessionStorage.getItem(KEYS.mode) === "meeting" ? "meeting" : "single",
    turns: ["4", "6", "8"].indexOf(sessionStorage.getItem(KEYS.turns)) >= 0
      ? sessionStorage.getItem(KEYS.turns)
      : "4",
    tab: "order",
    feed: [],
    hidden: new Set(),
    acked: new Set(),
    orderTimer: null,
    roomTimer: null,
    baseTitle: document.title,
  };

  var el = {};

  /* ------------------------------------------------------------------ helpers */
  function $(id) {
    return document.getElementById(id);
  }

  function show(node, visible) {
    if (!node) return;
    node.classList.toggle("hidden", !visible);
  }

  function speakerOf(item) {
    return item && item.source === "pickle" ? SPEAKERS.pickle : SPEAKERS.muse;
  }

  function topicOf(item) {
    if (item.topic) return item.topic;
    var text = String(item.message || "");
    return text.replace(/^\[자동 회의 \d+\/\d+\]\s*/, "").split("\n")[0];
  }

  function setNote(node, message, kind) {
    if (!node) return;
    node.textContent = message || "";
    node.classList.remove("error", "ok");
    if (kind) node.classList.add(kind);
  }

  function post(path, body, options) {
    return request(path, Object.assign({ method: "POST", body: body }, options || {}));
  }

  function request(path, options) {
    options = options || {};
    var headers = {};
    if (state.session) headers.Authorization = "Bearer " + state.session;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    return fetch(RELAY_URL + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = {};
        try {
          data = text ? JSON.parse(text) : {};
        } catch (error) {
          data = {};
        }
        if (response.status === 401) {
          logout("세션이 만료됐어요. 다시 로그인해 주세요.");
          throw new Error("unauthorized");
        }
        if (response.status === 429) {
          var wait = data.retry_after || response.headers.get("Retry-After") || 60;
          throw new Error("요청이 너무 많아요. " + wait + "초 뒤에 다시 시도해 주세요.");
        }
        if (!response.ok) {
          throw new Error(data.message || "요청을 처리하지 못했어요 (" + response.status + ")");
        }
        return data;
      });
    });
  }

  /* ------------------------------------------------------------------- screens */
  function showLogin() {
    show(el.loginScreen, true);
    show(el.appScreen, false);
  }

  function showApp() {
    show(el.loginScreen, false);
    show(el.appScreen, true);
    el.whoami.textContent = state.email || "";
    setTab(state.tab, true);
  }

  function logout(message) {
    stopTimers();
    state.session = "";
    state.email = "";
    state.feed = [];
    state.hidden = new Set();
    state.acked = new Set();
    sessionStorage.removeItem(KEYS.session);
    sessionStorage.removeItem(KEYS.email);
    showLogin();
    setNote(el.loginMessage, message || "", message ? "ok" : "");
  }

  function setupLogin() {
    if (!CLIENT_ID || !RELAY_URL) {
      var missing = [];
      if (!CLIENT_ID) missing.push("CLIENT_ID");
      if (!RELAY_URL) missing.push("RELAY_URL");
      setNote(
        el.loginMessage,
        "config.js에 " + missing.join(" · ") + " 값이 비어 있어요. 채운 뒤 새로 고쳐 주세요.",
        "error"
      );
      return;
    }
    if (!window.google || !window.google.accounts) {
      setTimeout(setupLogin, 400);
      return;
    }
    window.google.accounts.id.initialize({
      client_id: CLIENT_ID,
      callback: onGoogleCredential,
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    window.google.accounts.id.renderButton(el.gsiButton, {
      theme: "filled_black",
      size: "large",
      shape: "pill",
      text: "signin_with",
      logo_alignment: "left",
      width: 260,
    });
  }

  function onGoogleCredential(response) {
    setNote(el.loginMessage, "로그인하는 중…");
    post("/api/auth/google", { id_token: response.credential })
      .then(function (data) {
        state.session = data.session_token;
        state.email = data.email || "";
        sessionStorage.setItem(KEYS.session, state.session);
        sessionStorage.setItem(KEYS.email, state.email);
        setNote(el.loginMessage, "");
        showApp();
        refreshOrderList();
      })
      .catch(function (error) {
        if (error.message === "unauthorized") return;
        setNote(el.loginMessage, error.message, "error");
      });
  }

  function restoreSession() {
    if (!state.session) {
      showLogin();
      return;
    }
    request("/api/session")
      .then(function (data) {
        state.email = data.email || state.email;
        sessionStorage.setItem(KEYS.email, state.email);
        showApp();
        refreshOrderList();
      })
      .catch(function () {
        /* 401 already logged out; network errors drop back to the gate */
        if (state.session) logout("릴레이에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      });
  }

  /* ---------------------------------------------------------------------- tabs */
  function setTab(tab, force) {
    if (!force && state.tab === tab) return;
    state.tab = tab;
    var orderActive = tab === "order";
    el.tabOrderButton.classList.toggle("is-active", orderActive);
    el.tabRoomButton.classList.toggle("is-active", !orderActive);
    el.tabOrderButton.setAttribute("aria-selected", String(orderActive));
    el.tabRoomButton.setAttribute("aria-selected", String(!orderActive));
    show(el.tabOrder, orderActive);
    show(el.tabRoom, !orderActive);

    if (orderActive) {
      stopRoomPolling();
      refreshOrderList();
      startOrderPolling();
    } else {
      stopOrderPolling();
      refreshFeed();
      startRoomPolling();
    }
  }

  function stopTimers() {
    stopOrderPolling();
    stopRoomPolling();
  }

  /* ------------------------------------------------------------- order tab (1) */
  function setTarget(target) {
    state.target = target;
    Array.prototype.forEach.call(el.targetRow.querySelectorAll(".pill"), function (button) {
      var active = button.getAttribute("data-target") === target;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-checked", String(active));
    });
  }

  function renderOrders(items) {
    el.orderList.innerHTML = "";
    if (!items.length) {
      var empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "아직 보낸 지시가 없어요.";
      el.orderList.appendChild(empty);
      return;
    }
    items.forEach(function (item) {
      var li = document.createElement("li");
      li.className = "order-item";

      var target = document.createElement("span");
      target.className = "order-target";
      target.textContent = speakerOf(item).name;
      li.appendChild(target);

      var question = document.createElement("p");
      question.className = "order-question";
      question.textContent = topicOf(item);
      li.appendChild(question);

      var answer = document.createElement("p");
      if (item.reply) {
        answer.className = "order-answer";
        answer.textContent = item.reply;
      } else {
        answer.className = "order-waiting";
        answer.textContent = "답변을 기다려요…";
      }
      li.appendChild(answer);
      el.orderList.appendChild(li);
    });
  }

  function refreshOrderList() {
    if (!state.session) return Promise.resolve();
    return request("/api/agent-chat/feed?limit=100")
      .then(function (data) {
        var items = (data.items || [])
          .filter(function (item) {
            return !item.meeting_id;
          })
          .reverse();
        state.feed = data.items || state.feed;
        renderOrders(items);
        setNote(el.orderSync, "");
        el.orderSync.textContent = "25초마다 확인";
        ackUnseen(items);
      })
      .catch(function (error) {
        if (error.message === "unauthorized") return;
        el.orderSync.textContent = "확인 실패";
      });
  }

  function ackUnseen(items) {
    items.forEach(function (item) {
      if (!item.reply || item.acked || state.acked.has(item.id)) return;
      state.acked.add(item.id);
      post("/api/muse-chat/ack", { id: item.id }).catch(function () {
        state.acked.delete(item.id);
      });
    });
  }

  function pollReplies() {
    if (!state.session || state.tab !== "order") return;
    request("/api/muse-chat/replies?limit=20")
      .then(function (data) {
        var answered = (data.items || []).filter(function (item) {
          return !item.meeting_id;
        });
        if (answered.length) ackUnseen(answered);
        return refreshOrderList();
      })
      .catch(function () {
        /* keep the last good list; the next tick retries */
      });
  }

  function startOrderPolling() {
    stopOrderPolling();
    state.orderTimer = setInterval(pollReplies, 25000);
  }

  function stopOrderPolling() {
    if (state.orderTimer) {
      clearInterval(state.orderTimer);
      state.orderTimer = null;
    }
  }

  function submitOrder(event) {
    event.preventDefault();
    var text = el.orderInput.value.trim();
    if (!text) {
      setNote(el.orderMessage, "질문을 적어 주세요.", "error");
      return;
    }
    el.orderSend.disabled = true;
    setNote(el.orderMessage, "보내는 중…");
    post("/api/muse-chat/send", { message: text, source: state.target, meeting_turns: 1 })
      .then(function () {
        el.orderInput.value = "";
        setNote(el.orderMessage, "보냈어요. 답변을 기다려요.", "ok");
        return refreshOrderList();
      })
      .catch(function (error) {
        if (error.message !== "unauthorized") setNote(el.orderMessage, error.message, "error");
      })
      .then(function () {
        el.orderSend.disabled = false;
      });
  }

  /* -------------------------------------------------------------- room tab (2) */
  function messageNode(who, text, badge) {
    var speaker = SPEAKERS[who] || SPEAKERS.me;
    var row = document.createElement("div");
    row.className = "msg " + (who === "me" ? "from-me" : "from-" + speaker.cls);

    var avatar = document.createElement("span");
    avatar.className = "avatar avatar-" + speaker.cls;
    avatar.textContent = speaker.avatar;
    row.appendChild(avatar);

    var body = document.createElement("div");
    body.className = "msg-body";

    var head = document.createElement("div");
    head.className = "msg-head";
    var name = document.createElement("span");
    name.className = "name";
    name.textContent = speaker.name;
    head.appendChild(name);
    if (badge) {
      var badgeNode = document.createElement("span");
      badgeNode.className = "badge";
      badgeNode.textContent = badge;
      head.appendChild(badgeNode);
    }
    body.appendChild(head);

    var bubble = document.createElement("div");
    bubble.className = "bubble bubble-" + speaker.cls;
    bubble.textContent = text;
    body.appendChild(bubble);

    row.appendChild(body);
    return row;
  }

  function relayNode(text) {
    var row = document.createElement("div");
    row.className = "relay-line";
    var badge = document.createElement("span");
    badge.className = "relay-badge";
    badge.textContent = text;
    row.appendChild(badge);
    return row;
  }

  function renderFeed() {
    var log = el.chatLog;
    var nearBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 60;
    log.innerHTML = "";

    var visible = state.feed.filter(function (item) {
      return !state.hidden.has(item.id);
    });

    if (!visible.length) {
      var empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = state.feed.length
        ? "정리한 대화가 숨어 있어요. 되돌리기로 다시 볼 수 있어요."
        : "아직 대화가 없어요. 아래에서 주제를 보내 회의를 시작해 보세요.";
      log.appendChild(empty);
    }

    visible.forEach(function (item) {
      var maxTurns = item.max_turns || 1;
      if (item.meeting_id) {
        if (item.turn_index === 1) {
          log.appendChild(messageNode("me", topicOf(item), "회의 1/" + maxTurns));
        } else {
          var listener = speakerOf(item);
          var verb = item.status === "pending" ? "전달 중" : "전달됨";
          log.appendChild(
            relayNode("🤝 회의 " + item.turn_index + "/" + maxTurns + " · " + listener.name + "에게 " + verb)
          );
        }
        if (item.reply) {
          var speaker = speakerOf(item);
          log.appendChild(
            messageNode(
              speaker.cls,
              item.reply,
              "회의 " + item.turn_index + "/" + maxTurns
            )
          );
        }
      } else {
        log.appendChild(messageNode("me", item.message));
        if (item.reply) {
          log.appendChild(messageNode(speakerOf(item).cls, item.reply));
        }
      }
    });

    updateStatus(visible);
    if (nearBottom) log.scrollTop = log.scrollHeight;
  }

  function updateStatus(items) {
    var pending = (items || state.feed).filter(function (item) {
      return item.status === "pending" && !state.hidden.has(item.id);
    });
    var meetings = (items || []).filter(function (item) {
      return !!item.meeting_id;
    });
    var meetingPending = pending.filter(function (item) {
      return !!item.meeting_id;
    });

    if (pending.length) {
      var waiting = meetingPending.length ? meetingPending[meetingPending.length - 1] : pending[pending.length - 1];
      el.roomStatus.textContent =
        "다음 답변을 기다려요 · " + speakerOf(waiting).name;
      document.title = "⏳ " + state.baseTitle;
    } else {
      el.roomStatus.textContent = "대기 중인 답변이 없어요.";
      document.title = state.baseTitle;
    }
    if (!meetings.length && !state.feed.length) {
      el.roomStatus.textContent = "대기 중인 답변이 없어요.";
    }
  }

  function refreshFeed() {
    if (!state.session) return Promise.resolve();
    return request("/api/agent-chat/feed?limit=100")
      .then(function (data) {
        state.feed = data.items || [];
        renderFeed();
      })
      .catch(function (error) {
        if (error.message === "unauthorized") return;
        el.roomStatus.textContent = "새로 고치지 못했어요. 다음 주기에 다시 시도해요.";
      });
  }

  function startRoomPolling() {
    stopRoomPolling();
    state.roomTimer = setInterval(refreshFeed, 28000);
  }

  function stopRoomPolling() {
    if (state.roomTimer) {
      clearInterval(state.roomTimer);
      state.roomTimer = null;
    }
  }

  function applyMode() {
    Array.prototype.forEach.call(el.modeRow.querySelectorAll(".mode"), function (button) {
      var active = button.getAttribute("data-mode") === state.mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-checked", String(active));
    });
    show(el.turnRow, state.mode === "meeting");
    Array.prototype.forEach.call(el.turnRow.querySelectorAll(".pill"), function (button) {
      var active = button.getAttribute("data-turns") === state.turns;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-checked", String(active));
    });
    if (state.mode === "meeting") {
      el.roomInput.placeholder = state.turns + "턴 회의 주제를 적어 주세요";
      el.roomNote.textContent =
        state.turns + "턴 회의 · 메타 뮤즈와 피클 AI가 번갈아 답해요.";
    } else {
      el.roomInput.placeholder = "메타 뮤즈에게 한 가지만 물어보세요";
      el.roomNote.textContent = "한 번 묻고 한 번 답해요.";
    }
  }

  function submitRoom(event) {
    event.preventDefault();
    var text = el.roomInput.value.trim();
    if (!text) {
      setNote(el.roomNote, "보낼 내용을 적어 주세요.", "error");
      return;
    }
    var payload = {
      message: text,
      source: "web",
      meeting_turns: state.mode === "meeting" ? Number(state.turns) : 1,
    };
    el.roomSend.disabled = true;
    setNote(el.roomNote, "보내는 중…");
    post("/api/muse-chat/send", payload)
      .then(function () {
        el.roomInput.value = "";
        applyMode();
        setNote(
          el.roomNote,
          state.mode === "meeting" ? "회의를 시작했어요. 답변을 기다려요." : "보냈어요. 답변을 기다려요.",
          "ok"
        );
        return refreshFeed();
      })
      .catch(function (error) {
        if (error.message !== "unauthorized") setNote(el.roomNote, error.message, "error");
      })
      .then(function () {
        el.roomSend.disabled = false;
      });
  }

  function tidy() {
    var done = state.feed.filter(function (item) {
      return item.status === "done";
    });
    if (!done.length) {
      setNote(el.tidyNote, "정리할 대화가 없어요.");
      return;
    }
    done.forEach(function (item) {
      state.hidden.add(item.id);
    });
    renderFeed();
    show(el.tidyNote, true);
    setNote(el.tidyNote, done.length + "개를 정리했어요. '되돌리기'로 다시 볼 수 있어요.");
    done.forEach(function (item) {
      if (item.acked || state.acked.has(item.id)) return;
      state.acked.add(item.id);
      post("/api/muse-chat/ack", { id: item.id }).catch(function () {
        state.acked.delete(item.id);
      });
    });
  }

  function restore() {
    var count = state.hidden.size;
    state.hidden = new Set();
    renderFeed();
    show(el.tidyNote, true);
    setNote(el.tidyNote, count ? count + "개를 되돌렸어요." : "숨긴 대화가 없어요.");
  }

  /* --------------------------------------------------------------------- wiring */
  function cacheElements() {
    el = {
      loginScreen: $("login-screen"),
      loginMessage: $("login-message"),
      gsiButton: $("gsi-button"),
      appScreen: $("app-screen"),
      whoami: $("whoami"),
      logoutButton: $("logout-button"),
      tabOrderButton: $("tab-order-button"),
      tabRoomButton: $("tab-room-button"),
      tabOrder: $("tab-order"),
      tabRoom: $("tab-room"),
      targetRow: $("target-row"),
      orderForm: $("order-form"),
      orderInput: $("order-input"),
      orderSend: $("order-send"),
      orderMessage: $("order-message"),
      orderSync: $("order-sync"),
      orderList: $("order-list"),
      chatLog: $("chat-log"),
      roomStatus: $("room-status"),
      roomForm: $("room-form"),
      modeRow: $("mode-row"),
      turnRow: $("turn-row"),
      roomInput: $("room-input"),
      roomSend: $("room-send"),
      roomNote: $("room-note"),
      tidyButton: $("tidy-button"),
      restoreButton: $("restore-button"),
      tidyNote: $("tidy-note"),
    };
  }

  function bind() {
    el.tabOrderButton.addEventListener("click", function () {
      setTab("order");
    });
    el.tabRoomButton.addEventListener("click", function () {
      setTab("room");
    });
    el.logoutButton.addEventListener("click", function () {
      logout("로그아웃했어요.");
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.disableAutoSelect();
      }
    });
    el.targetRow.addEventListener("click", function (event) {
      var button = event.target.closest("[data-target]");
      if (button) setTarget(button.getAttribute("data-target"));
    });
    el.orderForm.addEventListener("submit", submitOrder);
    el.modeRow.addEventListener("click", function (event) {
      var button = event.target.closest("[data-mode]");
      if (!button) return;
      state.mode = button.getAttribute("data-mode");
      sessionStorage.setItem(KEYS.mode, state.mode);
      applyMode();
    });
    el.turnRow.addEventListener("click", function (event) {
      var button = event.target.closest("[data-turns]");
      if (!button) return;
      state.turns = button.getAttribute("data-turns");
      sessionStorage.setItem(KEYS.turns, state.turns);
      applyMode();
    });
    el.roomForm.addEventListener("submit", submitRoom);
    el.tidyButton.addEventListener("click", tidy);
    el.restoreButton.addEventListener("click", restore);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && state.session) {
        if (state.tab === "room") refreshFeed();
        else refreshOrderList();
      }
    });
  }

  function init() {
    cacheElements();
    bind();
    setTarget(state.target);
    applyMode();
    if (!CLIENT_ID || !RELAY_URL) {
      showLogin();
      setupLogin();
      return;
    }
    setupLogin();
    restoreSession();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
