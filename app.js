import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  doc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD36lBFqXVEqNpdpgfEbukfrA-90qodBBk",
  authDomain: "konsultasi-online-datun.firebaseapp.com",
  projectId: "konsultasi-online-datun",
  storageBucket: "konsultasi-online-datun.firebasestorage.app",
  messagingSenderId: "254505796859",
  appId: "1:254505796859:web:689359196def34fcfc5c5e"
};

const EMAIL_WEBHOOK_URL = "";
const GEMINI_PROXY_URL = "/api/gemini-hukum";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let adminPhoneByAntreanId = new Map();

// Hari besar Indonesia & internasional (MM-DD)
const HARI_BESAR = [
  { md: "01-01", judul: "Tahun Baru Masehi", desc: "Awal tahun baru — semangat pelayanan hukum yang bersih dan terbuka.", emblem: "🎆", theme: "theme-festive" },
  { md: "02-14", judul: "Hari Kasih Sayang", desc: "Wujudkan kepedulian dan harmoni dalam keluarga serta masyarakat.", emblem: "💐", theme: "theme-festive" },
  { md: "03-08", judul: "Hari Perempuan Internasional", desc: "Menghargai peran dan perlindungan hukum bagi perempuan.", emblem: "🌸", theme: "theme-festive" },
  { md: "05-01", judul: "Hari Buruh Internasional", desc: "Penguatan hak ketenagakerjaan dan hubungan industrial yang adil.", emblem: "🛠️", theme: "theme-national" },
  { md: "05-02", judul: "Hari Pendidikan Nasional", desc: "Literasi hukum sejak dini untuk masyarakat cerdas.", emblem: "🎓", theme: "theme-national" },
  { md: "05-20", judul: "Hari Kebangkitan Nasional", desc: "Memperkuat persatuan dan ketertiban umum.", emblem: "🇮🇩", theme: "theme-national" },
  { md: "06-01", judul: "Hari Lahir Pancasila", desc: "Keadilan sosial bagi seluruh rakyat Indonesia.", emblem: "⚖️", theme: "theme-national" },
  { md: "07-22", judul: "Hari Bhakti Adhyaksa", desc: "Peringatan Hari Bhakti Adhyaksa Kejaksaan Republik Indonesia.", emblem: "🏛️", theme: "theme-national" },
  { md: "08-17", judul: "Hari Kemerdekaan RI", desc: "Dirgahayu Republik Indonesia — merdeka dalam hukum dan keadilan.", emblem: "🇮🇩", theme: "theme-national" },
  { md: "10-28", judul: "Hari Sumpah Pemuda", desc: "Satu tanah air, satu bangsa, satu bahasa hukum.", emblem: "🔥", theme: "theme-national" },
  { md: "11-10", judul: "Hari Pahlawan", desc: "Meneladani perjuangan dan integritas para pahlawan.", emblem: "🌺", theme: "theme-national" },
  { md: "12-22", judul: "Hari Ibu Nasional", desc: "Terima kasih atas cinta, ketangguhan, dan doa para ibu.", emblem: "🌷", theme: "theme-festive" },
  { md: "12-25", judul: "Hari Natal", desc: "Damai dan sukacita Natal bagi yang merayakan.", emblem: "❄️", theme: "theme-peace" },
  { md: "12-31", judul: "Malam Tahun Baru", desc: "Refleksi akhir tahun menuju langkah yang lebih baik.", emblem: "✨", theme: "theme-festive" }
];

function getWibParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return { year: Number(map.year), month: Number(map.month), day: Number(map.day) };
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toDate === "function") return ts.toDate().getTime();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function renderHolidayPopover() {
  const now = new Date();
  const { year, month, day } = getWibParts(now);
  const todayUtc = Date.UTC(year, month - 1, day);

  const enriched = HARI_BESAR.map((h) => {
    const [hm, hd] = h.md.split("-").map(Number);
    let targetUtc = Date.UTC(year, hm - 1, hd);
    if (targetUtc < todayUtc) targetUtc = Date.UTC(year + 1, hm - 1, hd);
    const diffDays = Math.round((targetUtc - todayUtc) / 86400000);
    return { ...h, diffDays, targetDate: new Date(targetUtc) };
  }).sort((a, b) => a.diffDays - b.diffDays);

  const nearest = enriched[0];
  const pop = document.getElementById("holidayPopover");
  const emblem = document.getElementById("holidayEmblem");
  const tag = document.getElementById("holidayTag");
  const title = document.getElementById("holidayTitle");
  const desc = document.getElementById("holidayDesc");
  const upcoming = document.getElementById("holidayUpcoming");
  if (!pop || !nearest) return;

  pop.classList.remove("theme-festive", "theme-peace", "theme-national");
  pop.classList.add(nearest.theme || "theme-festive");
  emblem.textContent = nearest.emblem;

  if (nearest.diffDays === 0) tag.textContent = "Hari Ini Dirayakan";
  else if (nearest.diffDays === 1) tag.textContent = "Besok";
  else tag.textContent = `${nearest.diffDays} Hari Lagi`;

  title.textContent = nearest.judul;
  desc.textContent = nearest.desc;

  upcoming.innerHTML = enriched.slice(1, 3).map((item) => {
    const tgl = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", timeZone: "UTC" }).format(item.targetDate);
    return `<span>• ${esc(item.judul)} (${tgl} • ${item.diffDays} hr lagi)</span>`;
  }).join("");
}

