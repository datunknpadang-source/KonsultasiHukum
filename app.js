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

// Opsional: isi endpoint webhook/Formspree jika ingin notifikasi email otomatis
const EMAIL_WEBHOOK_URL = "";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const SUBKATEGORI = {
  perdata: [
    "Pertanahan & Sengketa Tanah",
    "Perjanjian / Wanprestasi",
    "Utang-Piutang & Jaminan",
    "Keluarga & Waris",
    "Perdata Lainnya"
  ],
  tun: [
    "Keputusan / SK Pejabat",
    "Perizinan & Pelayanan Publik",
    "Kepegawaian ASN",
    "Pengadaan / Lelang"
  ],
  umum_pidana: [
    "Pelaporan Tindak Pidana",
    "Penipuan / Penggelapan",
    "ITE",
    "Prosedural Umum"
  ]
};
const LABEL_KATEGORI = {
  perdata: "Perdata",
  tun: "TUN",
  umum_pidana: "Umum & Pidana"
};

const CACHE_TTL = 30 * 60 * 1000;
function getCache(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return Date.now() - p.time > CACHE_TTL ? null : p.data;
  } catch {
    return null;
  }
}
function setCache(key, data) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ time: Date.now(), data }));
  } catch {}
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
  el.textContent = msg;
  el.classList.toggle("toast-error", isError);
  el.classList.remove("hidden");
}

// Subkategori bertingkat
const kategoriEl = document.getElementById("kategoriUtama");
const subKategoriEl = document.getElementById("subKategori");
function syncSubkategori() {
  const list = SUBKATEGORI[kategoriEl.value] || [];
  subKategoriEl.innerHTML = list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
}
kategoriEl.addEventListener("change", syncSubkategori);
syncSubkategori();

// Hook notifikasi email opsional
async function notifyEmailWebhook(payload) {
  if (!EMAIL_WEBHOOK_URL) return;
  try {
    await fetch(EMAIL_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    console.warn("Notifikasi email gagal:", err);
  }
}

// Kirim Pertanyaan
const formPertanyaan = document.getElementById("formPertanyaan");
const statusFormTanya = document.getElementById("statusFormTanya");
formPertanyaan.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (document.getElementById("websiteTrap").value.trim() !== "") return;

  const namaAsli = document.getElementById("namaAsli").value.trim();
  const noHpWa = document.getElementById("noHpWa").value.replace(/[^0-9]/g, "");
  const kategoriUtama = kategoriEl.value;
  const subKategori = subKategoriEl.value;
  const pertanyaan = document.getElementById("pertanyaan").value.trim();

  if (namaAsli.length < 2 || pertanyaan.length < 10) {
    showToast(statusFormTanya, "Lengkapi nama dan pertanyaan (minimal 10 karakter).", true);
    return;
  }

  const btn = document.getElementById("btnKirimTanya");
  btn.disabled = true;
  try {
    await addDoc(collection(db, "antrean_pertanyaan"), {
      namaAsli,
      noHpWa,
      kategoriUtama,
      subKategori,
      pertanyaan,
      status: "menunggu",
      dibuatAt: serverTimestamp()
    });
    await notifyEmailWebhook({
      nama: namaInisial(namaAsli),
      kategori: LABEL_KATEGORI[kategoriUtama] || kategoriUtama,
      subKategori,
      pertanyaan
    });
    formPertanyaan.reset();
    syncSubkategori();
    showToast(statusFormTanya, "Pertanyaan terkirim.");
  } catch (err) {
    console.error(err);
    showToast(statusFormTanya, `Gagal mengirim (${err.code || "cek rules"}).`, true);
  } finally {
    btn.disabled = false;
  }
});

