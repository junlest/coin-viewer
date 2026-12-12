// 웹 버전(아이폰·GitHub Pages): 서버 대신 브라우저 안의 프로그램(app.wasm)이 /api 요청을 처리합니다.
(function () {
  window.COIN_WEB = true;
  document.documentElement.classList.add("web");
  let ready;
  const readyP = new Promise((r) => (ready = r));
  window.goReady = () => { ready(); const b = document.getElementById("boot"); if (b) { b.classList.add("done"); setTimeout(() => b.remove(), 400); } };
  const orig = window.fetch.bind(window);
  window.fetch = async (url, opts = {}) => {
    const u = typeof url === "string" ? url : url.url;
    if (u.startsWith("/api")) {
      await readyP;
      const r = await window.goApi((opts.method || "GET").toUpperCase(), u, typeof opts.body === "string" ? opts.body : "");
      return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: { "Content-Type": r.type || "application/json" } });
    }
    return orig(url, opts);
  };
  const go = new Go();
  const src = "app.wasm?v=202612121539";
  const load = WebAssembly.instantiateStreaming
    ? WebAssembly.instantiateStreaming(orig(src), go.importObject).catch(() => orig(src).then((r) => r.arrayBuffer()).then((b) => WebAssembly.instantiate(b, go.importObject)))
    : orig(src).then((r) => r.arrayBuffer()).then((b) => WebAssembly.instantiate(b, go.importObject));
  load.then((r) => go.run(r.instance)).catch((e) => {
    const b = document.getElementById("boot");
    if (b) b.querySelector(".boot-s").textContent = "불러오지 못했어요. 새로 고침해 주세요. (" + e + ")";
  });
})();
