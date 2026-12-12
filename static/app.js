// 코인 자동매매 화면. 서버(/api)에서 데이터를 받아 그립니다.
const $ = (s) => document.querySelector(s);
const S = { strategies: {}, status: null, autos: [], portfolio: null, pnlPeriod: "day" };
const INTERVALS = { "1": "1분", "5": "5분", "15": "15분", "30": "30분", "60": "1시간", "240": "4시간", "1D": "1일", "1W": "1주" };

async function api(path, opts = {}) {
  const r = await fetch("/api" + path, {
    method: opts.method || "GET",
    headers: opts.body ? { "Content-Type": "application/json" } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || `요청 실패 (${r.status})`);
  return data;
}

// ---------------------------------------------------------------- 숫자 표시
const coin = (sym) => sym.replace(/_krw$/i, "").replace(/USDT$/, "").toUpperCase();
const isUSD = () => S.status?.quote === "USDT";
// 원화로 보기: USDT 거래소라도 금액을 원화로 환산해서 보여줍니다 (환율 S.fx).
const krwView = () => isUSD() && !!S.status?.display_krw && S.fx > 0;
const qunit = () => (isUSD() ? "USDT" : "원"); // 가격 단위 (거래소 기준)
const unit = () => (isUSD() && !krwView() ? "USDT" : "원"); // 금액 단위 (화면 기준)
const toQ = (v) => (krwView() ? v / S.fx : v); // 화면 금액 → 거래소 금액
const fromQ = (v) => (krwView() ? v * S.fx : v); // 거래소 금액 → 화면 금액
function krwFmt(v) {
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + "억원";
  return v.toLocaleString("ko-KR", { maximumFractionDigits: a >= 100 ? 0 : a >= 1 ? 1 : 2 }) + "원";
}
// 금액 표시: 코빗은 "원", 바이비트는 "USDT"(원화로 보기면 원). digits=0 은 '총액' 표시(USDT 는 소수 2자리).
function won(v, digits) {
  if (v == null || isNaN(v)) return "-";
  if (krwView()) return krwFmt(v * S.fx);
  const a = Math.abs(v);
  // 금액은 거래소 앱처럼: USDT 소수 2자리(아주 작은 값만 4자리), 원화는 정수
  if (isUSD()) { const d = a > 0 && a < 0.01 ? 4 : 2; return v.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d }) + " USDT"; }
  return v.toLocaleString("ko-KR", { maximumFractionDigits: a >= 1 ? 0 : 2 }) + "원";
}
const EX_NAME = { korbit: "코빗", "bybit-spot": "바이비트 현물", "bybit-linear": "바이비트 USDT 선물" };
const signed = (v, fmt = won) => (v > 0 ? "+" : "") + fmt(v);
const pct = (v) => (v == null || isNaN(v) ? "-" : (v > 0 ? "+" : "") + v.toFixed(2) + "%");
const cls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "muted");
// 수량: 큰 수는 소수 2자리, 1 이상은 4자리, 1 미만은 유효숫자 4개 정도
const qty = (v) => { if (!v) return "0"; const a = Math.abs(v); const d = a >= 1000 ? 2 : a >= 1 ? 4 : Math.min(8, Math.max(4, 3 - Math.floor(Math.log10(a)))); return v.toLocaleString("ko-KR", { maximumFractionDigits: d }); };
const when = (ts) => (ts ? new Date(ts * 1000).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast" + (err ? " err" : "");
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 3500);
}
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); await refresh(); return r; }
  catch (e) { toast(e.message, true); }
}

// ---------------------------------------------------------------- 미니 차트
function sparkline(points) {
  if (!points || points.length < 2) return '<svg class="spark"></svg>';
  const W = 240, H = 44, P = 3;
  const ys = points.map((p) => p[1]);
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const xy = points.map((p, i) => [P + (i / (points.length - 1)) * (W - 2 * P), H - P - ((p[1] - min) / span) * (H - 2 * P)]);
  const color = ys[ys.length - 1] >= ys[0] ? "var(--up)" : "var(--down)";
  const d = xy.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  const data = esc(JSON.stringify(points));
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" data-points="${data}" aria-label="최근 24시간 가격">
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    <line class="xh" x1="0" x2="0" y1="0" y2="${H}" stroke="var(--muted)" stroke-width="1" vector-effect="non-scaling-stroke" visibility="hidden"/>
  </svg>`;
}
document.addEventListener("mousemove", (e) => {
  const svg = e.target.closest && e.target.closest("svg.spark[data-points]");
  const tip = $("#tip");
  document.querySelectorAll("svg.spark .xh").forEach((l) => { if (!svg || !svg.contains(l)) l.setAttribute("visibility", "hidden"); });
  if (!svg) { tip.hidden = true; return; }
  const pts = JSON.parse(svg.dataset.points);
  const r = svg.getBoundingClientRect();
  const i = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))));
  const x = 3 + (i / (pts.length - 1)) * 234;
  const l = svg.querySelector(".xh");
  l.setAttribute("x1", x); l.setAttribute("x2", x); l.setAttribute("visibility", "visible");
  tip.innerHTML = `${new Date(pts[i][0]).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit" })}<br><b>${won(pts[i][1])}</b>`;
  tip.style.left = e.clientX + 12 + "px"; tip.style.top = e.clientY - 40 + "px"; tip.hidden = false;
});

// ---------------------------------------------------------------- 그리기
function renderTop() {
  const s = S.status, p = S.portfolio;
  if (!s) return;
  const exTip = "거래소: 어느 거래소의 시세·주문을 쓸지예요. 눌러서 바꿀 수 있어요" + (s.venue === "bybit-linear" ? " (선물 배율 포함)" : "");
  const mdTip = s.trading_mode === "live" ? "실거래: 진짜 돈으로 주문해요. 눌러서 모의매매로 바꿀 수 있어요" : "모의매매: 가짜 돈으로 연습해요. 실제 주문은 나가지 않아요. 눌러서 바꿀 수 있어요";
  const dtTip = s.market_data === "demo" ? "가상 시세: 연습용으로 만든 가짜 가격이에요. 눌러서 실시간 시세로 바꿀 수 있어요" : "실시간 시세: 거래소의 진짜 가격을 받아 와요. 눌러서 바꿀 수 있어요";
  $("#modeBadges").innerHTML =
    `<button class="badge ex" data-b="ex" title="${exTip}">${EX_NAME[s.venue] || s.venue}${s.venue === "bybit-linear" ? ` · ${s.leverage}x` : ""}${s.bybit_testnet && s.exchange === "bybit" ? " · 테스트넷" : ""}<i class="caret"></i></button>` +
    `<button class="badge ${s.trading_mode}" data-b="mode" title="${mdTip}">${s.trading_mode === "live" ? "실거래" : "모의매매"}<i class="caret"></i></button>` +
    `<button class="badge" data-b="data" title="${dtTip}">${s.market_data === "demo" ? "가상 시세" : "실시간 시세"}<i class="caret"></i></button>`;
  if (!p) return;
  const base = p.paper_start;
  const totalRet = base ? (p.total_value / base - 1) * 100 : null;
  $("#kpiBar").innerHTML = `
    <div class="kpi"><div class="l">총 자산</div><div class="v num">${won(p.total_value, 0)}</div></div>
    ${base ? `<div class="kpi"><div class="l">전체 수익률</div><div class="v num ${cls(totalRet)}">${pct(totalRet)}</div></div>` : ""}
    <div class="kpi"><div class="l">누적 실현손익</div><div class="v num ${cls(S.pnl?.all_time.realized_pnl)}">${signed(S.pnl?.all_time.realized_pnl ?? 0)}</div></div>
    <div class="kpi"><div class="l">승률</div><div class="v num">${(S.pnl?.all_time.win_rate ?? 0).toFixed(1)}%</div></div>`;
}

