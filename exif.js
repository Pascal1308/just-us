// Liest Aufnahmedatum und GPS aus JPEG/HEIC (ohne Fremdbibliothek).
window.readExif = async function (file) {
  try {
    const head = await file.slice(0, 512 * 1024).arrayBuffer();
    let r = parseExif(new DataView(head));
    if (!r && file.size > head.byteLength && file.size < 40 * 1024 * 1024) r = parseExif(new DataView(await file.arrayBuffer()));
    return r || {};
  } catch (e) { return {}; }
};

function parseExif(dv) {
  let start = -1;
  const len = dv.byteLength;
  if (len > 4 && dv.getUint16(0) === 0xFFD8) {
    let off = 2;
    while (off + 10 < len) {
      const m = dv.getUint16(off);
      if ((m & 0xFF00) !== 0xFF00) break;
      const l = dv.getUint16(off + 2);
      if (m === 0xFFE1 && dv.getUint32(off + 4) === 0x45786966) { start = off + 10; break; }
      if (m === 0xFFDA) break;
      off += 2 + l;
    }
  }
  if (start < 0) { // HEIC & Co.: TIFF-Kopf suchen
    for (let i = 0; i < len - 8; i++) {
      const a = dv.getUint32(i);
      if ((a === 0x4D4D002A && dv.getUint32(i + 4) === 8) || (a === 0x49492A00 && dv.getUint32(i + 4) === 0x08000000)) { start = i; break; }
    }
  }
  if (start < 0) return null;
  try {
    const le = dv.getUint16(start) === 0x4949;
    const u16 = o => dv.getUint16(start + o, le), u32 = o => dv.getUint32(start + o, le), i32 = o => dv.getInt32(start + o, le);
    const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
    const ifd = o => { const n = u16(o), t = {}; for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; t[u16(e)] = { type: u16(e + 2), count: u32(e + 4), off: e + 8 }; } return t; };
    const val = t => {
      if (!t) return undefined;
      const { type, count, off } = t;
      const p = (SZ[type] || 1) * count > 4 ? u32(off) : off;
      if (type === 2) { let s = ""; for (let i = 0; i < count; i++) { const c = dv.getUint8(start + p + i); if (!c) break; s += String.fromCharCode(c); } return s; }
      const a = [];
      for (let i = 0; i < count; i++) {
        if (type === 3) a.push(u16(p + i * 2));
        else if (type === 4) a.push(u32(p + i * 4));
        else if (type === 5) { const d = u32(p + i * 8 + 4); a.push(d ? u32(p + i * 8) / d : 0); }
        else if (type === 10) { const d = i32(p + i * 8 + 4); a.push(d ? i32(p + i * 8) / d : 0); }
        else a.push(dv.getUint8(start + p + i));
      }
      return a;
    };
    const out = {};
    const ifd0 = ifd(u32(4));
    let date;
    if (ifd0[0x8769]) { const ex = ifd(val(ifd0[0x8769])[0]); date = val(ex[0x9003]) || val(ex[0x9004]); }
    date = date || val(ifd0[0x0132]);
    const m = date && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(date);
    if (m && m[1] !== "0000") out.date = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
    if (ifd0[0x8825]) {
      const g = ifd(val(ifd0[0x8825])[0]);
      const la = val(g[2]), lo = val(g[4]);
      if (la && lo && la.length === 3 && lo.length === 3) {
        let lat = la[0] + la[1] / 60 + la[2] / 3600, lon = lo[0] + lo[1] / 60 + lo[2] / 3600;
        if ((val(g[1]) || "N").startsWith("S")) lat = -lat;
        if ((val(g[3]) || "E").startsWith("W")) lon = -lon;
        if (isFinite(lat) && isFinite(lon) && !(lat === 0 && lon === 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) { out.lat = lat; out.lon = lon; }
      }
    }
    return out;
  } catch (e) { return null; }
}
