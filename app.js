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
  apiKey: "AIzaSyD36lBFqXVEqNpdpgfEbukfrA-90qodBBk",
  authDomain: "konsultasi-online-datun.firebaseapp.com",
  projectId: "konsultasi-online-datun",
  storageBucket: "konsultasi-online-datun.firebasestorage.app",
  messagingSenderId: "254505796859",
  appId: "1:254505796859:web:689359196def34fcfc5c5e"

};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Pengaturan Subkategori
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
    "Pertanyaan Prosedural Umum"
  ]
};

const LABEL_KATEGORI = {
  perdata: "Perdata",
  tun: "Tata Usaha Negara",
  umum_pidana: "Umum & Pidana"
};

// Cache hemat kuota (30 menit di sessionStorage)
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

// Helper teks aman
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
function showAlert(el, msg, isError = false) {
  el.textContent = msg;
  el.classList.toggle("alert-error", isError);
  el.classList.remove("hidden");
}

// Dropdown kategori bertingkat
const kategoriEl = document.getElementById("kategoriUtama");
const subKategoriEl = document.getElementById("subKategori");
function updateSubkategori() {
  const list = SUBKATEGORI[kategoriEl.value] || [];
  subKategoriEl.innerHTML = list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
}
kategoriEl.addEventListener("change", updateSubkategori);
updateSubkategori();

// 1. Kirim Pertanyaan Warga (ke antrean_pertanyaan)
const formPertanyaan = document.getElementById("formPertanyaan");
const statusFormTanya = document.getElementById("statusFormTanya");
formPertanyaan.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (document.getElementById("websiteTrap").value) return; // anti-bot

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
    showAlert(statusFormTanya, "Pertanyaan Anda berhasil dikirim dan menunggu peninjauan admin Datun.");
  } catch (err) {
    console.error(err);
    showAlert(statusFormTanya, "Gagal mengirim pertanyaan. Pastikan Rules Firestore sudah sesuai.", true);
  } finally {
    btn.disabled = false;
  }
});

// 2. Muat Arsip Tanya Jawab Publik (limit 10 + cache)
const listArsip = document.getElementById("listArsip");
const filterKategoriArsip = document.getElementById("filterKategoriArsip");
async function loadArsip(force = false) {
  const kat = filterKategoriArsip.value;
  const cacheKey = `arsip_${kat}`;
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderArsip(cached);
  }
  listArsip.innerHTML = `<p class="muted">Memuat tanya jawab...</p>`;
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
    listArsip.innerHTML = `<p class="muted">Belum ada data atau indeks filter belum aktif.</p>`;
  }
}
function renderArsip(items) {
  if (!items.length) {
    listArsip.innerHTML = `<p class="muted">Belum ada tanya jawab yang diterbitkan untuk kategori ini.</p>`;
    return;
  }
  listArsip.innerHTML = items.map((item) => `
    <article class="qa-card">
      <div class="qa-meta">
        <span class="badge">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
        <span class="badge">${esc(item.subKategori || "")}</span>
        <span>Oleh: <strong>${esc(item.namaTampil || "Warga")}</strong></span>
      </div>
      <p><strong>Tanya:</strong> ${esc(item.pertanyaan)}</p>
      <div class="qa-answer">
        <p><strong>Jawaban (${esc(item.penjawabInisial || "Tim Datun")}):</strong> ${esc(item.jawaban)}</p>
      </div>
    </article>
  `).join("");
}
filterKategoriArsip.addEventListener("change", () => loadArsip(false));
document.getElementById("btnRefreshArsip").addEventListener("click", () => loadArsip(true));

