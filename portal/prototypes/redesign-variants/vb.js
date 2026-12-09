// PROTOTYPE — Variant B "ห้องควบคุม": a dark control-room screen. Navigation moves to a top bar,
// each page opens with one large health dial beside meter gauges, boards are dark panels.
{
  const { esc, icon, state, ring } = P;

  const board = (b, v) => {
    if (b.type === "split") return `<div class="split">${b.blocks.map((x) => board(x, v)).join("")}</div>`;
    return `<section class="panel${b.stale ? " panel-stale" : ""}">
      <header class="bh"><span class="bi">${icon(b.icon || "doc", 18)}</span><h2>${esc(b.title)}</h2>${b.meta ? `<span class="meta">${esc(b.meta)}</span>` : ""}${b.link ? `<a class="blink" href="#" onclick="event.preventDefault();P.toast('ต้นแบบ: ${esc(b.link)}')">${esc(b.link)} ${icon("chev", 14)}</a>` : ""}</header>
      ${b.tabs ? `<div class="btabs">${b.tabs.map((t, i) => `<button type="button" class="${i ? "" : "on"}">${esc(t)}</button>`).join("")}</div>` : ""}
      <div class="bb">${P.bodyOf(b, v)}</div></section>`;
  };

  const gauge = (s) => `<div class="gauge g-${s.tone}"><div class="gt"><span class="gl">${esc(s.label)}</span><span class="gv">${esc(s.value)}</span></div><span class="gm"><i style="width:${s.tone === "unknown" ? 100 : Math.max(4, Math.round(s.fill * 100))}%"></i></span><span class="gn">${state(s.tone, s.note)}</span></div>`;

  const dial = (tone, pct, big, small) => `<div class="dial dial-${tone}" style="--p:${tone === "unknown" ? 0 : pct}">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="d-bg" cx="60" cy="60" r="52"/>${tone === "unknown" ? "" : '<circle class="d-fg" cx="60" cy="60" r="52" pathLength="100"/>'}${Array.from({ length: 36 }, (_, i) => `<line class="d-tick" x1="60" y1="2" x2="60" y2="${i % 9 ? 6 : 10}" transform="rotate(${i * 10} 60 60)"/>`).join("")}</svg>
      <div class="d-txt"><strong>${esc(big)}</strong><span>${esc(small)}</span></div></div>`;

  const topnav = (cur) => {
    const mods = P.NAV[1].items;
    const inSettings = P.NAV[2].items.some(([id]) => id === cur);
    return `<nav class="tn" aria-label="เมนูหลัก"><a href="#b-overview" ${cur === "overview" ? 'aria-current="page"' : ""}>${icon("grid", 18)}<span>ภาพรวม</span></a>${mods.map(([id, l, ic]) => `<a href="#b-${id}" ${id === cur ? 'aria-current="page"' : ""}>${icon(ic, 18)}<span>${esc(l)}</span></a>`).join("")}<a href="#b-set-modules" ${inSettings ? 'aria-current="page"' : ""}>${icon("gear", 18)}<span>ตั้งค่าระบบ</span></a></nav>`;
  };

  const shell = (page, inner) => {
    const cur = P.navOf(page);
    const settings = P.NAV[2].items.some(([id]) => id === cur);
    return `<div class="top">
        <a class="brand" href="#b-overview"><span class="logo">${icon("radar", 22)}</span><span><strong>Waritchaphum Security</strong><small>โรงพยาบาลวาริชภูมิ</small></span></a>
        <div class="live"><span class="dot"></span>สด · ${P.NOW}</div>
        <div class="who"><a href="#b-account" class="av" title="บัญชีของฉัน">AW</a><a href="#b-login" title="ออกจากระบบ">${icon("out", 18)}</a></div>
      </div>
      ${topnav(cur)}
      <main>${settings ? `<div class="setwrap"><nav class="setnav" aria-label="ตั้งค่าระบบ">${P.NAV[2].items.map(([id, l, ic]) => `<a href="#b-${id}" ${id === cur ? 'aria-current="page"' : ""}>${icon(ic, 18)}${esc(l)}</a>`).join("")}</nav><div>${inner}</div></div>` : inner}</main>`;
  };

  const hero = (pg, page, title, lead, stats) => {
    // The dial carries the page's key figure (its first stat); the rest become meter gauges.
    const k = stats && stats[0];
    return `<section class="hero${stats ? "" : " hero-plain"}">
      ${k ? dial(k.tone, Math.round(k.fill * 100), k.value, k.label) : ""}
      <div class="ht">${pg.crumb ? `<a class="crumb" href="#b-${pg.crumb[0]}">${icon("left", 16)}${esc(pg.crumb[1])}</a>` : ""}<h1>${esc(title)}</h1>${lead ? `<p>${esc(lead)}</p>` : ""}
        ${k ? `<p class="knote">${state(k.tone, k.note)}</p>` : ""}
        ${pg.tabs ? `<nav class="ptabs">${pg.tabs.map(([id, l]) => `<a href="#b-${id}" ${id === page ? 'aria-current="page"' : ""}>${esc(l)}</a>`).join("")}</nav>` : ""}</div>
      ${stats ? `<div class="gauges">${stats.slice(1).map(gauge).join("")}</div>` : ""}
    </section>`;
  };

  const overview = () => {
    const n = P.MODULES.length;
    const okN = P.MODULES.filter((m) => m.tone === "ok").length;
    // Segmented dial: one arc per module, coloured by its state; unknown is hatched grey.
    const seg = 100 / n;
    const arcs = P.MODULES.map((m, i) => `<circle class="seg seg-${m.tone}" cx="100" cy="100" r="84" pathLength="100" stroke-dasharray="${seg - 1.6} ${100 - seg + 1.6}" stroke-dashoffset="${-(i * seg)}"/>`).join("");
    const labels = P.MODULES.map((m, i) => `<li class="lg-${m.tone}"><a href="#b-${m.id}"><span class="sw"></span>${esc(m.name)}</a></li>`).join("");
    return shell("overview", `
      <section class="ov">
        <div class="ov-dial"><svg viewBox="0 0 200 200" aria-label="สถานะ ${n} โมดูล: ปกติ ${okN}" role="img"><circle class="d-bg" cx="100" cy="100" r="84"/>${arcs}<circle class="sweep" cx="100" cy="100" r="66"/></svg>
          <div class="d-txt"><strong>${okN} / ${n}</strong><span>โมดูลปกติ</span><small>${P.NOW}</small></div></div>
        <ul class="ov-legend">${labels}</ul>
        <div class="queue"><h1>ต้องจัดการ ${P.ACTIONS.length} เรื่อง</h1><p class="sub">ด้านที่ไม่ทราบสถานะไม่ได้แปลว่าปกติ</p>
          <ol>${P.ACTIONS.map((a) => `<li class="q-${a.tone}"><a href="#b-${a.page}"><span class="qg">${P.GLYPH[a.tone]}</span><span class="qt"><strong>${esc(a.title)}</strong><small>${esc(a.why)}</small></span><span class="qa">${esc(a.time)}</span></a></li>`).join("")}</ol></div>
      </section>
      <div class="mods">${P.MODULES.map((m) => `<a class="mod m-${m.tone}" href="#b-${m.id}"><span class="mbar"></span>${ring(m.tone, m.fill, 38)}<span class="mt"><span class="ml">${esc(m.name)}</span><strong>${esc(m.value)}</strong><small>${esc(m.note)}</small></span></a>`).join("")}</div>`);
  };

  P.V.b = {
    name: "ห้องควบคุม (โหมดมืด)",
    render(page) {
      if (page === "overview") return overview();
      const pg = P.PAGES[page];
      return shell(page, `${hero(pg, page, pg.title, pg.lead, pg.stats)}
        ${pg.stale ? `<div class="stale-banner">${state("unknown", "ข้อมูลไม่เป็นปัจจุบัน")}<span>${esc(pg.stale)}</span></div>` : ""}
        ${pg.blocks.map((b) => board(b, "b")).join("")}`);
    },
    login: () => `
      <div class="login">
        <form class="login-card" onsubmit="event.preventDefault();location.hash='b-overview'">
          <div class="lc-radar" aria-hidden="true"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="56"/><circle cx="60" cy="60" r="38"/><circle cx="60" cy="60" r="20"/><path class="arm" d="M60 60 L60 4 A56 56 0 0 1 108 32 Z"/></svg></div>
          <h1>Waritchaphum Security</h1><p class="sub">โรงพยาบาลวาริชภูมิ · สำหรับเจ้าหน้าที่ที่ได้รับสิทธิ์</p>
          <a class="btn btn-wide pid" href="#b-overview">${icon("id", 20)} เข้าสู่ระบบด้วย Provider ID</a>
          <div class="or"><span>หรือ</span></div>
          <label class="fld"><span>ชื่อผู้ใช้</span><input autocomplete="username"></label>
          <label class="fld"><span>รหัสผ่าน</span><input type="password" autocomplete="current-password"></label>
          <button class="btn btn-wide ghost" type="submit">เข้าสู่ระบบด้วยบัญชี Portal</button>
        </form>
      </div>`,
  };
}