function renderPortfolio() {
  const p = S.portfolio;
  if (!p) return;
  const evalPct = p.total_cost ? (p.total_pnl / p.total_cost) * 100 : 0;
  $("#summary").innerHTML = `
    <div class="stat"><div class="l">보유 현금</div><div class="v num">${won(p.cash, 0)}</div></div>
    <div class="stat"><div class="l">${S.status?.venue === "bybit-linear" ? "들어간 증거금" : "코인 매수 금액"}</div><div class="v num">${won(p.total_cost, 0)}</div></div>
    <div class="stat"><div class="l">코인 평가 금액</div><div class="v num">${won(p.coin_value ?? p.total_value - p.cash, 0)}</div></div>
    <div class="stat"><div class="l">평가 손익</div><div class="v num ${cls(p.total_pnl)}">${signed(p.total_pnl)}</div><div class="s ${cls(evalPct)}">${pct(evalPct)}</div></div>`;
  $("#coinCards").innerHTML = p.coins.length ? p.coins.map((c) => `
    <div class="card ${c.auto?.enabled ? "auto-on" : ""}">
      <div class="card-top">
        <span class="sym">${coin(c.symbol)}</span>
        ${c.auto ? `<span class="tag ${c.auto.enabled ? "on" : ""}">자동 ${c.auto.enabled ? "ON" : "OFF"} · ${esc(S.strategies[c.auto.strategy]?.name || c.auto.strategy)}</span>` : `<span class="tag">수동 보유</span>`}
      </div>
      <div class="card-top" style="margin-top:4px">
        <span class="price num">${won(c.price)}</span><span class="num ${cls(c.change_pct)}">${pct(c.change_pct)}</span>
      </div>
      <div class="rows num">
        <span class="muted">보유 수량</span><span>${qty(c.qty)}</span>
        <span class="muted">매수 단가</span><span>${c.qty ? won(c.avg_price) : "-"}</span>
        <span class="muted">${S.status?.venue === "bybit-linear" ? "증거금" : "매수 금액"}</span><span>${c.qty ? won(c.cost, 0) : "-"}</span>
        <span class="muted">평가 금액</span><span>${c.qty ? won(c.value, 0) : "-"}</span>
        <span class="muted">평가 손익</span><span class="${cls(c.pnl)}">${c.qty ? `${signed(c.pnl, (v) => won(v, 0))} (${pct(c.pnl_pct)})` : "-"}</span>
      </div>
      ${sparkline(c.spark)}
    </div>`).join("") : `<div class="empty">보유 코인이 없어요. 오른쪽에서 자동매매할 코인을 추가해 보세요.</div>`;
}

function renderPnl() {
  const d = S.pnl;
  if (!d) return;
  const rows = Object.entries(d.by_strategy);
  $("#pnlBody").innerHTML = `
    <div class="pnl-grid num">
      <div><div class="l">실현 손익</div><div class="v ${cls(d.realized_pnl)}">${signed(d.realized_pnl)}</div></div>
      <div><div class="l">매도 횟수</div><div class="v">${d.sell_count}회</div></div>
      <div><div class="l">승률</div><div class="v">${d.win_rate.toFixed(1)}%</div></div>
      <div><div class="l">낸 수수료</div><div class="v">${won(d.fees, 0)}</div></div>
    </div>
    ${rows.length ? `<div class="strat-rows num">${rows.map(([k, v]) => `<div><span>${esc(S.strategies[k]?.name || k)} · ${v.trades}회 · 승률 ${(v.wins / v.trades * 100).toFixed(0)}%</span><span class="${cls(v.pnl)}">${signed(v.pnl)}</span></div>`).join("")}</div>` : ""}`;
}

function renderControl() {
  const s = S.status;
  if (!s) return;
  const last = s.last_tick ? `마지막 확인 ${when(s.last_tick)}` : "아직 실행 전";
  $("#engineBox").innerHTML = `
    <div>
      <div class="state"><span class="dot ${s.engine_running ? "on" : ""}"></span>자동매매 ${s.engine_running ? "작동 중" : "꺼짐"}</div>
      <div class="muted" style="font-size:12px">${s.scheduler_seconds}초마다 확인 · 켜진 코인 ${s.active_count}개 · ${last}
        ${s.last_error ? `<br><span class="err">오류: ${esc(s.last_error)}</span>` : ""}
        ${s.broker_error ? `<br><span class="err">${esc(s.broker_error)}</span>` : ""}</div>
    </div>
    <div style="display:flex;gap:6px">
      <button class="btn ghost sm" id="btnRunNow" title="확인 주기를 기다리지 않고 지금 한 번 확인">지금 확인</button>
      ${s.engine_running ? `<button class="btn danger" id="btnEngine">전체 정지</button>` : `<button class="btn" id="btnEngine">전체 시작</button>`}
    </div>`;
  $("#btnEngine").onclick = () => act(() => api(`/engine/${s.engine_running ? "stop" : "start"}`, { method: "POST" }), s.engine_running ? "자동매매를 멈췄어요" : "자동매매를 시작했어요");
  $("#btnRunNow").onclick = () => act(() => api("/engine/run-now", { method: "POST" }), "켜진 코인을 지금 확인했어요");

  $("#autoList").innerHTML = S.autos.length ? S.autos.map((a) => {
    const st = S.strategies[a.strategy] || {};
    const price = S.portfolio?.coins.find((c) => c.symbol === a.symbol)?.price;
    const posPct = a.pos_qty && a.pos_avg && price ? (price / a.pos_avg - 1) * 100 : null;
    const period = a.start_date || a.end_date ? `${a.start_date || "지금"} ~ ${a.end_date || "계속"}` : "제한 없음";
    return `
    <div class="auto" data-id="${a.id}">
      <div class="auto-top">
        <span class="sym">${coin(a.symbol)}</span>
        <span class="tag">${esc(st.name || a.strategy)}</span>
        <span class="grow"></span>
        <button class="toggle ${a.enabled ? "on" : ""}" data-act="toggle" aria-pressed="${a.enabled}" aria-label="${coin(a.symbol)} 자동매매 켜기/끄기"></button>
      </div>
      <div class="auto-meta num">
        <div><div class="l">${a.strategy === "grid" ? "총 투자금" : S.status?.venue === "bybit-linear" ? `1회 증거금 (×${S.status.leverage})` : "1회 매수 금액"}</div>${won(a.amount_krw, 0)}</div>
        <div><div class="l">확인 주기 / 캔들</div>${a.check_minutes}분 / ${INTERVALS[a.candle_interval]}</div>
        <div><div class="l">기간</div>${period}</div>
        <div><div class="l">포지션</div>${a.pos_qty ? `${qty(a.pos_qty)}개 ${posPct != null ? `<span class="${cls(posPct)}">${pct(posPct)}</span>` : ""}` : "없음"}</div>
      </div>
      <div class="auto-signal">현재 신호: ${esc(a.last_signal || "아직 확인 전")} ${a.last_trade_time ? `· 마지막 매매 ${when(a.last_trade_time)}` : ""}</div>
      <div class="auto-actions">
        <button class="btn ghost sm" data-act="algo">알고리즘</button>
        <button class="btn ghost sm" data-act="amount">금액·주기</button>
        <button class="btn ghost sm" data-act="period">기간</button>
        ${a.strategy === "grid" ? `<button class="btn ghost sm" data-act="grid">그리드 설정</button><button class="btn ghost sm" data-act="ladder">그리드 현황</button>` : ""}
        <button class="btn ghost sm" data-act="close" ${a.pos_qty ? "" : "disabled"}>청산</button>
        <button class="btn ghost sm" data-act="delete" ${a.pos_qty ? "disabled title='포지션을 먼저 청산하세요'" : ""}>삭제</button>
      </div>
    </div>`;
  }).join("") : `<div class="empty">아직 자동매매할 코인이 없어요.<br>"+ 코인 추가"를 눌러 거래량 상위 코인 중에서 골라 보세요.</div>`;
}