// 3. Muat Koran / Agenda Datun (limit 6 + cache)
const listKoran = document.getElementById("listKoran");
async function loadKoran(force = false) {
  const cacheKey = "koran_datun_6";
  if (!force) {
    const cached = getCache(cacheKey);
    if (cached) return renderKoran(cached);
  }
  listKoran.innerHTML = `<p class="muted">Memuat berita kegiatan...</p>`;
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
    listKoran.innerHTML = `<p class="muted">Belum ada agenda Koran Datun yang diterbitkan.</p>`;
  }
}
function renderKoran(items) {
  if (!items.length) {
    listKoran.innerHTML = `<p class="muted">Belum ada berita kegiatan Datun.</p>`;
    return;
  }
  listKoran.innerHTML = items.map((n) => {
    const img = n.fotoUrls && n.fotoUrls[0] ? `<img src="${esc(n.fotoUrls[0])}" alt="${esc(n.judul)}" loading="lazy" />` : "";
    return `
      <article class="news-card">
        ${img}
        <div class="news-body">
          <div class="qa-meta">
            <span class="badge">${esc((n.jenisGiat || "kegiatan").replace(/_/g, " "))}</span>
            <span>${esc(n.tanggalGiat || "")}</span>
          </div>
          <h3>${esc(n.judul)}</h3>
          <p class="muted">${esc(n.ringkasan)}</p>
          <p>${esc(n.deskripsi)}</p>
        </div>
      </article>
    `;
  }).join("");
}
document.getElementById("btnRefreshKoran").addEventListener("click", () => loadKoran(true));

// 4. Login Admin Modal & Auth State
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
  } catch (err) {
    showAlert(errEl, "Email atau password salah.", true);
  }
});

document.getElementById("btnLogoutAdmin").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  if (user) {
    panelAdmin.classList.remove("hidden");
    document.getElementById("adminInfoText").textContent = `Login sebagai ${user.email}`;
  } else {
    panelAdmin.classList.add("hidden");
  }
});

// Tabs Admin
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach((t) => t.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.remove("hidden");
  });
});

// 5. Antrean Admin (Hanya dimuat saat tombol diklik)
const listAntrean = document.getElementById("listAntrean");
document.getElementById("btnMuatAntrean").addEventListener("click", loadAntrean);
async function loadAntrean() {
  listAntrean.innerHTML = `<p class="muted">Memuat antrean...</p>`;
  try {
    const q = query(collection(db, "antrean_pertanyaan"), orderBy("dibuatAt", "desc"), limit(20));
    const snap = await getDocs(q);
    if (snap.empty) {
      listAntrean.innerHTML = `<p class="muted">Tidak ada pertanyaan baru di antrean.</p>`;
      return;
    }
    listAntrean.innerHTML = snap.docs.map((d) => {
      const item = d.data();
      return `
        <article class="qa-card" data-id="${d.id}">
          <div class="qa-meta">
            <span class="badge">${esc(LABEL_KATEGORI[item.kategoriUtama] || item.kategoriUtama)}</span>
            <span class="badge">${esc(item.subKategori)}</span>
            <span>Nama: <strong>${esc(item.namaAsli)}</strong></span>
            <span>HP/WA: <strong>${esc(item.noHpWa || "-")}</strong></span>
          </div>
          <p class="mb-12">${esc(item.pertanyaan)}</p>
          <textarea class="ans-input full-width mb-12" rows="3" placeholder="Tulis jawaban admin Datun..."></textarea>
          <div class="form-footer">
            <input type="text" class="ans-jpn" placeholder="Inisial Penjawab (mis. JPN-01)" value="Tim Datun" />
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-outline btn-hapus-antrean">Hapus</button>
              <button type="button" class="btn-primary btn-terbit-jawaban">Terbitkan ke Publik</button>
            </div>
          </div>
        </article>
      `;
    }).join("");

    // Pasang aksi terbitkan & hapus
    listAntrean.querySelectorAll(".qa-card").forEach((card) => {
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
        sessionStorage.removeItem("arsip_semua");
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
    listAntrean.innerHTML = `<p class="muted">Gagal memuat antrean. Pastikan akun ini terdaftar di koleksi admins.</p>`;
  }
}

// 6. Tambah Koran Datun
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
    sessionStorage.removeItem("koran_datun_6");
    showAlert(statusFormKoran, "Berita Koran Datun berhasil disimpan.");
    loadKoran(true);
  } catch (err) {
    console.error(err);
    showAlert(statusFormKoran, "Gagal menyimpan berita.", true);
  }
});

// Muat awal halaman publik
loadArsip(false);
loadKoran(false);
