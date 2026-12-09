// PROTOTYPE — hash router (#<variant>-<page>, e.g. #b-replica) and the floating variant switcher.
{
  const KEYS = ["a", "b", "c"];
  const root = document.getElementById("app");
  const bar = document.getElementById("switcher");

  const parse = () => {
    const h = location.hash.slice(1);
    const m = /^([abc])-(.+)$/.exec(h);
    if (!m) return { v: "a", page: "overview" };
    return { v: m[1], page: m[2] in P.PAGES || m[2] === "overview" || m[2] === "login" ? m[2] : "overview" };
  };

  const render = () => {
    const { v, page } = parse();
    const V = P.V[v];
    document.body.className = `v-${v}`;
    root.innerHTML = page === "login" ? V.login() : V.render(page);
    document.title = `${page === "login" ? "เข้าสู่ระบบ" : page === "overview" ? "ภาพรวม" : P.PAGES[page].title} · ต้นแบบ ${v.toUpperCase()}`;
    bar.querySelector(".sw-label").innerHTML = `<b>${v.toUpperCase()}</b> ${P.esc(V.name)}`;
    bar.querySelector(".sw-login").href = page === "login" ? `#${v}-overview` : `#${v}-login`;
    bar.querySelector(".sw-login").textContent = page === "login" ? "กลับเข้า Portal" : "ดูหน้าเข้าสู่ระบบ";
    if (V.after) V.after(page);
  };

  const go = (d) => {
    const { v, page } = parse();
    const next = KEYS[(KEYS.indexOf(v) + d + KEYS.length) % KEYS.length];
    location.hash = `${next}-${page}`;
  };

  bar.querySelector(".sw-prev").addEventListener("click", () => go(-1));
  bar.querySelector(".sw-next").addEventListener("click", () => go(1));
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t.closest && t.closest("input,textarea,select,[contenteditable]")) return;
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  });
  addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
  render();
}