$("#autoList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const a = S.autos.find((x) => x.id == b.closest(".auto").dataset.id);
  const m = {
    toggle: () => act(() => api(`/autotrades/${a.id}/toggle`, { method: "POST" })),
    algo: () => openAlgo(a), amount: () => openAmount(a), period: () => openPeriod(a),
    grid: () => openGrid(a), ladder: () => openLadder(a),
    close: () => confirm(`${coin(a.symbol)} 포지션 ${qty(a.pos_qty)}개를 지금 시장가로 팔까요?`) && act(() => api(`/autotrades/${a.id}/close`, { method: "POST" }), "청산했어요"),
    delete: () => confirm(`${coin(a.symbol)} 을(를) 자동매매 목록에서 뺄까요?`) && act(() => api(`/autotrades/${a.id}`, { method: "DELETE" }), "삭제했어요"),
  };
  m[b.dataset.act]?.();
});

// ---------------------------------------------------------------- 팝업
function modal(title, html) {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = html;
  $("#modalBack").hidden = false;
  return $("#modalBody");
}
const closeModal = () => ($("#modalBack").hidden = true);
$("#modalClose").onclick = closeModal;
$("#modalBack").addEventListener("click", (e) => e.target.id === "modalBack" && closeModal());
document.addEventListener("keydown", (e) => e.key === "Escape" && closeModal());

