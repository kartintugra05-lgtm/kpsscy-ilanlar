#!/usr/bin/env node
/* KPSSCY — ÖSYM nitelik kodları üretici / onaylayıcı
   Canlı dosya:  nitelik-kodlari.json        (uygulama bunu indirir)
   Aday dosya:   nitelik-kodlari.aday.json   (onay bekler, uygulama İNDİRMEZ)
   Onay notu:    KOD-ONAY.md                 (farkların özeti)

   Kullanım:
     node scripts/kod-uret.js ozel <ozelkosullar.pdf|.txt> --donem "KPSS-2026/2" --url "<pdf adresi>" --tarih 2026-12-17
         Tercih kılavuzunun "Nitelik Kodları - Özel Koşullar" PDF'ini ayrıştırır, doğrular,
         canlı dosyayla karşılaştırır, ADAY dosyayı ve KOD-ONAY.md'yi yazar. Canlı dosyaya DOKUNMAZ.
         PDF verilirse metin `pdftotext -raw` ile çıkarılır (-layout KULLANMAYIN: çok satırlı
         satırlarda kodları yanlış açıklamayla eşleştirir).
     node scripts/kod-uret.js ogrenim <ogrenim.pdf|.txt>   (aynı, öğrenim kodları tablosu için; adayı günceller)
     node scripts/kod-uret.js onayla
         Aday dosyayı canlıya taşır, KOD-ONAY.md'yi siler. YALNIZCA kullanıcı onay verdikten sonra çalıştırın.
     node scripts/kod-uret.js kontrol
         Canlı dosyanın geçerliliğini denetler. */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const KOK = path.join(__dirname, "..");
const CANLI = path.join(KOK, "nitelik-kodlari.json");
const ADAY = path.join(KOK, "nitelik-kodlari.aday.json");
const NOT = path.join(KOK, "KOD-ONAY.md");

function arg(ad) { const i = process.argv.indexOf("--" + ad); return i > 0 ? process.argv[i + 1] : ""; }
function oku(f) { return JSON.parse(fs.readFileSync(f, "utf8")); }
function yaz(f, o) { fs.writeFileSync(f, JSON.stringify(o, null, 1) + "\n"); }

function metinAl(dosya) {
  if (/\.txt$/i.test(dosya)) return fs.readFileSync(dosya, "utf8");
  const bas = fs.readFileSync(dosya).subarray(0, 5).toString();
  if (bas !== "%PDF-") throw new Error("Dosya PDF değil (ÖSYM erişimi engellemiş olabilir): " + dosya);
  const cikti = dosya.replace(/\.pdf$/i, "") + ".raw.txt";
  execFileSync("pdftotext", ["-raw", "-enc", "UTF-8", dosya, cikti]);
  return fs.readFileSync(cikti, "utf8");
}

/* "1234 açıklama" satırları; devam satırları bir önceki koda eklenir; başlık ve sayfa numaraları atlanır */
function ayristir(metin) {
  const out = {};
  let cur = null;
  for (let l of metin.split(/\r?\n/)) {
    l = l.replace(/\f/g, "").trim();
    if (!l || /^Kodu\s+Nitelik Adı$/i.test(l) || /^Nitelik Kodları/i.test(l) || /^\d{1,3}$/.test(l)) continue;
    const m = l.match(/^(\d{4})\s+(.*)$/);
    if (m) { cur = m[1]; out[cur] = m[2]; } else if (cur) out[cur] += " " + l;
  }
  for (const k of Object.keys(out)) {
    let t = out[k].replace(/\s+/g, " ").trim();
    if (!/[.)]$/.test(t) && !/^Bakınız/.test(t)) t += ".";
    out[k] = t;
  }
  return out;
}

function dogrulaOzel(o) {
  const h = [], ks = Object.keys(o);
  if (ks.length < 150) h.push("Çok az kod: " + ks.length + " (beklenen ~250)");
  if (!/erkek/i.test(o["1101"] || "")) h.push("1101 cinsiyet kodu bulunamadı ya da değişmiş");
  if (!/kadın/i.test(o["1103"] || "")) h.push("1103 cinsiyet kodu bulunamadı ya da değişmiş");
  const dil = ks.filter((k) => /YDS [A-E] düzeyinde/.test(o[k])).length;
  if (dil < 50) h.push("Yabancı dil kodları eksik görünüyor: " + dil);
  ks.forEach((k) => { if (!/^\d{4}$/.test(k)) h.push("Geçersiz kod: " + k); if (!o[k] || o[k].length < 8) h.push("Açıklaması boş/kısa: " + k); if (/^[234]\d{3}$/.test(k) && +k < 7000) h.push("Öğrenim kodu özel listede: " + k); });
  return h;
}
function dogrulaOgrenim(o) {
  const h = [], ks = Object.keys(o);
  if (ks.length < 600) h.push("Çok az öğrenim kodu: " + ks.length + " (beklenen ~900)");
  ["2001", "3001", "4001"].forEach((k) => { if (!/herhangi/i.test(o[k] || "")) h.push(k + " genel kodu bulunamadı"); });
  ks.forEach((k) => { if (!/^[234]\d{3}$/.test(k)) h.push("Öğrenim dışı kod: " + k); });
  return h;
}

