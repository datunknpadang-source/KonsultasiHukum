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

// TODO: GANTI DENGAN CONFIG FIREBASE ANDA
const firebaseConfig = {
  apiKey: "GANTI_API_KEY",
  authDomain: "GANTI_PROJECT_ID.firebaseapp.com",
  projectId: "GANTI_PROJECT_ID",
  storageBucket: "GANTI_PROJECT_ID.appspot.com",
  messagingSenderId: "GANTI_SENDER_ID",
  appId: "GANTI_APP_ID"
};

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
    "Informasi & Transaksi Elektronik (ITE)",
    "Prosedural Umum"
  ]
};

const LABEL_KATEGORI = {
  perdata: "Perdata",
  tun: "Tata Usaha Negara",
  umum_pidana: "Umum & Pidana"
};

// Cache 30 menit di sessionStorage (hemat kuota baca Firestore)
const CACHE_TTL = 30 * 60 * 1000;
function getCache(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.time > CACHE_TTL) return null;
    return parsed.data;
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
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
}
function formatTanggalWaktu(ts) {
  if (!ts) return "";
  const date = typeof ts.toDate === "function"
    ? ts.toDate()
    : (ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts));
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta"
  }).format(date) + " WIB";
}
function showNotice(el, msg, isError = false) {
  el.textContent = msg;
  el.classList.toggle("notice-error", isError);
  el.classList.remove("hidden");
}

// Subkategori bertingkat
const kategoriEl = document.getElementById("kategoriUtama");
const subKategoriEl = document.getElementById("subKategori");
function updateSubkategori() {
  const list = SUBKATEGORI[kategoriEl.value] || [];
  subKategoriEl.innerHTML = list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
}
kategoriEl.addEventListener("change", updateSubkategori);
updateSubkategori();

// 1. Kirim Pertanyaan Warga
const formPertanyaan = document.getElementById("formPertanyaan");
const statusFormTanya = document.getElementById("statusFormTanya");
formPertanyaan.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (document.getElementById("websiteTrap").value) return;

  const namaAsli = document.getElementById("namaAsli").value.trim();
  const noHpWa = document.getElementById("noHpWa").value.replace(/[^0-9]/g, "");
  const kategoriUtama = kategoriEl.value;
  const subKategori = subKategoriEl.value;
  const pertanyaan = document.getElementById("pertanyaan").value.trim();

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
    formPertanyaan.reset();
    updateSubkategori();
    showNotice(statusFormTanya, "Pertanyaan diterima beserta waktu pengajuannya dan menunggu telaah admin.");
  } catch (err) {
    console.error(err);
    showNotice(statusFormTanya, "Gagal mengirim pertanyaan. Periksa kembali aturan Firestore.", true);
  } finally {
    btn.disabled = false;
  }
});

// 2. Arsip Tanya Jawab Publik
const listArsip = document.getElementById("listArsip");
const filterKategoriArsip = document.getElementById("filterKategoriArsip");
async function loadArsip(force = false) {
  const kat = filterKategoriArsip.value;
  const cacheKey = `arsip_v2_${kat}`;
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderArsip(cached);
  }
  listArsip.innerHTML = `<p class="empty-state">Memuat arsip tanya jawab...</p>`;
  try {
    const q = kat === "semua"
      ? query(collection(db, "pertanyaan_publik"), orderBy("dijawabAt", "desc"), limit(10))
      : query(collection(db, "pertanyaan_publik"), where("kategoriUtama", "==", kat), orderBy("dijawabAt", "desc"), limit(10));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setCache(cacheKey, items);
    renderArsip(items);
  } catch (err) {
    console.error(err);
    listArsip.innerHTML = `<p class="empty-state">Belum ada tanya jawab yang diterbitkan.</p>`;
  }
}
function renderArsip(items) {
  if (!items.length) {
    listArsip.innerHTML = `<p class="empty-state">Belum ada arsip untuk kategori ini.</p>`;
    return;
  }
  listArsip.innerHTML = items.map((item) => {
    const tglDiajukan = formatTanggalWaktu(item.dibuatAt);
    const tglDijawab = formatTanggalWaktu(item.dijawabAt);
    const waktuLabel = tglDiajukan
      ? `Diajukan ${tglDiajukan}${tglDijawab ? ` • Dijawab ${tglDijawab}` : ""}`
      : (tglDijawab ? `Diterbitkan ${tglDijawab}` : "");
    return `
      <article class="qa-item">
        <div class="qa-top">
          <div class="tags">
            <span class="tag">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
            <span class="tag">${esc(item.subKategori || "")}</span>
            <span class="timestamp">${esc(item.namaTampil || "Warga")}</span>
          </div>
          <span class="timestamp">${esc(waktuLabel)}</span>
        </div>
        <h3 class="qa-question">${esc(item.pertanyaan)}</h3>
        <div class="qa-answer">
          <div class="qa-answer-head">Jawaban • ${esc(item.penjawabInisial || "Tim Datun")}</div>
          <p>${esc(item.jawaban)}</p>
        </div>
      </article>
    `;
  }).join("");
}
filterKategoriArsip.addEventListener("change", () => loadArsip(false));
document.getElementById("btnRefreshArsip").addEventListener("click", () => loadArsip(true));

