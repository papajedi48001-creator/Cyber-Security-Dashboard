// PROTOTYPE — Variant A "Replica ทุกหน้า": today's left rail, every page opens with the
// dark-teal ring cards and continues in headed boards with status lights, as on /replica.
{
  const { esc, icon, state, cell, ring } = P;

  // Block bodies, shared by all variants (each styles them differently).
  P.bodyOf = (b, v) => {
    switch (b.type) {
      case "table": return P.table(b, v) + (b.note ? `<p class="bnote">${esc(b.note)}</p>` : "");
      case "kv": return P.kv(b, v);
      case "form": return P.form(b);
      case "bars": return P.bars(b);
      case "timeline": return P.timeline(b);
      case "list": return P.list(b, v);
      case "note": return `<div class="empty st-bg-${b.tone}"><span class="pill pill-${b.tone}">${b.tone === "unknown" ? "รอข้อมูล" : esc(P.TONE_WORD[b.tone])}</span><p>${esc(b.text)}</p></div>`;
      case "rows": return `<div class="rows">${b.rows.map((r) => `
        <div class="row row-${r.tone}">
          <span class="led" aria-hidden="true"></span>
          <div class="rn"><strong>${esc(r.name)}</strong><small>${esc(r.sub)}</small></div>
          <div class="rc">${r.cells.filter(Boolean).map((c) => `<span>${esc(c)}</span>`).join("")}</div>
          <div class="rx">${r.extra ? cell(r.extra, v) : ""}</div>
          <div class="rs">${r.actions ? r.actions.map((a, i) => `<button class="btn ${i ? "ghost" : ""}" type="button" onclick="P.toast('ต้นแบบ: ยังไม่บันทึกจริง')">${esc(a)}</button>`).join("") : state(r.tone, r.status)}</div>
        </div>`).join("")}</div>`;
      case "flow": return `<div class="rows">${b.rows.map((r) => `
        <div class="row flow row-${r.tone}">
          <span class="led led-live" aria-hidden="true"></span>
          <div class="rn"><strong>${esc(r.name)}</strong><small>${esc(r.sub)}</small><small class="det">${esc(r.detail)}</small></div>
          <div class="pipe" aria-hidden="true"><span>master</span><i><b></b></i><span>replica</span></div>
          <div class="rc"><span>ล่าช้า <strong>${esc(r.lag)}</strong></span><span>ตรวจ ${esc(r.at)}</span></div>
          <div class="rs">${state(r.tone, r.status)}</div>
        </div>`).join("")}</div>`;
      default: return "";
    }
  };

  const board = (b, v) => {
    if (b.type === "split") return `<div class="split">${b.blocks.map((x) => board(x, v)).join("")}</div>`;
    return `<section class="board${b.stale ? " board-stale" : ""}">
      <header class="bh">${icon(b.icon || "doc", 20)}<h2>${esc(b.title)}</h2>${b.meta ? `<span class="meta">${esc(b.meta)}</span>` : ""}${b.link ? `<a class="blink" href="#" onclick="event.preventDefault();P.toast('ต้นแบบ: ${esc(b.link)}')">${esc(b.link)}</a>` : ""}</header>
      ${b.tabs ? `<div class="btabs">${b.tabs.map((t, i) => `<button type="button" class="${i ? "" : "on"}">${esc(t)}</button>`).join("")}</div>` : ""}
      <div class="bb">${P.bodyOf(b, v)}</div></section>`;
  };
  P.boardA = board;

  const stat = (s) => `<div class="sc sc-${s.tone}">${ring(s.tone, s.fill)}<div><span class="sl">${esc(s.label)}</span><span class="sv">${esc(s.value)}</span><span class="sn">${esc(s.note)}</span></div></div>`;

  const nav = (cur) => P.NAV.map((g) => `<div class="ng"><span>${esc(g.group)}</span>${g.items.map(([id, label, ic]) => `<a href="#a-${id}" ${id === cur ? 'aria-current="page"' : ""}>${icon(ic, 18)}<span>${esc(label)}</span></a>`).join("")}</div>`).join("");

  const shell = (page, inner) => `
    <div class="shell">
      <aside class="rail">
        <a class="brand" href="#a-overview"><span class="logo">${icon("shield", 22)}</span><span><strong>Waritchaphum Security Dashboard</strong><small>โรงพยาบาลวาริชภูมิ</small></span></a>
        <nav aria-label="เมนูหลัก">${nav(P.navOf(page))}</nav>
        <div class="who"><span class="av">AW</span><span><strong>Admin Waritchaphum</strong><small>Security Administrator</small></span>
          <a href="#a-account" title="บัญชีของฉัน">${icon("gear", 18)}</a><a href="#a-login" title="ออกจากระบบ">${icon("out", 18)}</a></div>
      </aside>
      <main>${inner}</main>
    </div>`;

  const head = (pg, title, lead) => `
    <header class="ph">
      <div>${pg.crumb ? `<a class="crumb" href="#a-${pg.crumb[0]}">${icon("left", 16)}${esc(pg.crumb[1])}</a>` : `<span class="crumb">${pg.settings ? "ตั้งค่าระบบ" : "โมดูล"}</span>`}
        <h1>${esc(title)}</h1>${lead ? `<p class="lead">${esc(lead)}</p>` : ""}</div>
      <div class="asof"><span class="dot"></span>ข้อมูล ณ ${P.NOW}</div>
    </header>`;

  const tabs = (pg, page) => pg.tabs ? `<nav class="ptabs">${pg.tabs.map(([id, l]) => `<a href="#a-${id}" ${id === page ? 'aria-current="page"' : ""}>${esc(l)}</a>`).join("")}</nav>` : "";

  const overview = () => {
    const c = (t) => P.MODULES.filter((m) => m.tone === t).length;
    const stats = [
      { label: "โมดูลทำงานปกติ", value: `${c("ok")} / ${P.MODULES.length}`, note: "จากที่เปิดใช้", tone: "ok", fill: c("ok") / P.MODULES.length },
      { label: "ต้องดำเนินการ", value: String(c("bad")), note: "Backup และพอร์ต", tone: "bad", fill: c("bad") / P.MODULES.length },
      { label: "ควรตรวจ", value: String(c("warn")), note: "Incident และแหล่ง Log", tone: "warn", fill: c("warn") / P.MODULES.length },
      { label: "ไม่ทราบสถานะ", value: String(c("unknown")), note: "ไม่ได้แปลว่าปกติ", tone: "unknown", fill: 0 },
    ];
    const actions = `<section class="board"><header class="bh">${icon("radar")}<h2>สิ่งที่ต้องทำตอนนี้</h2><span class="meta">เรียงจากเรื่องเร่งด่วน</span></header>
      <div class="bb"><div class="rows">${P.ACTIONS.map((a) => `<a class="row act row-${a.tone}" href="#a-${a.page}"><span class="led" aria-hidden="true"></span><div class="rn"><strong>${esc(a.title)}</strong><small>${esc(a.why)}</small></div><div class="rc"><span>ค้าง ${esc(a.time)}</span></div><div class="rs">${state(a.tone, P.TONE_WORD[a.tone])}</div></a>`).join("")}</div></div></section>`;
    const mods = `<h2 class="sect">ทุกโมดูล</h2><div class="mgrid">${P.MODULES.map((m) => `<a class="mod mod-${m.tone}" href="#a-${m.id}">${ring(m.tone, m.fill, 40)}<div><span class="ml">${esc(m.name)}</span><span class="mv">${state(m.tone, m.value)}</span><span class="mn">${esc(m.note)}</span></div></a>`).join("")}</div>`;
    return shell("overview", `${head({}, "ภาพรวม", "เรียงจากเรื่องที่ต้องดำเนินการก่อน ด้านที่ไม่ทราบสถานะแสดงเป็นลายเส้น เพราะข้อมูลขาดหายไม่ได้แปลว่าปกติ").replace('<span class="crumb">โมดูล</span>', '<span class="crumb">หน้าแรก</span>')}
      <div class="stats">${stats.map(stat).join("")}</div>${actions}${mods}`);
  };

  P.V.a = {
    name: "Replica ทุกหน้า",
    render(page) {
      if (page === "overview") return overview();
      const pg = P.PAGES[page];
      return shell(page, `${head(pg, pg.title, pg.lead)}${tabs(pg, page)}
        ${pg.stale ? `<div class="stale-banner">${state("unknown", "ข้อมูลไม่เป็นปัจจุบัน")}<span>${esc(pg.stale)}</span></div>` : ""}
        ${pg.stats ? `<div class="stats">${pg.stats.map(stat).join("")}</div>` : ""}
        ${pg.blocks.map((b) => board(b, "a")).join("")}`);
    },
    login: () => `
      <div class="login">
        <div class="login-art" aria-hidden="true">
          <div class="la-rings">${[1, 0.75, 0.5].map((f, i) => `<span style="--i:${i}"></span>`).join("")}</div>
          <p><strong>Waritchaphum Security Dashboard</strong>โรงพยาบาลวาริชภูมิ</p>
        </div>
        <form class="login-form" onsubmit="event.preventDefault();location.hash='a-overview'">
          <h1>เข้าสู่ระบบ</h1>
          <p class="lead">สำหรับเจ้าหน้าที่ที่ได้รับสิทธิ์เท่านั้น</p>
          <a class="btn btn-wide pid" href="#a-overview">${icon("id", 20)} เข้าสู่ระบบด้วย Provider ID</a>
          <div class="or"><span>หรือใช้บัญชีของ Portal</span></div>
          <label class="fld"><span>ชื่อผู้ใช้</span><input autocomplete="username"></label>
          <label class="fld"><span>รหัสผ่าน</span><input type="password" autocomplete="current-password"></label>
          <button class="btn btn-wide ghost" type="submit">เข้าสู่ระบบ</button>
        </form>
      </div>`,
  };
}