function updateRealtimeClock() {
  const now = new Date();
  const monthEl = document.getElementById("calMonth");
  const dayEl = document.getElementById("calDay");
  const dateEl = document.getElementById("clockDateText");
  const timeEl = document.getElementById("clockTimeText");
  if (!monthEl || !dayEl || !dateEl || !timeEl) return;

  monthEl.textContent = new Intl.DateTimeFormat("id-ID", { month: "short", timeZone: "Asia/Jakarta" }).format(now).toUpperCase();
  dayEl.textContent = new Intl.DateTimeFormat("id-ID", { day: "2-digit", timeZone: "Asia/Jakarta" }).format(now);
  dateEl.textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Jakarta"
  }).format(now);
  timeEl.textContent = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Jakarta"
  }).format(now).replace(/\./g, ":") + " WIB";
}

const clockHost = document.querySelector(".clock-host");
const clockWidget = document.getElementById("clockWidget");
const holidayPopover = document.getElementById("holidayPopover");
let hideTimer = null;

function showHolidayPop() {
  if (!holidayPopover || !clockWidget) return;
  clearTimeout(hideTimer);
  renderHolidayPopover();
  holidayPopover.classList.remove("hidden");
  clockWidget.setAttribute("aria-expanded", "true");
}
function scheduleHideHolidayPop() {
  if (!holidayPopover || !clockWidget) return;
  hideTimer = setTimeout(() => {
    holidayPopover.classList.add("hidden");
    clockWidget.setAttribute("aria-expanded", "false");
  }, 180);
}
if (clockHost && clockWidget && holidayPopover) {
  clockHost.addEventListener("pointerenter", showHolidayPop);
  clockHost.addEventListener("pointerleave", scheduleHideHolidayPop);
  clockWidget.addEventListener("focus", showHolidayPop);
  clockWidget.addEventListener("blur", scheduleHideHolidayPop);
  clockWidget.addEventListener("click", () => {
    if (holidayPopover.classList.contains("hidden")) showHolidayPop();
    else {
      holidayPopover.classList.add("hidden");
      clockWidget.setAttribute("aria-expanded", "false");
    }
  });
}

updateRealtimeClock();
renderHolidayPopover();
setInterval(updateRealtimeClock, 1000);

document.addEventListener("pointermove", (e) => {
  document.documentElement.style.setProperty("--mx", `${e.clientX}px`);
  document.documentElement.style.setProperty("--my", `${e.clientY}px`);
}, { passive: true });

const SUBKATEGORI = {
  perdata: ["Pertanahan & Sengketa Tanah", "Perjanjian / Wanprestasi", "Utang-Piutang & Jaminan", "Keluarga & Waris", "Perdata Lainnya"],
  tun: ["Keputusan / SK Pejabat", "Perizinan & Pelayanan Publik", "Kepegawaian ASN", "Pengadaan / Lelang"],
  umum_pidana: ["Pelaporan Tindak Pidana", "Penipuan / Penggelapan", "ITE", "Prosedural Umum"]
};
const LABEL_KATEGORI = { perdata: "Perdata", tun: "TUN", umum_pidana: "Umum & Pidana" };

const CACHE_TTL = 30 * 60 * 1000;
function getCache(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return Date.now() - p.time > CACHE_TTL ? null : p.data;
  } catch { return null; }
}
function setCache(key, data) {
  try { sessionStorage.setItem(key, JSON.stringify({ time: Date.now(), data })); } catch {}
}

function esc(str = "") {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}
function namaInisial(nama = "Warga") {
  const parts = nama.trim().split(/\s+/);
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[1][0].toUpperCase()}.`;
}
function formatWaktu(ts) {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : (ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts));
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta"
  }).format(d) + " WIB";
}
function showToast(el, msg, isError = false) {
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle("toast-error", isError);
  el.classList.remove("hidden");
}

function safeUrl(url = "") {
  try {
    const u = new URL(url.trim());
    return (u.protocol === "https:" || u.protocol === "http:") ? u.href : "";
  } catch { return ""; }
}
function getInstagramEmbedUrl(url = "") {
  const clean = safeUrl(url);
  const m = clean.match(/instagram\.com\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? `https://www.instagram.com/p/${m[1]}/embed` : "";
}
function detectMediaLabel(url = "", tipe = "") {
  const lower = url.toLowerCase();
  if (tipe === "instagram" || lower.includes("instagram.com")) return "Instagram";
  if (lower.includes("tempo.co")) return "Tempo";
  if (lower.includes("kompas.com")) return "Kompas";
  return (tipe || "agenda").replace(/_/g, " ");
}