function fark(eski, yeni) {
  const e = eski || {}, y = yeni || {};
  const eklenen = Object.keys(y).filter((k) => !(k in e)).sort();
  const silinen = Object.keys(e).filter((k) => !(k in y)).sort();
  const degisen = Object.keys(y).filter((k) => k in e && e[k] !== y[k]).sort();
  return { eklenen, silinen, degisen };
}

function notYaz(aday, canli, hatalar) {
  const satir = [];
  satir.push("# Nitelik kodları onay bekliyor", "");
  satir.push("- Dönem: **" + aday.donem + "** (" + aday.tarih + ")", "- Kaynak: " + aday.url, "");
  [["ozel", "Özel koşul kodları"], ["ogrenim", "Öğrenim kodları"]].forEach(([alan, ad]) => {
    const f = fark(canli[alan], aday[alan]);
    satir.push("## " + ad + ": " + Object.keys(aday[alan] || {}).length + " kod", "",
      "- Yeni: " + f.eklenen.length + ", kaldırılan: " + f.silinen.length + ", metni değişen: " + f.degisen.length, "");
    f.eklenen.forEach((k) => satir.push("- ➕ " + k + " — " + aday[alan][k]));
    f.silinen.forEach((k) => satir.push("- ➖ " + k + " — " + canli[alan][k]));
    f.degisen.forEach((k) => satir.push("- ✏️ " + k + ": “" + canli[alan][k] + "” → “" + aday[alan][k] + "”"));
    satir.push("");
  });
  if (hatalar.length) satir.push("## ⚠️ Doğrulama uyarıları", "", ...hatalar.map((x) => "- " + x), "");
  satir.push("Onay için: `node scripts/kod-uret.js onayla` (yalnızca kullanıcı onayladıktan sonra).");
  fs.writeFileSync(NOT, satir.join("\n") + "\n");
}

function main() {
  const komut = process.argv[2];
  const canli = fs.existsSync(CANLI) ? oku(CANLI) : { ozel: {}, ogrenim: {} };
  if (komut === "ozel" || komut === "ogrenim") {
    const dosya = process.argv[3];
    if (!dosya) throw new Error("Dosya yolu verin");
    const kodlar = ayristir(metinAl(dosya));
    const hatalar = komut === "ozel" ? dogrulaOzel(kodlar) : dogrulaOgrenim(kodlar);
    const aday = fs.existsSync(ADAY) ? oku(ADAY) : JSON.parse(JSON.stringify(canli));
    aday[komut] = kodlar;
    if (arg("donem")) aday.donem = arg("donem");
    if (arg("url")) aday.url = arg("url");
    if (arg("tarih")) aday.tarih = arg("tarih");
    aday.surum = (aday.donem || "").replace(/[^0-9]+/g, "-").replace(/^-|-$/g, "") + "." + (aday.tarih || "");
    yaz(ADAY, aday);
    notYaz(aday, canli, hatalar);
    const f = fark(canli[komut], kodlar);
    console.log(komut + ": " + Object.keys(kodlar).length + " kod · yeni " + f.eklenen.length + " · kaldırılan " + f.silinen.length + " · değişen " + f.degisen.length);
    if (hatalar.length) { console.log("UYARI:\n - " + hatalar.join("\n - ")); process.exitCode = 2; }
    console.log("Aday yazıldı: nitelik-kodlari.aday.json · özet: KOD-ONAY.md (canlı dosya değişmedi)");
  } else if (komut === "onayla") {
    if (!fs.existsSync(ADAY)) throw new Error("Onaylanacak aday dosya yok");
    const aday = oku(ADAY);
    const h = dogrulaOzel(aday.ozel).concat(dogrulaOgrenim(aday.ogrenim));
    if (h.length) throw new Error("Aday doğrulamadan geçmedi:\n - " + h.join("\n - "));
    yaz(CANLI, aday);
    fs.unlinkSync(ADAY);
    if (fs.existsSync(NOT)) fs.unlinkSync(NOT);
    console.log("Canlıya alındı: " + aday.donem + " · " + Object.keys(aday.ozel).length + " özel + " + Object.keys(aday.ogrenim).length + " öğrenim kodu");
  } else if (komut === "kontrol") {
    const h = dogrulaOzel(canli.ozel).concat(dogrulaOgrenim(canli.ogrenim));
    console.log(h.length ? "HATA:\n - " + h.join("\n - ") : "Canlı dosya geçerli: " + canli.donem + " · " + Object.keys(canli.ozel).length + " özel + " + Object.keys(canli.ogrenim).length + " öğrenim");
    if (h.length) process.exitCode = 1;
  } else {
    console.log(fs.readFileSync(__filename, "utf8").split("*/")[0]);
  }
}
try { main(); } catch (e) { console.error("HATA: " + e.message); process.exit(1); }