// Arsip Konsultasi
const listArsip = document.getElementById("listArsip");
const filterKategoriArsip = document.getElementById("filterKategoriArsip");
async function loadArsip(force = false) {
  const kat = filterKategoriArsip.value;
  const cacheKey = `arsip_v5_${kat}`;
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderArsip(cached);
  }
  listArsip.innerHTML = `<p class="muted">Memuat arsip...</p>`;
  try {
    const q = kat === "semua"
      ? query(collection(db, "pertanyaan_publik"), orderBy("dijawabAt", "desc"), limit(10))
      : query(collection(db, "pertanyaan_publik"), where("kategoriUtama", "==", kat), orderBy("dijawabAt", "desc"), limit(10));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setCache(cacheKey, items);
    renderArsip(items);
  } catch {
    listArsip.innerHTML = `<p class="muted">Belum ada arsip yang tersedia.</p>`;
  }
}
function renderArsip(items) {
  if (!items.length) {
    listArsip.innerHTML = `<p class="muted">Belum ada konsultasi terbit.</p>`;
    return;
  }
  listArsip.innerHTML = items.map((item) => {
    const waktu = [
      formatWaktu(item.dibuatAt) && `Diajukan ${formatWaktu(item.dibuatAt)}`,
      formatWaktu(item.dijawabAt) && `Dijawab ${formatWaktu(item.dijawabAt)}`
    ].filter(Boolean).join(" • ");
    return `
      <article class="item">
        <div class="item-meta">
          <div class="chips">
            <span class="chip">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
            <span class="chip">${esc(item.subKategori || "")}</span>
            <span>${esc(item.namaTampil || "Warga")}</span>
          </div>
          <span>${esc(waktu)}</span>
        </div>
        <h3 class="item-q">${esc(item.pertanyaan)}</h3>
        <div class="item-a">
          <div class="item-a-label">${esc(item.penjawabInisial || "Tim Datun")}</div>
          <p>${esc(item.jawaban)}</p>
        </div>
      </article>
    `;
  }).join("");
}
filterKategoriArsip.addEventListener("change", () => loadArsip(false));
document.getElementById("btnRefreshArsip").addEventListener("click", () => loadArsip(true));

// Agenda & Liputan
const listKoran = document.getElementById("listKoran");
async function loadKoran(force = false) {
  const cacheKey = "koran_v5_6";
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderKoran(cached);
  }
  listKoran.innerHTML = `<p class="muted">Memuat agenda...</p>`;
  try {
    const q = query(collection(db, "koran_datun"), where("dipublikasikan", "==", true), orderBy("tanggalGiat", "desc"), limit(6));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setCache(cacheKey, items);
    renderKoran(items);
  } catch {
    listKoran.innerHTML = `<p class="muted">Belum ada agenda terbit.</p>`;
  }
}
function renderKoran(items) {
  if (!items.length) {
    listKoran.innerHTML = `<p class="muted">Belum ada agenda terbit.</p>`;
    return;
  }
  listKoran.innerHTML = items.map((n) => `
    <article class="news">
      ${n.fotoUrls?.[0] ? `<img src="${esc(n.fotoUrls[0])}" alt="${esc(n.judul)}" loading="lazy" />` : ""}
      <div class="news-body">
        <div class="item-meta">
          <span class="chip">${esc((n.jenisGiat || "agenda").replace(/_/g, " "))}</span>
          <span>${esc(n.tanggalGiat || "")}</span>
        </div>
        <h3>${esc(n.judul)}</h3>
        <p class="muted">${esc(n.ringkasan)}</p>
        <p>${esc(n.deskripsi)}</p>
      </div>
    </article>
  `).join("");
}
document.getElementById("btnRefreshKoran").addEventListener("click", () => loadKoran(true));

// Auth Admin
const modalLogin = document.getElementById("modalLogin");
const panelAdmin = document.getElementById("panelAdmin");
document.getElementById("btnOpenAdmin").addEventListener("click", () => modalLogin.classList.remove("hidden"));
document.getElementById("btnCloseModal").addEventListener("click", () => modalLogin.classList.add("hidden"));