function badgeStatus(isAnswered) {
  if (isAnswered) {
    return `
      <span class="status-badge is-verified" title="Sudah dijawab">
        <svg class="ig-verify" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M22.5 12l-2.4-2.8.3-3.7-3.6-.8-1.9-3.2L12 3 8.5 1.5 6.6 4.7 3 5.5l.3 3.7L.9 12l2.4 2.8-.3 3.7 3.6.8 1.9 3.2L12 21l3.5 1.5 1.9-3.2 3.6-.8-.3-3.7L22.5 12zm-12.3 4.1L6.6 12.5l1.4-1.4 2.2 2.2 5.8-5.8 1.4 1.4-7.2 7.2z"/>
        </svg>
        Terjawab
      </span>
    `;
  }
  return `
    <span class="status-badge is-pending" title="Belum dijawab">
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/>
        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
        <line x1="12" y1="17" x2="12.01" y2="17"/>
      </svg>
      Belum dijawab
    </span>
  `;
}

// PopUp Konsultasi + Klik di luar & Esc untuk keluar
const modalKonsultasi = document.getElementById("modalKonsultasi");
const modalLogin = document.getElementById("modalLogin");
const modalChatGemini = document.getElementById("modalChatGemini");
const modalDialog = document.getElementById("modalDialog");
const dialogPill = document.getElementById("dialogPill");
const dialogTitle = document.getElementById("dialogTitle");
const dialogMessage = document.getElementById("dialogMessage");
const btnDialogOk = document.getElementById("btnDialogOk");
const btnDialogCancel = document.getElementById("btnDialogCancel");
const btnCloseDialog = document.getElementById("btnCloseDialog");

let dialogResolver = null;

function closeDialogModal(result = false) {
  modalDialog?.classList.add("hidden");
  if (dialogResolver) {
    const resolve = dialogResolver;
    dialogResolver = null;
    resolve(result);
  }
}

function showCustomDialog({
  pill = "Konfirmasi",
  title = "Konfirmasi Tindakan",
  message = "",
  okText = "Oke",
  cancelText = "Batal",
  isDanger = false,
  showCancel = true
}) {
  return new Promise((resolve) => {
    if (!modalDialog) {
      resolve(showCancel ? confirm(message) : (alert(message), true));
      return;
    }

    if (dialogResolver) {
      dialogResolver(false);
      dialogResolver = null;
    }

    if (dialogPill) dialogPill.textContent = pill;
    if (dialogTitle) dialogTitle.textContent = title;
    if (dialogMessage) dialogMessage.textContent = message;
    if (btnDialogOk) {
      btnDialogOk.textContent = okText;
      btnDialogOk.className = isDanger ? "btn-danger" : "btn-primary";
    }
    if (btnDialogCancel) {
      btnDialogCancel.textContent = cancelText;
      btnDialogCancel.classList.toggle("hidden", !showCancel);
    }

    dialogResolver = resolve;
    modalDialog.classList.remove("hidden");
    btnDialogOk?.focus();
  });
}

function showConfirm(message, { pill = "Konfirmasi", title = "Konfirmasi Hapus", okText = "Hapus", isDanger = true } = {}) {
  return showCustomDialog({ pill, title, message, okText, cancelText: "Batal", isDanger, showCancel: true });
}

function showAlert(message, { pill = "Peringatan", title = "Perhatian", okText = "Mengerti" } = {}) {
  return showCustomDialog({ pill, title, message, okText, isDanger: false, showCancel: false });
}

btnDialogOk?.addEventListener("click", () => closeDialogModal(true));
btnDialogCancel?.addEventListener("click", () => closeDialogModal(false));
btnCloseDialog?.addEventListener("click", () => closeDialogModal(false));
modalDialog?.addEventListener("click", (e) => {
  if (e.target === modalDialog) closeDialogModal(false);
});

function openConsultModal() {
  document.getElementById("statusFormTanya")?.classList.add("hidden");
  modalKonsultasi?.classList.remove("hidden");
  document.getElementById("namaAsli")?.focus();
}
function closeConsultModal() { modalKonsultasi?.classList.add("hidden"); }
function closeLoginModal() { modalLogin?.classList.add("hidden"); }
function closeChatModal() { modalChatGemini?.classList.add("hidden"); }

document.getElementById("btnOpenConsultHero")?.addEventListener("click", openConsultModal);
document.getElementById("btnCloseConsult")?.addEventListener("click", closeConsultModal);
document.getElementById("btnCancelConsult")?.addEventListener("click", closeConsultModal);

modalKonsultasi?.addEventListener("click", (e) => {
  if (e.target === modalKonsultasi) closeConsultModal();
});
modalLogin?.addEventListener("click", (e) => {
  if (e.target === modalLogin) closeLoginModal();
});
modalChatGemini?.addEventListener("click", (e) => {
  if (e.target === modalChatGemini) closeChatModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (modalDialog && !modalDialog.classList.contains("hidden")) {
      closeDialogModal(false);
      return;
    }
    closeConsultModal();
    closeLoginModal();
    closeChatModal();
    holidayPopover?.classList.add("hidden");
  }
});

// Subkategori
const kategoriEl = document.getElementById("kategoriUtama");
const subKategoriEl = document.getElementById("subKategori");
function syncSubkategori() {
  if (!kategoriEl || !subKategoriEl) return;
  const list = SUBKATEGORI[kategoriEl.value] || [];
  subKategoriEl.innerHTML = list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
}
kategoriEl?.addEventListener("change", syncSubkategori);
syncSubkategori();

