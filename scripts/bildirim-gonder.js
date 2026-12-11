// Yeni ilan bildirimi gönderici (GitHub Actions içinde çalışır, bağımlılık yok).
// ilanlar.json'un önceki commit'teki hâli ile şimdiki hâlini karşılaştırır; yeni
// eklenen her ilan için, ilanın öğrenim düzeylerine ait FCM konularına
// ("ilan-lise", "ilan-onlisans", "ilan-lisans") ve "ilan-tum" konusuna bildirim yollar.
// Gerekli gizli değişken: FIREBASE_SERVICE_ACCOUNT (Firebase hizmet hesabı JSON'u).
const fs = require("fs"), crypto = require("crypto"), { execSync } = require("child_process");

const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!sa) { console.log("FIREBASE_SERVICE_ACCOUNT tanımlı değil, bildirim atlandı."); process.exit(0); }
const hesap = JSON.parse(sa);
// Elle test: TEST_KONU verilirse ilanlara bakmadan o konuya tek bir deneme bildirimi gönderilir.
const TEST_KONU = (process.env.TEST_KONU || "").trim();

const simdi = JSON.parse(fs.readFileSync("ilanlar.json", "utf8"));
let once = [];
try { once = JSON.parse(execSync("git show HEAD~1:ilanlar.json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch (e) { /* ilk commit */ }
const eskiIdler = new Set(once.map(x => x.id));
const yeni = simdi.filter(x => !eskiIdler.has(x.id));
if (!yeni.length && !TEST_KONU) { console.log("Yeni ilan yok."); process.exit(0); }
if (!once.length && !TEST_KONU) { console.log("İlk yayın; toplu bildirim gönderilmedi."); process.exit(0); }

const b64 = o => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
async function erisimAnahtari() {
  const t = Math.floor(Date.now() / 1000);
  const govde = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: hesap.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: t, exp: t + 3600 });
  const imza = crypto.createSign("RSA-SHA256").update(govde).sign(hesap.private_key).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" + govde + "." + imza });
  const j = await r.json(); if (!j.access_token) throw new Error("Erişim anahtarı alınamadı: " + JSON.stringify(j));
  return j.access_token;
}

(async () => {
  const anahtar = await erisimAnahtari();
  const gonder = async (konu, baslik, metin, ilanId) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${hesap.project_id}/messages:send`, {
      method: "POST", headers: { Authorization: "Bearer " + anahtar, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { topic: konu, notification: { title: baslik, body: metin }, data: { ilan: ilanId }, android: { priority: "high", notification: { channel_id: "ilanlar" } } } })
    });
    console.log(konu, ilanId, r.status, r.ok ? "" : await r.text());
  };
  if (TEST_KONU) {
    await gonder(TEST_KONU, "KPSSCY test bildirimi", "Bildirimler çalışıyor. Yeni ilanlar böyle haber verilecek.", simdi[0] ? simdi[0].id : "");
    return;
  }
  // Çok sayıda yeni ilan varsa her konuya tek özet bildirim gönder
  const konular = ["lise", "onlisans", "lisans"];
  for (const k of konular) {
    const liste = yeni.filter(x => (x.ogrenim || []).includes(k));
    if (!liste.length) continue;
    if (liste.length === 1) await gonder("ilan-" + k, "Sana uygun yeni ilan: " + liste[0].kurum, liste[0].kadro + " · son başvuru " + liste[0].sonBasvuru.split("-").reverse().join("."), liste[0].id);
    else await gonder("ilan-" + k, liste.length + " yeni kamu ilanı yayımlandı", liste.slice(0, 3).map(x => x.kurum).join(", ") + (liste.length > 3 ? " ve diğerleri" : ""), "");
  }
  if (yeni.length === 1) await gonder("ilan-tum", "Yeni ilan: " + yeni[0].kurum, yeni[0].kadro, yeni[0].id);
  else await gonder("ilan-tum", yeni.length + " yeni kamu ilanı yayımlandı", yeni.slice(0, 3).map(x => x.kurum).join(", "), "");
})().catch(e => { console.error(e); process.exit(1); });