// 3. Liputan & Agenda Kegiatan
const listKoran = document.getElementById("listKoran");
async function loadKoran(force = false) {
  const cacheKey = "koran_v2_6";
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderKoran(cached);
  }
  listKoran.innerHTML = `<p class="empty-state">Memuat liputan kegiatan...</p>`;
  try {
    const q = query(
      collection(db, "koran_datun"),
      where("dipublikasikan", "==", true),
      orderBy("tanggalGiat", "desc"),
      limit(6)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setCache(cacheKey, items);
    renderKoran(items);
  } catch (err) {
    console.error(err);
    listKoran.innerHTML = `<p class="empty-state">Belum ada liputan yang dipublikasikan.</p>`;
  }
}
function renderKoran(items) {
  if (!items.length) {
    listKoran.innerHTML = `<p class="empty-state">Belum ada liputan kegiatan.</p>`;
    return;
  }
  listKoran.innerHTML = items.map((n) => {
    const foto = n.fotoUrls && n.fotoUrls[0]
      ? `<div class="story-media"><img src="${esc(n.fotoUrls[0])}" alt="${esc(n.judul)}" loading="lazy" /></div>`
      : "";
    return `
      <article class="story-card">
        ${foto}
        <div class="story-body">
          <div class="qa-top">
            <span class="tag">${esc((n.jenisGiat || "kegiatan").replace(/_/g, " "))}</span>
            <span class="timestamp">${esc(n.tanggalGiat || "")}${n.lokasi ? ` • ${esc(n.lokasi)}` : ""}</span>
          </div>
          <h3 class="story-title">${esc(n.judul)}</h3>
          <p class="story-lead">${esc(n.ringkasan)}</p>
          <p class="story-text">${esc(n.deskripsi)}</p>
        </div>
      </article>
    `;
  }).join("");
}
document.getElementById("btnRefreshKoran").addEventListener("click", () => loadKoran(true));

// 4. Auth Admin
const modalLogin = document.getElementById("modalLogin");
const panelAdmin = document.getElementById("panelAdmin");
document.getElementById("btnOpenAdmin").addEventListener("click", () => modalLogin.classList.remove("hidden"));
document.getElementById("btnCloseModal").addEventListener("click", () => modalLogin.classList.add("hidden"));

document.getElementById("formLoginAdmin").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("loginEmail").value.trim();
  const pass = document.getElementById("loginPassword").value;
  const errEl = document.getElementById("loginError");
  errEl.classList.add("hidden");
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    modalLogin.classList.add("hidden");
  } catch {
    showNotice(errEl, "Email atau kata sandi tidak sesuai.", true);
  }
});

document.getElementById("btnLogoutAdmin").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  if (user) {
    panelAdmin.classList.remove("hidden");
    document.getElementById("adminInfoText").textContent = `Masuk sebagai ${user.email}`;
  } else {
    panelAdmin.classList.add("hidden");
  }
});

// Tabs Admin
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.remove("hidden");
  });
});

// 5. Antrean Admin
const listAntrean = document.getElementById("listAntrean");
document.getElementById("btnMuatAntrean").addEventListener("click", loadAntrean);
async function loadAntrean() {
  listAntrean.innerHTML = `<p class="empty-state">Memuat antrean...</p>`;
  try {
    const q = query(collection(db, "antrean_pertanyaan"), orderBy("dibuatAt", "desc"), limit(20));
    const snap = await getDocs(q);
    if (snap.empty) {
      listAntrean.innerHTML = `<p class="empty-state">Antrean kosong.</p>`;
      return;
    }
    listAntrean.innerHTML = snap.docs.map((d) => {
      const item = d.data();
      const waktuMasuk = formatTanggalWaktu(item.dibuatAt);
      return `
        <article class="qa-item" data-id="${d.id}">
          <div class="qa-top">
            <div class="tags">
              <span class="tag">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
              <span class="tag">${esc(item.subKategori)}</span>
              <span class="timestamp"><strong>${esc(item.namaAsli)}</strong> • HP: ${esc(item.noHpWa || "-")}</span>
            </div>
            <span class="timestamp">${esc(waktuMasuk)}</span>
          </div>
          <h3 class="qa-question">${esc(item.pertanyaan)}</h3>
          <textarea class="ans-input full-w mb-12" rows="3" placeholder="Tulis jawaban resmi..."></textarea>
          <div class="form-actions">
            <input type="text" class="ans-jpn" placeholder="Inisial (mis. JPN-01)" value="Tim Datun" />
            <div class="row-actions">
              <button type="button" class="btn-soft btn-hapus-antrean">Hapus</button>
              <button type="button" class="btn-gold btn-terbit-jawaban">Terbitkan</button>
            </div>
          </div>
        </article>
      `;
    }).join("");

    listAntrean.querySelectorAll(".qa-item").forEach((card) => {
      const docId = card.dataset.id;
      const item = snap.docs.find((x) => x.id === docId).data();

      card.querySelector(".btn-terbit-jawaban").addEventListener("click", async () => {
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
        await deleteDoc(doc(db, "antrean_pertanyaan", docId));
        card.remove();
        sessionStorage.removeItem("arsip_v2_semua");
        loadArsip(true);
      });

      card.querySelector(".btn-hapus-antrean").addEventListener("click", async () => {
        if (!confirm("Hapus pertanyaan ini dari antrean?")) return;
        await deleteDoc(doc(db, "antrean_pertanyaan", docId));
        card.remove();
      });
    });
  } catch (err) {
    console.error(err);
    listAntrean.innerHTML = `<p class="empty-state">Gagal memuat antrean. Pastikan akun terdaftar di koleksi admins.</p>`;
  }
}

// 6. Publikasi Liputan Kegiatan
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
    sessionStorage.removeItem("koran_v2_6");
    showNotice(statusFormKoran, "Liputan kegiatan berhasil disimpan.");
    loadKoran(true);
  } catch (err) {
    console.error(err);
    showNotice(statusFormKoran, "Gagal menyimpan liputan.", true);
  }
});

loadArsip(false);
loadKoran(false);
