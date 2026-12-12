// 왼쪽 메뉴: 자동매매 / 자금 분석 / 실시간 차트
(() => {
  const UP = "#2ebd85", DOWN = "#f6465d";
  const VIEWS = ["dash", "money", "chart"];
  let current = "dash", moneyTimer = null;

  // ------------------------------------------------------------ 화면 전환
  function show(v) {
    if (!VIEWS.includes(v)) v = "dash";
    current = v;
    VIEWS.forEach((x) => ($("#view-" + x).hidden = x !== v));
    document.querySelectorAll(".sidebar a").forEach((a) => a.classList.toggle("on", a.dataset.view === v));
    clearInterval(moneyTimer);
    document.body.classList.toggle("on-trade", v === "chart");
    if (v === "chart") window.Trade?.enter(); else window.Trade?.leave();
    if (v === "money") { loadMoney(); moneyTimer = setInterval(loadMoney, 15000); }
    if (v === "dash") loadReport(true);
  }
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));

  window.showView = show;
  // 윗줄 높이(창 크기·배율에 따라 달라짐)에 맞춰 화면 높이를 계산 → 바깥 스크롤바가 생기지 않게
  const topH = () => document.documentElement.style.setProperty("--topH", ($(".topbar")?.offsetHeight || 57) + "px");
  topH(); window.addEventListener("resize", topH); setTimeout(topH, 500);
  // 통화·자금이 바뀌면 지금 화면을 다시 그립니다.
  window.reRender = () => { if (current === "money") loadMoney(); if (current === "dash") loadReport(true); if (current === "chart") window.Trade?.rerender(); };
  const tipEl = $("#tip");
  function tip(e, html) { tipEl.innerHTML = html; tipEl.style.left = e.clientX + 12 + "px"; tipEl.style.top = e.clientY - 40 + "px"; tipEl.hidden = false; }
  const untip = () => (tipEl.hidden = true);
  const day = (ms) => new Date(ms).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

  // ------------------------------------------------------------ 자금 분석
  async function loadMoney() {
    let a, p;
    try { [a, p] = await Promise.all([api("/analysis"), api("/portfolio").catch(() => null)]); }
    catch (e) { $("#moneyBody").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    const unreal = p ? p.total_pnl : 0;
    const total = p ? p.total_value : null;
    const ret = a.is_paper && total ? (total / a.start_capital - 1) * 100 : null;
    $("#moneySub").textContent = `${({ korbit: "코빗", "bybit-spot": "바이비트 현물", "bybit-linear": "바이비트 USDT 선물" })[S.status?.venue] || ""} · ${a.is_paper ? "모의매매" : "실거래"} 기준`;
    const net = a.realized + unreal;
    const tiles = [
      ["순손익 (실현 + 평가)", `<span class="${cls(net)}">${signed(net, (v) => won(v, 0))}</span>`, `실현 ${signed(a.realized, (v) => won(v, 0))} · 평가 ${signed(unreal, (v) => won(v, 0))}`],
      ["총 자산", total != null ? won(total, 0) : "-", ret != null ? `시작 ${won(a.start_capital, 0)} 대비 <span class="${cls(ret)}">${pct(ret)}</span>` : "보유 현금 + 코인 평가액"],
      ["승률", `${a.win_rate.toFixed(1)}%`, `이익 ${a.wins}회 · 손실 ${a.losses}회`],
      ["수익 팩터", a.losses ? a.profit_factor.toFixed(2) : a.wins ? "손실 없음" : "-", "총 이익 ÷ 총 손실 (1보다 크면 이득)"],
      ["낸 수수료", won(a.fees, 0), `매수 ${a.buys}회 · 매도 ${a.sells}회`],
    ];
    const coinRows = Object.entries(a.by_coin).sort((x, y) => y[1].pnl - x[1].pnl);
    const stratRows = Object.entries(a.by_strategy).sort((x, y) => y[1].pnl - x[1].pnl);
    const hb = (rows, name) => {
      if (!rows.length) return `<div class="muted small">아직 매도 기록이 없어요.</div>`;
      const m = Math.max(...rows.map(([, v]) => Math.abs(v.pnl)), 1e-9);
      return rows.map(([k, v]) => {
        const w = (Math.abs(v.pnl) / m) * 50;
        return `<div class="hbar" data-t="${esc(name(k))} · ${v.trades}회 · 승률 ${((v.wins / v.trades) * 100).toFixed(0)}%"><span>${esc(name(k))}</span>
          <div class="track"><div class="mid"></div><div class="fill" style="${v.pnl >= 0 ? `left:50%;width:${w}%;background:${UP}` : `right:50%;width:${w}%;background:${DOWN}`}"></div></div>
          <span class="val num ${cls(v.pnl)}">${signed(v.pnl, (x) => won(x, 0))}</span></div>`;
      }).join("");
    };
    // 보유 비중
    let alloc = "";
    if (p && p.total_value > 0) {
      const parts = [["현금", p.cash, "#5b6474"], ...p.coins.filter((c) => c.value > 0).map((c, i) => [coin(c.symbol), c.value, ["#4f8cff", "#2fbf71", "#e5a93a", "#b07cf0", "#3fc1c9", "#f08a5d"][i % 6]])];
      const sum = parts.reduce((s, x) => s + x[1], 0);
      alloc = `<div class="stack">${parts.map(([n, v, col]) => `<div style="flex:${v};background:${col}" data-t="${esc(n)} ${won(v, 0)} (${((v / sum) * 100).toFixed(1)}%)"></div>`).join("")}</div>
        <div class="legend">${parts.map(([n, v, col]) => `<span><i style="background:${col}"></i>${esc(n)} ${((v / sum) * 100).toFixed(1)}%</span>`).join("")}</div>`;
    }
    $("#moneyBody").innerHTML = `
      <div class="tiles">${tiles.map(([l, v, s]) => `<div class="tile"><div class="l">${l}</div><div class="v num">${v}</div><div class="s">${s}</div></div>`).join("")}</div>
      <div class="grid2">
        <div class="box"><h3>누적 실현 손익</h3><div class="sub">매도할 때마다 쌓인 순익(수수료 뺀 값)</div><div id="curveBox"></div></div>
        <div class="box"><h3>보유 비중</h3><div class="sub">지금 자산이 어디에 들어가 있는지</div>${alloc || '<div class="muted small">-</div>'}
          <h3 style="margin-top:18px">이익과 손실</h3>
          <div class="statlist num">
            <span>총 이익</span><span class="up">${signed(a.gross_win, (v) => won(v, 0))}</span>
            <span>총 손실</span><span class="down">${signed(a.gross_loss, (v) => won(v, 0))}</span>
            <span>평균 이익 / 평균 손실</span><span>${won(a.avg_win, 0)} / ${won(a.avg_loss, 0)}</span>
            <span>가장 큰 이익</span><span class="up">${signed(a.best, (v) => won(v, 0))}</span>
            <span>가장 큰 손실</span><span class="down">${signed(a.worst, (v) => won(v, 0))}</span>
            <span>최대 연속 손실</span><span>${a.max_loss_streak}회</span>
            <span>최대 낙폭 (실현 기준)</span><span class="down">${won(a.max_drawdown ? -a.max_drawdown : 0, 0)}</span>
          </div></div>
      </div>
      <div class="box" style="margin-bottom:14px"><h3>최근 30일 일별 손익</h3><div class="sub">초록 = 이익, 빨강 = 손실 (매도한 날 기준)</div><div id="daysBox"></div></div>
      <div class="grid2">
        <div class="box"><h3>코인별 실현 손익</h3>${hb(coinRows, coin)}</div>
        <div class="box"><h3>전략별 실현 손익</h3>${hb(stratRows, (k) => S.strategies[k]?.name || k)}</div>
      </div>`;
    drawCurve(a);
    drawDays(a.daily);
    $("#moneyBody").querySelectorAll("[data-t]").forEach((el) => { el.onmousemove = (e) => tip(e, esc(el.dataset.t)); el.onmouseleave = untip; });
  }

  function drawCurve(a) {
    const box = $("#curveBox");
    const pts = a.curve;
    if (pts.length < 1) { box.innerHTML = `<div class="muted small" style="padding:40px 0;text-align:center">아직 매도 기록이 없어요. 자동매매가 한 번 사고팔면 여기에 그려져요.</div>`; return; }
    const data = [[pts[0][0] - 1, 0], ...pts];
    const W = box.clientWidth || 600, H = 220, P = { l: 8, r: 70, t: 10, b: 20 };
    const xs = data.map((d) => d[0]), ys = data.map((d) => d[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys), ys_ = y1 - y0 || 1;
    const X = (x) => P.l + ((x - x0) / (x1 - x0 || 1)) * (W - P.l - P.r), Y = (y) => P.t + (1 - (y - y0) / ys_) * (H - P.t - P.b);
    const line = data.map((d, i) => `${i ? "L" : "M"}${X(d[0]).toFixed(1)},${Y(d[1]).toFixed(1)}`).join("");
    const last = data[data.length - 1][1], col = last >= 0 ? UP : DOWN;
    box.innerHTML = `<svg class="curve" viewBox="0 0 ${W} ${H}">
      <line x1="${P.l}" x2="${W - P.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/>
      <path d="${line}L${X(x1)},${Y(0)}L${X(x0)},${Y(0)}Z" fill="${col}" opacity=".08"/>
      <path d="${line}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="${X(x1)}" cy="${Y(last)}" r="4" fill="${col}" stroke="var(--panel)" stroke-width="2"/>
      <text x="${W - P.r + 8}" y="${Y(last) + 4}" fill="var(--text)" font-size="12">${esc(signed(last, (v) => won(v, 0)))}</text>
      <text x="${W - P.r + 8}" y="${Y(0) + 4}" fill="var(--muted)" font-size="11">0</text>
      <line class="xh" y1="${P.t}" y2="${H - P.b}" stroke="var(--muted)" visibility="hidden"/>
      <rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg>`;
    const svg = box.querySelector("svg"), xh = svg.querySelector(".xh");
    svg.onmousemove = (e) => {
      const r = svg.getBoundingClientRect(), mx = ((e.clientX - r.left) / r.width) * W;
      let best = 0; data.forEach((d, i) => { if (Math.abs(X(d[0]) - mx) < Math.abs(X(data[best][0]) - mx)) best = i; });
      const d = data[best];
      xh.setAttribute("x1", X(d[0])); xh.setAttribute("x2", X(d[0])); xh.setAttribute("visibility", "visible");
      tip(e, `${best ? day(d[0]) : "시작"}<br><b>${esc(signed(d[1], (v) => won(v, 0)))}</b>`);
    };
    svg.onmouseleave = () => { xh.setAttribute("visibility", "hidden"); untip(); };
  }

  function drawDays(daily, sel = "#daysBox") {
    const m = Math.max(...daily.map((d) => Math.abs(d.pnl)), 1e-9);
    const has = daily.some((d) => d.pnl !== 0);
    const posMax = Math.max(0, ...daily.map((d) => d.pnl)), negMax = Math.max(0, ...daily.map((d) => -d.pnl));
    const zero = has ? (posMax / (posMax + negMax || 1)) * 100 : 50;
    $(sel).innerHTML = `<div class="days"><div class="zero" style="top:${zero}%"></div>${daily.map((d) => {
      const h = (Math.abs(d.pnl) / m) * (d.pnl >= 0 ? zero : 100 - zero);
      const style = d.pnl >= 0 ? `bottom:${100 - zero}%;height:${h}%;background:${UP}` : `top:${zero}%;height:${h}%;background:${DOWN}`;
      return `<div class="d" data-t="${d.date} · ${d.trades}회 매도 · ${esc(signed(d.pnl, (v) => won(v, 0)))}"><div class="b" style="${d.pnl ? style : ""}"></div></div>`;
    }).join("")}</div><div class="days-axis"><span>${daily[0].date.slice(5)}</span><span>${daily[15].date.slice(5)}</span><span>오늘</span></div>`;
  }


  // ------------------------------------------------------------ 자동매매 화면: 30일 리포트
  const CAT = ["#338ced", "#e76624", "#00a888", "#d28e05", "#9887ef", "#e24d8b"];
  let repAt = 0;
  function donut(parts, center, sub) {
    // parts: [[이름, 값, 색, 설명]]
    const tot = parts.reduce((t, p) => t + p[1], 0);
    const R = 52, r = 34, C = 64;
    if (!tot) return `<svg viewBox="0 0 128 128" class="donut"><circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="var(--line)" stroke-width="${R - r}"/><text x="${C}" y="${C + 4}" text-anchor="middle" fill="var(--muted)" font-size="12">기록 없음</text></svg>`;
    let a0 = -Math.PI / 2, segs = "";
    const gap = parts.filter((p) => p[1] > 0).length > 1 ? 0.03 : 0;
    parts.forEach(([n, v, col, d]) => {
      if (v <= 0) return;
      let a1 = a0 + (v / tot) * Math.PI * 2;
      const s0 = a0 + gap / 2, s1 = Math.max(s0 + 0.001, a1 - gap / 2);
      const big = s1 - s0 > Math.PI ? 1 : 0;
      const pt = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(2)},${(C + rad * Math.sin(a)).toFixed(2)}`;
      const path = v === tot ? `M${C - R},${C}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0M${C - r},${C}a${r},${r} 0 1,1 ${2 * r},0a${r},${r} 0 1,1 ${-2 * r},0`
        : `M${pt(R, s0)}A${R},${R} 0 ${big},1 ${pt(R, s1)}L${pt(r, s1)}A${r},${r} 0 ${big},0 ${pt(r, s0)}Z`;
      segs += `<path d="${path}" fill="${col}" fill-rule="evenodd" data-t="${esc(n)} · ${((v / tot) * 100).toFixed(1)}%${d ? " · " + esc(d) : ""}"/>`;
      a0 = a1;
    });
    return `<svg viewBox="0 0 128 128" class="donut">${segs}<text x="${C}" y="${C + 2}" text-anchor="middle" fill="var(--text)" font-size="17" font-weight="700">${esc(center)}</text><text x="${C}" y="${C + 18}" text-anchor="middle" fill="var(--muted)" font-size="10">${esc(sub)}</text></svg>`;
  }
  function legend(parts) {
    const tot = parts.reduce((t, p) => t + p[1], 0) || 1;
    return `<div class="d-leg">${parts.map(([n, v, col, d]) => `<div><i style="background:${col}"></i><span>${esc(n)}</span><b class="num">${((v / tot) * 100).toFixed(0)}%</b>${d ? `<em class="num">${esc(d)}</em>` : ""}</div>`).join("")}</div>`;
  }
  function topN(obj, key, label) {
    const rows = Object.entries(obj || {}).map(([k, v]) => [k, v]).sort((a, b) => b[1][key] - a[1][key]);
    const head = rows.slice(0, 5), rest = rows.slice(5);
    const out = head.map(([k, v], i) => [label(k), v[key], CAT[i], signed(v.pnl, (x) => won(x, 0))]);
    if (rest.length) out.push(["기타", rest.reduce((t, r) => t + r[1][key], 0), "#5b6474", signed(rest.reduce((t, r) => t + r[1].pnl, 0), (x) => won(x, 0))]);
    return out;
  }
  async function loadReport(force) {
    if (!force && Date.now() - repAt < 25000) return;
    repAt = Date.now();
    let a;
    try { a = await api("/analysis?days=30"); } catch (e) { $("#repBody").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    const p = S.portfolio;
    const ret = a.start_capital ? (a.realized / a.start_capital) * 100 : 0;
    $("#repSub").textContent = `최근 30일 · ${({ korbit: "코빗", "bybit-spot": "바이비트 현물", "bybit-linear": "바이비트 USDT 선물" })[S.status?.venue] || ""} · ${a.is_paper ? "모의매매" : "실거래"}`;
    const kpi = [
      ["실현 손익", `<span class="${cls(a.realized)}">${signed(a.realized, (v) => won(v, 0))}</span>`, `시작 자금 대비 <span class="${cls(ret)}">${pct(ret)}</span>`],
      ["승률", `${a.win_rate.toFixed(0)}%`, `${a.wins}승 ${a.losses}패`],
      ["매매 횟수", `${a.buys + a.sells}회`, `매수 ${a.buys} · 매도 ${a.sells}`],
      ["손익비", a.profit_factor ? a.profit_factor.toFixed(2) : "-", "총 이익 ÷ 총 손실"],
      ["최대 낙폭", `<span class="down">${won(a.max_drawdown ? -a.max_drawdown : 0, 0)}</span>`, `최대 연속 손실 ${a.max_loss_streak}회`],
      ["낸 수수료", won(a.fees, 0), "매수·매도 합계"],
    ];
    const wl = [["이익 매도", a.wins, UP, signed(a.gross_win, (v) => won(v, 0))], ["손실 매도", a.losses, DOWN, signed(a.gross_loss, (v) => won(v, 0))]];
    const byCoin = topN(a.by_coin, "trades", coin);
    const byStrat = topN(a.by_strategy, "trades", (k) => S.strategies[k]?.name || k);
    let alloc = [];
    if (p) {
      alloc = [["현금", Math.max(0, p.cash), "#5b6474", won(p.cash, 0)], ...p.coins.filter((c) => c.value > 0).sort((x, y) => y.value - x.value).slice(0, 5).map((c, i) => [coin(c.symbol), c.value, CAT[i], won(c.value, 0)])];
    }
    const allocTot = alloc.reduce((t, x) => t + x[1], 0);
    const coinPct = allocTot ? ((allocTot - (alloc[0]?.[1] || 0)) / allocTot) * 100 : 0;
    $("#repBody").innerHTML = `
      <div class="rep-kpi">${kpi.map(([l, v, s]) => `<div class="stat"><div class="l">${l}</div><div class="v num">${v}</div><div class="s muted">${s}</div></div>`).join("")}</div>
      <div class="rep-grid">
        <div class="box"><h3>이익 · 손실 비율</h3>${donut(wl, `${a.win_rate.toFixed(0)}%`, "승률")}${legend(wl)}</div>
        <div class="box"><h3>코인별 매도 비중</h3>${donut(byCoin, `${Object.keys(a.by_coin || {}).length}개`, "코인")}${legend(byCoin)}</div>
        <div class="box"><h3>전략별 매도 비중</h3>${donut(byStrat, `${Object.keys(a.by_strategy || {}).length}개`, "전략")}${legend(byStrat)}</div>
        <div class="box"><h3>지금 자산 구성</h3>${donut(alloc, `${coinPct.toFixed(0)}%`, "코인 비중")}${legend(alloc)}</div>
        <div class="box rep-days"><h3>30일 일별 손익</h3><div class="sub">초록 = 이익, 빨강 = 손실</div><div id="repDays"></div></div>
      </div>`;
    drawDays(a.daily, "#repDays");
    $("#repBody").querySelectorAll("[data-t]").forEach((el) => { el.onmousemove = (e) => tip(e, esc(el.dataset.t)); el.onmouseleave = untip; });
  }
  window.loadReport = loadReport;

  // 처음 화면: 주소의 #이름 (없으면 자동매매)
  const startView = () => (S.status ? show(location.hash.slice(1) || "dash") : setTimeout(startView, 200));
  startView();
})();
