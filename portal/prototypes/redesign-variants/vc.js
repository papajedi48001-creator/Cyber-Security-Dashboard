// PROTOTYPE — Variant C "แผงคู่": a slim icon rail plus a second column that lists every module
// with its live status light, so status is visible from any page. Stats become one ribbon,
// boards become open sections on white.
{
  const { esc, icon, state, ring } = P;
  const toneOf = (id) => (P.MODULES.find((m) => m.id === id) || {}).tone;

  const section = (b, v) => {
    if (b.type === "split") return `<div class="split">${b.blocks.map((x) => section(x, v)).join("")}</div>`;
    return `<section class="sec${b.stale ? " sec-stale" : ""}">
      <header class="bh"><h2>${icon(b.icon || "doc", 18)}${esc(b.title)}</h2>${b.meta ? `<span class="meta">${esc(b.meta)}</span>` : ""}${b.link ? `<a class="btn sm ghost" href="#" onclick="event.preventDefault();P.toast('ต้นแบบ: ${esc(b.link)}')">${esc(b.link)}</a>` : ""}</header>
      ${b.tabs ? `<div class="btabs">${b.tabs.map((t, i) => `<button type="button" class="${i ? "" : "on"}">${esc(t)}</button>`).join("")}</div>` : ""}
      <div class="bb">${P.bodyOf(b, v)}</div></section>`;
  };

  const ribbon = (stats) => `<div class="ribbon">${stats.map((s) => `<div class="rb rb-${s.tone}">${ring(s.tone, s.fill, 34)}<div><span class="sl">${esc(s.label)}</span><span class="sv">${esc(s.value)}</span><span class="sn">${esc(s.note)}</span></div></div>`).join("")}</div>`;

  const shell = (page, inner) => {
    const cur = P.navOf(page);
    const settings = P.NAV[2].items.some(([id]) => id === cur);
    const rail = [["overview", "ภาพรวม", "grid", !settings && cur === "overview"], ["incidents", "โมดูล", "shield", !settings && cur !== "overview" && cur !== null], ["set-modules", "ตั้งค่า", "gear", settings]];
    const col = settings
      ? `<h2>ตั้งค่าระบบ</h2>${P.NAV[2].items.map(([id, l, ic]) => `<a href="#c-${id}" ${id === cur ? 'aria-current="page"' : ""}>${icon(ic, 18)}<span>${esc(l)}</span></a>`).join("")}`
      : `<h2>โมดูล</h2><a href="#c-overview" ${cur === "overview" ? 'aria-current="page"' : ""}>${icon("grid", 18)}<span>ภาพรวม</span></a>${P.NAV[1].items.map(([id, l, ic]) => { const t = toneOf(id); return `<a href="#c-${id}" ${id === cur ? 'aria-current="page"' : ""}>${icon(ic, 18)}<span>${esc(l)}</span>${t ? `<i class="lt lt-${t}" role="img" aria-label="${P.TONE_WORD[t]}" title="${P.TONE_WORD[t]}"></i>` : ""}</a>`; }).join("")}`;
    return `<div class="shell">
      <nav class="irail" aria-label="หมวด">
        <a class="logo" href="#c-overview" title="Waritchaphum Security Dashboard">${icon("shield", 22)}</a>
        ${rail.map(([id, l, ic, on]) => `<a href="#c-${id}" ${on ? 'aria-current="page"' : ""}>${icon(ic, 22)}<span>${l}</span></a>`).join("")}
        <a class="me" href="#c-account" title="บัญชีของฉัน">AW</a>
        <a href="#c-login" title="ออกจากระบบ">${icon("out", 20)}<span>ออก</span></a>
      </nav>
      <aside class="col">${col}<p class="foot">Waritchaphum Security Dashboard<br>โรงพยาบาลวาริชภูมิ</p></aside>
      <main>${inner}</main>
    </div>`;
  };

  const head = (pg, page, title, lead, tone) => `
    <header class="ph">
      <div class="crumbs"><a href="#c-overview">หน้าแรก</a>${icon("chev", 14)}${pg.crumb ? `<a href="#c-${pg.crumb[0]}">${esc(pg.crumb[1])}</a>${icon("chev", 14)}` : pg.settings ? `<span>ตั้งค่าระบบ</span>${icon("chev", 14)}` : ""}<span>${esc(title)}</span><span class="asof">อัปเดต ${P.NOW}</span></div>
      <div class="pt"><h1>${esc(title)}</h1>${tone ? `<span class="pill pill-${tone}">${P.GLYPH[tone]} ${P.TONE_WORD[tone]}</span>` : ""}</div>
      ${lead ? `<p class="lead">${esc(lead)}</p>` : ""}
      ${pg.tabs ? `<nav class="ptabs">${pg.tabs.map(([id, l]) => `<a href="#c-${id}" ${id === page ? 'aria-current="page"' : ""}>${esc(l)}</a>`).join("")}</nav>` : ""}
    </header>`;

  const overview = () => {
    const groups = ["bad", "warn", "unknown"].map((t) => [t, P.ACTIONS.filter((a) => a.tone === t)]).filter(([, xs]) => xs.length);
    const okMods = P.MODULES.filter((m) => m.tone === "ok");
    return shell("overview", `${head({}, "overview", "ภาพรวม", "", null)}
      <div class="ov">
        <section class="todo"><h2 class="big">วันนี้มี ${P.ACTIONS.length} เรื่องที่ต้องดู</h2>
          ${groups.map(([t, xs]) => `<h3 class="gh gh-${t}">${P.GLYPH[t]} ${P.TONE_WORD[t]} · ${xs.length}</h3><ol class="cards">${xs.map((a) => `<li><a class="card card-${a.tone}" href="#c-${a.page}"><span class="age">${esc(a.time)}</span><span><strong>${esc(a.title)}</strong><small>${esc(a.why)}</small></span>${icon("chev", 18)}</a></li>`).join("")}</ol>`).join("")}
          <h3 class="gh gh-ok">✓ ปกติ · ${okMods.length}</h3><p class="okline">${okMods.map((m) => `<a href="#c-${m.id}">${esc(m.name)}</a>`).join("")}</p>
        </section>
        <aside class="health"><h2>สุขภาพโมดูล</h2>${P.MODULES.map((m) => `<a class="hm hm-${m.tone}" href="#c-${m.id}">${ring(m.tone, m.fill, 30)}<span><strong>${esc(m.name)}</strong><small>${esc(m.value)} · ${esc(m.note)}</small></span></a>`).join("")}
          <p class="hint">ลายเส้นสีเทา = ไม่ทราบสถานะ ไม่ใช่ปกติ</p></aside>
      </div>`);
  };

  P.V.c = {
    name: "แผงคู่ (เมนูไอคอน + รายการสถานะ)",
    render(page) {
      if (page === "overview") return overview();
      const pg = P.PAGES[page];
      const t = toneOf(page) || (pg.stats ? null : null);
      return shell(page, `${head(pg, page, pg.title, pg.lead, t)}
        ${pg.stale ? `<div class="stale-banner">${state("unknown", "ข้อมูลไม่เป็นปัจจุบัน")}<span>${esc(pg.stale)}</span></div>` : ""}
        ${pg.stats ? ribbon(pg.stats) : ""}
        ${pg.blocks.map((b) => section(b, "c")).join("")}`);
    },
    login: () => `
      <div class="login">
        <div class="login-box">
          <span class="logo">${icon("shield", 28)}</span>
          <h1>เข้าสู่ระบบ</h1><p class="lead">Waritchaphum Security Dashboard · โรงพยาบาลวาริชภูมิ</p>
          <a class="btn btn-wide pid" href="#c-overview">${icon("id", 20)} เข้าสู่ระบบด้วย Provider ID</a>
          <details><summary>ใช้บัญชีของ Portal แทน</summary>
            <form onsubmit="event.preventDefault();location.hash='c-overview'">
              <label class="fld"><span>ชื่อผู้ใช้</span><input autocomplete="username"></label>
              <label class="fld"><span>รหัสผ่าน</span><input type="password" autocomplete="current-password"></label>
              <button class="btn btn-wide ghost" type="submit">เข้าสู่ระบบ</button></form></details>
          <p class="fine">สำหรับเจ้าหน้าที่ที่ได้รับสิทธิ์เท่านั้น ทุกการเข้าใช้ถูกบันทึก</p>
        </div>
      </div>`,
  };
}