async function notifyEmailWebhook(payload) {
  if (!EMAIL_WEBHOOK_URL) return;
  try {
    await fetch(EMAIL_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (err) { console.warn("Notifikasi email gagal:", err); }
}

function updateStats(items) {
  const terjawab = items.filter((i) => i.status === "terjawab" && Boolean(i.jawaban)).length;
  const totalEl = document.getElementById("statTotal");
  const terjawabEl = document.getElementById("statTerjawab");
  const menungguEl = document.getElementById("statMenunggu");
  if (totalEl) totalEl.textContent = String(items.length);
  if (terjawabEl) terjawabEl.textContent = String(terjawab);
  if (menungguEl) menungguEl.textContent = String(items.length - terjawab);
}

// Kirim Pertanyaan
const formPertanyaan = document.getElementById("formPertanyaan");
const statusFormTanya = document.getElementById("statusFormTanya");
formPertanyaan?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (document.getElementById("websiteTrap")?.value.trim() !== "") return;

  const namaAsli = document.getElementById("namaAsli")?.value.trim() || "";
  const noHpWa = (document.getElementById("noHpWa")?.value || "").replace(/[^0-9]/g, "");
  const kategoriUtama = kategoriEl?.value || "perdata";
  const subKategori = subKategoriEl?.value || "";
  const pertanyaan = document.getElementById("pertanyaan")?.value.trim() || "";

  if (namaAsli.length < 2 || pertanyaan.length < 10) {
    showToast(statusFormTanya, "Lengkapi nama dan pertanyaan (minimal 10 karakter).", true);
    return;
  }

  const btn = document.getElementById("btnKirimTanya");
  if (btn) btn.disabled = true;
  try {
    const antreanRef = await addDoc(collection(db, "antrean_pertanyaan"), {
      namaAsli, noHpWa, kategoriUtama, subKategori, pertanyaan,
      status: "menunggu", dibuatAt: serverTimestamp()
    });
    await addDoc(collection(db, "pertanyaan_publik"), {
      antreanId: antreanRef.id, namaTampil: namaInisial(namaAsli),
      kategoriUtama, subKategori, pertanyaan,
      jawaban: "", penjawabInisial: "", status: "menunggu",
      dibuatAt: serverTimestamp(), dijawabAt: null
    });
    await notifyEmailWebhook({ nama: namaInisial(namaAsli), kategori: LABEL_KATEGORI[kategoriUtama] || kategoriUtama, subKategori, pertanyaan });

    formPertanyaan.reset();
    syncSubkategori();
    showToast(statusFormTanya, "Pertanyaan terkirim dan tampil di daftar Tanya Jawab.");
    sessionStorage.removeItem("feed_pal_semua");
    await loadFeedKonsultasi(true);
    if (currentUser) {
      await syncAdminPhones();
      await loadAntrean();
      await loadArsipTerjawabAdmin();
    }
    setTimeout(closeConsultModal, 900);
  } catch (err) {
    showToast(statusFormTanya, `Gagal mengirim (${err.code || "cek rules"}).`, true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

// Sinkronisasi nomor HP admin untuk seluruh pertanyaan (antrean & terjawab)
async function syncAdminPhones() {
  if (!currentUser) {
    adminPhoneByAntreanId = new Map();
    return;
  }
  try {
    const snap = await getDocs(query(collection(db, "antrean_pertanyaan"), orderBy("dibuatAt", "desc"), limit(200)));
    const nextMap = new Map();
    snap.docs.forEach((d) => {
      const data = d.data();
      if (data.noHpWa) nextMap.set(d.id, data.noHpWa);
    });
    adminPhoneByAntreanId = nextMap;
  } catch {
    // Pertahankan map yang ada jika gagal memuat ulang
  }
}

// Feed Tanya Jawab (Publik tidak pernah melihat noHpWa)
const listFeed = document.getElementById("listFeedKonsultasi");
const filterKategoriArsip = document.getElementById("filterKategoriArsip");

async function loadFeedKonsultasi(force = false) {
  if (!listFeed) return;
  const kat = filterKategoriArsip?.value || "semua";
  const cacheKey = `feed_pal_${kat}`;
  if (!force && !currentUser) {
    const cached = getCache(cacheKey);
    if (cached) { updateStats(cached); return renderFeed(cached); }
  }
  listFeed.innerHTML = `<p class="muted">Memuat konsultasi...</p>`;
  try {
    const qPub = kat === "semua"
      ? query(collection(db, "pertanyaan_publik"), orderBy("dibuatAt", "desc"), limit(15))
      : query(collection(db, "pertanyaan_publik"), where("kategoriUtama", "==", kat), orderBy("dibuatAt", "desc"), limit(15));
    const snap = await getDocs(qPub);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!currentUser) setCache(cacheKey, items);
    updateStats(items);
    renderFeed(items);
  } catch {
    listFeed.innerHTML = `<p class="muted">Belum ada konsultasi yang tersedia.</p>`;
  }
}

function renderFeed(items) {
  if (!listFeed) return;
  if (!items.length) return (listFeed.innerHTML = `<p class="muted">Belum ada konsultasi.</p>`);
  listFeed.innerHTML = items.map((item) => {
    const isAnswered = item.status === "terjawab" && Boolean(item.jawaban);
    const waktu = [
      formatWaktu(item.dibuatAt) && `Diajukan ${formatWaktu(item.dibuatAt)}`,
      isAnswered && formatWaktu(item.dijawabAt) && `Dijawab ${formatWaktu(item.dijawabAt)}`
    ].filter(Boolean).join(" • ");

    const phone = currentUser ? adminPhoneByAntreanId.get(item.antreanId || "") : "";
    const phoneChip = currentUser && phone
      ? `<span class="admin-phone-chip">HP: ${esc(phone)}</span>`
      : "";

    const deleteBtn = currentUser
      ? `<button type="button" class="btn-ghost btn-hapus-feed" data-id="${esc(item.id)}" data-antrean="${esc(item.antreanId || "")}">Hapus</button>`
      : "";

    return `
      <article class="item">
        <div class="item-meta">
          <div class="chips">
            ${badgeStatus(isAnswered)}
            <span class="chip">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
            <span class="chip">${esc(item.subKategori || "")}</span>
            <span>${esc(item.namaTampil || "Warga")}</span>
            ${phoneChip}
          </div>
          <div class="toolbar">
            <span>${esc(waktu)}</span>
            ${deleteBtn}
          </div>
        </div>
        <h3 class="item-q">${esc(item.pertanyaan)}</h3>
        ${
          isAnswered
            ? `<div class="item-a"><div class="item-a-label">${esc(item.penjawabInisial || "Tim Datun")}</div><p>${esc(item.jawaban)}</p></div>`
            : `<p class="muted">Menunggu jawaban Tim Datun.</p>`
        }
      </article>
    `;
  }).join("");

  listFeed.querySelectorAll(".btn-hapus-feed").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ok = await showConfirm("Hapus pertanyaan ini secara permanen?");
      if (!ok) return;
      await deleteDoc(doc(db, "pertanyaan_publik", btn.dataset.id));
      if (btn.dataset.antrean) {
        try { await deleteDoc(doc(db, "antrean_pertanyaan", btn.dataset.antrean)); } catch {}
      }
      sessionStorage.removeItem("feed_pal_semua");
      await syncAdminPhones();
      await loadAntrean();
      await loadArsipTerjawabAdmin();
      await loadFeedKonsultasi(true);
    });
  });
}