async function openAddCoin() {
  const body = modal("자동매매 코인 추가 · 거래량 상위 20", `<div class="spin">불러오는 중…</div>`);
  try {
    const list = await api("/market/top?n=20");
    body.innerHTML = `<p class="muted" style="margin-top:0">이미 추가한 코인은 고를 수 없어요.</p>
    <table><thead><tr><th>코인</th><th>현재가</th><th>24시간 변동</th><th>24시간 거래대금</th></tr></thead><tbody>
    ${list.map((t) => `<tr class="${t.used ? "disabled" : "pick"}" data-sym="${t.symbol}">
      <td>${t.rank}. <b>${coin(t.symbol)}</b> ${t.used ? '<span class="tag">추가됨</span>' : ""}</td>
      <td class="num">${won(t.close)}</td><td class="num ${cls(t.change_pct)}">${pct(t.change_pct)}</td>
      <td class="num">${isUSD() ? (t.quote_volume / 1e6).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "M USDT" : (t.quote_volume / 1e8).toLocaleString("ko-KR", { maximumFractionDigits: 0 }) + "억"}</td></tr>`).join("")}
    </tbody></table>`;
    body.querySelectorAll("tr.pick").forEach((tr) => (tr.onclick = async () => {
      const r = await act(() => api("/autotrades", { method: "POST", body: { symbol: tr.dataset.sym } }), `${coin(tr.dataset.sym)} 추가했어요. 알고리즘을 골라 주세요`);
      if (r) openAlgo(r);
    }));
  } catch (e) { body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

function metrics(r) {
  const c = r.checks;
  const mark = (ok, label) => `<span class="check ${ok ? "ok" : "no"}">${ok ? "✓" : "·"} ${label}</span>`;
  return `<div class="m num">수익률 <b class="${cls(r.return_pct)}">${pct(r.return_pct)}</b> · 승률 ${r.win_rate}% · MDD ${r.mdd}% · ${r.trades}회 · 샤프 ${r.sharpe}</div>
    <div class="m">점수 <b>${r.score}</b> &nbsp; ${mark(c.win_rate, "승률>50%")} ${mark(c.return, "수익>0")} ${mark(c.mdd, "MDD<20%")} ${mark(c.trades, "30회 이상")} ${mark(c.sharpe, "샤프>1")}</div>`;
}

async function openAlgo(a) {
  let chosen = a.strategy;
  let interval = a.candle_interval;
  const body = modal(`${coin(a.symbol)} 알고리즘 선택`, "");
  const draw = (results) => {
    const byKey = Object.fromEntries((results || []).map((r) => [r.strategy, r]));
    const best = results?.[0]?.strategy;
    body.innerHTML = `
      <div class="form" style="margin-bottom:12px"><label>백테스트 캔들</label>
        <select id="btInterval">${Object.entries(INTERVALS).map(([k, v]) => `<option value="${k}" ${k === interval ? "selected" : ""}>${v}봉 · 최근 200개</option>`).join("")}</select></div>
      <div class="algo-cards">${Object.entries(S.strategies).filter(([k]) => k !== "manual").map(([k, s]) => `
        <div class="algo ${k === chosen ? "on" : ""}" data-k="${k}" tabindex="0">
          <div class="n">${esc(s.name)} ${k === best ? '<span class="tag on">추천</span>' : ""}</div>
          <div class="d">${esc(s.desc)}</div>
          ${byKey[k] ? metrics(byKey[k]) : results ? "" : '<div class="m muted">백테스트 중…</div>'}
        </div>`).join("")}</div>
      <p class="muted" style="font-size:12px">점수 = 0.4×수익률 + 0.3×승률 − 0.2×MDD + 0.1×샤프. 과거 결과일 뿐 앞으로의 수익을 보장하지 않아요.</p>
      <div class="form-actions"><button class="btn ghost" id="cancel">취소</button><button class="btn" id="save">이 알고리즘으로 저장</button></div>`;
    body.querySelectorAll(".algo").forEach((el) => (el.onclick = () => { chosen = el.dataset.k; body.querySelectorAll(".algo").forEach((x) => x.classList.toggle("on", x === el)); }));
    body.querySelector("#btInterval").onchange = (e) => { interval = e.target.value; load(); };
    body.querySelector("#cancel").onclick = closeModal;
    body.querySelector("#save").onclick = async () => {
      const ok = await act(() => api(`/autotrades/${a.id}`, { method: "PUT", body: { strategy: chosen, candle_interval: interval, params: chosen === a.strategy ? a.params : {} } }), "알고리즘을 저장했어요");
      if (ok) { closeModal(); if (chosen === "grid" && a.strategy !== "grid") openGrid({ ...ok }); }
    };
  };
  const load = async () => {
    draw(null);
    try { draw(await api("/backtest", { method: "POST", body: { symbol: a.symbol, interval } })); }
    catch (e) { draw([]); toast(e.message, true); }
  };
  load();
}

function formModal(title, fields, onSave) {
  const body = modal(title, `<div class="form">${fields.map((f) => `
    <label for="f_${f.k}">${f.label}</label>
    ${f.options ? `<select id="f_${f.k}">${Object.entries(f.options).map(([k, v]) => `<option value="${k}" ${String(f.v) === k ? "selected" : ""}>${v}</option>`).join("")}</select>`
      : `<input id="f_${f.k}" type="${f.type || "number"}" value="${f.v ?? ""}" ${f.step ? `step="${f.step}"` : ""} ${f.min != null ? `min="${f.min}"` : ""}>`}
    ${f.hint ? `<div class="hint">${f.hint}</div>` : ""}`).join("")}</div>
    <div class="form-actions"><button class="btn ghost" id="cancel">취소</button><button class="btn" id="save">저장</button></div>`);
  body.querySelector("#cancel").onclick = closeModal;
  body.querySelector("#save").onclick = async () => {
    const v = {};
    fields.forEach((f) => { const raw = body.querySelector("#f_" + f.k).value; v[f.k] = f.type === "date" || f.options ? raw : raw === "" ? null : Number(raw); });
    if (await act(() => onSave(v), "저장했어요")) closeModal();
  };
}

function openAmount(a) {
  formModal(`${coin(a.symbol)} 금액·주기 설정`, [
    { k: "amount_krw", label: (a.strategy === "grid" ? "총 투자금" : S.status?.venue === "bybit-linear" ? "1회 증거금" : "1회 매수 금액") + `(${unit()})`, v: Math.round(fromQ(a.amount_krw) * 100) / 100, step: isUSD() && !krwView() ? 1 : 1000, min: isUSD() && !krwView() ? 1 : 1000,
      hint: a.strategy === "grid" ? "그리드 칸 수로 나눠서 칸마다 이만큼씩 삽니다"
        : S.status?.venue === "bybit-linear" ? `이 금액 × 레버리지(${S.status.leverage}x)만큼 롱 포지션을 엽니다. 매도 신호·익절·손절 때 닫아요`
        : isUSD() ? "매수 신호가 오면 이 금액만큼 시장가로 삽니다 (바이비트 최소 주문 금액은 코인마다 달라요, 보통 1~5 USDT)"
        : "매수 신호가 오면 이 금액만큼 시장가로 삽니다 (코빗 최소 주문 5,000원)" },
    { k: "check_minutes", label: "확인 주기(분)", v: a.check_minutes, min: 1, hint: "이 간격마다 신호를 확인합니다. 너무 짧으면 수수료가 많이 나가요" },
    { k: "candle_interval", label: "캔들 단위", v: a.candle_interval, options: Object.fromEntries(Object.entries(INTERVALS).map(([k, v]) => [k, v + "봉"])) },
  ], (v) => api(`/autotrades/${a.id}`, { method: "PUT", body: { ...v, amount_krw: v.amount_krw == null ? null : toQ(v.amount_krw) } }));
}

function openPeriod(a) {
  formModal(`${coin(a.symbol)} 기간 설정`, [
    { k: "start_date", label: "시작일", type: "date", v: a.start_date || "", hint: "비워두면 바로 시작" },
    { k: "end_date", label: "종료일", type: "date", v: a.end_date || "", hint: "비워두면 계속. 종료일이 지나면 자동으로 OFF 됩니다" },
  ], (v) => api(`/autotrades/${a.id}`, { method: "PUT", body: v }));
}

function openGrid(a) {
  const p = { ...S.strategies.grid.params, ...a.params };
  formModal(`${coin(a.symbol)} 그리드 설정`, [
    { k: "lower", label: `하단 가격(${qunit()})`, v: p.lower || "", hint: "비워두면 최근 100개 캔들의 최저가로 자동 설정" },
    { k: "upper", label: `상단 가격(${qunit()})`, v: p.upper || "", hint: "비워두면 최근 100개 캔들의 최고가로 자동 설정" },
    { k: "grids", label: "칸 수", v: p.grids, min: 2, hint: "한 칸 간격이 1.2% 이상이어야 왕복 수수료(약 0.4%)를 넘겨요" },
  ], (v) => {
    if (v.lower && v.upper && v.grids) {
      const step = ((v.upper - v.lower) / v.grids / ((v.upper + v.lower) / 2)) * 100;
      if (step < 1.2 && !confirm(`한 칸 간격이 ${step.toFixed(2)}%로 1.2%보다 좁아요. 수수료 때문에 손해 볼 수 있는데 그래도 저장할까요?`)) throw new Error("저장을 취소했어요");
    }
    return api(`/autotrades/${a.id}`, { method: "PUT", body: { params: v } });
  });
}

async function openLadder(a) {
  const body = modal(`${coin(a.symbol)} 그리드 현황`, `<div class="spin">불러오는 중…</div>`);
  try {
    const g = await api(`/autotrades/${a.id}/grid`);
    if (!g.levels.length) { body.innerHTML = `<p class="muted">아직 가격 범위가 정해지지 않았어요. 자동매매를 켜면 첫 확인 때 자동으로 정해집니다.</p>`; return; }
    const step = g.levels[1].price - g.levels[0].price;
    const nowIdx = Math.floor((g.price - g.levels[0].price) / step);
    body.innerHTML = `<p class="muted" style="margin-top:0">현재가 <b class="num">${won(g.price)}</b> · 한 칸 ${g.step_pct.toFixed(2)}% · 초록색 = 매수해서 들고 있는 칸 · 노란 테두리 = 현재가 위치</p>
      <div class="ladder">${g.levels.slice(0, -1).map((lv) => lv).reverse().map((lv) => `
        <div class="rung ${lv.filled ? "filled" : ""} ${lv.index === nowIdx ? "now" : ""}">
          <span class="num">${won(lv.price)} ~</span><div class="bar"></div><span class="muted">${lv.filled ? "보유" : lv.index === nowIdx ? "현재" : ""}</span>
        </div>`).join("")}</div>`;
  } catch (e) { body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

async function openTrades() {
  const body = modal("매매 이력", `<div class="spin">불러오는 중…</div>`);
  const list = await api("/trades?limit=300");
  body.innerHTML = list.length ? `<table><thead><tr><th>시각</th><th>코인</th><th>구분</th><th>가격</th><th>수량</th><th>수수료</th><th>실현손익</th><th>전략 · 이유</th></tr></thead><tbody>
    ${list.map((t) => `<tr><td>${when(t.ts)}</td><td>${coin(t.symbol)}</td><td class="${t.side === "buy" ? "up" : "down"}">${t.side === "buy" ? "매수" : "매도"}</td>
      <td class="num">${won(t.price)}</td><td class="num">${qty(t.qty)}</td><td class="num">${won(t.fee, 0)}</td>
      <td class="num ${cls(t.pnl)}">${t.pnl == null ? "" : signed(t.pnl, (v) => won(v, 0))}</td>
      <td style="text-align:left">${esc(S.strategies[t.strategy]?.name || t.strategy)} · ${esc(t.reason)}</td></tr>`).join("")}</tbody></table>
    <p class="muted" style="font-size:12px">실현손익은 먼저 산 것부터 판 것으로 계산(FIFO)하고 수수료를 뺀 값이에요.</p>`
    : `<div class="empty">아직 매매 기록이 없어요.</div>`;
}

async function openScanner() {
  const body = modal("AI 스캐너 · 코인 × 알고리즘 백테스트", `
    <div class="form"><label>대상</label><select id="scN"><option value="5">거래량 상위 5개</option><option value="10" selected>거래량 상위 10개</option><option value="20">거래량 상위 20개</option></select>
    <label>캔들</label><select id="scI">${Object.entries(INTERVALS).map(([k, v]) => `<option value="${k}" ${k === "60" ? "selected" : ""}>${v}봉</option>`).join("")}</select></div>
    <div class="form-actions"><button class="btn" id="scGo">스캔 시작</button></div><div id="scOut"></div>`);
  body.querySelector("#scGo").onclick = async () => {
    const out = body.querySelector("#scOut");
    out.innerHTML = `<div class="spin">여러 코인을 백테스트하는 중… (상위 20개면 30초 정도 걸려요)</div>`;
    try {
      const rows = await api(`/scanner?top_n=${body.querySelector("#scN").value}&interval=${body.querySelector("#scI").value}`, { method: "POST" });
      out.innerHTML = `<table><thead><tr><th>코인 · 알고리즘</th><th>점수</th><th>수익률</th><th>승률</th><th>MDD</th><th>매매</th><th>샤프</th><th></th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr class="${i === 0 ? "best" : ""}"><td><b>${coin(r.symbol)}</b> · ${esc(r.strategy_name)}</td><td class="num"><b>${r.score}</b></td>
          <td class="num ${cls(r.return_pct)}">${pct(r.return_pct)}</td><td class="num">${r.win_rate}%</td><td class="num">${r.mdd}%</td><td class="num">${r.trades}</td><td class="num">${r.sharpe}</td>
          <td><button class="btn sm" data-i="${i}">적용</button></td></tr>`).join("")}</tbody></table>
        <p class="muted" style="font-size:12px">"적용"을 누르면 그 코인을 그 알고리즘으로 자동매매 목록에 넣어요(꺼진 상태). 켜는 건 직접 해 주세요.</p>`;
      out.querySelectorAll("button[data-i]").forEach((b) => (b.onclick = async () => {
        const r = rows[b.dataset.i];
        const interval = body.querySelector("#scI").value;
        let at = S.autos.find((x) => x.symbol === r.symbol);
        const params = r.strategy === "grid" ? {} : r.params;
        if (!at) at = await api("/autotrades", { method: "POST", body: { symbol: r.symbol, strategy: r.strategy, params } }).catch((e) => toast(e.message, true));
        if (!at) return;
        await act(() => api(`/autotrades/${at.id}`, { method: "PUT", body: { strategy: r.strategy, params, candle_interval: interval } }), `${coin(r.symbol)} 에 ${r.strategy_name} 적용했어요`);
      }));
    } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
}

async function openStatus() {
  const [s, cfg, logs] = await Promise.all([api("/status"), api("/settings"), api("/logs?limit=150")]);
  const body = modal("시스템 상태 · 설정", `
    <div class="form">
      <label>매매 모드</label><div>${s.trading_mode === "live" ? '<b class="err">실거래</b> (진짜 돈으로 주문)' : '<b class="ok">모의매매</b> (가짜 돈, 실제 주문 없음)'}</div>
      <label>거래소</label><div>${EX_NAME[s.venue] || s.venue}${s.venue === "bybit-linear" ? ` · 레버리지 ${s.leverage}x · 롱만` : ""}</div>
      <label>시세</label><div>${s.market_data === "demo" ? "가상 시세 (체험용)" : "거래소 실시간 시세"}</div>
      <label>스케줄러</label><div>${s.engine_running ? "작동 중" : "꺼짐"} · ${s.scheduler_seconds}초 간격 · 마지막 ${when(s.last_tick)}</div>
      <label>저장 위치</label><div style="word-break:break-all">${s.web_only ? "이 휴대폰 브라우저 (지우면 기록도 지워져요)" : esc(s.data_dir)}</div>
    </div>
    ${s.web_only ? `<div class="box warn small" style="margin-top:12px">휴대폰 웹 버전은 <b>보기 전용</b>이에요. API 키와 실거래는 쓸 수 없고, 모의매매·직접 입력 포지션만 이 휴대폰에 저장돼요.</div>` : ""}
    <h3 style="margin:18px 0 8px">설정</h3>
    <div class="form">
      <label for="s_ex">거래소</label>
      <select id="s_ex">
        <option value="korbit" ${cfg.exchange === "korbit" ? "selected" : ""}>코빗 (원화)</option>
        <option value="bybit-spot" ${cfg.exchange === "bybit" && cfg.bybit_category === "spot" ? "selected" : ""}>바이비트 현물 (USDT)</option>
        <option value="bybit-linear" ${cfg.exchange === "bybit" && cfg.bybit_category === "linear" ? "selected" : ""}>바이비트 USDT 무기한 선물 (레버리지)</option>
        <option disabled>BTCC (지금은 API 주문이 막혀 있어 연결 불가)</option>
      </select>
      <div class="hint">거래소마다 자동매매 목록, 모의 계좌, 매매 기록이 따로 관리돼요.</div>
      <label for="s_lev">선물 레버리지</label><input id="s_lev" type="number" min="1" max="100" step="1" value="${cfg.bybit_leverage}">
      <div class="hint">바이비트 선물에서만 써요. 롱(오르면 이익)만 열고, 익절·손절 %는 가격 기준이라 레버리지만큼 손익이 커져요. 처음엔 1~3배를 권해요.</div>
      <label for="s_mode">매매 모드</label>
      <select id="s_mode"><option value="paper" ${cfg.trading_mode === "paper" ? "selected" : ""}>모의매매 (가짜 돈)</option><option value="live" ${cfg.trading_mode === "live" ? "selected" : ""}>실거래 (진짜 돈)</option></select>
      <label for="s_market">시세</label>
      <select id="s_market"><option value="live" ${cfg.market_data === "live" ? "selected" : ""}>거래소 실시간 시세</option><option value="demo" ${cfg.market_data === "demo" ? "selected" : ""}>가상 시세 (인터넷/거래소 없이 체험)</option></select>
      <label for="s_bkey">바이비트 API 키</label><input id="s_bkey" placeholder="바이비트 실거래할 때만 필요" value="${esc(cfg.bybit_api_key)}" autocomplete="off">
      <label for="s_bsecret">바이비트 API 시크릿</label><input id="s_bsecret" type="password" placeholder="${cfg.bybit_has_secret ? "저장됨 (바꿀 때만 입력)" : "바이비트 실거래할 때만 필요"}" autocomplete="off">
      <label for="s_btest">바이비트 테스트넷</label><label style="color:var(--text)"><input id="s_btest" type="checkbox" style="width:auto" ${cfg.bybit_testnet ? "checked" : ""}> 테스트넷(가짜 돈 연습 서버) 사용</label>
      <div class="hint">바이비트 API 관리에서 "시스템 생성 API 키"로 발급하고 권한은 주문(현물/선물 거래)만 켜세요. <b>출금 권한은 절대 켜지 마세요.</b></div>
      <label for="s_key">코빗 API 키</label><input id="s_key" placeholder="실거래할 때만 필요" value="${esc(cfg.api_key)}" autocomplete="off">
      <label for="s_secret">코빗 API 시크릿</label><input id="s_secret" type="password" placeholder="${cfg.has_secret ? "저장됨 (바꿀 때만 입력)" : "실거래할 때만 필요"}" autocomplete="off">
      <div class="hint">코빗 웹사이트 API 관리에서 발급하세요. 잔고 조회·주문 권한만 켜고 <b>출금 권한은 절대 켜지 마세요.</b> 키는 이 PC의 저장 위치에만 보관돼요.</div>
      <label for="s_tp">익절 기준(%)</label><input id="s_tp" type="number" step="0.1" value="${cfg.take_profit_pct}">
      <label for="s_sl">손절 기준(%)</label><input id="s_sl" type="number" step="0.1" value="${cfg.stop_loss_pct}">
      <label for="s_sec">스케줄러 간격(초)</label><input id="s_sec" type="number" min="5" value="${cfg.scheduler_seconds}">
      <label for="s_url">API 주소</label><input id="s_url" value="${esc(cfg.base_url)}">
    </div>
    <div class="form-actions">
      ${s.trading_mode === "paper" ? `<button class="btn danger" id="reset">모의 계좌 초기화</button>` : ""}
      <button class="btn" id="saveCfg">설정 저장</button>
    </div>
    <h3 style="margin:16px 0 6px">최근 기록</h3>
    <div class="logs">${logs.map((l) => `<div class="${l.level}">[${when(l.ts)}] ${esc(l.message)}</div>`).join("")}</div>`);
  body.querySelector("#saveCfg").onclick = async () => {
    const [ex, cat] = $("#s_ex").value.split("-");
    const v = {
      exchange: ex, bybit_category: cat || undefined, bybit_leverage: Number($("#s_lev").value), bybit_testnet: $("#s_btest").checked,
      bybit_api_key: $("#s_bkey").value, bybit_api_secret: $("#s_bsecret").value,
      trading_mode: $("#s_mode").value, market_data: $("#s_market").value,
      api_key: $("#s_key").value, api_secret: $("#s_secret").value, base_url: $("#s_url").value,
      take_profit_pct: Number($("#s_tp").value), stop_loss_pct: Number($("#s_sl").value), scheduler_seconds: Number($("#s_sec").value),
    };
    if (v.trading_mode === "live" && cfg.trading_mode !== "live" &&
      !confirm("실거래로 바꾸면 진짜 돈으로 주문해요. 자동매매는 일단 꺼지고, 직접 다시 켜야 돌아가요. 처음엔 1회 금액을 작게 두세요. 바꿀까요?")) return;
    if (v.trading_mode === "live" && v.market_data === "demo") { toast("실거래는 가상 시세로 할 수 없어요. 시세를 코빗 실시간으로 바꿔 주세요", true); return; }
    const r = await act(() => api("/settings", { method: "PUT", body: v }), "설정을 저장했어요");
    if (r) { if (r.broker_error) toast(r.broker_error, true); closeModal(); }
  };
  if (s.web_only) {
    ["s_bkey", "s_bsecret", "s_key", "s_secret", "s_url", "s_btest"].forEach((id) => {
      const el = body.querySelector("#" + id); if (!el) return;
      const lab = body.querySelector(`label[for="${id}"]`); if (lab) lab.hidden = true;
      const wrap = el.closest(".form > *") || el; wrap.hidden = true; el.hidden = true;
      const n = wrap.nextElementSibling; if (n && n.classList.contains("hint")) n.hidden = true;
    });
    const lo = body.querySelector('#s_mode option[value="live"]'); if (lo) lo.disabled = true;
  }
  const r = body.querySelector("#reset");
  if (r) r.onclick = () => confirm("모의 계좌를 처음 상태로 되돌리고 모의 매매 기록을 지울까요? 자동매매도 모두 꺼집니다.") && act(() => api("/paper/reset", { method: "POST" }), "모의 계좌를 초기화했어요").then(closeModal);
}

$("#btnAdd").onclick = openAddCoin;
$("#btnTrades").onclick = openTrades;
$("#btnScanner").onclick = openScanner;
$("#btnStatus").onclick = openStatus;
$("#btnFunds").onclick = openFunds;
$("#curSeg").onclick = async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (!isUSD()) return toast("코빗은 원래 원화로 보여요");
  await api("/display", { method: "PUT", body: { display_krw: b.dataset.c === "krw" } }).catch((er) => toast(er.message, true));
  await refresh(); window.reRender?.();
};
function renderCur() {
  const seg = $("#curSeg"); if (!seg) return;
  seg.hidden = !isUSD();
  seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", (b.dataset.c === "krw") === !!S.status?.display_krw));
  seg.title = isUSD() && S.fx ? `1 USDT = ${S.fx.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}원 (${S.fxSrc || ""})` : "";
}

// ---------------------------------------------------------------- 자금 설정 (모의 계좌 입금·출금·직접 지정, 환율)
async function openFunds() {
  await refresh().catch(() => {});
  const s = S.status, p = S.portfolio || {}, paper = s.trading_mode === "paper";
  const dflt = isUSD() ? (krwView() ? 1000000 : 1000) : 1000000;
  const body = modal("자금 설정", `
    <div class="funds-now">
      <div class="stat"><div class="l">보유 현금</div><div class="v num">${won(p.cash ?? 0, 0)}</div></div>
      <div class="stat"><div class="l">총 자산</div><div class="v num">${won(p.total_value ?? 0, 0)}</div></div>
      <div class="stat"><div class="l">넣은 돈 (시작 자금)</div><div class="v num">${won(p.paper_start ?? 0, 0)}</div></div>
    </div>
    ${paper ? `
    <div class="form">
      <label for="fAmt">금액 (${unit()})</label><input id="fAmt" type="number" min="0" step="any" value="${dflt}">
      <div class="hint">${EX_NAME[s.venue] || ""} 모의 계좌에 적용돼요. ${krwView() ? `원화로 넣으면 1 USDT = ${S.fx.toLocaleString("ko-KR")}원으로 바꿔서 넣어요.` : ""}</div>
    </div>
    <div class="funds-btns">
      <button class="btn buy" id="fDep">입금 (+)</button>
      <button class="btn sell" id="fWd">출금 (−)</button>
      <button class="btn ghost" id="fSet">현금을 이 금액으로</button>
      <button class="btn danger" id="fReset">이 금액으로 처음부터</button>
    </div>
    <div class="hint" style="margin-top:6px">"처음부터"는 모의 포지션과 모의 매매 기록을 지우고 이 금액으로 다시 시작해요.</div>`
    : `<div class="hint">실거래 모드에서는 거래소 계좌의 실제 잔고를 그대로 써요. 자금은 거래소에서 입금하세요.</div>`}
    ${isUSD() ? `<h3 style="margin:18px 0 8px">환율 (원화로 보기)</h3>
    <div class="form">
      <label>지금 환율</label><div class="num">1 USDT = ${(S.fx || 0).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}원 <span class="muted small">(${esc(S.fxSrc || "")})</span></div>
      <label for="fFx">직접 정하기</label><input id="fFx" type="number" min="0" step="0.1" placeholder="비우면 자동 (업비트 USDT 시세)" value="${S.status.fx_manual || ""}">
      <div class="hint">BTCC 등에서 쓰는 환율과 맞추고 싶으면 직접 넣으세요. 0 또는 빈칸이면 자동이에요.</div>
    </div>
    <div class="form-actions"><button class="btn ghost" id="fFxSave">환율 저장</button></div>` : ""}`);
  const amt = () => { const v = +body.querySelector("#fAmt").value; if (!(v > 0)) { toast("금액을 넣어 주세요", true); return 0; } return toQ(v); };
  const go = async (action) => { const a = amt(); if (!a) return; if (await act(() => api("/paper/funds", { method: "POST", body: { action, amount: a } }), "자금을 바꿨어요")) { closeModal(); window.reRender?.(); } };
  if (paper) {
    body.querySelector("#fDep").onclick = () => go("deposit");
    body.querySelector("#fWd").onclick = () => go("withdraw");
    body.querySelector("#fSet").onclick = () => go("set");
    body.querySelector("#fReset").onclick = async () => {
      const a = amt(); if (!a) return;
      if (!confirm(`모의 계좌를 ${won(a, 0)}로 처음부터 다시 시작할까요? 모의 포지션과 모의 매매 기록이 지워지고 자동매매도 꺼져요.`)) return;
      if (await act(() => api("/paper/reset", { method: "POST", body: { start: a } }), "새 자금으로 다시 시작했어요")) { closeModal(); window.reRender?.(); }
    };
  }
  const fs = body.querySelector("#fFxSave");
  if (fs) fs.onclick = async () => {
    await api("/display", { method: "PUT", body: { fx_manual: +body.querySelector("#fFx").value || 0 } }).catch((er) => toast(er.message, true));
    S.fxAt = 0; await refresh(); toast("환율을 저장했어요"); closeModal(); window.reRender?.();
  };
}
$("#pnlSeg").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  S.pnlPeriod = b.dataset.p;
  $("#pnlSeg").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  S.pnl = await api("/pnl?period=" + S.pnlPeriod);
  renderPnl(); renderTop();
});

// ---------------------------------------------------------------- 새로고침
async function loadFx() {
  try { const f = await api("/fx"); S.fx = f.rate; S.fxSrc = f.source; S.fxManual = f.manual; } catch {}
}
async function refresh() {
  const [status, autos, pnl] = await Promise.all([api("/status"), api("/autotrades"), api("/pnl?period=" + S.pnlPeriod)]);
  Object.assign(S, { status, autos, pnl });
  if (status.quote === "USDT" && (!S.fx || Date.now() - (S.fxAt || 0) > 60000)) { S.fxAt = Date.now(); await loadFx(); }
  renderCur();
  try { S.portfolio = await api("/portfolio"); }
  catch (e) { toast("보유 현황을 못 불러왔어요: " + e.message, true); }
  renderTop(); renderPortfolio(); renderPnl(); renderControl();
  if (!$("#view-dash").hidden) window.loadReport?.();
}

(async () => {
  S.strategies = await api("/strategies");
  await refresh();
  setInterval(() => refresh().catch(() => {}), 10000);
})();

// ---------------------------------------------------------------- 태블릿/폰 접속 (같은 와이파이)
async function initLan() {
  const b = $("#btnLan");
  if (!b) return;
  if (navigator.userAgent.includes("CoinAutoTraderApp")) { document.body.classList.add("in-app"); return; } // 탭 앱 안에서는 필요 없음
  try {
    const r = await api("/lan");
    if (r.remote) { document.body.classList.add("remote"); return; }
    b.hidden = false;
    b.classList.toggle("on", !!r.on);
    b.onclick = openLan;
  } catch (e) {}
}
async function openLan() {
  let info = await api("/lan").catch((e) => ({ error: e.message }));
  const body = modal("태블릿 · 폰에서 접속", `<div id="lanBody"></div>`);
  const draw = () => {
    const i = info, url = (i.urls || [])[0];
    $("#btnLan").classList.toggle("on", !!i.on);
    body.querySelector("#lanBody").innerHTML = `
      <div class="lan-top">
        <label class="switch"><input type="checkbox" id="lanOn" ${i.on ? "checked" : ""}><span></span></label>
        <div><b>${i.on ? (i.running ? "접속 허용 중" : "켜는 중 문제 발생") : "꺼져 있음"}</b>
        <div class="muted small">켜 두면 같은 와이파이에 연결된 갤럭시탭·폰 브라우저에서 이 프로그램을 그대로 볼 수 있어요. PC 프로그램이 켜져 있어야 해요.</div></div>
      </div>
      ${i.error ? `<div class="box err" style="margin-top:10px">${esc(i.error)}</div>` : ""}
      ${i.on && i.running ? (url ? `
      <div class="lan-grid">
        <div class="lan-qr"><img src="/api/lan/qr.png?u=${encodeURIComponent(url + "/?pin=" + i.pin)}" alt="QR 코드"><div class="muted small">탭 카메라로 찍으면 바로 열려요</div></div>
        <div class="lan-info">
          <div class="l">접속 주소</div>
          ${(i.urls || []).map((u, k) => `<div class="lan-url num ${k ? "muted" : ""}">${esc(u)}</div>`).join("")}
          <div class="l" style="margin-top:12px">PIN (비밀번호)</div>
          <div class="lan-pin num">${esc(i.pin)}</div>
          <button class="btn ghost sm" id="lanRegen">PIN 새로 만들기</button>
          <div class="hint">PIN 을 바꾸면 이미 접속한 기기도 다시 입력해야 해요.</div>
        </div>
      </div>
      <ol class="lan-steps">
        <li>갤럭시탭을 이 PC 와 <b>같은 와이파이</b>에 연결해요.</li>
        <li>탭에서 QR 을 찍거나, 크롬·삼성 인터넷에 위 주소를 입력해요.</li>
        <li>PIN 6자리를 넣으면 끝. (QR 로 열면 PIN 도 자동으로 들어가요)</li>
        <li>처음 켤 때 Windows 방화벽 창이 뜨면 <b>"개인 네트워크" 허용</b>을 눌러 주세요.</li>
      </ol>` : `<div class="box" style="margin-top:10px">이 PC 의 와이파이/공유기 주소를 찾지 못했어요. 인터넷 연결을 확인해 주세요.</div>`) : ""}
      <div class="form" style="margin-top:14px">
        <label for="lanPort">포트</label><input id="lanPort" type="number" min="1024" max="65535" value="${i.port || 8800}">
        <div class="hint">보통은 그대로 두세요. 다른 프로그램과 겹칠 때만 바꿔요.</div>
      </div>
      <div class="box warn small" style="margin-top:10px">⚠ PC방·카페 같은 <b>공용 와이파이에서는 켜지 마세요.</b> 같은 와이파이의 다른 사람도 주소로 들어올 수 있어요 (PIN 이 막아 주지만 안전하게).</div>`;
    body.querySelector("#lanOn").onchange = (e) => save({ on: e.target.checked, port: +body.querySelector("#lanPort").value });
    body.querySelector("#lanPort").onchange = (e) => save({ port: +e.target.value });
    const rg = body.querySelector("#lanRegen");
    if (rg) rg.onclick = () => save({ regen_pin: true });
  };
  const save = async (b) => {
    try { info = await api("/lan", { method: "PUT", body: b }); } catch (e) { toast(e.message, true); }
    draw();
  };
  draw();
}
initLan();

// ---------------------------------------------------------------- 상단 상태 표시(거래소 · 매매 방식 · 시세): 눌러서 바로 바꾸기
function badgeMenu(anchor, title, desc, items) {
  document.querySelector(".bmenu")?.remove();
  const m = document.createElement("div");
  m.className = "bmenu";
  m.innerHTML = `<div class="bm-t">${title}</div><div class="bm-d">${desc}</div>` + items.map((it, i) => it.sep ? `<div class="bm-sep">${it.sep}</div>` :
    `<button data-i="${i}" class="${it.on ? "on" : ""} ${it.chip ? "chip" : ""}" ${it.disabled ? "disabled" : ""}><b>${it.label}</b>${it.hint ? `<span>${it.hint}</span>` : ""}</button>`).join("");
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = r.bottom + 6 + "px";
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
  m.onclick = (e) => { const b = e.target.closest("button[data-i]"); if (!b) return; m.remove(); items[+b.dataset.i].run(); };
  setTimeout(() => document.addEventListener("pointerdown", function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", off); } }), 0);
}
async function applySettings(body, msg) {
  try {
    const r = await api("/settings", { method: "PUT", body });
    toast(msg);
    if (r.broker_error) toast(r.broker_error, true);
    setTimeout(() => location.reload(), 400);
  } catch (e) { toast(e.message, true); }
}
$("#modeBadges").onclick = (e) => {
  const b = e.target.closest("button[data-b]"); const s = S.status; if (!b || !s) return;
  const live = s.trading_mode === "live";
  if (b.dataset.b === "ex") {
    const lev = (v) => ({ chip: true, label: v + "x", on: s.venue === "bybit-linear" && +s.leverage === v, run: () => applySettings({ exchange: "bybit", bybit_category: "linear", bybit_leverage: v }, `바이비트 USDT 선물 · ${v}x 로 바꿨어요`) });
    badgeMenu(b, "거래소 선택", "시세와 주문을 어느 거래소로 할지 골라요. 거래소마다 자동매매 목록·모의 계좌·기록이 따로 있어요.", [
      { label: "바이비트 USDT 선물", hint: "롱·숏, 배율 사용 (BTCC 와 비슷)", on: s.venue === "bybit-linear", run: () => applySettings({ exchange: "bybit", bybit_category: "linear" }, "바이비트 USDT 선물로 바꿨어요") },
      { label: "바이비트 현물", hint: "코인을 그대로 사고팔기 (배율 없음)", on: s.venue === "bybit-spot", run: () => applySettings({ exchange: "bybit", bybit_category: "spot" }, "바이비트 현물로 바꿨어요") },
      { label: "코빗", hint: "국내 거래소 · 원화", on: s.venue === "korbit", run: () => applySettings({ exchange: "korbit" }, "코빗으로 바꿨어요") },
      { sep: "선물 배율 (레버리지)" },
      ...[1, 2, 3, 5, 10, 20].map(lev),
    ]);
  } else if (b.dataset.b === "mode") {
    badgeMenu(b, "매매 방식", "모의매매는 가짜 돈으로 연습, 실거래는 거래소 API 키로 진짜 주문을 내요.", [
      { label: "모의매매", hint: "가짜 돈 · 실제 주문 없음", on: !live, run: () => applySettings({ trading_mode: "paper" }, "모의매매로 바꿨어요") },
      { label: "실거래", hint: s.web_only ? "휴대폰 웹 버전은 보기 전용이라 안 돼요" : "진짜 돈 · API 키 필요", on: live, disabled: !!s.web_only, run: () => {
        if (live) return;
        if (s.market_data === "demo") return toast("가상 시세에서는 실거래를 할 수 없어요. 먼저 실시간 시세로 바꿔 주세요", true);
        if (!confirm("실거래로 바꾸면 진짜 돈으로 주문해요.\n자동매매는 일단 꺼지고, 직접 다시 켜야 돌아가요.\nAPI 키는 '설정 · 상태'에서 넣어요 (출금 권한은 절대 켜지 마세요).\n\n실거래로 바꿀까요?")) return;
        applySettings({ trading_mode: "live" }, "실거래로 바꿨어요");
      } },
    ]);
  } else {
    badgeMenu(b, "시세", "차트와 가격을 어디서 받아 올지 골라요.", [
      { label: "실시간 시세", hint: "거래소의 진짜 가격", on: s.market_data !== "demo", run: () => applySettings({ market_data: "live" }, "실시간 시세로 바꿨어요") },
      { label: "가상 시세", hint: live ? "실거래 중에는 쓸 수 없어요" : "인터넷이 막힌 곳에서 연습용", on: s.market_data === "demo", disabled: live, run: () => applySettings({ market_data: "demo" }, "가상 시세로 바꿨어요") },
    ]);
  }
};
