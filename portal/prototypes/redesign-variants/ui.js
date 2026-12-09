// PROTOTYPE — shared helpers used by all three variants.
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const PATHS = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    box: '<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
    pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/>',
    db: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
    plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    wall: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.3h18M3 14.7h18M9 4v5.3M15 9.3v5.4M9 14.7V20"/>',
    key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l9-9M16 6l3 3M14 8l2 2"/>',
    doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    toggle: '<rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="16" cy="12" r="3"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
    id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17a3.5 3.5 0 0 1 7 0M15 10h3M15 14h3"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    cols: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12V3"/>',
    out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  };
  const icon = (n, size = 20) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[n] || PATHS.doc}</svg>`;

  const GLYPH = { ok: "✓", warn: "!", bad: "✕", unknown: "?", idle: "•" };
  const TONE_WORD = { ok: "ปกติ", warn: "ควรตรวจ", bad: "ต้องดำเนินการ", unknown: "ไม่ทราบสถานะ" };
  const state = (tone, text) => `<span class="st st-${tone}"><b aria-hidden="true">${GLYPH[tone] || ""}</b>${esc(text)}</span>`;

  const cell = (c, v) => {
    if (c == null) return "";
    if (typeof c === "string") return esc(c);
    if (c.toggle) return `<label class="tg${c.lock ? " tg-lock" : ""}"><input type="checkbox" ${c.on ? "checked" : ""} ${c.lock ? "disabled" : ""}><span></span><em>${c.lock ? "ปิดไม่ได้" : c.on ? "เปิด" : "ปิด"}</em></label>`;
    if (c.badge) return `<span class="badge ${c.badge}">${c.badge}</span>${c.t ? " " + esc(c.t) : ""}`;
    if (c.link) return `<a href="#${v}-${c.link}">${esc(c.t)}</a>`;
    if (c.mono) return `<code>${esc(c.t)}</code>`;
    if (c.tone) return state(c.tone, c.t);
    return esc(c.t);
  };

  const field = (f, i) => {
    const id = `f-${i}-${(f.label || "").length}`;
    if (f.type === "checkbox") return `<label class="chk"><input type="checkbox" ${f.checked ? "checked" : ""}> ${esc(f.label)}</label>`;
    let ctl;
    if (f.type === "select") ctl = `<select id="${id}">${f.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`;
    else if (f.type === "textarea") ctl = `<textarea id="${id}" rows="${f.value ? 6 : 3}">${esc(f.value || "")}</textarea>`;
    else ctl = `<input id="${id}" type="${f.type || "text"}" value="${esc(f.value || "")}">`;
    return `<label class="fld" for="${id}"><span>${esc(f.label)}</span>${ctl}</label>`;
  };
  const form = (b) => `<form class="frm" onsubmit="event.preventDefault();P.toast('ต้นแบบ: ยังไม่บันทึกจริง')">${b.fields.map(field).join("")}<div><button type="submit" class="btn">${esc(b.submit)}</button></div></form>`;

  const table = (b, v) => `<div class="tw"><table class="${b.stale ? "is-stale" : ""}"><thead><tr>${b.cols.map((c) => { const h = typeof c === "string" ? { h: c } : c; return `<th class="${h.align === "end" ? "r" : ""}">${esc(h.h)}</th>`; }).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c, i) => { const h = b.cols[i]; const end = h && typeof h !== "string" && h.align === "end"; return i === 0 ? `<th scope="row" class="${end ? "r" : ""}">${cell(c, v)}</th>` : `<td class="${end ? "r" : ""}">${cell(c, v)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;

  const kv = (b, v) => `<dl class="kv">${b.items.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${cell(x, v)}</dd></div>`).join("")}</dl>`;

  const ring = (tone, fill, size = 46) => `<span class="ring ring-${tone}" style="--fill:${Math.round((tone === "unknown" ? 0 : fill) * 360)}deg;--sz:${size}px" aria-hidden="true"><span class="${tone === "warn" || tone === "bad" ? "ping" : ""}"></span></span>`;

  const bars = (b) => {
    const max = b.max || Math.max(...b.items.map((i) => i.max || i.value));
    return `<div class="bars">${b.items.map((i) => `<div class="bar bar-${i.tone || "ok"}"><span class="bl">${esc(i.label)}</span><span class="bt"><i style="width:${(100 * i.value) / (i.max || max)}%"></i></span><span class="bv">${b.unit === "%" ? i.value + "%" : i.value.toLocaleString("en-US")}${i.note ? `<small>${esc(i.note)}</small>` : ""}</span></div>`).join("")}</div>`;
  };

  const timeline = (b) => `<ol class="tl">${b.items.map((i) => `<li class="tl-${i.tone}"><time>${esc(i.time)}</time><div><p>${esc(i.text)}</p><small>${esc(i.who)}</small></div></li>`).join("")}</ol>`;

  const list = (b, v) => `<ul class="lst">${b.items.map((i) => `<li>${cell(i, v)}</li>`).join("")}</ul>`;

  let toastTimer;
  const toast = (msg) => {
    let t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2200);
  };

  const navFlat = () => P.NAV.flatMap((g) => g.items.map(([id, label, ic]) => ({ id, label, ic, group: g.group })));
  // Which nav item is current for a page that is not itself in the nav.
  const navOf = (page) => ({ incident: "incidents", "backup-files": "backups", account: null })[page] ?? page;

  Object.assign(window.P, { esc, icon, state, cell, form, table, kv, ring, bars, timeline, list, toast, navFlat, navOf, GLYPH, TONE_WORD, V: {} });
})();