filterKategoriArsip?.addEventListener("change", () => loadFeedKonsultasi(false));
document.getElementById("btnRefreshArsip")?.addEventListener("click", () => loadFeedKonsultasi(true));

// Agenda & Berita
const listKoran = document.getElementById("listKoran");
const highlightBerita = document.getElementById("highlightBerita");

async function loadKoran(force = false) {
  if (!listKoran || !highlightBerita) return;
  const cacheKey = "koran_pal_8";
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderKoran(cached);
  }
  listKoran.innerHTML = `<p class="muted">Memuat agenda...</p>`;
  try {
    const q = query(collection(db, "koran_datun"), where("dipublikasikan", "==", true), orderBy("tanggalGiat", "desc"), limit(8));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setCache(cacheKey, items);
    renderKoran(items);
  } catch {
    listKoran.innerHTML = `<p class="muted">Belum ada agenda terbit.</p>`;
  }
}

function renderKoran(items) {
  if (!listKoran || !highlightBerita) return;
  if (!items.length) {
    highlightBerita.classList.add("hidden");
    listKoran.innerHTML = `<p class="muted">Belum ada agenda terbit.</p>`;
    return;
  }
  const top = items[0];
  const topLink = safeUrl(top.linkSumber || "");
  highlightBerita.classList.remove("hidden");
  highlightBerita.innerHTML = `
    ${top.fotoUrls?.[0] ? `<img src="${esc(safeUrl(top.fotoUrls[0]))}" alt="${esc(top.judul)}" loading="lazy" />` : ""}
    <div>
      <span class="pill-mini">Highlight • ${esc(detectMediaLabel(topLink, top.sumberTipe))}</span>
      <h3 class="highlight-title">${esc(top.judul)}</h3>
      <p class="muted">${esc(top.ringkasan || "")}</p>
      ${topLink ? `<div class="banner-actions"><a class="btn-primary" href="${esc(topLink)}" target="_blank" rel="noopener noreferrer">Baca Sumber</a></div>` : ""}
    </div>
  `;

  listKoran.innerHTML = items.slice(1).map((n) => {
    const link = safeUrl(n.linkSumber || "");
    const igEmbed = getInstagramEmbedUrl(link);
    return `
      <article class="news">
        ${igEmbed
          ? `<div class="ig-embed-wrap"><iframe src="${esc(igEmbed)}" loading="lazy" allowfullscreen></iframe></div>`
          : (n.fotoUrls?.[0] ? `<img src="${esc(safeUrl(n.fotoUrls[0]))}" alt="${esc(n.judul)}" loading="lazy" />` : "")}
        <div class="news-body">
          <div class="item-meta">
            <span class="chip">${esc(detectMediaLabel(link, n.sumberTipe))}</span>
            <span>${esc(n.tanggalGiat || "")}</span>
          </div>
          <h3>${esc(n.judul)}</h3>
          <p class="muted">${esc(n.ringkasan)}</p>
          <p>${esc(n.deskripsi)}</p>
          ${link ? `<a class="news-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Buka Tautan →</a>` : ""}
        </div>
      </article>
    `;
  }).join("");
}
document.getElementById("btnRefreshKoran")?.addEventListener("click", () => loadKoran(true));

// Auth Tombol Dinamis (Admin <-> Log out)
const panelAdmin = document.getElementById("panelAdmin");
const sideAdminLink = document.getElementById("sideAdminLink");
const btnAuthAction = document.getElementById("btnAuthAction");
const authBtnLabel = document.getElementById("authBtnLabel");
const authIconWrap = document.getElementById("authIconWrap");

const ICON_LOGIN = `<svg class="ico" viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>`;
const ICON_LOGOUT = `<svg class="ico" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;

btnAuthAction?.addEventListener("click", () => {
  if (currentUser) signOut(auth);
  else modalLogin?.classList.remove("hidden");
});
document.getElementById("btnCloseModal")?.addEventListener("click", closeLoginModal);

document.getElementById("formLoginAdmin")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("loginError");
  errEl?.classList.add("hidden");
  try {
    await signInWithEmailAndPassword(
      auth,
      document.getElementById("loginEmail")?.value.trim() || "",
      document.getElementById("loginPassword")?.value || ""
    );
    closeLoginModal();
  } catch {
    showToast(errEl, "Email atau kata sandi tidak sesuai.", true);
  }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (user) {
    if (authBtnLabel) authBtnLabel.textContent = "Log out";
    if (authIconWrap) authIconWrap.innerHTML = ICON_LOGOUT;
    btnAuthAction?.classList.add("is-logout");
    panelAdmin?.classList.remove("hidden");
    sideAdminLink?.classList.remove("hidden");
    const adminInfo = document.getElementById("adminInfoText");
    if (adminInfo) adminInfo.textContent = user.email || "";
    try {
      await syncAdminPhones();
      await loadAntrean();
      await loadArsipTerjawabAdmin();
    } catch {
      // Tetap lanjut memuat feed publik
    }
  } else {
    adminPhoneByAntreanId = new Map();
    if (authBtnLabel) authBtnLabel.textContent = "Admin";
    if (authIconWrap) authIconWrap.innerHTML = ICON_LOGIN;
    btnAuthAction?.classList.remove("is-logout");
    panelAdmin?.classList.add("hidden");
    sideAdminLink?.classList.add("hidden");
  }
  await loadFeedKonsultasi(true);
});

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab)?.classList.remove("hidden");
  });
});

