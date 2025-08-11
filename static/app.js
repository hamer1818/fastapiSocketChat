const qs = (sel, el = document) => el.querySelector(sel);
const qsa = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const state = {
  socket: null,
  username: null,
  typingUsers: new Set(),
  typingTimeout: null,
  reconnectAttempts: 0,
  maxReconnect: 6,
};

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function autogrow(textarea) {
  textarea.style.height = "auto";
  textarea.style.height = Math.min(200, textarea.scrollHeight) + "px";
}

function scrollToBottom() {
  const list = qs("#messages");
  list.scrollTop = list.scrollHeight;
}

function renderTyping() {
  const el = qs("#typing");
  const others = [...state.typingUsers].filter((u) => u !== state.username);
  if (others.length === 0) {
    el.textContent = "";
    return;
  }
  const text =
    others.length === 1
      ? `${others[0]} yazıyor…`
      : `${others[0]} ve ${others.length - 1} kişi yazıyor…`;
  el.textContent = text;
}

function renderUsers(users) {
  const list = qs("#userList");
  list.innerHTML = "";
  users.forEach((u) => {
    const li = document.createElement("li");
    li.className = "flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/5";
    li.innerHTML = `<span class="size-2 rounded-full bg-emerald-400"></span><span class="truncate">${escapeHtml(
      u
    )}</span>`;
    list.appendChild(li);
  });
  qs("#onlineCount").textContent = users.length;
}

function addMessage({ type, username, message, timestamp }) {
  const list = qs("#messages");
  const item = document.createElement("div");

  if (type === "system") {
    item.className = "text-center text-xs text-slate-400";
    item.innerHTML = `<span class="px-2 py-1 bg-white/5 rounded-full">${escapeHtml(
      message
    )}</span>`;
  } else if (type === "message") {
    const isMe = username === state.username;
    item.className = `flex ${isMe ? "justify-end" : "justify-start"}`;
    const bubble = document.createElement("div");
    bubble.className = `max-w-[75%] rounded-2xl px-4 py-2 shadow-sm border ${
      isMe
        ? "bg-indigo-600 border-indigo-500 text-white"
        : "bg-white/10 border-white/10"
    }`;
    const time = timestamp
      ? new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    bubble.innerHTML = `
      <div class="text-xs ${isMe ? "text-white/80" : "text-slate-400"}">${escapeHtml(
        username
      )}</div>
      <div class="whitespace-pre-wrap break-words">${escapeHtml(message)}</div>
      <div class="mt-1 text-[10px] ${isMe ? "text-white/70" : "text-slate-400"}">${escapeHtml(
        time
      )}</div>
    `;
    item.appendChild(bubble);
  }

  const atBottom = Math.abs(list.scrollHeight - list.scrollTop - list.clientHeight) < 20;
  list.appendChild(item);
  if (atBottom) scrollToBottom();
}

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const url = `${proto}://${location.host}/ws/chat`;
  const ws = new WebSocket(url);
  state.socket = ws;

  ws.addEventListener("open", () => {
    state.reconnectAttempts = 0;
    ws.send(
      JSON.stringify({ type: "join", username: state.username || "Misafir" })
    );
  });

  ws.addEventListener("message", (ev) => {
    let data;
    try {
      data = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (data.type === "system") {
      addMessage(data);
    } else if (data.type === "message") {
      addMessage(data);
      // Stop typing if it's my message
      if (data.username === state.username) {
        state.typingUsers.delete(state.username);
        renderTyping();
      }
    } else if (data.type === "users") {
      renderUsers(data.users || []);
    } else if (data.type === "typing") {
      if (data.isTyping) state.typingUsers.add(data.username);
      else state.typingUsers.delete(data.username);
      renderTyping();
    }
  });

  ws.addEventListener("close", () => {
    // backoff reconnect
    const attempt = Math.min(state.reconnectAttempts++, state.maxReconnect);
    const timeout = Math.pow(2, attempt) * 250; // up to ~16s
    setTimeout(() => connect(), timeout);
  });
}

function initJoinFlow() {
  const modal = qs("#joinModal");
  const form = qs("#joinForm");
  const input = qs("#usernameInput");
  const saved = localStorage.getItem("chat_username");
  if (saved) {
    state.username = saved;
    modal.style.display = "none";
    connect();
  } else {
    modal.style.display = "grid";
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = (input.value || "").trim();
    if (!name) return;
    state.username = name;
    localStorage.setItem("chat_username", name);
    modal.style.display = "none";
    connect();
  });
}

function initComposer() {
  const form = qs("#messageForm");
  const input = qs("#messageInput");

  const sendStopTyping = () => {
    if (!state.socket || state.socket.readyState !== 1) return;
    state.socket.send(JSON.stringify({ type: "stop_typing" }));
  };

  input.addEventListener("input", () => {
    autogrow(input);
    if (!state.socket || state.socket.readyState !== 1) return;
    state.socket.send(JSON.stringify({ type: "typing" }));
    clearTimeout(state.typingTimeout);
    state.typingTimeout = setTimeout(sendStopTyping, 1200);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = (input.value || "").trim();
    if (!text || !state.socket || state.socket.readyState !== 1) return;
    state.socket.send(JSON.stringify({ type: "message", message: text }));
    input.value = "";
    autogrow(input);
    sendStopTyping();
  });
}

window.addEventListener("load", () => {
  initJoinFlow();
  initComposer();
});


