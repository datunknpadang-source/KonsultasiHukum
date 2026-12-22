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

const kategoriEl = document.getElementById("kategoriUtama");
const subKategoriEl = document.getElementById("subKategori");
function syncSubkategori() {
  const list = SUBKATEGORI[kategoriEl.value] || [];
  subKategoriEl.innerHTML = list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
}
kategoriEl.addEventListener("change", syncSubkategori);
syncSubkategori();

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
      namaAs