// Antrean Admin + sinkronisasi nomor HP (tidak dihapus saat Terbitkan)
const listAntrean = document.getElementById("listAntrean");
const badgeAntrean = document.getElementById("badgeAntrean");
document.getElementById("btnMuatAntrean")?.addEventListener("click", async () => {
  await syncAdminPhones();
  await loadAntrean();
});

async function loadAntrean() {
  if (!listAntrean) return;
  listAntrean.innerHTML = `<p class="muted">Memuat antrean...</p>`;
  try {
    const snap = await getDocs(query(collection(db, "antrean_pertanyaan"), orderBy("dibuatAt", "desc"), limit(100)));

    const nextMap = new Map();
    const pendingDocs = [];
    snap.docs.forEach((d) => {
      const data = d.data();
      if (data.noHpWa) nextMap.set(d.id, data.noHpWa);
      if (data.status !== "terjawab") pendingDocs.push(d);
    });
    adminPhoneByAntreanId = nextMap;
    if (badgeAntrean) badgeAntrean.textContent = String(pendingDocs.length);

    if (!pendingDocs.length) return (listAntrean.innerHTML = `<p class="muted">Tidak ada pertanyaan baru.</p>`);

    const docsMap = new Map(pendingDocs.map((d) => [d.id, d.data()]));
    listAntrean.innerHTML = pendingDocs.map((d) => {
      const item = d.data();
      return `
        <article class="item" data-id="${d.id}">
          <div class="item-meta">
            <div class="chips">
              ${badgeStatus(false)}
              <span class="chip">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
              <span class="chip">${esc(item.subKategori)}</span>
              <span><strong>${esc(item.namaAsli)}</strong> • ${esc(item.noHpWa || "-")}</span>
            </div>
            <span>${esc(formatWaktu(item.dibuatAt))}</span>
          </div>
          <h3 class="item-q">${esc(item.pertanyaan)}</h3>
          <textarea class="ans-input full-w mb-12" rows="3" placeholder="Tulis jawaban..."></textarea>
          <div class="form-foot">
            <input type="text" class="ans-jpn" value="Tim Datun" placeholder="Inisial" />
            <div class="toolbar">
              <button type="button" class="btn-ghost btn-hapus">Hapus</button>
              <button type="button" class="btn-primary btn-terbit">Terbitkan</button>
            </div>
          </div>
        </article>
      `;
    }).join("");

    listAntrean.querySelectorAll(".item").forEach((card) => {
      const id = card.dataset.id;
      const item = docsMap.get(id);

      card.querySelector(".btn-terbit").addEventListener("click", async () => {
        const jawaban = card.querySelector(".ans-input").value.trim();
        const penjawabInisial = card.querySelector(".ans-jpn").value.trim() || "Tim Datun";
        if (jawaban.length < 5) {
          await showAlert("Jawaban terlalu singkat. Minimal 5 karakter.", {
            pill: "Peringatan",
            title: "Jawaban Belum Lengkap"
          });
          return;
        }

        const pubSnap = await getDocs(query(collection(db, "pertanyaan_publik"), where("antreanId", "==", id), limit(1)));
        if (!pubSnap.empty) {
          await updateDoc(doc(db, "pertanyaan_publik", pubSnap.docs[0].id), {
            jawaban, penjawabInisial, status: "terjawab", dijawabAt: serverTimestamp()
          });
        } else {
          await addDoc(collection(db, "pertanyaan_publik"), {
            antreanId: id, namaTampil: namaInisial(item.namaAsli),
            kategoriUtama: item.kategoriUtama, subKategori: item.subKategori,
            pertanyaan: item.pertanyaan, jawaban, status: "terjawab",
            penjawabInisial, dibuatAt: item.dibuatAt || serverTimestamp(), dijawabAt: serverTimestamp()
          });
        }

        // Pertahankan dokumen di antrean_pertanyaan agar noHpWa tetap tersimpan untuk admin
        await updateDoc(doc(db, "antrean_pertanyaan", id), {
          status: "terjawab",
          jawaban,
          penjawabInisial,
          dijawabAt: serverTimestamp()
        });

        sessionStorage.removeItem("feed_pal_semua");
        await syncAdminPhones();
        await loadAntrean();
        await loadArsipTerjawabAdmin();
        await loadFeedKonsultasi(true);
      });

      card.querySelector(".btn-hapus").addEventListener("click", async () => {
        const ok = await showConfirm("Hapus pertanyaan ini secara permanen?");
        if (!ok) return;
        const pubSnap = await getDocs(query(collection(db, "pertanyaan_publik"), where("antreanId", "==", id), limit(1)));
        for (const p of pubSnap.docs) await deleteDoc(doc(db, "pertanyaan_publik", p.id));
        await deleteDoc(doc(db, "antrean_pertanyaan", id));
        sessionStorage.removeItem("feed_pal_semua");
        await syncAdminPhones();
        await loadAntrean();
        await loadArsipTerjawabAdmin();
        await loadFeedKonsultasi(true);
      });
    });
  } catch {
    listAntrean.innerHTML = `<p class="muted">Gagal memuat antrean.</p>`;
  }
}

