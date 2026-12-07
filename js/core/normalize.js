export const toAsciiDigits = (v = '') =>
  String(v ?? '')
    .trim()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776));

export const latin = toAsciiDigits;

export const pad2 = (v = '00') => {
  const digits = toAsciiDigits(v).replace(/\D+/g, '');
  if (!digits) return '00';
  return digits.slice(-2).padStart(2, '0');
};

// بناء كود الـ 16 رقماً كنص ثابت من 8 أجزاء أو من كود نصي/رقمي
export function buildCode16(input) {
  if (typeof input === 'string' || typeof input === 'number') {
    const clean = toAsciiDigits(input).replace(/\D+/g, '');
    if (!clean) return '0000000000000000';
    return clean.length > 16 ? clean.slice(-16) : clean.padStart(16, '0');
  }

  const p = input || {};
  const parts = [
    pad2(p.gov ?? p.governorate ?? p[0] ?? '00'),
    pad2(p.zone ?? p.area ?? p[1] ?? '00'),
    pad2(p.daily ?? p.daybook ?? p.journal ?? p[2] ?? '00'),
    pad2(p.sec ?? p.sector ?? p[3] ?? '00'),
    pad2(p.blk ?? p.block ?? p[4] ?? '00'),
    pad2(p.bld ?? p.building ?? p[5] ?? '00'),
    pad2(p.apt ?? p.flat ?? p[6] ?? '00'),
    pad2(p.sub ?? p.branch ?? p.subCode ?? p[7] ?? '00')
  ];
  return parts.join('');
}

// تفكيك كود الـ 16 رقماً إلى المكونات الثمانية
export function parseCode16(code) {
  const code16 = buildCode16(code);
  return {
    code16,
    gov: code16.slice(0, 2),
    zone: code16.slice(2, 4),
    daily: code16.slice(4, 6),
    sec: code16.slice(6, 8),
    blk: code16.slice(8, 10),
    bld: code16.slice(10, 12),
    apt: code16.slice(12, 14),
    sub: code16.slice(14, 16)
  };
}

// توحيد نصوص الأسماء العربية لتسهيل البحث والمقارنة
export const normText = (v = '') =>
  toAsciiDigits(v)
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
