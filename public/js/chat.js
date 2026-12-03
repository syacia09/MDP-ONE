import * as api from "./api.js";
import { avatarImg } from "./avatar.js";

// Membuat elemen DOM dengan kelas dan teks secara singkat.
const el = (t, c, x) => {
  const n = document.createElement(t);
  if (c) n.className = c;
  if (x !== undefined) n.textContent = x;
  return n;
};

// Mengubah waktu pesan dari database menjadi format jam dan menit lokal.
const hhmm = (s) =>
  new Date(s.replace(" ", "T")).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

/** Chat dua panel (desktop). Semua pesan berasal dari akun pengguna lain lewat MySQL; polling tiap 3 detik. */
export function initChat(
  root,
  user,
  { onUnread = () => {}, onConversations = () => {} } = {},
) {
  // Menyimpan lawan bicara, ID pesan terakhir, dan daftar percakapan aktif.
  let peer = null,
    lastId = 0,
    convs = [],
    ticking = false;
  // Membuat daftar percakapan di samping dan panel pesan di kanan.
  const list = el("aside", "chat-list");
  const pane = el("section", "chat-pane");
  root.className = "chat-layout";
  root.replaceChildren(list, pane);

  const empty = (t) => el("p", "empty-state", t);
  pane.append(
    empty("Pilih percakapan, atau mulai dari tab Dosen / Mahasiswa."),
  );

  // Merender daftar percakapan beserta avatar, pesan terakhir, dan status belum dibaca.
  function renderList() {
    list.replaceChildren(el("h3", "", "Percakapan"));
    if (!convs.length) list.append(empty("Belum ada pesan."));
    convs.forEach((c) => {
      const b = el("button", `chat-row${peer?.id === c.id ? " active" : ""}`);
      b.type = "button";
      const body = el("span", "body");
      body.append(
        el("strong", "", c.name),
        el("small", "", `${c.lastFrom === user.id ? "Kamu: " : ""}${c.last}`),
      );
      b.append(avatarImg(c, "sm"), body);
      if (c.online) b.append(el("i", "online-dot"));
      if (c.unread) b.append(el("span", "unread-dot", String(c.unread)));
      b.addEventListener("click", () => open(c));
      list.append(b);
    });
  }

  // Membuat gelembung pesan dan membedakan pesan milik pengguna dari lawan bicara.
  function bubble(m) {
    const mine = m.from === user.id;
    const d = el("div", `bubble ${mine ? "mine" : "theirs"}`);
    d.dataset.id = m.id;
    d.append(el("span", "", m.body), el("time", "", hhmm(m.at)));
    return d;
  }

  // Membuka percakapan terpilih dan menyiapkan input pengiriman pesan.
  async function open(p) {
    // Jangan membuka ulang percakapan yang sedang aktif.
    if (peer?.id === p.id && document.getElementById("chatThread")) {
      return;
    }
    peer = p;
    lastId = 0;
    const head = el("header", "chat-head");
    head.append(avatarImg(p, "sm"), el("strong", "", p.name));
    const thread = el("div", "chat-thread");
    thread.id = "chatThread";
    const form = el("form", "chat-form");
    const input = Object.assign(el("input"), {
      type: "text",
      maxLength: 1000,
      placeholder: `Tulis pesan untuk ${p.name.split(" ")[0]}…`,
      autocomplete: "off",
      required: true,
    });
    const btn = Object.assign(el("button", "primary-button", "Kirim"), {
      type: "submit",
    });
    form.append(input, btn);

    // Mengirim pesan, lalu memperbarui percakapan setelah respons server diterima.
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      btn.disabled = true;
      try {
        await api.sendMessage(p.id, text);
        input.value = "";
        await tick();
      } catch (err) {
        alert(err.message);
      }
      btn.disabled = false;
      input.focus();
    });
    pane.replaceChildren(head, thread, form);
    renderList();
    await tick();
    input.focus();
  }

  // Sinkronisasi berkala: memperbarui daftar percakapan dan pesan lawan bicara.

  async function tick() {
    if (document.hidden || ticking) return;

    ticking = true;

    try {
      convs = await api.getConversations();

      onUnread(convs.reduce((s, c) => s + c.unread, 0));
      onConversations(convs);

      if (peer) {
        const currentPeerId = peer.id;
        const fresh = await api.getMessages(currentPeerId, lastId);
        const thread = document.getElementById("chatThread");

        // Pastikan percakapan belum berganti saat request berlangsung.
        if (peer?.id !== currentPeerId) return;

        if (thread && fresh.length) {
          const stick =
            thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80 ||
            !lastId;

          fresh.forEach((m) => thread.append(bubble(m)));
          lastId = fresh[fresh.length - 1].id;

          if (stick) thread.scrollTop = thread.scrollHeight;
        }

        if (!lastId && thread && !thread.children.length) {
          thread.append(empty("Belum ada pesan. Sapa duluan!"));
        }
      }

      renderList();
    } catch (e) {
      console.warn("Chat:", e.message);
    } finally {
      ticking = false;
    }
  }

  // Mendengarkan permintaan chat dari kartu dosen atau mahasiswa.
  window.addEventListener("open-chat", (e) => open(e.detail));
  // Memperbarui pesan setiap 3 detik dan menyediakan cara untuk menghentikan polling.
  const timer = setInterval(tick, 3000);
  tick();
  return { open, tick, stop: () => clearInterval(timer) };
}

/** Dipanggil dari tombol "Chat" pada kartu dosen/mahasiswa. */
export const startChat = (person) =>
  window.dispatchEvent(new CustomEvent("open-chat", { detail: person }));