// Arsip Terjawab Admin (tanpa orderBy komposit agar tidak gagal jika index belum ada)
const listArsipAdmin = document.getElementById("listArsipAdmin");
const badgeTerjawabAdmin = document.getElementById("badgeTerjawabAdmin");
document.getElementById("btnMuatArsipAdmin")?.addEventListener("click", async () => {
  await syncAdminPhones();
  await loadArsipTerjawabAdmin();
});

async function loadArsipTerjawabAdmin() {
  if (!currentUser || !listArsipAdmin) return;
  listArsipAdmin.innerHTML = `<p class="muted">Memuat arsip terjawab...</p>`;
  try {
    const snap = await getDocs(query(collection(db, "pertanyaan_publik"), where("status", "==", "terjawab"), limit(150)));
    const docs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMillis(b.dijawabAt || b.dibuatAt) - toMillis(a.dijawabAt || a.dibuatAt))
      .slice(0, 100);

    if (badgeTerjawabAdmin) badgeTerjawabAdmin.textContent = String(docs.length);

    if (!docs.length) {
      listArsipAdmin.innerHTML = `<p class="muted">Belum ada pertanyaan terjawab.</p>`;
      return;
    }

    listArsipAdmin.innerHTML = docs.map((item) => {
      const phone = adminPhoneByAntreanId.get(item.antreanId || "") || "-";
      const waktu = [
        formatWaktu(item.dibuatAt) && `Diajukan ${formatWaktu(item.dibuatAt)}`,
        formatWaktu(item.dijawabAt) && `Dijawab ${formatWaktu(item.dijawabAt)}`
      ].filter(Boolean).join(" • ");

      return `
        <article class="item">
          <div class="item-meta">
            <div class="chips">
              ${badgeStatus(true)}
              <span class="chip">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
              <span class="chip">${esc(item.subKategori || "")}</span>
              <span><strong>${esc(item.namaTampil || "Warga")}</strong></span>
              <span class="admin-phone-chip">HP: ${esc(phone)}</span>
            </div>
            <span>${esc(waktu)}</span>
          </div>
          <h3 class="item-q">${esc(item.pertanyaan)}</h3>
          <div class="item-a">
            <div class="item-a-label">${esc(item.penjawabInisial || "Tim Datun")}</div>
            <p>${esc(item.jawaban || "")}</p>
          </div>
        </article>
      `;
    }).join("");
  } catch {
    listArsipAdmin.innerHTML = `<p class="muted">Gagal memuat arsip terjawab.</p>`;
  }
}

