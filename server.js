const express = require("express");
const crypto = require("crypto");
const TelegramBot = require("node-telegram-bot-api");

const app = express();
app.use(express.json());

const BOT_TOKEN = "8452463091:AAFIK970DPkP15EHiG5PQbM3vlTXuJlzDMU";
const ADMIN_IDS = new Set('9032150983'); // Ganti dengan Telegram user ID admin
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

// Penyimpanan contoh di memori (gunakan database seperti PostgreSQL/SQLite/Redis di produksi)
const keysDb = new Map();

// Contoh pasangan kunci ECDSA (di produksi, simpan private key & public key secara tetap/aman)
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});

function base64UrlEncode(bufOrStr) {
  return Buffer.from(bufOrStr)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signLicenseToken(payloadObj) {
  const payloadB64 = base64UrlEncode(JSON.stringify(payloadObj));
  const signer = crypto.createSign("SHA256");
  signer.update(payloadB64);
  signer.end();
  const derSig = signer.sign(privateKey);
  const sigB64 = base64UrlEncode(derSig);
  return `${payloadB64}.${sigB64}`;
}

function generateKeyCode() {
  return "VIP-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

// Perintah /start di Bot Telegram
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(
    chatId,
    "Selamat datang di Bot Lisensi.\n" +
      "Gunakan /genkey [hari] untuk membuat license key (khusus admin)."
  );
});

// Perintah /genkey [durasi_hari] di Bot Telegram
bot.onText(/\/genkey(?:\s+(\d+))?/, (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;

  if (!ADMIN_IDS.has(userId)) {
    bot.sendMessage(chatId, "Akses ditolak: perintah ini hanya untuk admin.");
    return;
  }

  const days = match[1] ? parseInt(match[1], 10) : 30;
  const key = generateKeyCode();
  const expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;

  keysDb.set(key, {
    key,
    vip: true,
    expiresAt,
    boundDeviceId: null,
  });

  bot.sendMessage(
    chatId,
    `Key berhasil dibuat:\n` +
      `Key: \`${key}\`\n` +
      `Masa aktif: ${days} hari`,
    { parse_mode: "Markdown" }
  );
});

// Endpoint API Lisensi untuk Aplikasi Android
app.get("/api/v1/license", (req, res) => {
  const { action, key, deviceId } = req.body || {};
  const cleanKey = (key || "").trim();
  const record = keysDb.get(cleanKey);

  if (!record) {
    return res.status(401).json({ ok: false, error: "License key tidak ditemukan" });
  }

  if (Date.now() > record.expiresAt) {
    return res.status(403).json({ ok: false, error: "License key sudah kedaluwarsa" });
  }

  if (!record.boundDeviceId) {
    record.boundDeviceId = deviceId;
  } else if (record.boundDeviceId !== deviceId) {
    return res.status(403).json({ ok: false, error: "Key sudah terikat ke perangkat lain" });
  }

  // Sesuaikan field payload dengan parser kelas Tm / Um di aplikasi Android kamu
  const tokenPayload = {
    a: cleanKey,
    b: deviceId,
    c: record.expiresAt,
    d: 0,
    e: record.vip,
    f: 1,
    g: record.expiresAt,
  };

  const token = signLicenseToken(tokenPayload);

  return res.json({
    ok: true,
    result: {
      token,
      key: cleanKey,
      exp: record.expiresAt,
      vip: record.vip,
      action: action || "activate",
    },
  });
});

app.get("/api/v1/public-key", (req, res) => {
  res.type("text/plain").send(publicKey.export({ type: "spki", format: "pem" }));
});

app.listen(8080, () => {
  console.log("License API & Telegram Bot berjalan di port 8080");
});
