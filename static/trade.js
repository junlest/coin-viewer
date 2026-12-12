// 트레이딩 화면: 코인 목록 · 실시간 차트(TradingView Lightweight Charts) · 분석/진입 계산기 · 호가/체결 · 포지션/기록/뉴스
(() => {
  const UP = "#2ebd85", DOWN = "#f6465d", GOOD = "#2fbf71", WARN = "#e5a93a";
  const TZ = -new Date().getTimezoneOffset() * 60; // 차트를 내 PC 시간으로 보이게
  const IVS = { "1": "1분", "5": "5분", "15": "15분", "60": "1시간", "240": "4시간", "1D": "1일" };
  const BYBIT_IV = { "1": "1", "5": "5", "15": "15", "60": "60", "240": "240", "1D": "D" };
  const T = {
    active: false, listMode: "all", sortDir: 1, sym: null, iv: "15", data: null, tick: {}, list: [], sort: "vol", q: "",
    positions: [], tracked: [], ai: null, aiAt: 0, tf: null, pnlLines: [], plan: null, planShow: false, side: "ai", bottom: "pos", news: null, newsCat: "전체",
    book: { a: new Map(), b: new Map() }, trades: [], ws: null, wsOK: false, timers: [], mode: "lw",
    whale: null, whLive: [],
  };
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ext = (url) => (window.openExternal ? window.openExternal(url) : window.open(url, "_blank"));
  const st = () => S.status || {};
  const isBybitLive = () => st().exchange === "bybit" && st().market_data === "live";

  // ---------------------------------------------------------- 숫자
  function dec(p) { const a = Math.abs(p || 0); return a >= 10000 ? 1 : a >= 100 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 8; }
  function fp(v, d) { if (v == null || !isFinite(v)) return "-"; return v.toLocaleString("ko-KR", { minimumFractionDigits: d ?? dec(v), maximumFractionDigits: d ?? dec(v) }); }
  const pxd = () => (st().quote === "KRW" ? Math.max(0, dec(T.tick.close || 1) - 2) : dec(T.tick.close || T.data?.price || 1));
  const P = (v) => fp(v, pxd());
  const vol = (v) => (st().quote === "KRW" ? (v / 1e8).toLocaleString("ko-KR", { maximumFractionDigits: 0 }) + "억" : v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : (v / 1e6).toFixed(1) + "M");

  // ---------------------------------------------------------- 차트
  let chart, candle, volS, tenkan, kijun, spanA, spanB, ma20, ma50, priceLines = [];
  function makeChart() {
    if (chart) return;
    const el = $("#lw");
    chart = LightweightCharts.createChart(el, {
      autoSize: true,
      layout: { background: { color: "rgba(0,0,0,0)" }, textColor: "#9099a8", fontFamily: "Pretendard, 'Malgun Gothic', system-ui, sans-serif", fontSize: 11 },
      grid: { vertLines: { color: "rgba(255,255,255,.035)" }, horzLines: { color: "rgba(255,255,255,.035)" } },
      crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#2a303c", scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderColor: "#2a303c", timeVisible: true, secondsVisible: false, rightOffset: 8 },
      localization: { locale: "ko-KR" },
    });
    candle = chart.addCandlestickSeries({ upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false });
    volS = chart.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    const faint = (color, w = 1) => chart.addLineSeries({ color, lineWidth: w, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    spanA = faint("rgba(46,189,133,.3)"); spanB = faint("rgba(246,70,93,.3)");
    tenkan = faint("rgba(79,140,255,.55)"); kijun = faint("rgba(229,169,58,.55)");
    ma20 = faint("rgba(176,124,240,.8)", 1.5); ma50 = faint("rgba(63,193,201,.8)", 1.5);
    chart.timeScale().subscribeVisibleLogicalRangeChange(drawCloudSoon);
    chart.subscribeCrosshairMove(legend);
    new ResizeObserver(drawCloudSoon).observe(el);
  }
  const toT = (ms) => Math.floor(ms / 1000) + TZ;

  function setData(d) {
    makeChart();
    const pf = { type: "price", precision: pxd(), minMove: Math.pow(10, -pxd()) };
    candle.applyOptions({ priceFormat: pf });
    candle.setData(d.candles.map((c) => ({ time: toT(c.t), open: c.o, high: c.h, low: c.l, close: c.c })));
    volS.setData(d.candles.map((c) => ({ time: toT(c.t), value: c.v, color: c.c >= c.o ? "rgba(46,189,133,.35)" : "rgba(246,70,93,.35)" })));
    const ic = d.ichimoku, n = d.candles.length, step = d.step_ms;
    const timeAt = (i) => toT(i < n ? d.candles[i].t : d.candles[n - 1].t + (i - n + 1) * step);
    const ser = (arr, len) => { const o = []; for (let i = 0; i < len; i++) if (arr[i] != null) o.push({ time: timeAt(i), value: arr[i] }); return o; };
    T.cloud = { a: ic.span_a, b: ic.span_b, timeAt, len: n + ic.shift };
    const on = (id) => $("#" + id).checked;
    spanA.setData(on("optCloud") ? ser(ic.span_a, n + ic.shift) : []);
    spanB.setData(on("optCloud") ? ser(ic.span_b, n + ic.shift) : []);
    tenkan.setData(on("optLines") ? ser(ic.tenkan, n) : []);
    kijun.setData(on("optLines") ? ser(ic.kijun, n) : []);
    const cl = d.candles.map((c) => c.c), sma = (k) => cl.map((_, i) => (i >= k - 1 ? cl.slice(i - k + 1, i + 1).reduce((a, b) => a + b, 0) / k : null));
    ma20.setData(on("optMA") ? ser(sma(20), n) : []); ma50.setData(on("optMA") ? ser(sma(50), n) : []);
    lines();
    if (T.fitNext) { // 코인·봉을 바꿨을 때: 최근 160개 봉 + 오른쪽 여백으로 맞춤 (빈 왼쪽 없이)
      T.fitNext = false;
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 160), to: n + 12 });
    }
    drawCloudSoon();
    legend();
    drawWhale();
  }

  function lines() {
    if (!candle || !T.data) return;
    priceLines.forEach((l) => candle.removePriceLine(l)); priceLines = []; T.tags = [];
    const add = (price, color, title, style = 2, w = 1) => { if (price > 0) priceLines.push(candle.createPriceLine({ price, color, lineWidth: w, lineStyle: style, axisLabelVisible: true, title })); };
    if ($("#optWhale")?.checked && T.whale && T.whale.symbol === T.sym) T.whale.walls.forEach((w) => { add(w.price, w.side === "bid" ? "rgba(46,189,133,.85)" : "rgba(246,70,93,.85)", "", 1, 2); priceLines[priceLines.length - 1].applyOptions({ axisLabelVisible: false }); });
    if ($("#optLevels").checked) T.data.levels.forEach((l) => { add(l.price, l.kind === "resistance" ? "rgba(246,70,93,.55)" : "rgba(46,189,133,.55)", "", 2); priceLines[priceLines.length - 1].applyOptions({ axisLabelVisible: false }); });
    const e = T.data.entry;
    if ($("#optEntry").checked && e) {
      add(e.price, WARN, "", 0, 2);
      T.tags.push({ kind: "pos", dir: e.qty < 0 ? -1 : 1, entry: e.price, qty: Math.abs(e.qty), lev: e.leverage || 1, sl: e.stop_loss, tp: e.take_profit });
      add(e.stop_loss, DOWN, "손절", 1, 1);
      add(e.take_profit, UP, "익절", 1, 1);
      add(e.liq, "#b07cf0", "청산가", 3, 1);
    }
    if ($("#optEntry").checked) for (const t of T.tracked.filter((x) => x.symbol === T.sym)) {
      const dir = t.side === "short" ? -1 : 1;
      add(t.entry, dir > 0 ? UP : DOWN, "", 0, 2);
      const tl = priceLines[priceLines.length - 1];
      void tl; T.tags.push({ kind: "tracked", id: t.id, dir, entry: t.entry, qty: t.qty, lev: t.lev, sl: t.sl, tp: t.tp });
      add(t.sl, DOWN, "손절", 1, 1);
      add(t.tp, UP, "익절", 1, 1);
      if (t.lev > 1) add(t.entry * (1 - dir / t.lev + dir * 0.005), "#b07cf0", "예상 청산", 3, 1);
    }
    if (T.planShow && T.plan) {
      add(T.plan.entry, "rgba(229,169,58,.6)", T.plan.side === "short" ? "계획 숏 진입" : "계획 진입", 3);
      add(T.plan.sl, "rgba(246,70,93,.75)", "계획 손절", 3);
      add(T.plan.tp, "rgba(46,189,133,.75)", T.plan.tp2 ? "계획 익절1" : "계획 익절", 3);
      if (T.plan.tp2) add(T.plan.tp2, "rgba(46,189,133,.5)", "계획 익절2", 3);
      if (T.plan.limit) add(T.plan.limit, "rgba(229,169,58,.45)", "대기 진입", 3);
    }
    updPnlLines();
  }
  // 진입가 선 옆 손익 글자: "+21.47 USDT (+3.2%)"
  function pnlText(dir, entry, q, lev) {
    const p = T.tick.close; if (!p) return "";
    const pnl = (p - entry) * q * dir, pp = (p / entry - 1) * 100 * dir * (lev || 1);
    return `${signed(pnl, (v) => won(v))} (${pct(pp)})`;
  }
  // 진입가 선 오른쪽 라벨 (BTCC 처럼): [롱/숏 3x][TP][SL][수량][실시간 손익][×]
  function updPnlLines() {
    const box = $("#posTags"); if (!box || !candle) return;
    const tags = T.mode === "lw" && $("#optEntry")?.checked ? T.tags || [] : [];
    if (box.childElementCount !== tags.length || box.dataset.sig !== JSON.stringify(tags)) {
      box.dataset.sig = JSON.stringify(tags);
      box.innerHTML = tags.map((g, i) => `<div class="ptag ${g.dir > 0 ? "long" : "short"}" data-i="${i}">
        <span class="pt-dir">${g.dir > 0 ? "롱" : "숏"} ${g.lev}x</span>
        <span class="pt-chip tp ${g.tp ? "" : "off"}" title="익절가 ${g.tp ? P(g.tp) : "없음"}">TP</span>
        <span class="pt-chip sl ${g.sl ? "" : "off"}" title="손절가 ${g.sl ? P(g.sl) : "없음"}">SL</span>
        <span class="pt-qty num">${g.dir > 0 ? "" : "−"}${qty(g.qty)}</span>
        <span class="pt-pnl num">-</span>
        <button class="pt-x" title="${g.kind === "tracked" ? "청산 기록" : "시장가 청산"}">×</button></div>`).join("");
      box.querySelectorAll(".ptag").forEach((el) => {
        const g = tags[+el.dataset.i];
        el.querySelector(".pt-x").onclick = async () => {
          if (g.kind === "tracked") return trackedClose(g.id);
          if (!confirm(`${coin(T.sym)} 포지션 ${qty(g.qty)}개를 시장가로 청산할까요?`)) return;
          await act(() => api("/position/close", { method: "POST", body: { symbol: T.sym, qty: g.qty } }), "청산했어요");
          loadChart(false); loadPositions();
        };
        el.querySelectorAll(".pt-chip").forEach((c) => (c.onclick = () => {
          if (g.kind === "tracked") { const t = T.tracked.find((x) => x.id === g.id); if (t) T.tf = { sym: T.sym, id: t.id, side: t.side, entry: t.entry, amt: +fromQ(t.margin).toFixed(2), lev: t.lev, sl: t.sl || "", tp: t.tp || "" }; }
          T.side = "ana"; sideRender();
        }));
      });
    }
    const p = T.tick.close, H = $("#lw").clientHeight - chart.timeScale().height();
    // 지지·저항 이름표는 오른쪽 가격축이 붐비지 않게 차트 왼쪽에 붙임
    const lv = $("#lvTags");
    if (lv) {
      const wh = T.mode === "lw" && $("#optWhale")?.checked && T.whale && T.whale.symbol === T.sym ? T.whale.walls : [];
      const levels = [...wh.map((w) => ({ price: w.price, html: `<span class="lv whale ${w.side}">🐋 ${w.side === "bid" ? "매수벽" : "매도벽"} ${P(w.price)} <em>${wusd(w.usd)}</em></span>` })),
        ...(T.mode === "lw" && $("#optLevels")?.checked && T.data ? T.data.levels : []).map((l) => ({ price: l.price, html: `<span class="lv ${l.kind}">${l.kind === "resistance" ? "저항" : "지지"} ${P(l.price)} <em>${l.touches}회</em></span>` }))];
      const sig = JSON.stringify(levels.map((l) => l.html));
      if (lv.dataset.sig !== sig) {
        lv.dataset.sig = sig;
        lv.innerHTML = levels.map((l) => l.html).join("");
      }
      const used = [];
      lv.querySelectorAll(".lv").forEach((el, i) => {
        const y = candle.priceToCoordinate(levels[i].price);
        if (y == null || y < 8 || y > H - 8 || used.some((u) => Math.abs(u - y) < 15)) { el.style.display = "none"; return; }
        used.push(y); el.style.display = ""; el.style.top = Math.round(y) - 8 + "px";
      });
    }
    box.style.right = chart.priceScale("right").width() + 6 + "px";
    box.querySelectorAll(".ptag").forEach((el) => {
      const g = tags[+el.dataset.i], y = candle.priceToCoordinate(g.entry);
      if (y == null || y < 0 || y > H) { el.style.display = "none"; return; }
      el.style.display = ""; el.style.top = Math.round(y) - 11 + "px";
      if (!p) return;
      const pnl = (p - g.entry) * g.qty * g.dir, pp = (p / g.entry - 1) * 100 * g.dir * g.lev;
      const b = el.querySelector(".pt-pnl"), txt = `${signed(pnl, (v) => won(v))} (${pct(pp)})`;
      if (b.textContent !== txt) { b.textContent = txt; b.className = "pt-pnl num " + (pnl >= 0 ? "gain" : "loss"); }
    });
  }


  // 일목구름 채우기: 차트 위에 투명 캔버스를 겹쳐 흐릿하게 칠합니다.
  let cloudRaf = 0;
  function drawCloudSoon() { cancelAnimationFrame(cloudRaf); cloudRaf = requestAnimationFrame(drawCloud); }
  function drawCloud() {
    const cv = $("#cloudCv"), box = $("#lw");
    if (!chart || !cv) return;
    const dpr = window.devicePixelRatio || 1, W = box.clientWidth, H = box.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (!$("#optCloud").checked || !T.cloud || T.mode !== "lw") return;
    const pw = W - chart.priceScale("right").width(), ph = H - chart.timeScale().height();
    g.save(); g.beginPath(); g.rect(0, 0, pw, ph); g.clip();
    const { a, b, timeAt, len } = T.cloud, ts = chart.timeScale();
    for (let i = 1; i < len; i++) {
      if (a[i - 1] == null || b[i - 1] == null || a[i] == null || b[i] == null) continue;
      const x0 = ts.timeToCoordinate(timeAt(i - 1)), x1 = ts.timeToCoordinate(timeAt(i));
      if (x0 == null || x1 == null) continue;
      const ya0 = candle.priceToCoordinate(a[i - 1]), yb0 = candle.priceToCoordinate(b[i - 1]), ya1 = candle.priceToCoordinate(a[i]), yb1 = candle.priceToCoordinate(b[i]);
      if ([ya0, yb0, ya1, yb1].some((v) => v == null)) continue;
      g.fillStyle = a[i] >= b[i] ? "rgba(46,189,133,.11)" : "rgba(246,70,93,.11)";
      g.beginPath(); g.moveTo(x0, ya0); g.lineTo(x1, ya1); g.lineTo(x1, yb1); g.lineTo(x0, yb0); g.closePath(); g.fill();
    }
    g.restore();
  }

  function legend(param) {
    const el = $("#lwLegend"); if (!el || !candle) return;
    let c = param && param.seriesData ? param.seriesData.get(candle) : null;
    if (!c && T.data) { const l = T.data.candles[T.data.candles.length - 1]; c = { open: l.o, high: l.h, low: l.l, close: T.tick.close || l.c }; }
    if (!c) return;
    const ch = (c.close / c.open - 1) * 100;
    el.innerHTML = `<b>${coin(T.sym)}</b> · ${IVS[T.iv]} &nbsp; 시 <span>${P(c.open)}</span> 고 <span>${P(c.high)}</span> 저 <span>${P(c.low)}</span> 종 <span class="${cls(ch)}">${P(c.close)}</span> <span class="${cls(ch)}">${pct(ch)}</span>
      ${$("#optLines").checked ? ' &nbsp;<i style="background:rgba(79,140,255,.8)"></i>전환선 <i style="background:rgba(229,169,58,.8)"></i>기준선' : ""}
      ${$("#optMA").checked ? ' <i style="background:#b07cf0"></i>MA20 <i style="background:#3fc1c9"></i>MA50' : ""}`;
  }

  // 실시간 한 틱 반영
  function liveBar(bar) {
    if (!candle || !T.data) return;
    const cs = T.data.candles, last = cs[cs.length - 1];
    if (bar.t > last.t) { cs.push(bar); if (cs.length > 1200) cs.shift(); } else if (bar.t === last.t) Object.assign(last, bar); else return;
    candle.update({ time: toT(bar.t), open: bar.o, high: bar.h, low: bar.l, close: bar.c });
    volS.update({ time: toT(bar.t), value: bar.v, color: bar.c >= bar.o ? "rgba(46,189,133,.35)" : "rgba(246,70,93,.35)" });
    T.tick.close = bar.c;
    header(); legend(); calc(); drawCloudSoon(); livePos(); updPnlLines();
  }

  // ---------------------------------------------------------- 데이터 불러오기
  async function loadChart(full = true) {
    if (!T.sym) return;
    try {
      const d = await api(`/chart?symbol=${encodeURIComponent(T.sym)}&interval=${T.iv}`);
      if (d.symbol !== T.sym) return;
      T.data = d;
      if (!T.tick.close || full) T.tick.close = d.price;
      if (full) setData(d); else { lines(); }
      sideRender(); header();
      loadWhale();
    } catch (e) { $("#sBody").innerHTML = `<div class="box err">${esc(e.message)}</div>`; }
  }
  async function loadList() {
    try { T.list = await api("/market/top?n=200"); } catch { return; }
    const t = T.list.find((x) => x.symbol === T.sym);
    if (t && !T.wsOK) Object.assign(T.tick, { close: t.close, change_pct: t.change_pct, high: t.high, low: t.low, quote_volume: t.quote_volume, funding: t.funding, next_funding: t.next_funding });
    else if (t) Object.assign(T.tick, { funding: T.tick.funding ?? t.funding, next_funding: T.tick.next_funding ?? t.next_funding, quote_volume: T.tick.quote_volume ?? t.quote_volume, high: T.tick.high ?? t.high, low: T.tick.low ?? t.low, change_pct: T.tick.change_pct ?? t.change_pct });
    if (!T.sym && T.list[0]) select(T.list[0].symbol);
    renderList(); header();
  }
  async function poll() { // 웹소켓이 없을 때: 2초마다 마지막 캔들 갱신
    if (T.wsOK || !T.data) return;
    try {
      const d = await api(`/market/candles?symbol=${encodeURIComponent(T.sym)}&interval=${T.iv}&limit=2`);
      const l = d[d.length - 1]; if (l) liveBar({ t: l.t, o: l.o, h: l.h, l: l.l, c: l.c, v: l.v });
      setLive(true, "2초마다 갱신");
    } catch { setLive(false, "연결 끊김"); }
  }

  // ---------------------------------------------------------- 바이비트 웹소켓
  function wsConnect() {
    wsClose();
    if (!T.active || !isBybitLive() || !T.sym) { T.wsOK = false; setLive(true, st().market_data === "demo" ? "가상 시세" : "2초마다 갱신"); return; }
    const cat = st().bybit_category === "spot" ? "spot" : "linear";
    const host = st().bybit_testnet ? "stream-testnet.bybit.com" : "stream.bybit.com";
    const ws = new WebSocket(`wss://${host}/v5/public/${cat}`);
    const sym = T.sym, iv = BYBIT_IV[T.iv];
    T.ws = ws; T.book = { a: new Map(), b: new Map() }; T.trades = [];
    setLive(false, "연결 중");
    ws.onopen = () => {
      ws.send(JSON.stringify({ op: "subscribe", args: [`kline.${iv}.${sym}`, `tickers.${sym}`, `orderbook.50.${sym}`, `publicTrade.${sym}`] }));
      T.wsOK = true; setLive(true, "실시간");
      T.ping = setInterval(() => ws.readyState === 1 && ws.send('{"op":"ping"}'), 20000);
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (!m.topic || ws !== T.ws) return;
      if (m.topic.startsWith("kline.")) {
        const k = m.data[0];
        liveBar({ t: +k.start, o: +k.open, h: +k.high, l: +k.low, c: +k.close, v: +k.volume });
      } else if (m.topic.startsWith("tickers.")) {
        const d = m.data, map = { lastPrice: "close", highPrice24h: "high", lowPrice24h: "low", turnover24h: "quote_volume", fundingRate: "funding", nextFundingTime: "next_funding" };
        for (const [k, v] of Object.entries(map)) if (d[k] != null) T.tick[v] = +d[k];
        if (d.price24hPcnt != null) T.tick.change_pct = +d.price24hPcnt * 100;
        header();
      } else if (m.topic.startsWith("orderbook.")) {
        const d = m.data;
        if (m.type === "snapshot") { T.book.a.clear(); T.book.b.clear(); }
        for (const [p, q] of d.a || []) +q === 0 ? T.book.a.delete(p) : T.book.a.set(p, +q);
        for (const [p, q] of d.b || []) +q === 0 ? T.book.b.delete(p) : T.book.b.set(p, +q);
        bookSoon();
      } else if (m.topic.startsWith("publicTrade.")) {
        for (const t of m.data) { T.trades.unshift({ t: t.T, side: t.S, p: +t.p, q: +t.v }); whaleLive(t); }
        T.trades.length = Math.min(T.trades.length, 40);
        bookSoon();
      }
    };
    ws.onclose = () => {
      clearInterval(T.ping);
      if (ws !== T.ws) return;
      T.wsOK = false; setLive(false, "다시 연결 중");
      if (T.active) T.reconnect = setTimeout(wsConnect, 3000);
    };
    ws.onerror = () => ws.close();
  }
  function wsClose() { clearTimeout(T.reconnect); clearInterval(T.ping); if (T.ws) { const w = T.ws; T.ws = null; try { w.close(); } catch {} } T.wsOK = false; }
  function setLive(ok, text) { const el = $("#tLive"); if (el) { el.className = "live " + (ok ? "ok" : "bad"); el.innerHTML = `<i></i>${esc(text)}`; } }

  // ---------------------------------------------------------- 머리말 (현재가 등)
  function header() {
    const t = T.tick;
    $("#tSym").textContent = T.sym ? coin(T.sym) + (st().quote === "USDT" ? "/USDT" : "/KRW") : "-";
    $("#tVenue").textContent = ({ korbit: "코빗", "bybit-spot": "바이비트 현물", "bybit-linear": `바이비트 무기한 · ${st().leverage}x` })[st().venue] || "";
    const pe = $("#tPx");
    if (t.close != null) {
      const prev = +pe.dataset.v || t.close;
      pe.textContent = P(t.close); pe.className = "num " + (t.close > prev ? "up" : t.close < prev ? "down" : pe.className.replace("num", "").trim());
      pe.dataset.v = t.close;
    }
    $("#tChg").innerHTML = (t.change_pct != null ? `<span class="${cls(t.change_pct)}">${pct(t.change_pct)}</span>` : "-") + (krwView() && t.close ? ` <span class="muted">≈ ${krwFmt(t.close * S.fx)}</span>` : "");
    $("#tHi").textContent = t.high ? P(t.high) : "-";
    $("#tLo").textContent = t.low ? P(t.low) : "-";
    $("#tVol").textContent = t.quote_volume ? vol(t.quote_volume) + (st().quote === "USDT" ? " USDT" : "") : "-";
    const fb = $("#tFundBox");
    fb.hidden = !(st().venue === "bybit-linear");
    if (t.funding != null && t.next_funding) {
      const left = Math.max(0, t.next_funding - Date.now()), hh = Math.floor(left / 3.6e6), mm = Math.floor((left % 3.6e6) / 6e4), ss = Math.floor((left % 6e4) / 1000);
      $("#tFund").innerHTML = `<span class="${t.funding >= 0 ? "up" : "down"}">${(t.funding * 100).toFixed(4)}%</span> / ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
    }
    updPnlLines();
    document.title = T.active && t.close ? `${P(t.close)} ${coin(T.sym || "")} · 코인 자동매매` : "코인 자동매매";
  }

  // ---------------------------------------------------------- 코인 목록
  const PICK_INFO = {
    short: "<b>단타 추천</b> · 15분·1시간봉 기준. 배율(x)은 손절에 닿아도 증거금 손실이 약 20%가 되게 변동폭으로 계산(최대 20배). 움직임(15분 변동폭 0.35~2.5%)이 적당하고, 거래량이 늘고, 두 시간대 방향이 같은 코인이 위로 와요. 3분마다 다시 골라요.",
    long: "<b>장타 추천</b> · 4시간·일봉 기준. 배율(x)은 일봉 변동폭으로 계산(최대 5배). 일봉 추세가 튼튼하고(이평선·일목 위), 100일선 위, RSI가 과열되지 않은 코인이 위로 와요. 15분마다 다시 골라요.",
  };
  async function loadPicks(force) {
    const m = T.listMode; if (m === "all") return;
    const c = T.picks?.[m];
    if (!force && c && Date.now() - c.at < 60000) return renderList();
    if (!c) $("#cList").innerHTML = `<div class="spin">${m === "short" ? "단타" : "장타"} 종목 고르는 중… (거래대금 상위 30개 분석, 처음엔 10초쯤 걸려요)</div>`;
    try {
      const r = await api(`/picks?mode=${m}`);
      T.picks = T.picks || {}; T.picks[m] = { items: r.items, at: Date.now(), updated: r.updated };
    } catch (e) { if (!c) $("#cList").innerHTML = `<div class="muted small" style="padding:12px">${esc(e.message)}</div>`; return; }
    if (T.listMode === m) renderList();
  }
  function renderList() {
    if (T.listMode && T.listMode !== "all") return renderPicks();
    const held = new Set(T.positions.map((p) => p.symbol)), autos = new Set((S.autos || []).map((a) => a.symbol));
    let rows = T.list.filter((t) => !T.q || coin(t.symbol).includes(T.q.toUpperCase()));
    if (T.sort === "chg") rows = [...rows].sort((a, b) => b.change_pct - a.change_pct);
    if (T.sort === "fall") rows = [...rows].sort((a, b) => a.change_pct - b.change_pct);
    if (T.sort === "name") rows = [...rows].sort((a, b) => coin(a.symbol).localeCompare(coin(b.symbol)) * T.sortDir);
    if (T.sort === "px") rows = [...rows].sort((a, b) => (b.close - a.close) * T.sortDir);
    $$("#cHead span").forEach((h) => { const k = h.dataset.k, on = (k === "chg" && (T.sort === "chg" || T.sort === "fall")) || k === T.sort; h.classList.toggle("on", on); h.dataset.arrow = on ? (T.sort === "fall" || T.sortDir < 0 ? "▲" : "▼") : ""; });
    $$("#cSort button").forEach((x) => x.classList.toggle("on", x.dataset.s === T.sort));
    $("#cList").innerHTML = rows.map((t) => `<div class="c-row ${t.symbol === T.sym ? "on" : ""}" data-s="${esc(t.symbol)}">
      <span class="c-name">${held.has(t.symbol) ? '<i class="dot-held" title="보유 중"></i>' : autos.has(t.symbol) ? '<i class="dot-auto" title="자동매매 목록"></i>' : ""}${coin(t.symbol)}</span>
      <span class="num">${fp(t.close, st().quote === "KRW" ? Math.max(0, dec(t.close) - 2) : dec(t.close))}</span>
      <span class="num ${cls(t.change_pct)}">${pct(t.change_pct)}</span></div>`).join("") || `<div class="muted small" style="padding:12px">검색 결과가 없어요</div>`;
  }
  function renderPicks() {
    const m = T.listMode, c = T.picks?.[m]; if (!c) return;
    const live = Object.fromEntries(T.list.map((t) => [t.symbol, t]));
    const rows = c.items.filter((p) => !T.q || coin(p.symbol).includes(T.q.toUpperCase()));
    $("#cList").innerHTML = rows.map((p, i) => {
      const t = live[p.symbol] || p, close = t.close, ch = t.change_pct;
      return `<div class="c-row pick ${p.symbol === T.sym ? "on" : ""}" data-s="${esc(p.symbol)}">
        <span class="c-name" title="${esc(coin(p.symbol))}"><em class="rank">${i + 1}</em><span class="nm">${coin(p.symbol)}</span><i class="p-side ${p.side}">${p.side === "short" ? "숏" : "롱"}</i></span>
        <span class="num">${fp(close, st().quote === "KRW" ? Math.max(0, dec(close) - 2) : dec(close))}</span>
        <span class="num ${cls(ch)}">${pct(ch)}</span>
        <div class="p-line" title="${esc(`추천 ${p.lev}배 (손절 약 ${p.sl_pct.toFixed(1)}% 기준) · ` + p.tags.join(" · "))}"><b class="p-score">${p.score.toFixed(0)}점</b><b class="p-lev">${p.lev}x</b><span class="p-why">${esc(p.tags.join(" · "))}</span></div></div>`;
    }).join("") || `<div class="muted small" style="padding:12px">조건에 맞는 코인이 없어요</div>`;
    const ago = Math.round((Date.now() - c.updated) / 60000);
    infoRender(PICK_INFO[m] + ` <span class="muted">(${ago < 1 ? "방금" : ago + "분 전"} 분석 · 참고용)</span>`);
  }
  function infoRender(html) {
    const el = $("#cInfo"), fold = T.infoFold !== false;
    el.className = "c-info" + (fold ? " fold" : "");
    el.innerHTML = `<span class="ci-t">${html}</span><button class="ci-b">${fold ? "기준 보기" : "접기"}</button>`;
    el.querySelector(".ci-b").onclick = () => { T.infoFold = !fold; infoRender(html); };
  }
  function select(sym) {
    if (!sym || sym === T.sym) return;
    T.sym = sym; T.data = null; T.fitNext = true; T.tick = {}; T.plan = null; T.planShow = false;
    const t = T.list.find((x) => x.symbol === sym); if (t) Object.assign(T.tick, t);
    $("#tPx").dataset.v = "";
    renderList(); header();
    $("#sBody").innerHTML = `<div class="spin">불러오는 중…</div>`;
    loadChart(true); wsConnect(); if (T.mode === "tv") tvLoad();
  }

  // ---------------------------------------------------------- 오른쪽: 분석·진입 / 호가·체결
  function sideRender() {
    $$("#sTabs button").forEach((b) => b.classList.toggle("on", b.dataset.s === T.side));
    if (T.side === "book") return bookRender(true);
    if (T.side === "ai") return aiRender();
    if (T.side === "whale") return whaleRender();
    const d = T.data; if (!d) return;
    const e = d.entry, ta = d.ta, q = st().quote, lev = d.leverage || 1;
    const saved = JSON.parse(localStorage.getItem("calc") || "{}");
    $("#sBody").innerHTML = `
      ${e ? `<div class="box pos-box">
        <div class="bx-h"><h3>내 포지션</h3><span class="tag">${esc(S.strategies[e.strategy]?.name || "거래소 포지션")}</span></div>
        <div class="kv"><span>진입가</span><b class="num">${P(e.price)}</b></div>
        <div class="kv"><span>수량</span><b class="num">${qty(e.qty)}</b></div>
        <div class="kv"><span>평가 손익</span><b class="num" id="pPnl">-</b></div>
        ${e.liq ? `<div class="kv"><span>예상 청산가</span><b class="num" style="color:#b07cf0">${P(e.liq)}</b></div>` : ""}
        ${e.strategy === "manual" ? `
          <div class="kv"><span>손절가</span><input id="mSL" type="number" step="any" value="${e.stop_loss || ""}"></div>
          <div class="kv"><span>익절가</span><input id="mTP" type="number" step="any" value="${e.take_profit || ""}"></div>
          <button class="btn ghost sm full" id="mSave">손절·익절가 저장</button>`
          : `<div class="kv"><span>손절 / 익절</span><b class="num">${e.stop_loss ? P(e.stop_loss) : "-"} / ${e.take_profit ? P(e.take_profit) : "-"}</b></div>`}
        <div class="kv"><span>손절까지</span><b class="num" id="pToSL">-</b></div>
        <div class="kv"><span>익절까지</span><b class="num" id="pToTP">-</b></div>
        <button class="btn danger full" id="pClose" style="margin-top:8px">시장가로 청산</button>
      </div>` : ""}
      ${trackedBox()}
      <div class="box">
        <div class="bx-h"><h3>진입 계산기</h3><span class="muted small">롱 · ${lev}x</span></div>
        <div class="calc">
          <label>투입 자금 (${unit()})</label><input id="cAmt" type="number" step="any" min="0" value="${saved.unit === unit() && saved.amt != null ? saved.amt : unit() === "USDT" ? 100 : 100000}">
          <label>손절 기준</label><select id="cMode">
            <option value="sup" ${saved.mode === "sup" ? "selected" : ""}>가까운 지지선 아래</option>
            <option value="atr" ${saved.mode === "atr" ? "selected" : ""}>변동폭(ATR) 1.5배</option>
            <option value="pct" ${saved.mode === "pct" ? "selected" : ""}>직접 정한 %</option></select>
          <label>손절 %</label><input id="cPct" type="number" step="0.1" min="0.1" value="${saved.pct ?? 2}">
          <label>손익비 (익절 : 손절)</label><select id="cRR">${[1.5, 2, 3].map((r) => `<option value="${r}" ${(saved.rr ?? 2) == r ? "selected" : ""}>${r} : 1</option>`).join("")}</select>
        </div>
        <div id="cOut" class="calc-out"></div>
        <div class="row2"><button class="btn ghost sm" id="cShow">${T.planShow ? "차트에서 숨기기" : "차트에 표시"}</button><button class="btn sm buy" id="cGo">이 계획으로 롱 진입</button></div>
        <div class="muted tiny">${st().trading_mode === "live" ? "실거래 모드예요. 진짜 돈으로 시장가 주문이 나가요." : "모의매매 모드예요. 가짜 돈으로 진입해요."} 진입 후 손절·익절가에 닿으면 프로그램이 3초 안에 자동으로 닫아요(프로그램이 켜져 있을 때).</div>
      </div>
      ${ta ? `<div class="box">
        <div class="bx-h"><h3>기술 분석</h3><span class="verdict v${Math.sign(ta.score)}">${esc(ta.verdict)}</span></div>
        <div class="gauge"><div style="left:${((ta.score + 5) / 10) * 100}%"></div></div>
        <div class="gauge-l"><span>매도 우위</span><span>중립</span><span>매수 우위</span></div>
        <div class="kv"><span>RSI(14)</span><b class="num ${ta.rsi > 70 ? "up" : ta.rsi < 30 ? "down" : ""}">${ta.rsi.toFixed(1)}</b></div>
        <div class="kv"><span>MACD</span><b>${ta.macd}</b></div>
        <div class="kv"><span>이동평균 20 / 50</span><b class="num">${P(ta.ma20)} / ${P(ta.ma50)}</b></div>
        <div class="kv"><span>일목균형표</span><b>${ta.cloud}</b></div>
        <div class="kv"><span>볼린저 밴드</span><b class="num">${P(ta.bb_lo)} ~ ${P(ta.bb_up)}</b></div>
        <div class="kv"><span>변동폭 ATR(14)</span><b class="num">${P(ta.atr)} (${ta.atr_pct.toFixed(2)}%)</b></div>
        ${ta.notes.length ? `<ul class="notes">${ta.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
      </div>` : ""}
      <div class="box"><h3>지지·저항선</h3>${levelRows(d)}</div>`;
    const sv = () => localStorage.setItem("calc", JSON.stringify({ unit: unit(), amt: $("#cAmt").value, mode: $("#cMode").value, pct: $("#cPct").value, rr: $("#cRR").value }));
    ["cAmt", "cMode", "cPct", "cRR"].forEach((id) => ($("#" + id).oninput = () => { sv(); calc(); }));
    $("#cShow").onclick = () => { T.planShow = !T.planShow; $("#cShow").textContent = T.planShow ? "차트에서 숨기기" : "차트에 표시"; lines(); };
    $("#cGo").onclick = enterPlan;
    if (e) {
      $("#pClose").onclick = async () => {
        if (!confirm(`${coin(T.sym)} 포지션 ${qty(e.qty)}개를 시장가로 청산할까요?`)) return;
        await act(() => api("/position/close", { method: "POST", body: { symbol: T.sym, qty: e.qty } }), "청산했어요");
        loadChart(false); loadPositions();
      };
      if ($("#mSave")) $("#mSave").onclick = async () => {
        await act(() => api(`/manual/${e.auto_id}`, { method: "PUT", body: { sl: +$("#mSL").value || 0, tp: +$("#mTP").value || 0 } }), "손절·익절가를 바꿨어요");
        loadChart(false);
      };
    }
    bindTracked();
    calc(); livePos();
  }

  // ---------------------------------------------------------- 직접 입력 포지션 (API 없이 진입가만 넣어 추적)
  async function loadTracked() {
    let list; try { list = await api("/tracked"); } catch { return; }
    const sig = JSON.stringify(list); if (sig === T.trackedSig) return; T.trackedSig = sig;
    T.tracked = list;
    if (T.data) lines();
  }
  function trackedBox() {
    const mine = T.tracked.filter((t) => t.symbol === T.sym);
    const f = T.tf && T.tf.sym === T.sym ? T.tf : { sym: T.sym, side: "long", entry: "", amt: "", lev: st().leverage > 1 ? st().leverage : 5, sl: "", tp: "", id: 0 };
    T.tf = f;
    return `<div class="box tr-box">
      <div class="bx-h"><h3>진입가 직접 입력</h3><span class="muted small">BTCC 등 다른 거래소 포지션</span></div>
      ${mine.map((t) => `<div class="trk ${t.side}" data-id="${t.id}">
        <div class="trk-h"><b class="${t.side === "short" ? "down" : "up"}">${t.side === "short" ? "숏" : "롱"} ${t.lev}x</b><span class="num">진입 ${P(t.entry)}</span><b class="num trk-pnl">-</b></div>
        <div class="trk-s muted small num">증거금 ${won(t.margin, 0)} · 수량 ${qty(t.qty)} · 손절 ${t.sl ? P(t.sl) : "-"} · 익절 ${t.tp ? P(t.tp) : "-"}</div>
        <div class="trk-a"><button class="btn ghost sm" data-te="${t.id}">수정</button><button class="btn ghost sm" data-tc="${t.id}">청산 기록</button><button class="btn ghost sm" data-td="${t.id}">삭제</button></div>
      </div>`).join("")}
      <div class="seg side-seg" id="tfSide"><button data-v="long" class="${f.side === "long" ? "on long" : ""}">롱 (매수)</button><button data-v="short" class="${f.side === "short" ? "on short" : ""}">숏 (매도)</button></div>
      <div class="calc">
        <label>진입가</label><div class="in-btn"><input id="tfEntry" type="number" step="any" placeholder="${P(T.tick.close)}" value="${f.entry}"><button class="btn ghost sm" id="tfNow" title="현재가 넣기">현재가</button></div>
        <label>투입 증거금 (${unit()})</label><input id="tfAmt" type="number" step="any" min="0" value="${f.amt}">
        <label>레버리지 (배)</label><input id="tfLev" type="number" step="1" min="1" max="200" value="${f.lev}">
        <label>손절가 (선택)</label><input id="tfSL" type="number" step="any" value="${f.sl}">
        <label>익절가 (선택)</label><input id="tfTP" type="number" step="any" value="${f.tp}">
      </div>
      <div class="row2"><button class="btn ghost sm" id="tfAuto">손절·익절 자동 계산</button><button class="btn sm ${f.side === "short" ? "sell" : "buy"}" id="tfSave">${f.id ? "수정 저장" : "차트에 포지션 추가"}</button></div>
      ${f.id ? `<button class="btn ghost sm full" id="tfCancel">수정 취소</button>` : ""}
      <div class="muted tiny">진입가 선에 실시간 손익(+/−)이 붙어요. 주문은 나가지 않아요. 청산하면 손익이 매매 기록과 30일 리포트에 남아요.</div>
    </div>`;
  }
  function bindTracked() {
    const box = document.querySelector(".tr-box"); if (!box) return;
    const sv = () => Object.assign(T.tf, { entry: $("#tfEntry").value, amt: $("#tfAmt").value, lev: $("#tfLev").value, sl: $("#tfSL").value, tp: $("#tfTP").value });
    ["tfEntry", "tfAmt", "tfLev", "tfSL", "tfTP"].forEach((id) => ($("#" + id).oninput = sv));
    $("#tfSide").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; sv(); T.tf.side = b.dataset.v; sideRender(); };
    $("#tfNow").onclick = () => { $("#tfEntry").value = +(T.tick.close || 0).toFixed(pxd()); sv(); };
    $("#tfAuto").onclick = () => {
      const entry = +$("#tfEntry").value || T.tick.close, d = T.data, atr = d?.ta?.atr || entry * 0.01, dir = T.tf.side === "short" ? -1 : 1;
      let sl = entry - dir * atr * 1.5;
      const lv = (d?.levels || []).filter((l) => (dir > 0 ? l.kind === "support" && l.price < entry : l.kind === "resistance" && l.price > entry)).sort((a, b) => dir * (b.price - a.price))[0];
      if (lv && Math.abs(entry - lv.price) / entry < 0.12) sl = lv.price - dir * atr * 0.25;
      const tp = entry + dir * Math.abs(entry - sl) * 2;
      $("#tfEntry").value = +entry.toFixed(pxd()); $("#tfSL").value = +sl.toFixed(pxd()); $("#tfTP").value = +tp.toFixed(pxd()); sv();
      toast(`손절 ${lv ? (dir > 0 ? "지지선 아래" : "저항선 위") : "ATR 1.5배"}, 익절은 손익비 2:1로 넣었어요`);
    };
    $("#tfSave").onclick = async () => {
      sv(); const f = T.tf;
      const body = { symbol: T.sym, side: f.side, entry: +f.entry || T.tick.close, margin: toQ(+f.amt || 0), lev: +f.lev || 1, sl: +f.sl || 0, tp: +f.tp || 0 };
      if (!(body.margin > 0)) return toast("투입 증거금을 넣어 주세요", true);
      try {
        await api(f.id ? `/tracked/${f.id}` : "/tracked", { method: f.id ? "PUT" : "POST", body });
        toast(f.id ? "포지션을 수정했어요" : `${coin(T.sym)} ${f.side === "short" ? "숏" : "롱"} 포지션을 차트에 넣었어요`);
        T.tf = null; await loadTracked(); sideRender(); loadPositions();
      } catch (e) { toast(e.message, true); }
    };
    if ($("#tfCancel")) $("#tfCancel").onclick = () => { T.tf = null; sideRender(); };
    box.querySelectorAll("[data-te]").forEach((b) => (b.onclick = () => {
      const t = T.tracked.find((x) => x.id === +b.dataset.te); if (!t) return;
      T.tf = { sym: T.sym, id: t.id, side: t.side, entry: t.entry, amt: +fromQ(t.margin).toFixed(2), lev: t.lev, sl: t.sl || "", tp: t.tp || "" }; sideRender();
    }));
    box.querySelectorAll("[data-tc]").forEach((b) => (b.onclick = () => trackedClose(+b.dataset.tc)));
    box.querySelectorAll("[data-td]").forEach((b) => (b.onclick = async () => {
      if (!confirm("이 포지션을 기록 없이 지울까요?")) return;
      await api(`/tracked/${b.dataset.td}`, { method: "DELETE" }).catch((e) => toast(e.message, true));
      await loadTracked(); sideRender(); loadPositions();
    }));
    liveTracked();
  }
  async function trackedClose(id) {
    const t = T.tracked.find((x) => x.id === id); if (!t) return;
    const px = t.symbol === T.sym ? T.tick.close : T.list.find((x) => x.symbol === t.symbol)?.close;
    const inp = prompt(`${coin(t.symbol)} ${t.side === "short" ? "숏" : "롱"} 포지션을 청산한 가격을 넣어 주세요. (비우면 현재가)`, px ? String(+px.toFixed(dec(px))) : "");
    if (inp === null) return;
    try {
      const r = await api(`/tracked/${id}/close`, { method: "POST", body: { price: +inp || 0 } });
      toast(`청산 기록: ${signed(r.pnl, (v) => won(v))}`);
      await loadTracked(); if (T.side === "ana") sideRender(); loadPositions(); refresh().catch(() => {});
    } catch (e) { toast(e.message, true); }
  }
  function liveTracked() {
    document.querySelectorAll(".trk[data-id]").forEach((el) => {
      const t = T.tracked.find((x) => x.id === +el.dataset.id), p = T.tick.close; if (!t || !p) return;
      const dir = t.side === "short" ? -1 : 1, pnl = (p - t.entry) * t.qty * dir;
      const b = el.querySelector(".trk-pnl"); b.className = "num trk-pnl " + cls(pnl); b.textContent = pnlText(dir, t.entry, t.qty, t.lev);
    });
  }

  // ---------------------------------------------------------- 고래 움직임
  const wusd = (v) => {
    if (krwView()) { const k = v * S.fx; return k >= 1e8 ? (k / 1e8).toFixed(1) + "억원" : Math.round(k / 1e4).toLocaleString("ko-KR") + "만원"; }
    return v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : "$" + Math.round(v / 1e3) + "K";
  };
  async function loadWhale() {
    if (!T.sym || T.whaleLoading) return;
    const sym = T.sym, iv = T.iv; T.whaleLoading = true;
    try {
      const w = await api(`/whale?symbol=${encodeURIComponent(sym)}&interval=${iv}`);
      if (sym !== T.sym || iv !== T.iv) return;
      if (!T.whale || T.whale.symbol !== sym || T.whale.interval !== iv) T.whLive = [];
      T.whale = w; T.whaleErr = null;
    } catch (e) { if (sym === T.sym) { T.whale = null; T.whaleErr = e.message; } }
    finally { T.whaleLoading = false; }
    lines(); drawWhale();
    if (T.side === "whale") whaleRender();
    if (T.side === "ai") aiWhaleMini();
  }
  // 차트 표시: 거래대금 급증 봉 + 큰 체결을 봉 위/아래 고래 표시로
  function drawWhale() {
    if (!candle || !T.data) return;
    const w = T.whale;
    if (T.mode !== "lw" || !$("#optWhale")?.checked || !w || w.symbol !== T.sym || w.interval !== T.iv) { candle.setMarkers([]); return; }
    const step = T.data.step_ms || 60000, first = T.data.candles[0]?.t || 0, b = new Map();
    const put = (t, side, usd, big) => {
      const k = Math.floor(t / step) * step; if (k < first) return;
      const key = k + side, o = b.get(key) || { t: k, side, usd: 0, big: false };
      o.usd += usd; o.big = o.big || big; b.set(key, o);
    };
    w.candles.forEach((c) => put(c.t, c.side, c.usd, false));
    w.big.forEach((x) => put(x.t, x.side, x.usd, true));
    T.whLive.forEach((x) => put(x.t, x.side, x.usd, true));
    const arr = [...b.values()];
    const top = new Set([...arr].sort((a, c) => c.usd - a.usd).slice(0, 6));
    candle.setMarkers(arr.sort((a, c) => a.t - c.t || (a.side > c.side ? 1 : -1)).map((o) => ({
      time: toT(o.t), position: o.side === "buy" ? "belowBar" : "aboveBar",
      color: o.side === "buy" ? UP : DOWN, shape: o.side === "buy" ? "arrowUp" : "arrowDown",
      text: top.has(o) ? "🐋" + wusd(o.usd) : o.big ? "🐋" : "", size: top.has(o) ? 1.4 : 1,
    })));
  }
  let whaleRaf = 0;
  function whaleLive(t) {
    const w = T.whale; if (!w || w.symbol !== T.sym) return;
    const usd = +t.p * +t.v; if (usd < w.threshold) return;
    const side = t.S === "Buy" ? "buy" : "sell";
    T.whLive.push({ t: +t.T, side, usd, price: +t.p }); if (T.whLive.length > 200) T.whLive.shift();
    if (!whaleRaf) whaleRaf = setTimeout(() => { whaleRaf = 0; drawWhale(); if (T.side === "whale") whaleRender(); }, 800);
    if (usd >= w.threshold * 2) window.notify?.({ kind: "whale", key: "whale" + T.sym, level: side === "buy" ? "good" : "warn", title: `🐋 ${coin(T.sym)} 고래 ${side === "buy" ? "매수" : "매도"} ${wusd(usd)}`, body: `${P(+t.p)} 에서 한 번에 체결됐어요`, sym: T.sym, cooldown: 60000 });
  }
  function whaleRender() {
    const w = T.whale;
    if (T.whaleErr) { $("#sBody").innerHTML = `<div class="box err">${esc(T.whaleErr)}</div>`; return; }
    if (!w || w.symbol !== T.sym) { $("#sBody").innerHTML = `<div class="spin">${coin(T.sym || "")} 고래 움직임 확인 중…</div>`; loadWhale(); return; }
    const live = T.whLive.filter((x) => Date.now() - x.t < 3600000);
    const big = [...live.map((x) => ({ ...x, live: true })), ...w.big].sort((a, b) => b.t - a.t).slice(0, 12);
    const tot = w.buy_usd + w.sell_usd, bp = tot ? (w.buy_usd / tot) * 100 : 50;
    const cls2 = w.score >= 20 ? "long" : w.score <= -20 ? "short" : "wait";
    const pos = Math.max(2, Math.min(98, 50 + w.score / 2));
    const tm = (t) => new Date(t).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
    const opt = (v, f) => (v == null ? "-" : f(v));
    const walls = (side) => w.walls.filter((x) => x.side === side).sort((a, b) => (side === "ask" ? a.price - b.price : b.price - a.price));
    $("#sBody").innerHTML = `
      <div class="box ai-card ${cls2}">
        <div class="bx-h"><h3>🐋 고래 움직임</h3><span class="muted small">${w.demo ? "연습용 데이터" : "바이비트 공개 데이터"} · <a href="#" id="whRe">다시 보기</a></span></div>
        <div class="ai-verdict"><b>${esc(w.verdict)}</b><span class="num">점수 ${w.score > 0 ? "+" : ""}${w.score}</span></div>
        <div class="gauge"><div style="left:${pos}%"></div></div>
        <div class="gauge-l"><span>매도 우위</span><span>중립</span><span>매수 우위</span></div>
        ${w.note ? `<div class="hint" style="margin-top:6px">${esc(w.note)}</div>` : ""}
      </div>
      <div class="box">
        <h3>큰 체결 <span class="muted small">최근 ${Math.round(w.window_min)}분 · ${wusd(w.threshold)} 이상</span></h3>
        <div class="wh-bar"><i class="b" style="width:${bp}%"></i><i class="s" style="width:${100 - bp}%"></i></div>
        <div class="wh-sum"><span class="up">매수 ${wusd(w.buy_usd)} · ${w.buy_n}건</span><span class="down">매도 ${wusd(w.sell_usd)} · ${w.sell_n}건</span></div>
        <div class="wh-list">${big.map((x) => `<div><span class="muted">${tm(x.t)}${x.live ? " ●" : ""}</span><b class="${x.side === "buy" ? "up" : "down"}">${x.side === "buy" ? "매수" : "매도"}</b><span class="num">${P(x.price)}</span><span class="num">${wusd(x.usd)}</span></div>`).join("") || `<div class="muted small">아직 큰 체결이 없어요</div>`}</div>
      </div>
      <div class="box">
        <h3>호가 벽 <span class="muted small">현재가 ±3% 안 큰 주문</span></h3>
        <div class="wh-walls">
          ${walls("ask").reverse().map((x) => `<div class="ask"><span>매도벽</span><span class="num">${P(x.price)}</span><span class="num">${wusd(x.usd)}</span><span class="num muted">${pct(x.dist_pct)}</span></div>`).join("")}
          <div class="now"><span>현재가</span><span class="num">${P(T.tick.close || w.price)}</span><span></span><span></span></div>
          ${walls("bid").map((x) => `<div class="bid"><span>매수벽</span><span class="num">${P(x.price)}</span><span class="num">${wusd(x.usd)}</span><span class="num muted">${pct(x.dist_pct)}</span></div>`).join("")}
        </div>
        <div class="hint">차트에 점선으로 표시돼요. 벽은 언제든 취소될 수 있어요(허수 주의).</div>
      </div>
      <div class="box">
        <h3>선물 자금 흐름</h3>
        <div class="kv"><span>미결제약정(OI) 1시간 · 4시간 · 24시간</span><b class="num">${opt(w.oi_chg_1h, pct)} · ${opt(w.oi_chg_4h, pct)} · ${opt(w.oi_chg_24h, pct)}</b></div>
        <div class="kv"><span>가격 4시간 변화</span><b class="num ${cls(w.px_chg_4h)}">${pct(w.px_chg_4h)}</b></div>
        <div class="kv"><span>롱 · 숏 계정 비율</span><b class="num">${opt(w.long_ratio, (v) => `${(v * 100).toFixed(0)}% · ${(100 - v * 100).toFixed(0)}%`)}${w.long_chg_24h != null ? ` <em class="muted">(24시간 롱 ${w.long_chg_24h > 0 ? "+" : ""}${w.long_chg_24h.toFixed(1)}%p)</em>` : ""}</b></div>
        <div class="kv"><span>펀딩비</span><b class="num">${opt(w.funding, (v) => (v * 100).toFixed(4) + "%")}</b></div>
      </div>
      <div class="box">
        <h3>판단 근거</h3>
        <ul class="notes">${w.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
        <div class="hint">차트의 🐋 화살표: 위(빨강)=큰 매도, 아래(초록)=큰 매수. 거래대금이 평소보다 크게 튄 봉과 큰 체결을 표시해요. 참고용이에요.</div>
      </div>`;
    $("#whRe").onclick = (e) => { e.preventDefault(); T.whale.at = 0; loadWhale(); };
  }
  function aiWhaleMini() {
    const w = T.whale, box = $("#sBody"); if (!box || !w || w.symbol !== T.sym || T.side !== "ai") return;
    box.querySelector(".wh-mini")?.remove();
    const el = document.createElement("div");
    el.className = "box wh-mini";
    el.innerHTML = `<div class="kv"><span>🐋 고래</span><b class="${w.score >= 20 ? "up" : w.score <= -20 ? "down" : ""}">${esc(w.verdict)} (${w.score > 0 ? "+" : ""}${w.score})</b></div><a href="#" class="small">자세히 보기 →</a>`;
    el.querySelector("a").onclick = (e) => { e.preventDefault(); T.side = "whale"; sideRender(); };
    const first = box.querySelector(".box"); if (first) first.after(el); else box.prepend(el);
  }

  // ---------------------------------------------------------- AI 추천
  async function loadAI(force) {
    if (!T.sym || T.aiLoading === T.sym) return;
    if (!force && T.ai && T.ai.symbol === T.sym && Date.now() - T.aiAt < 60000) return;
    const sym = T.sym; T.aiLoading = sym;
    try { await loadAI2(sym); } finally { T.aiLoading = null; }
    if (T.side === "ai") aiRender();
  }
  async function loadAI2(sym) {
    try { const a = await api(`/ai?symbol=${encodeURIComponent(sym)}`); if (sym !== T.sym) return; T.ai = a; T.aiAt = Date.now(); }
    catch (e) { T.ai = { error: e.message, symbol: sym }; }
    if (!T.macro || Date.now() - (T.macroAt || 0) > 300000) { T.macro = await api("/macro").catch(() => ({})); T.macroAt = Date.now(); }
  }
  function aiRender() {
    const a = T.ai;
    if (!a || a.symbol !== T.sym) { $("#sBody").innerHTML = `<div class="spin">${coin(T.sym || "")} 분석 중… (15분·1시간·4시간·일봉)</div>`; if (T.aiLoading !== T.sym) loadAI(true); return; }
    if (a.error) { $("#sBody").innerHTML = `<div class="box err">${esc(a.error)}</div>`; return; }
    const sideCls = a.side === "long" ? "long" : a.side === "short" ? "short" : "wait", pl = a.plan || {}, m = T.macro || {};
    const tfBar = (v) => `<div class="tf-row"><span>${v.name}</span><div class="tf-track"><i style="${v.score >= 0 ? `left:50%;width:${v.score / 2}%;background:${UP}` : `right:50%;width:${-v.score / 2}%;background:${DOWN}`}"></i></div><b class="${cls(v.score)}">${v.trend}</b></div>`;
    const ago = Math.max(0, Math.round((Date.now() - a.at) / 1000));
    $("#sBody").innerHTML = `
      <div class="box ai-card ${sideCls}">
        <div class="bx-h"><h3>AI 포지션 추천</h3><span class="muted small">${ago < 60 ? `${ago}초 전` : `${Math.round(ago / 60)}분 전`} · <a href="#" id="aiRe">다시 분석</a></span></div>
        <div class="ai-verdict"><b>${esc(a.label)}</b><span class="num">신뢰도 ${a.confidence.toFixed(0)}%</span></div>
        <div class="gauge"><div style="left:${(a.score + 100) / 2}%"></div></div>
        <div class="gauge-l"><span>숏 우위</span><span>관망</span><span>롱 우위</span></div>
        ${a.side !== "wait" ? `
        <div class="kv"><span>진입가 (지금)</span><b class="num">${P(pl.entry)}</b></div>
        ${pl.limit_entry ? `<div class="kv"><span>대기 진입가 (더 유리)</span><b class="num">${P(pl.limit_entry)}</b></div>` : ""}
        <div class="kv"><span>손절가 <small class="muted">${esc(pl.sl_why)}</small></span><b class="num down">${P(pl.sl)} (${pct((pl.sl / pl.entry - 1) * 100)})</b></div>
        <div class="kv"><span>1차 익절 (1.5 : 1)</span><b class="num up">${P(pl.tp1)} (${pct((pl.tp1 / pl.entry - 1) * 100)})</b></div>
        <div class="kv"><span>2차 익절 (2.5 : 1)</span><b class="num up">${P(pl.tp2)} (${pct((pl.tp2 / pl.entry - 1) * 100)})</b></div>
        <div class="kv"><span>권장 레버리지</span><b>${esc(a.lev_hint)}</b></div>
        <div class="row2"><button class="btn ghost sm" id="aiShow">${T.planShow && T.plan?.ai ? "차트에서 숨기기" : "차트에 표시"}</button><button class="btn sm ${a.side === "short" ? "sell" : "buy"}" id="aiUse">진입가 입력에 넣기</button></div>`
        : `<div class="muted small" style="margin:6px 0">방향이 뚜렷하지 않아요. 아래 시간대별 흐름과 지지·저항을 보고 돌파·이탈을 기다리는 게 좋아요.</div>`}
      </div>
      <div class="box"><h3>시간대별 흐름</h3>${a.timeframes.map(tfBar).join("")}</div>
      <div class="box"><h3>판단 근거</h3><ul class="notes">${a.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
        <div class="kv"><span>가까운 저항</span><b class="num">${a.resistances.map((l) => P(l.price)).join(" · ") || "-"}</b></div>
        <div class="kv"><span>가까운 지지</span><b class="num">${a.supports.map((l) => P(l.price)).join(" · ") || "-"}</b></div>
      </div>
      <div class="box"><h3>시장 심리 · 외부 참고</h3>
        <div class="kv"><span>공포·탐욕 지수</span><b class="num">${m.fng != null ? `${m.fng} · ${esc(m.fng_label)}` : "-"}</b></div>
        <div class="kv"><span>비트코인 점유율</span><b class="num">${m.btc_dom ? m.btc_dom.toFixed(1) + "%" : "-"}</b></div>
        <div class="kv"><span>전체 시가총액 (24시간)</span><b class="num ${cls(m.mcap_change)}">${m.total_mcap ? `${(m.total_mcap / 1e12).toFixed(2)}조 달러 ${pct(m.mcap_change)}` : "-"}</b></div>
        <button class="btn ghost sm full" id="tvTA">TradingView 기술 분석 의견 보기</button>
        <div id="tvTABox"></div>
        <div class="muted tiny" style="margin-top:6px">${esc(a.disclaimer)} 출처: 바이비트 캔들, alternative.me, CoinGecko, TradingView.</div>
      </div>`;
    $("#aiRe").onclick = (e) => { e.preventDefault(); T.ai = null; aiRender(); };
    if ($("#aiShow")) $("#aiShow").onclick = () => {
      if (T.planShow && T.plan?.ai) { T.planShow = false; } else { T.plan = { ai: true, side: a.side, entry: pl.entry, sl: pl.sl, tp: pl.tp1, tp2: pl.tp2, limit: pl.limit_entry }; T.planShow = true; }
      lines(); aiRender();
    };
    if ($("#aiUse")) $("#aiUse").onclick = () => {
      T.tf = { sym: T.sym, id: 0, side: a.side, entry: +pl.entry.toFixed(pxd()), amt: T.tf?.amt || "", lev: T.tf?.lev || (st().leverage > 1 ? st().leverage : 5), sl: +pl.sl.toFixed(pxd()), tp: +pl.tp1.toFixed(pxd()) };
      T.side = "ana"; sideRender(); document.querySelector(".tr-box")?.scrollIntoView({ block: "start" });
      toast("추천 진입가·손절·익절을 넣었어요. 투입 증거금만 넣고 추가하세요");
    };
    $("#tvTA").onclick = () => tvTA();
    aiWhaleMini();
  }
  function tvTA() {
    const box = $("#tvTABox"); if (!box) return;
    box.innerHTML = '<div class="tradingview-widget-container"><div class="tradingview-widget-container__widget"></div></div>';
    const sc = document.createElement("script");
    sc.src = "https://s3.tradingview.com/external-embedding/embed-widget-technical-analysis.js"; sc.async = true;
    sc.textContent = JSON.stringify({ interval: "1h", width: "100%", isTransparent: true, height: 420, symbol: tvSymbol(), showIntervalTabs: true, displayMode: "single", locale: "kr", colorTheme: "dark" });
    sc.onerror = () => (box.innerHTML = '<div class="muted small">TradingView에 연결하지 못했어요.</div>');
    box.firstChild.appendChild(sc);
    $("#tvTA").hidden = true;
  }
  function levelRows(d) {
    const p = T.tick.close || d.price;
    const res = d.levels.filter((l) => l.kind === "resistance").sort((a, b) => a.price - b.price);
    const sup = d.levels.filter((l) => l.kind === "support").sort((a, b) => b.price - a.price);
    const row = (l) => `<div class="kv"><span>${l.kind === "resistance" ? "저항" : "지지"} · ${l.touches}번 닿음</span><b class="num">${P(l.price)} <span class="${cls(l.price - p)}">${pct((l.price / p - 1) * 100)}</span></b></div>`;
    return (res.length ? res.map(row).join("") : `<div class="muted small">위쪽 저항선 없음</div>`) + `<div class="kv now"><span>현재가</span><b class="num">${P(p)}</b></div>` + (sup.length ? sup.map(row).join("") : `<div class="muted small">아래쪽 지지선 없음</div>`);
  }

  // 진입 계산: 자금·레버리지·손절 기준 → 진입가, 손절가, 익절가, 수량, 최대 손실
  function calc() {
    const out = $("#cOut"); if (!out || !T.data) return;
    const d = T.data, entry = T.tick.close || d.price, lev = d.leverage || 1, fee = d.fee || 0.001;
    const amt = toQ(+$("#cAmt").value || 0), mode = $("#cMode").value, rr = +$("#cRR").value, atr = d.ta?.atr || entry * 0.01;
    $("#cPct").disabled = mode !== "pct";
    let sl, why;
    const sup = d.levels.filter((l) => l.kind === "support" && l.price < entry).sort((a, b) => b.price - a.price)[0];
    if (mode === "sup" && sup && (entry - sup.price) / entry < 0.12) { sl = sup.price - atr * 0.25; why = `지지선 ${P(sup.price)} 아래`; }
    else if (mode === "pct") { sl = entry * (1 - (+$("#cPct").value || 2) / 100); why = `진입가 −${$("#cPct").value}%`; }
    else { sl = entry - atr * 1.5; why = mode === "sup" ? "가까운 지지선이 없어 ATR 1.5배" : "ATR 1.5배"; }
    const risk = entry - sl, tpRR = entry + risk * rr;
    const res = d.levels.filter((l) => l.kind === "resistance" && l.price > entry).sort((a, b) => a.price - b.price)[0];
    const tp = tpRR;
    const size = amt * lev, q = size / entry;
    const loss = q * risk + size * fee * 2, gain = q * (tp - entry) - size * fee * 2;
    const liq = lev > 1 ? entry * (1 - 1 / lev + 0.005) : 0;
    T.plan = { entry, sl, tp, amt, q };
    const w = [];
    if (liq && sl <= liq) w.push("손절가보다 청산가가 먼저 와요. 레버리지를 낮추거나 손절을 좁히세요.");
    if (amt > 0 && (loss / amt) > 0.3) w.push(`손절 시 자금의 ${((loss / amt) * 100).toFixed(0)}%를 잃어요. 자금을 줄이거나 레버리지를 낮추세요.`);
    if (res && res.price < tp) w.push(`익절가 전에 저항선 ${P(res.price)}(${pct((res.price / entry - 1) * 100)})이 있어요.`);
    const m = (v) => won(v, 0);
    out.innerHTML = `
      <div class="kv"><span>진입가 (시장가)</span><b class="num">${P(entry)}</b></div>
      <div class="kv"><span>손절가 <small class="muted">${esc(why)}</small></span><b class="num down">${P(sl)} (${pct((sl / entry - 1) * 100)})</b></div>
      <div class="kv"><span>익절가 <small class="muted">손익비 ${rr}:1</small></span><b class="num up">${P(tp)} (${pct((tp / entry - 1) * 100)})</b></div>
      <div class="kv"><span>포지션 크기</span><b class="num">${m(size)} · ${qty(q)}개</b></div>
      <div class="kv"><span>손절 시 손실</span><b class="num down">−${m(loss)} (${amt ? ((loss / amt) * 100).toFixed(1) : 0}%)</b></div>
      <div class="kv"><span>익절 시 이익</span><b class="num up">+${m(gain)} (${amt ? ((gain / amt) * 100).toFixed(1) : 0}%)</b></div>
      ${liq ? `<div class="kv"><span>예상 청산가</span><b class="num" style="color:#b07cf0">${P(liq)} (${pct((liq / entry - 1) * 100)})</b></div>` : ""}
      ${w.map((x) => `<div class="warnline">${esc(x)}</div>`).join("")}`;
    if (T.planShow) lines();
  }
  async function enterPlan() {
    const p = T.plan; if (!p || !p.amt) return toast("투입 자금을 넣어 주세요", true);
    const mode = st().trading_mode === "live" ? "실거래(진짜 돈)" : "모의매매";
    if (!confirm(`[${mode}] ${coin(T.sym)} 롱 진입\n투입 ${won(p.amt, 0)} × ${T.data.leverage}배\n손절 ${P(p.sl)} / 익절 ${P(p.tp)}\n시장가로 진입할까요?`)) return;
    const r = await act(() => api("/manual/open", { method: "POST", body: { symbol: T.sym, amount: p.amt, sl: p.sl, tp: p.tp } }));
    if (r) { toast(`${coin(T.sym)} ${qty(r.qty)}개 @ ${P(r.price)} 진입했어요`); T.planShow = false; loadChart(false); loadPositions(); }
  }
  function livePos() { // 내 포지션 칸을 실시간 가격으로 갱신
    liveTracked();
    const e = T.data?.entry, p = T.tick.close; if (!e || !p || !$("#pPnl")) return;
    const pnl = (p - e.price) * e.qty, pp = (p / e.price - 1) * 100 * (e.leverage || 1);
    $("#pPnl").innerHTML = `<span class="${cls(pnl)}">${signed(pnl, (v) => won(v))} (${pct(pp)})</span>`;
    $("#pToSL").innerHTML = e.stop_loss ? `${P(e.stop_loss)} <span class="down">${pct((e.stop_loss / p - 1) * 100)}</span>` : "-";
    $("#pToTP").innerHTML = e.take_profit ? `${P(e.take_profit)} <span class="up">${pct((e.take_profit / p - 1) * 100)}</span>` : "-";
    // 아래 포지션 표의 이 코인 줄도
    const row = document.querySelector(`#bBody tr[data-s="${CSS.escape(T.sym)}"]:not([data-tid])`);
    if (row) { row.querySelector(".r-px").textContent = P(p); const r = row.querySelector(".r-pnl"); r.className = "num r-pnl " + cls(pnl); r.textContent = `${signed(pnl, (v) => won(v))} (${pct(pp)})`; }
  }

  // 호가·체결
  let bookRaf = 0;
  function bookSoon() { if (T.side === "book" && !bookRaf) bookRaf = setTimeout(() => { bookRaf = 0; bookRender(); }, 200); }
  function bookRender(force) {
    const body = $("#sBody"); if (T.side !== "book") return;
    if (!isBybitLive()) { body.innerHTML = `<div class="box muted small">호가·체결은 바이비트 실시간 시세에서만 보여요. 설정에서 거래소를 바이비트, 시세를 "거래소 실시간 시세"로 두세요.</div>`; return; }
    const asks = [...T.book.a.entries()].map(([p, q]) => [+p, q]).sort((a, b) => a[0] - b[0]).slice(0, 12).reverse();
    const bids = [...T.book.b.entries()].map(([p, q]) => [+p, q]).sort((a, b) => b[0] - a[0]).slice(0, 12);
    const mx = Math.max(1e-12, ...asks.map((x) => x[1]), ...bids.map((x) => x[1]));
    const sumA = asks.reduce((s, x) => s + x[1], 0), sumB = bids.reduce((s, x) => s + x[1], 0), br = sumA + sumB ? (sumB / (sumA + sumB)) * 100 : 50;
    const row = (x, side) => `<div class="ob-row ${side}"><i style="width:${(x[1] / mx) * 100}%"></i><span class="num">${P(x[0])}</span><span class="num">${fmtQ(x[1])}</span></div>`;
    body.innerHTML = `<div class="box ob">
      <div class="ob-h"><span>가격</span><span>수량</span></div>
      ${asks.map((x) => row(x, "ask")).join("") || '<div class="muted small">호가 받는 중…</div>'}
      <div class="ob-mid num ${cls((T.tick.close || 0) - (+$("#tPx").dataset.v || 0))}">${P(T.tick.close)}</div>
      ${bids.map((x) => row(x, "bid")).join("")}
      <div class="ob-ratio"><div style="width:${br}%"></div></div><div class="ob-rl"><span class="up">매수 ${br.toFixed(0)}%</span><span class="down">매도 ${(100 - br).toFixed(0)}%</span></div>
    </div>
    <div class="box ob"><h3>실시간 체결</h3><div class="ob-h"><span>가격</span><span>수량</span><span>시각</span></div>
      ${T.trades.slice(0, 24).map((t) => `<div class="tr-row"><span class="num ${t.side === "Buy" ? "up" : "down"}">${P(t.p)}</span><span class="num">${fmtQ(t.q)}</span><span class="num muted">${new Date(t.t).toLocaleTimeString("ko-KR", { hour12: false })}</span></div>`).join("") || '<div class="muted small">체결 받는 중…</div>'}
    </div>`;
  }
  const fmtQ = (q) => (q >= 1e6 ? (q / 1e6).toFixed(2) + "M" : q >= 1e3 ? (q / 1e3).toFixed(2) + "K" : q >= 1 ? q.toFixed(2) : q.toPrecision(3));

  // ---------------------------------------------------------- 하단: 포지션 / 기록 / 뉴스
  async function loadPositions() {
    try {
      const p = await api("/portfolio");
      T.positions = p.coins.filter((c) => c.qty !== 0).map((c) => ({ ...c, auto: (S.autos || []).find((a) => a.symbol === c.symbol) }));
      T.cash = p.cash; T.total = p.total_value;
    } catch { return; }
    await loadTracked();
    const n = T.positions.length + T.tracked.length;
    $("#posCnt").textContent = n ? `(${n})` : "";
    if (T.bottom === "pos") bottomRender();
  }
  async function bottomRender() {
    $$("#bTabs button").forEach((b) => b.classList.toggle("on", b.dataset.b === T.bottom));
    const body = $("#bBody");
    if (T.bottom === "pos") {
      const lev = st().leverage || 1, lin = st().venue === "bybit-linear";
      const pxOf = (sym) => (sym === T.sym && T.tick.close) || T.list.find((x) => x.symbol === sym)?.close || 0;
      const trows = T.tracked.map((t) => {
        const dir = t.side === "short" ? -1 : 1, px = pxOf(t.symbol), pnl = px ? (px - t.entry) * t.qty * dir : 0, pp = px ? (px / t.entry - 1) * 100 * dir * t.lev : 0;
        return `<tr data-s="${esc(t.symbol)}" data-tid="${t.id}"><td><b>${coin(t.symbol)}</b></td><td class="${dir > 0 ? "up" : "down"}">${dir > 0 ? "롱" : "숏"} · ${t.lev}x</td>
          <td class="num">${qty(t.qty)}</td><td class="num">${fp(t.entry)}</td><td class="num t-px">${px ? fp(px) : "-"}</td>
          <td class="num">${px ? won(t.qty * px, 0) : "-"}</td><td class="num t-pnl ${cls(pnl)}">${px ? `${signed(pnl, (v) => won(v))} (${pct(pp)})` : "-"}</td>
          <td class="num">${won(t.margin, 0)}</td><td class="num">${t.sl ? fp(t.sl) : "-"} / ${t.tp ? fp(t.tp) : "-"}</td><td><span class="tag">직접 입력</span></td>
          <td><button class="btn ghost sm" data-tclose="${t.id}">청산 기록</button></td></tr>`;
      }).join("");
      body.innerHTML = `<div class="b-sum muted small">보유 현금 <b class="num">${won(T.cash ?? 0, 0)}</b> · 총 자산 <b class="num">${won(T.total ?? 0, 0)}</b>${T.tracked.length ? ` · 직접 입력 포지션 ${T.tracked.length}개 (주문 없이 추적)` : ""}</div>` + (T.positions.length || T.tracked.length ? `<table class="ptable"><thead><tr><th>코인</th><th>방향</th><th>수량</th><th>평균 진입가</th><th>현재가</th><th>포지션 가치</th><th>손익 (PnL)</th><th>${lin ? "증거금" : "매수 금액"}</th><th>손절 / 익절</th><th>전략</th><th></th></tr></thead><tbody>
        ${T.positions.map((c) => {
          const a = c.auto, slp = a?.strategy === "manual" ? a.params.sl_price : a && a.strategy !== "grid" && a.pos_avg ? a.pos_avg * (1 - st().stop_loss_pct / 100) : 0;
          const tpp = a?.strategy === "manual" ? a.params.tp_price : a && a.strategy !== "grid" && a.pos_avg ? a.pos_avg * (1 + st().take_profit_pct / 100) : 0;
          const pp = c.avg_price ? (c.price / c.avg_price - 1) * 100 * (lin ? lev : 1) * Math.sign(c.qty) : 0;
          return `<tr data-s="${esc(c.symbol)}"><td><b>${coin(c.symbol)}</b></td><td class="${c.qty > 0 ? "up" : "down"}">${c.qty > 0 ? "롱" : "숏"}${lin ? ` · ${lev}x` : ""}</td>
          <td class="num">${qty(Math.abs(c.qty))}</td><td class="num">${c.avg_price ? fp(c.avg_price) : "-"}</td><td class="num r-px">${fp(c.price)}</td>
          <td class="num">${won(Math.abs(c.qty) * c.price, 0)}</td><td class="num r-pnl ${cls(c.pnl)}">${c.avg_price ? `${signed(c.pnl, (v) => won(v))} (${pct(pp)})` : "-"}</td>
          <td class="num">${won(c.cost, 0)}</td><td class="num">${slp ? fp(slp) : "-"} / ${tpp ? fp(tpp) : "-"}</td><td>${esc(a ? S.strategies[a.strategy]?.name || a.strategy : "직접 보유")}</td>
          <td><button class="btn ghost sm" data-close="${esc(c.symbol)}" data-q="${Math.abs(c.qty)}" ${c.qty < 0 ? "disabled title='숏은 거래소에서 닫아 주세요'" : ""}>청산</button></td></tr>`;
        }).join("")}${trows}</tbody></table>` : `<div class="empty small">지금 들고 있는 포지션이 없어요. 오른쪽 [분석·진입]에서 진입가를 직접 넣거나, 진입 계산기·자동매매를 써 보세요.</div>`);
      body.querySelectorAll("[data-tclose]").forEach((b) => (b.onclick = () => trackedClose(+b.dataset.tclose)));
      body.querySelectorAll("tr[data-s]").forEach((tr) => (tr.onclick = (e) => { if (!e.target.closest("button")) select(tr.dataset.s); }));
      body.querySelectorAll("[data-close]").forEach((b) => (b.onclick = async () => {
        if (!confirm(`${coin(b.dataset.close)} 포지션을 시장가로 청산할까요?`)) return;
        await act(() => api("/position/close", { method: "POST", body: { symbol: b.dataset.close, qty: +b.dataset.q } }), "청산했어요");
        loadPositions(); loadChart(false);
      }));
      livePos();
    } else if (T.bottom === "hist") {
      const list = await api("/trades?limit=100").catch(() => []);
      body.innerHTML = list.length ? `<table class="ptable"><thead><tr><th>시각</th><th>코인</th><th>구분</th><th>가격</th><th>수량</th><th>수수료</th><th>실현 손익</th><th>전략 · 이유</th></tr></thead><tbody>
        ${list.map((t) => `<tr><td>${when(t.ts)}</td><td><b>${coin(t.symbol)}</b></td><td class="${t.side === "buy" ? "up" : t.side === "close" ? cls(t.pnl) : "down"}">${t.side === "buy" ? "매수" : t.side === "close" ? "청산" : "매도"}</td><td class="num">${fp(t.price)}</td><td class="num">${qty(t.qty)}</td><td class="num">${won(t.fee)}</td><td class="num ${cls(t.pnl)}">${t.pnl == null ? "" : signed(t.pnl, (v) => won(v))}</td><td class="l">${esc(t.strategy === "tracked" ? "직접 입력" : S.strategies[t.strategy]?.name || t.strategy)} · ${esc(t.reason)}</td></tr>`).join("")}</tbody></table>`
        : `<div class="empty small">아직 매매 기록이 없어요.</div>`;
    } else {
      newsRender();
    }
  }
  async function loadNews(force) {
    if (T.news && !force) return newsRender();
    $("#bBody").innerHTML = `<div class="spin">뉴스 불러오는 중…</div>`;
    const [n, idx] = await Promise.all([api("/news").catch((e) => ({ items: [], failed: [e.message] })), api("/indices").catch(() => [])]);
    T.news = n; T.idx = idx; newsRender();
  }
  function newsRender() {
    if (T.bottom !== "news") return;
    if (!T.news) return loadNews();
    const cats = ["전체", "코인", "미국 증시", "국내 경제"];
    const items = T.news.items.filter((i) => T.newsCat === "전체" || i.cat === T.newsCat).slice(0, 80);
    const ago = (ms) => { if (!ms) return ""; const m = Math.floor((Date.now() - ms) / 60000); return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
    $("#bBody").innerHTML = `
      ${T.idx?.length ? `<div class="idx">${T.idx.map((x) => `<div><span>${esc(x.name)}</span><b class="num">${x.price.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}</b><em class="num ${cls(x.change_pct)}">${pct(x.change_pct)}</em></div>`).join("")}</div>` : ""}
      <div class="news-bar"><div class="seg">${cats.map((c) => `<button data-c="${c}" class="${c === T.newsCat ? "on" : ""}">${c}</button>`).join("")}</div>
        <button class="btn ghost sm" id="nRe">새로고침</button></div>
      <div class="news">${items.map((i) => `<a href="${esc(i.link)}" data-ext="1"><span class="n-t">${ago(i.ts)}</span><span class="n-s">${esc(i.source)}</span><span class="n-h">${esc(i.title)}</span></a>`).join("") || `<div class="empty small">뉴스를 가져오지 못했어요${T.news.failed?.length ? ` (연결 실패: ${esc(T.news.failed.join(", "))})` : ""}. 인터넷 연결을 확인하세요.</div>`}</div>`;
    $$(".news-bar button[data-c]").forEach((b) => (b.onclick = () => { T.newsCat = b.dataset.c; newsRender(); }));
    $("#nRe").onclick = () => loadNews(true);
  }
  document.addEventListener("click", (e) => { const a = e.target.closest("a[data-ext]"); if (a) { e.preventDefault(); ext(a.href); } });

  // ---------------------------------------------------------- 맨 위 간판형 띠: 코인 시세 · 시장 심리 · 지수 · 속보
  async function tapeBuild() {
    const el = $("#tapeIn"); if (!el) return;
    if (!T.idx || !T.news || Date.now() - (T.tapeAt || 0) > 300000) {
      T.tapeAt = Date.now();
      const [n, idx] = await Promise.all([api("/news").catch(() => null), api("/indices").catch(() => null)]);
      if (n) T.news = n; if (idx) T.idx = idx;
      if (!T.macro || Date.now() - (T.macroAt || 0) > 300000) { T.macro = await api("/macro").catch(() => ({})); T.macroAt = Date.now(); }
    }
    const coins = [...T.list].sort((a, b) => b.quote_volume - a.quote_volume).slice(0, 15);
    const m = T.macro || {};
    const parts = [
      ...coins.map((t) => `<span class="tk" data-tk="${esc(t.symbol)}"><b>${coin(t.symbol)}${st().quote === "USDT" ? "USDT" : ""}</b> <em class="tk-c ${cls(t.change_pct)}">${pct(t.change_pct)}</em> <span class="tk-p num">${fp(t.close)}</span></span>`),
      m.fng != null ? `<span class="tk info"><b>공포·탐욕</b> <em class="${m.fng < 45 ? "down" : m.fng > 55 ? "up" : ""}">${m.fng} ${esc(m.fng_label || "")}</em></span>` : "",
      m.btc_dom ? `<span class="tk info"><b>BTC 점유율</b> ${m.btc_dom.toFixed(1)}%</span>` : "",
      ...(T.idx || []).map((x) => `<span class="tk info"><b>${esc(x.name)}</b> <span class="num">${x.price.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}</span> <em class="${cls(x.change_pct)}">${pct(x.change_pct)}</em></span>`),
      ...((T.news?.items) || []).slice(0, 10).map((i) => `<a class="tk news-tk" href="${esc(i.link)}" data-ext="1"><b>${esc(i.cat === "코인" ? "코인 속보" : i.cat)}</b> ${esc(i.title)} <span class="muted">· ${esc(i.source)}</span></a>`),
    ].filter(Boolean);
    if (!parts.length) { el.innerHTML = `<span class="tk muted">시세 불러오는 중…</span>`; return; }
    const html = parts.join('<i class="tk-sep"></i>');
    el.innerHTML = `<div class="tape-run">${html}<i class="tk-sep"></i></div><div class="tape-run" aria-hidden="true">${html}<i class="tk-sep"></i></div>`;
    const w = el.querySelector(".tape-run").scrollWidth;
    el.style.animationDuration = Math.max(30, w / 60) + "s";
  }
  function tapeUpdate() {
    for (const t of T.list.slice(0, 40)) {
      document.querySelectorAll(`#tapeIn [data-tk="${CSS.escape(t.symbol)}"]`).forEach((el) => {
        const c = el.querySelector(".tk-c"); c.className = "tk-c " + cls(t.change_pct); c.textContent = pct(t.change_pct);
        el.querySelector(".tk-p").textContent = fp(t.symbol === T.sym && T.tick.close ? T.tick.close : t.close);
      });
    }
  }

  // ---------------------------------------------------------- TradingView 고급 차트(위젯)
  function tvSymbol() {
    const s = T.sym || "";
    if (st().exchange === "bybit") return `BYBIT:${s}${st().bybit_category === "linear" ? ".P" : ""}`;
    return `UPBIT:${coin(s)}KRW`;
  }
  function tvLoad() {
    const box = $("#tvBox");
    const make = () => {
      box.innerHTML = '<div id="tvInner" style="height:100%"></div>';
      new window.TradingView.widget({
        autosize: true, symbol: tvSymbol(), interval: T.iv === "1D" ? "D" : T.iv, timezone: "Asia/Seoul", theme: "dark", style: "1", locale: "kr",
        container_id: "tvInner", allow_symbol_change: true, studies: ["IchimokuCloud@tv-basicstudies"], toolbar_bg: "#131820", hide_side_toolbar: false,
      });
    };
    if (window.TradingView) return make();
    box.innerHTML = `<div class="spin">TradingView 불러오는 중… (인터넷 연결 필요)</div>`;
    const sc = document.createElement("script");
    sc.src = "https://s3.tradingview.com/tv.js"; sc.onload = make;
    sc.onerror = () => (box.innerHTML = `<div class="empty">TradingView에 연결하지 못했어요. 인터넷 연결을 확인하세요.</div>`);
    document.head.appendChild(sc);
  }
  function setMode(m) {
    T.mode = m;
    $("#btnLW").classList.toggle("on", m === "lw"); $("#btnTV").classList.toggle("on", m === "tv");
    $("#lw").hidden = m !== "lw"; $("#tvBox").hidden = m !== "tv";
    $$(".t-tools .chk").forEach((c) => (c.style.visibility = m === "lw" ? "" : "hidden"));
    if (m === "tv") { tvLoad(); toast("진입가·실시간 손익 표시는 [분석 차트]에서 보여요"); } else drawCloudSoon();
    updPnlLines();
  }

  // ---------------------------------------------------------- 시작/정지
  let bound = false;
  function bind() {
    if (bound) return; bound = true;
    $("#chIv").innerHTML = Object.entries(IVS).map(([k, v]) => `<button data-iv="${k}" class="${k === T.iv ? "on" : ""}">${v}</button>`).join("");
    $("#chIv").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; T.iv = b.dataset.iv; T.fitNext = true; $$("#chIv button").forEach((x) => x.classList.toggle("on", x === b)); loadChart(true); wsConnect(); if (T.mode === "tv") tvLoad(); };
    $("#tape").onclick = (e) => { const t = e.target.closest("[data-tk]"); if (t) select(t.dataset.tk); };
    $("#cList").onclick = (e) => { const r = e.target.closest(".c-row"); if (r) { select(r.dataset.s); document.body.classList.remove("list-open"); } };
    // 휴대폰: 코인 이름을 누르면 목록이 아래에서 올라와요
    $("#tListBtn").onclick = () => { if (matchMedia("(max-width: 700px)").matches) document.body.classList.add("list-open"); };
    $("#tListClose").onclick = () => document.body.classList.remove("list-open");
    $("#cSearch").oninput = (e) => { T.q = e.target.value.trim(); renderList(); };
    $("#cTab").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      T.listMode = b.dataset.m; $$("#cTab button").forEach((x) => x.classList.toggle("on", x === b));
      $("#cSort").hidden = T.listMode !== "all"; $("#cHead").hidden = T.listMode !== "all";
      $("#cInfo").hidden = T.listMode === "all"; if (T.listMode !== "all") infoRender(PICK_INFO[T.listMode]);
      T.listMode === "all" ? renderList() : loadPicks();
    };
    $("#cHead").onclick = (e) => {
      const h = e.target.closest("span[data-k]"); if (!h) return;
      const k = h.dataset.k;
      if (k === "chg") T.sort = T.sort === "chg" ? "fall" : "chg";
      else if (T.sort === k) T.sortDir = -T.sortDir;
      else { T.sort = k; T.sortDir = k === "name" ? 1 : 1; }
      renderList();
    };
    $("#cSort").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; T.sort = b.dataset.s; $$("#cSort button").forEach((x) => x.classList.toggle("on", x === b)); renderList(); };
    $("#sTabs").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; T.side = b.dataset.s; sideRender(); };
    $("#bTabs").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; T.bottom = b.dataset.b; bottomRender(); };
    ["optCloud", "optLines", "optMA", "optLevels", "optEntry", "optWhale"].forEach((id) => ($("#" + id).onchange = () => T.data && setData(T.data)));
    $("#btnLW").onclick = () => setMode("lw"); $("#btnTV").onclick = () => setMode("tv");
  }
  window.Trade = {
    async enter() {
      bind(); T.active = true;
      const venueKey = st().venue + st().market_data;
      if (T.venueKey && T.venueKey !== venueKey) { T.sym = null; T.list = []; } // 거래소가 바뀌었으면 처음부터
      T.venueKey = venueKey;
      await loadList();
      if (T.sym) { loadChart(true); wsConnect(); }
      loadPositions(); bottomRender();
      T.timers = [setInterval(loadList, 4000), setInterval(poll, 2000), setInterval(loadPositions, 3000), setInterval(() => loadChart(false), 30000), setInterval(header, 1000), setInterval(updPnlLines, 250), setInterval(() => T.side === "ai" && loadAI(), 15000), setInterval(loadWhale, 30000), setInterval(tapeUpdate, 4000), setInterval(() => T.listMode !== "all" && loadPicks(true), 60000), setInterval(() => tapeBuild(), 120000)];
      tapeBuild();
    },
    get sym() { return T.sym; },
    select(sym) { if (T.active) select(sym); else T.sym = sym; },
    rerender() { if (!T.active) return; header(); renderList(); sideRender(); bottomRender(); if (T.data) lines(); tapeBuild(); },
    leave() { T.active = false; T.timers.forEach(clearInterval); T.timers = []; wsClose(); },
  };
})();