// Publikasi Agenda & Berita
const formKoranAdmin = document.getElementById("formKoranAdmin");
const statusFormKoran = document.getElementById("statusFormKoran");
formKoranAdmin?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fotoUrl = safeUrl(document.getElementById("koranFotoUrl")?.value || "");
  const linkSumber = safeUrl(document.getElementById("koranLinkSumber")?.value || "");
  try {
    await addDoc(collection(db, "koran_datun"), {
      sumberTipe: document.getElementById("koranSumberTipe")?.value || "agenda",
      judul: document.getElementById("koranJudul")?.value.trim() || "",
      jenisGiat: document.getElementById("koranJenis")?.value || "pelayanan_hukum",
      tanggalGiat: document.getElementById("koranTanggal")?.value || "",
      lokasi: document.getElementById("koranLokasi")?.value.trim() || "Kota Padang",
      linkSumber,
      ringkasan: document.getElementById("koranRingkasan")?.value.trim() || "",
      deskripsi: document.getElementById("koranDeskripsi")?.value.trim() || "",
      fotoUrls: fotoUrl ? [fotoUrl] : [],
      dipublikasikan: Boolean(document.getElementById("koranPublikasikan")?.checked),
      dibuatAt: serverTimestamp(),
      diperbaruiAt: serverTimestamp()
    });
    formKoranAdmin.reset();
    const lokEl = document.getElementById("koranLokasi");
    if (lokEl) lokEl.value = "Kota Padang";
    sessionStorage.removeItem("koran_pal_8");
    showToast(statusFormKoran, "Update agenda/berita tersimpan.");
    loadKoran(true);
  } catch (err) {
    showToast(statusFormKoran, `Gagal menyimpan (${err.code || "error"}).`, true);
  }
});

// Chat WhatsApp Gemini (Khusus Hukum)
const waChatMessages = document.getElementById("waChatMessages");
const formChatGemini = document.getElementById("formChatGemini");
const inputChatGemini = document.getElementById("inputChatGemini");
const chatHistory = [];

const LEGAL_KEYWORDS = [
  "hukum", "perdata", "pidana", "tun", "tata usaha negara", "gugatan", "sengketa",
  "kontrak", "perjanjian", "wanprestasi", "tanah", "sertifikat", "waris", "utang",
  "piutang", "pengadilan", "jaksa", "datun", "somasi", "mediasi", "izin", "perizinan",
  "sk", "asn", "lelang", "pengadaan", "notaris", "akta", "pt", "cv", "perceraian",
  "hak asuh", "penipuan", "penggelapan", "ite", "pasal", "uu", "undang-undang", "perda",
  "bantuan hukum", "advokat", "pengacara", "jpn", "kuhp"
];

function isLegalTopic(text = "") {
  const lower = text.toLowerCase();
  return LEGAL_KEYWORDS.some((kw) => lower.includes(kw));
}

function appendWaMessage(text, sender = "bot") {
  if (!waChatMessages) return;
  const nowTime = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta"
  }).format(new Date()).replace(/\./g, ":");
  const div = document.createElement("div");
  div.className = `wa-msg wa-msg-${sender === "user" ? "user" : "bot"}`;
  div.innerHTML = `<p>${esc(text)}</p><span class="wa-msg-time">${esc(nowTime)}</span>`;
  waChatMessages.appendChild(div);
  waChatMessages.scrollTop = waChatMessages.scrollHeight;
}

document.getElementById("btnFloatingConsult")?.addEventListener("click", () => {
  modalChatGemini?.classList.toggle("hidden");
  if (!modalChatGemini?.classList.contains("hidden")) inputChatGemini?.focus();
});
document.getElementById("btnCloseChatGemini")?.addEventListener("click", closeChatModal);

formChatGemini?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const prompt = inputChatGemini?.value.trim() || "";
  if (!prompt) return;
  inputChatGemini.value = "";
  appendWaMessage(prompt, "user");

  if (!isLegalTopic(prompt) && chatHistory.length === 0) {
    appendWaMessage(
      "Asisten ini khusus membahas perihal hukum (perdata, TUN, perjanjian, pertanahan, bantuan hukum, atau prosedur hukum).",
      "bot"
    );
    return;
  }

  chatHistory.push({ role: "user", text: prompt });

  try {
    const res = await fetch(GEMINI_PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction:
          "Anda adalah asisten informasi hukum untuk layanan Datun. Untuk seluruh aspek hukum pidana, gunakan UU No. 1 Tahun 2023 tentang KUHP (berlaku sejak 2 Januari 2026) beserta perubahannya/penyesuaiannya seperti UU No. 1 Tahun 2026 tentang Penyesuaian Pidana sebagai rujukan utama. Jangan merujuk pasal WvS/KUHP lama sebagai hukum yang berlaku saat ini (kecuali bila diminta secara eksplisit untuk perbandingan sejarah). Jawab hanya pertanyaan terkait hukum dalam bahasa Indonesia dengan gaya informatif, terstruktur, dan minimal 2 paragraf yang jelas. Langsung ke inti jawaban tanpa menambahkan catatan kaki, disclaimer, atau kalimat penutup tentang bukan nasihat hukum.",
        messages: chatHistory.slice(-8)
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      appendWaMessage(data.reply || `Gagal memuat respons (HTTP ${res.status}).`, "bot");
      return;
    }
    const rawReply = data.reply || "Tidak ada respons dari Gemini.";
    const reply = rawReply.replace(/\*?Catatan:.*$/is, "").trim();
    chatHistory.push({ role: "model", text: reply });
    appendWaMessage(reply, "bot");
  } catch {
    appendWaMessage("Terjadi gangguan koneksi ke layanan Gemini.", "bot");
  }
});

loadFeedKonsultasi(false);
loadKoran(false);
