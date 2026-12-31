import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

const STORE_NAME = 'monthly-financial-planning';
const BLOB_KEY = 'finance_state_v1';
const MAX_BYTES = 2 * 1024 * 1024; // 2 MB safety cap

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    }
  });
}

function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getConfiguredPin() {
  const envPin =
    (typeof Netlify !== 'undefined' && Netlify?.env?.get?.('SYNC_PIN')) ||
    process.env.SYNC_PIN ||
    '';
  return String(envPin).trim();
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const expectedPin = getConfiguredPin();
  if (!expectedPin) {
    return jsonResponse(
      {
        error: 'PIN_NOT_CONFIGURED',
        message: 'SYNC_PIN belum diatur di Environment Variables Netlify.'
      },
      503
    );
  }

  const providedPin = (req.headers.get('x-sync-pin') || '').trim();
  if (!providedPin || !safeEqual(providedPin, expectedPin)) {
    return jsonResponse(
      {
        error: 'INVALID_PIN',
        message: 'PIN sinkronisasi salah.'
      },
      401
    );
  }

  const store = getStore({
    name: STORE_NAME,
    consistency: 'strong'
  });

  if (req.method === 'GET') {
    try {
      const record = await store.get(BLOB_KEY, { type: 'json' });
      if (!record || !record.data) {
        return jsonResponse({ exists: false, data: null, updatedAt: null }, 200);
      }
      return jsonResponse(
        {
          exists: true,
          data: record.data,
          updatedAt: record.updatedAt || null
        },
        200
      );
    } catch (err) {
      return jsonResponse(
        {
          error: 'READ_FAILED',
          message: 'Gagal membaca data dari Netlify Blobs.'
        },
        500
      );
    }
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    try {
      const rawText = await req.text();
      if (rawText.length > MAX_BYTES) {
        return jsonResponse(
          { error: 'PAYLOAD_TOO_LARGE', message: 'Ukuran data melebihi batas.' },
          413
        );
      }

      const body = JSON.parse(rawText);
      const data = body && body.data;
      if (!data || typeof data !== 'object' || !data.months || typeof data.months !== 'object') {
        return jsonResponse(
          { error: 'INVALID_DATA', message: 'Struktur data keuangan tidak valid.' },
          400
        );
      }

      const updatedAt = body.updatedAt || new Date().toISOString();
      await store.setJSON(BLOB_KEY, {
        data,
        updatedAt
      });

      return jsonResponse({ ok: true, updatedAt }, 200);
    } catch (err) {
      return jsonResponse(
        {
          error: 'WRITE_FAILED',
          message: 'Gagal menyimpan data ke Netlify Blobs.'
        },
        500
      );
    }
  }

  return jsonResponse({ error: 'METHOD_NOT_ALLOWED', message: 'Metode tidak didukung.' }, 405);
};
