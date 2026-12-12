// 알림: 체결(진입·청산), 손절·익절가 근접/도달, 청산가 근접, AI 진입 신호, 급등락, 프로그램 오류.
// 화면 오른쪽 위에 카드로 나타났다가 10초 뒤 자동으로 사라집니다(마우스를 올리면 잠시 멈춤).
(() => {
  const DUR = 10000;
  const KINDS = {
    fill: "체결 (진입·청산)", sl: "손절가 근접·도달", tp: "익절가 근접·도달", liq: "청산가 근접",
    ai: "AI 진입 신호", move: "급등락 (1분 1% 이상)", whale: "고래 큰 체결 (보고 있는 코인)", err: "프로그램 오류",
  };
  const cfg = Object.assign({ on: true, sound: true, kinds: Object.fromEntries(Object.keys(KINDS).map((k) => [k, true])) }, JSON.parse(localStorage.getItem("alarmCfg") || "{}"));
  const saveCfg = () => localStorage.setItem("alarmCfg", JSON.stringify(cfg));
  const hist = JSON.parse(localStorage.getItem("alarmHist") || "[]");
  const last = {}; // 같은 알림 반복 방지: key → 시각
  const A = { lastTrade: null, aiSide: {}, px: {}, pxHist: {}, lastErr: null, unread: 0 };

  const stack = document.createElement("div");
  stack.className = "alarm-stack"; stack.setAttribute("aria-live", "polite");
  document.body.appendChild(stack);

  // 알림음 (짧은 두 번 '띵')
  let ac;
  function beep(level) {
    if (!cfg.sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const tones = level === "danger" ? [880, 660, 880] : level === "warn" ? [740, 740] : [660, 990];
      tones.forEach((f, i) => {
        const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.16;
        o.frequency.value = f; o.type = "sine";
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.15);
      });
    } catch {}
  }

  // level: info | good | warn | danger
  function notify({ kind, key, level = "info", title, body, sym, cooldown = 300000 }) {
    if (!cfg.on || (kind && cfg.kinds[kind] === false)) return;
    const k = key || kind + title;
    if (last[k] && Date.now() - last[k] < cooldown) return;
    last[k] = Date.now();
    hist.unshift({ ts: Date.now(), level, title, body, sym });
    hist.length = Math.min(hist.length, 100);
    localStorage.setItem("alarmHist", JSON.stringify(hist));
    A.unread++; badge();
    const el = document.createElement("div");
    el.className = `alarm ${level}`;
    el.innerHTML = `<div class="al-ic">${{ good: "✓", warn: "!", danger: "⚠", info: "i" }[level] || "i"}</div>
      <div class="al-tx"><b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ""}</div>
      <button class="al-x" aria-label="닫기">×</button><i class="al-bar"></i>`;
    stack.prepend(el);
    while (stack.children.length > 5) stack.lastChild.remove();
    beep(level);
    let left = DUR, t0 = Date.now(), timer;
    const bar = el.querySelector(".al-bar");
    const close = () => { clearTimeout(timer); el.classList.add("out"); setTimeout(() => el.remove(), 400); };
    const run = () => { t0 = Date.now(); bar.style.transition = `transform ${left}ms linear`; bar.style.transform = "scaleX(0)"; timer = setTimeout(close, left); };
    requestAnimationFrame(() => { el.classList.add("in"); requestAnimationFrame(run); });
    el.onmouseenter = () => { clearTimeout(timer); left -= Date.now() - t0; const w = getComputedStyle(bar).transform; bar.style.transition = "none"; bar.style.transform = w; };
    el.onmouseleave = () => run();
    el.querySelector(".al-x").onclick = (e) => { e.stopPropagation(); close(); };
    if (sym) el.onclick = () => { location.hash = "chart"; setTimeout(() => window.Trade?.select?.(sym), 300); close(); };
  }
  window.notify = notify;

  // ------------------------------------------------------------ 종 아이콘: 알림 기록 · 설정
  function badge() { const b = document.querySelector("#alarmBtn .al-n"); if (b) { b.textContent = A.unread > 9 ? "9+" : A.unread; b.hidden = !A.unread; } }
  function openPanel() {
    A.unread = 0; badge();
    const body = modal("알림", `
      <div class="al-cfg">
        <label class="chk"><input type="checkbox" id="alOn" ${cfg.on ? "checked" : ""}> 알림 켜기</label>
        <label class="chk"><input type="checkbox" id="alSnd" ${cfg.sound ? "checked" : ""}> 알림음</label>
        <button class="btn ghost sm" id="alTest">알림 미리보기</button>
      </div>
      <div class="al-kinds">${Object.entries(KINDS).map(([k, v]) => `<label class="chk"><input type="checkbox" data-k="${k}" ${cfg.kinds[k] !== false ? "checked" : ""}> ${v}</label>`).join("")}</div>
      <div class="hint">알림은 10초 뒤 저절로 사라져요. 마우스를 올리면 멈추고, 코인 알림을 누르면 그 차트로 가요. 프로그램 창이 켜져 있을 때만 울려요.</div>
      <h3 style="margin:14px 0 6px">최근 알림 <button class="btn ghost sm" id="alClr" style="float:right">기록 지우기</button></h3>
      <div class="al-hist">${hist.length ? hist.map((h) => `<div class="${h.level}"><span class="muted">${new Date(h.ts).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span><b>${esc(h.title)}</b><span>${esc(h.body || "")}</span></div>`).join("") : '<div class="muted small">아직 알림이 없어요.</div>'}</div>`);
    body.querySelector("#alOn").onchange = (e) => { cfg.on = e.target.checked; saveCfg(); };
    body.querySelector("#alSnd").onchange = (e) => { cfg.sound = e.target.checked; saveCfg(); };
    body.querySelectorAll("[data-k]").forEach((c) => (c.onchange = () => { cfg.kinds[c.dataset.k] = c.checked; saveCfg(); }));
    body.querySelector("#alTest").onclick = () => notify({ key: "test" + Date.now(), level: "good", title: "알림 미리보기", body: "이렇게 오른쪽 위에 나타났다가 10초 뒤 사라져요." });
    body.querySelector("#alClr").onclick = () => { hist.length = 0; localStorage.setItem("alarmHist", "[]"); closeModal(); };
  }
  const btn = document.createElement("button");
  btn.className = "btn ghost bell"; btn.id = "alarmBtn"; btn.title = "알림";
  btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span class="al-n" hidden></span>`;
  btn.onclick = openPanel;
  document.querySelector("#btnFunds")?.before(btn);

  // ------------------------------------------------------------ 감시
  const fmtP = (v) => (v == null ? "-" : v.toLocaleString("ko-KR", { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 8 }));
  const pctTo = (a, b) => ((b / a - 1) * 100).toFixed(2) + "%";

  async function checkTrades() {
    const list = await api("/trades?limit=10").catch(() => null); if (!list) return;
    const maxId = list.reduce((m, t) => Math.max(m, t.id), 0);
    if (A.lastTrade == null) { A.lastTrade = maxId; return; } // 처음 켤 때 예전 기록은 알리지 않음
    for (const t of list.filter((x) => x.id > A.lastTrade).reverse()) {
      const name = t.strategy === "tracked" ? "직접 입력" : S.strategies[t.strategy]?.name || t.strategy;
      if (t.side === "buy") notify({ kind: "fill", key: "t" + t.id, level: "info", sym: t.symbol, title: `${coin(t.symbol)} 진입 체결`, body: `${fmtP(t.price)} · ${qty(t.qty)}개 · ${name}` });
      else notify({ kind: "fill", key: "t" + t.id, level: t.pnl >= 0 ? "good" : "danger", sym: t.symbol, title: `${coin(t.symbol)} ${t.side === "close" ? "청산 기록" : "청산 체결"} ${t.pnl != null ? signed(t.pnl, (v) => won(v)) : ""}`, body: `${fmtP(t.price)} · ${t.reason || name}` });
    }
    A.lastTrade = Math.max(A.lastTrade, maxId);
  }

  // 손절·익절·청산가 감시: 남은 거리가 가까우면 '주의', 넘으면 '도달'
  function watchPos(p) {
    const { sym, dir, entry, sl, tp, liq, label, px } = p; if (!px) return;
    const id = label + sym + entry;
    if (sl) {
      const hit = dir > 0 ? px <= sl : px >= sl, dist = Math.abs(px - sl) / Math.abs(entry - sl || 1);
      if (hit) notify({ kind: "sl", key: "slhit" + id, level: "danger", sym, title: `${coin(sym)} 손절가 도달`, body: `${label} · 현재 ${fmtP(px)} / 손절 ${fmtP(sl)}${p.tracked ? " · 거래소에서 정리하세요" : ""}`, cooldown: 600000 });
      else if (dist < 0.3) notify({ kind: "sl", key: "slnear" + id, level: "warn", sym, title: `${coin(sym)} 손절가 근접`, body: `${label} · 손절까지 ${pctTo(px, sl)} (현재 ${fmtP(px)})`, cooldown: 600000 });
    }
    if (tp) {
      const hit = dir > 0 ? px >= tp : px <= tp, dist = Math.abs(tp - px) / Math.abs(tp - entry || 1);
      if (hit) notify({ kind: "tp", key: "tphit" + id, level: "good", sym, title: `${coin(sym)} 익절가 도달`, body: `${label} · 현재 ${fmtP(px)} / 익절 ${fmtP(tp)}${p.tracked ? " · 거래소에서 이익 실현하세요" : ""}`, cooldown: 600000 });
      else if (dist < 0.2) notify({ kind: "tp", key: "tpnear" + id, level: "info", sym, title: `${coin(sym)} 익절가 근접`, body: `${label} · 익절까지 ${pctTo(px, tp)}`, cooldown: 600000 });
    }
    if (liq) {
      const d = ((px - liq) / px) * 100 * dir;
      if (d < 3) notify({ kind: "liq", key: "liq" + id, level: "danger", sym, title: `${coin(sym)} 청산가 근접!`, body: `${label} · 예상 청산가 ${fmtP(liq)}까지 ${Math.max(0, d).toFixed(2)}% 남음`, cooldown: 300000 });
    }
  }

  async function checkPositions() {
    const [pf, tr, top] = await Promise.all([api("/portfolio").catch(() => null), api("/tracked").catch(() => []), api("/market/top?n=300").catch(() => [])]);
    const px = Object.fromEntries(top.map((t) => [t.symbol, t.close]));
    const st = S.status || {}, lin = st.venue === "bybit-linear", lev = st.leverage || 1;
    for (const c of pf?.coins || []) {
      if (!c.qty || !c.avg_price) continue;
      const a = (S.autos || []).find((x) => x.symbol === c.symbol), dir = c.qty > 0 ? 1 : -1;
      const sl = a?.strategy === "manual" ? a.params.sl_price : a && a.strategy !== "grid" ? c.avg_price * (1 - dir * st.stop_loss_pct / 100) : 0;
      const tp = a?.strategy === "manual" ? a.params.tp_price : a && a.strategy !== "grid" ? c.avg_price * (1 + dir * st.take_profit_pct / 100) : 0;
      watchPos({ sym: c.symbol, dir, entry: c.avg_price, sl, tp, liq: lin && lev > 1 ? c.avg_price * (1 - dir / lev + dir * 0.005) : 0, label: `${dir > 0 ? "롱" : "숏"}${lin ? " " + lev + "x" : ""}`, px: px[c.symbol] || c.price });
    }
    for (const t of tr) {
      const dir = t.side === "short" ? -1 : 1;
      watchPos({ sym: t.symbol, dir, entry: t.entry, sl: t.sl, tp: t.tp, liq: t.lev > 1 ? t.entry * (1 - dir / t.lev + dir * 0.005) : 0, label: `직접 입력 ${dir > 0 ? "롱" : "숏"} ${t.lev}x`, px: px[t.symbol], tracked: true });
    }
    // 급등락: 보유·관심 코인이 1분 사이 1% 이상 움직이면
    const watch = new Set([...(pf?.coins || []).map((c) => c.symbol), ...tr.map((t) => t.symbol), window.Trade?.sym].filter(Boolean));
    const now = Date.now();
    for (const s of watch) {
      const p = px[s]; if (!p) continue;
      const h = (A.pxHist[s] = (A.pxHist[s] || []).filter((x) => now - x[0] < 65000)); h.push([now, p]);
      const old = h.find((x) => now - x[0] >= 55000);
      if (old) {
        const ch = (p / old[1] - 1) * 100;
        if (Math.abs(ch) >= 1) notify({ kind: "move", key: "mv" + s + Math.sign(ch), level: "warn", sym: s, title: `${coin(s)} 1분 사이 ${ch > 0 ? "급등" : "급락"} ${ch > 0 ? "+" : ""}${ch.toFixed(2)}%`, body: `${fmtP(old[1])} → ${fmtP(p)}`, cooldown: 180000 });
      }
    }
  }

  // AI 진입 신호: 지금 보는 코인·보유 코인의 AI 판단이 롱/숏으로 바뀌면 알림
  async function checkAI() {
    const syms = new Set([window.Trade?.sym, ...(S.portfolio?.coins || []).filter((c) => c.qty).map((c) => c.symbol)].filter(Boolean));
    for (const s of [...syms].slice(0, 5)) {
      const a = await api(`/ai?symbol=${encodeURIComponent(s)}`).catch(() => null); if (!a) continue;
      const prev = A.aiSide[s]; A.aiSide[s] = a.side;
      if (prev === undefined && a.side === "wait") continue;
      if (a.side !== prev && a.side !== "wait" && a.confidence >= 45) {
        const pl = a.plan || {};
        notify({ kind: "ai", key: "ai" + s + a.side, level: a.side === "long" ? "good" : "danger", sym: s, title: `${coin(s)} AI 진입 신호: ${a.side === "long" ? "롱" : "숏"} (신뢰도 ${a.confidence.toFixed(0)}%)`, body: `진입 ${fmtP(pl.entry)} · 손절 ${fmtP(pl.sl)} · 익절 ${fmtP(pl.tp1)}`, cooldown: 1800000 });
      } else if (prev && prev !== "wait" && a.side === "wait") {
        notify({ kind: "ai", key: "aiw" + s, level: "info", sym: s, title: `${coin(s)} AI: 관망으로 바뀜`, body: "뚜렷한 우위가 사라졌어요. 신규 진입은 기다려 보세요.", cooldown: 1800000 });
      }
    }
  }

  function checkStatus() {
    const s = S.status; if (!s) return;
    const e = s.last_error || s.broker_error || "";
    if (e && e !== A.lastErr) notify({ kind: "err", key: "err" + e, level: "danger", title: "프로그램 오류", body: e, cooldown: 600000 });
    A.lastErr = e;
  }

  const safe = (f) => () => f().catch?.(() => {});
  const start = () => {
    if (!S.status) return setTimeout(start, 500);
    checkTrades(); checkPositions();
    setInterval(safe(checkTrades), 3000);
    setInterval(safe(checkPositions), 5000);
    setInterval(checkStatus, 5000);
    setTimeout(safe(checkAI), 8000); setInterval(safe(checkAI), 60000);
  };
  start();
})();