document.getElementById("formLoginAdmin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("loginError");
  errEl.classList.add("hidden");
  try {
    await signInWithEmailAndPassword(
      auth,
      document.getElementById("loginEmail").value.trim(),
      document.getElementById("loginPassword").value
    );
    modalLogin.classList.add("hidden");
  } catch {
    showToast(errEl, "Email atau kata sandi tidak sesuai.", true);
  }
});
document.getElementById("btnLogoutAdmin").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  if (user) {
    panelAdmin.classList.remove("hidden");
    document.getElementById("adminInfoText").textContent = user.email;
    loadAntrean();
  } else {
    panelAdmin.classList.add("hidden");
  }
});

// Tabs Admin
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.remove("hidden");
  });
});

// Antrean Admin
const listAntrean = document.getElementById("listAntrean");
const badgeAntrean = document.getElementById("badgeAntrean");
document.getElementById("btnMuatAntrean").addEventListener("click", loadAntrean);

async function loadAntrean() {
  listAntrean.innerHTML = `<p class="muted">Memuat antrean...</p>`;
  try {
    const snap = await getDocs(query(collection(db, "antrean_pertanyaan"), orderBy("dibuatAt", "desc"), limit(20)));
    badgeAntrean.textContent = String(snap.size);
    if (snap.empty) {
      listAntrean.innerHTML = `<p class="muted">Tidak ada pertanyaan baru.</p>`;
      return;
    }

    const docsMap = new Map(snap.docs.map((d) => [d.id, d.data()]));
    listAntrean.innerHTML = snap.docs.map((d) => {
      const item = d.data();
      return `
        <article class="item" data-id="${d.id}">
          <div class="item-meta">
            <div class="chips">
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
        if (jawaban.length < 5) return alert("Jawaban terlalu singkat.");
        await addDoc(collection(db, "pertanyaan_publik"), {
          namaTampil: namaInisial(item.namaAsli),
          kategoriUtama: item.kategoriUtama,
          subKategori: item.subKategori,
          pertanyaan: item.pertanyaan,
          jawaban,
          status: "terjawab",
          penjawabInisial,
          dibuatAt: item.dibuatAt || serverTimestamp(),
          dijawabAt: serverTimestamp()
        });
        await deleteDoc(doc(db, "antrean_pertanyaan", id));
        sessionStorage.removeItem("arsip_v5_semua");
        await loadAntrean();
        await loadArsip(true);
      });
      card.querySelector(".btn-hapus").addEventListener("click", async () => {
        if (!confirm("Hapus pertanyaan ini?")) return;
        await deleteDoc(doc(db, "antrean_pertanyaan", id));
        await loadAntrean();
      });
    });
  } catch {
    listAntrean.innerHTML = `<p class="muted">Gagal memuat antrean.</p>`;
  }
}

// Publikasi Agenda
const formKoranAdmin = document.getElementById("formKoranAdmin");
const statusFormKoran = document.getElementById("statusFormKoran");
formKoranAdmin.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fotoUrl = document.getElementById("koranFotoUrl").value.trim();
  try {
    await addDoc(collection(db, "koran_datun"), {
      judul: document.getElementById("koranJudul").value.trim(),
      jenisGiat: document.getElementById("koranJenis").value,
      tanggalGiat: document.getElementById("koranTanggal").value,
      lokasi: document.getElementById("koranLokasi").value.trim(),
      ringkasan: document.getElementById("koranRingkasan").value.trim(),
      deskripsi: document.getElementById("koranDeskripsi").value.trim(),
      fotoUrls: fotoUrl ? [fotoUrl] : [],
      dipublikasikan: document.getElementById("koranPublikasikan").checked,
      dibuatAt: serverTimestamp(),
      diperbaruiAt: serverTimestamp()
    });
    formKoranAdmin.reset();
    document.getElementById("koranLokasi").value = "Kota Padang";
    sessionStorage.removeItem("koran_v5_6");
    showToast(statusFormKoran, "Agenda tersimpan.");
    loadKoran(true);
  } catch (err) {
    showToast(statusFormKoran, `Gagal menyimpan (${err.code || "error"}).`, true);
  }
});

loadArsip(false);
loadKoran(false);
