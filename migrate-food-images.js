import mysql from "mysql2/promise";
import { put, del } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

// Lokasi folder foto lama.
const ROOT = dirname(fileURLToPath(import.meta.url));
const FOOD_DIR = join(ROOT, "public", "uploads", "food");

const required = [
  "DB_HOST",
  "DB_USER",
  "DB_PASS",
  "DB_NAME",
  "PUBLIC_BLOB_STORE_ID",
  "VERCEL_OIDC_TOKEN",
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Environment variable ${key} belum tersedia.`);
  }
}

// Koneksi database mengikuti konfigurasi server.js.
const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  connectionLimit: 3,
  dateStrings: true,
  ssl: {
    minVersion: "TLSv1.2",
  },
});

const MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

async function migrate() {
  let success = 0;
  let failed = 0;

  try {
    const [rows] = await db.execute(
      `SELECT id, name, image_url
       FROM menus
       WHERE image_url LIKE '/uploads/food/%'
       ORDER BY id`,
    );

    console.log(`Ditemukan ${rows.length} foto lama.`);

    for (const menu of rows) {
      let uploadedUrl = null;

      try {
        const filename = basename(menu.image_url);

        if (
          !menu.image_url.startsWith("/uploads/food/") ||
          !filename ||
          filename === "." ||
          filename === ".."
        ) {
          throw new Error("Path foto tidak valid.");
        }

        const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
        const contentType = MIME[ext];

        if (!contentType) {
          throw new Error("Format foto tidak didukung.");
        }

        const buffer = await readFile(join(FOOD_DIR, filename));

        const blob = await put(
          `food/migrated-${menu.id}-${randomUUID()}${ext}`,
          buffer,
          {
            access: "public",
            contentType,
            storeId: process.env.PUBLIC_BLOB_STORE_ID,
          },
        );

        uploadedUrl = blob.url;

        const [result] = await db.execute(
          `UPDATE menus
           SET image_url = ?
           WHERE id = ? AND image_url = ?`,
          [blob.url, menu.id, menu.image_url],
        );

        if (result.affectedRows !== 1) {
          throw new Error("URL database tidak berhasil diperbarui.");
        }

        console.log(`BERHASIL: ${menu.name}`);
        success++;
      } catch (err) {
        // Jika database gagal diperbarui, hapus upload baru
        // agar tidak meninggalkan file yang tidak terpakai.
        if (uploadedUrl) {
          try {
            await del(uploadedUrl, {
              storeId: process.env.PUBLIC_BLOB_STORE_ID,
            });
          } catch (deleteError) {
            console.error("Gagal membersihkan Blob:", deleteError.message);
          }
        }

        console.error(`GAGAL: ${menu.name} - ${err.message}`);
        failed++;
      }
    }

    console.log("\n===== HASIL MIGRASI =====");
    console.log(`Berhasil: ${success}`);
    console.log(`Gagal: ${failed}`);
    console.log(`Total: ${rows.length}`);
  } finally {
    await db.end();
  }
}

migrate().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exitCode = 1;
});
