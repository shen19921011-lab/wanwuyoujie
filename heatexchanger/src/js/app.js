/*
 * app.js —— 界面与交互控制
 */
(function () {
  'use strict';
  var P = window.EX_PARAMS.P, F = window.EX_FLOW, C = window.EX_CONTENT;

  var DEFAULTS = {
    view: 'v3d', scenario: 'normal', playing: true, speed: 1,
    showLabels: true, showTube: true, showShell: true, section: false, explode: 0, selected: null, transparent: true,
    Thi: 120, Tci: 25,
    Tref: 20, Ttube: 150, Tshell: 60, fixedCompare: false,
    Rf: 0.0002,
    dP: 0.15,
    bThi: 120, bTho: 90, bTci: 25, bTco: 60
  };
  var S = JSON.parse(JSON.stringify(DEFAULTS));

  var $ = function (id) { return document.getElementById(id); };

  var v2 = new window.EX_VIEW2D.View2D($('canvas2d'));
  var v3 = new window.EX_VIEW3D.View3D($('canvas3d'), $('labels3d'));
  var vb = new window.EX_VIEWBASICS.ViewBasics($('canvasBasics'));

  if (!v3.ok) {
    $('tab-v3d').disabled = true;
    $('v3d-fallback').hidden = false;
    $('v3d-fallback').textContent = v3.error;
    S.view = 'v2d';
    $('ctl3d').style.display = 'none';
  }

  // ---------- 泄漏示意对象 ----------
  var leak2d = { x: 1800, y: P.layoutTubes2D()[1].y, direction: 'tube2shell', label: '', particles: [] };
  var t3 = P.layoutTubes3D().filter(function (t) { return t.pass === 1; })[1] || { y: 60, z: 0 };
  var leak3d = { x: 1800, y: t3.y, z: t3.z, direction: 'tube2shell', label: '', particles: [] };
  for (var i = 0; i < 10; i++) {
    var pt = { t: Math.random(), off: (Math.random() - 0.5) * 26 };
    leak2d.particles.push(pt); leak3d.particles.push({ t: pt.t, off: pt.off });
  }

  // ---------- 状态同步到视图 ----------
  function sync() {
    var heat = F.solveHeat({ Thi: S.Thi, Tci: S.Tci, Rf: (S.scenario === 'fouling' ? S.Rf : 0) });
    var exp = F.solveExpansion({ Tref: S.Tref, Ttube: S.Ttube, Tshell: S.Tshell });
    exp.exaggeration = 60;
    exp.fixedCompare = S.fixedCompare;
    var foul = F.solveFouling({ Thi: S.Thi, Tci: S.Tci, Rf: S.Rf });
    var lk = F.solveLeak(S.dP);
    leak2d.direction = leak3d.direction = lk.direction;
    leak2d.label = leak3d.label = lk.label;

    [v2, v3].forEach(function (v) {
      var st = v.state;
      st.scenario = S.scenario; st.playing = S.playing; st.speed = S.speed;
      st.showLabels = S.showLabels; st.showTube = S.showTube; st.showShell = S.showShell;
      st.selected = S.selected; st.heat = heat; st.expansion = exp; st.fouling = foul;
    });
    v2.state.leak = (S.scenario === 'leak') ? leak2d : null;
    v3.state.leak = (S.scenario === 'leak') ? leak3d : null;
    v3.state.section = S.section;
    v3.state.explode = S.explode;
    v3.state.transparent = S.transparent;
    vb.state.playing = S.playing; vb.state.speed = S.speed;
    vb.state.Thi = S.bThi; vb.state.Tho = S.bTho; vb.state.Tci = S.bTci; vb.state.Tco = S.bTco;
    return { heat: heat, exp: exp, foul: foul, leak: lk };
  }

  // ---------- 视图切换 ----------
  function setView(view) {
    S.view = view;
    ['v3d', 'v2d', 'vbasics'].forEach(function (id) {
      $(id).classList.toggle('active', id === view);
      $('tab-' + id).classList.toggle('active', id === view);
    });
    $('ctl3d').style.display = (view === 'v3d' && v3.ok) ? '' : 'none';
    $('cardBasics').style.display = (view === 'vbasics') ? '' : 'none';
    if (view === 'v3d') v3.resize();
    if (view === 'v2d') v2.resetView();
  }

  // ---------- 场景 ----------
  function renderScenarioButtons() {
    var bar = $('scenarioBar'); bar.innerHTML = '';
    Object.keys(C.SCENARIOS).forEach(function (key) {
      var b = document.createElement('button');
      b.className = 'scen-btn' + (S.scenario === key ? ' active' : '');
      b.textContent = C.SCENARIOS[key].title;
      b.dataset.scenario = key;
      b.addEventListener('click', function () { setScenario(key); });
      bar.appendChild(b);
    });
  }
  function setScenario(key) {
    S.scenario = key;
    renderScenarioButtons();
    renderScenarioPanel();
    sync();
  }

  function row(label, id, min, max, step, value, unit, onInput) {
    var d = document.createElement('div'); d.className = 'row';
    var l = document.createElement('label'); l.textContent = label; l.setAttribute('for', id);
    var inp = document.createElement('input');
    inp.type = 'range'; inp.id = id; inp.min = min; inp.max = max; inp.step = step; inp.value = value;
    var v = document.createElement('span'); v.className = 'val'; v.id = id + '-val';
    v.textContent = format(value, unit);
    inp.addEventListener('input', function () {
      var val = parseFloat(inp.value);
      v.textContent = format(val, unit);
      onInput(val);
      var r = sync();
      renderResult(r);
    });
    d.appendChild(l); d.appendChild(inp); d.appendChild(v);
    return d;
  }
  function format(val, unit) {
    if (unit === 'm²·K/W') return val.toFixed(5) + ' ' + unit;
    if (unit === 'MPa') return val.toFixed(2) + ' ' + unit;
    if (unit === '℃') return val.toFixed(0) + ' ' + unit;
    return String(val);
  }

  function renderScenarioPanel() {
    var sc = C.SCENARIOS[S.scenario];
    $('scTitle').textContent = '场景讲解：' + sc.title;
    $('scSummary').textContent = sc.summary;
    $('scDisclaimer').textContent = sc.disclaimer;
    var ul = $('scPrinciple'); ul.innerHTML = '';
    sc.principle.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
    ul = $('scPoints'); ul.innerHTML = '';
    sc.points.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });

    var box = $('scParams'); box.innerHTML = '';
    if (S.scenario === 'normal') {
      box.appendChild(row('管程入口温度', 'pThi', 40, 200, 1, S.Thi, '℃', function (v) { S.Thi = v; }));
      box.appendChild(row('壳程入口温度', 'pTci', 0, 80, 1, S.Tci, '℃', function (v) { S.Tci = v; }));
    } else if (S.scenario === 'expansion') {
      box.appendChild(row('管束平均温度', 'pTt', 20, 250, 1, S.Ttube, '℃', function (v) { S.Ttube = v; }));
      box.appendChild(row('壳体平均温度', 'pTs', 20, 250, 1, S.Tshell, '℃', function (v) { S.Tshell = v; }));
      box.appendChild(row('参考（安装）温度', 'pTref', 0, 40, 1, S.Tref, '℃', function (v) { S.Tref = v; }));
      var d = document.createElement('div'); d.className = 'row';
      var c = document.createElement('input'); c.type = 'checkbox'; c.id = 'pFixed'; c.checked = S.fixedCompare;
      c.addEventListener('change', function () { S.fixedCompare = c.checked; var r = sync(); renderResult(r); });
      var l = document.createElement('label'); l.setAttribute('for', 'pFixed'); l.textContent = '对比：假设两端管板都固定（固定管板式）';
      d.appendChild(c); d.appendChild(l); box.appendChild(d);
    } else if (S.scenario === 'fouling') {
      box.appendChild(row('污垢热阻 Rf', 'pRf', 0, 0.0006, 0.00002, S.Rf, 'm²·K/W', function (v) { S.Rf = v; }));
    } else if (S.scenario === 'leak') {
      box.appendChild(row('泄漏点处压差（管程−壳程）', 'pdP', -0.5, 0.5, 0.01, S.dP, 'MPa', function (v) { S.dP = v; }));
    }
    renderResult(sync());
  }

  function table(rows) {
    var t = document.createElement('table');
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      var a = document.createElement('td'); a.textContent = r[0];
      var b = document.createElement('td'); b.textContent = r[1];
      if (r[2]) b.className = r[2];
      tr.appendChild(a); tr.appendChild(b); t.appendChild(tr);
    });
    return t;
  }

  function renderResult(r) {
    var box = $('scResult'); box.innerHTML = '';
    var head = document.createElement('div');
    head.style.fontWeight = '600'; head.style.marginBottom = '4px';
    box.appendChild(head);
    if (S.scenario === 'normal') {
      head.textContent = '示意计算结果（单壳程、两管程）';
      box.appendChild(table([
        ['管程（热流）进出口', r.heat.Thi.toFixed(1) + ' → ' + r.heat.Tho.toFixed(1) + ' ℃'],
        ['壳程（冷流）进出口', r.heat.Tci.toFixed(1) + ' → ' + r.heat.Tco.toFixed(1) + ' ℃'],
        ['传热量 Q', r.heat.Q.toFixed(0) + ' kW'],
        ['总传热系数 U', r.heat.U.toFixed(0) + ' W/(m²·K)'],
        ['纯逆流 ΔTlm', r.heat.lmtdCF.toFixed(2) + ' ℃'],
        ['校正系数 F（本设备）', r.heat.F.toFixed(3)]
      ]));
      var p = document.createElement('div'); p.className = 'note';
      p.textContent = 'F<1 表示实际两管程流动并非理想纯逆流。全部数值为示意取值。';
      box.appendChild(p);
    } else if (S.scenario === 'expansion') {
      head.textContent = '示意计算结果（α=12.0×10⁻⁶ /K，长度 3 m）';
      box.appendChild(table([
        ['管束伸长 ΔL管', r.exp.dLtube_mm.toFixed(2) + ' mm'],
        ['壳体伸长 ΔL壳', r.exp.dLshell_mm.toFixed(2) + ' mm'],
        ['浮头端相对位移', r.exp.relative_mm.toFixed(2) + ' mm']
      ]));
      var p2 = document.createElement('div'); p2.className = 'note';
      p2.textContent = '图中位移按 ' + r.exp.exaggeration + ' 倍放大并限制可视位移；非许用位移。';
      box.appendChild(p2);
      if (S.fixedCompare) {
        var w = document.createElement('div'); w.className = 'note'; w.style.color = '#c0392b';
        w.textContent = '对比：若两端管板都与壳体固定（固定管板式），管束与壳体不能自由相对伸缩，将产生温差应力。本软件不给出应力数值，实际需按适用标准计算。';
        box.appendChild(w);
      }
    } else if (S.scenario === 'fouling') {
      head.textContent = '示意计算结果';
      box.appendChild(table([
        ['洁净总传热系数 U', r.foul.Uclean.toFixed(0) + ' W/(m²·K)'],
        ['污垢后总传热系数 U', r.foul.Udirty.toFixed(0) + ' W/(m²·K)'],
        ['U 下降比例', ((1 - r.foul.Uratio) * 100).toFixed(1) + ' %'],
        ['传热量 Q', r.foul.Qclean.toFixed(0) + ' → ' + r.foul.Qdirty.toFixed(0) + ' kW'],
        ['冷流出口温度', r.foul.TcoClean.toFixed(1) + ' → ' + r.foul.TcoDirty.toFixed(1) + ' ℃'],
        ['热流出口温度', r.foul.ThoClean.toFixed(1) + ' → ' + r.foul.ThoDirty.toFixed(1) + ' ℃']
      ]));
    } else if (S.scenario === 'leak') {
      head.textContent = '示意判断结果';
      box.appendChild(table([
        ['泄漏点处压差（管程−壳程）', r.leak.dP.toFixed(2) + ' MPa'],
        ['串流方向', r.leak.label],
        ['相对泄漏量指数（∝√|ΔP|）', r.leak.rateIndex.toFixed(3)]
      ]));
      var p3 = document.createElement('div'); p3.className = 'note';
      p3.textContent = '方向由泄漏点处的局部压差决定；壳程压力沿程变化，不能只用进出口表观压力判断。';
      box.appendChild(p3);
    }
  }

  // ---------- 部件 ----------
  function renderPartChips() {
    var box = $('partChips'); box.innerHTML = '';
    C.PART_ORDER.forEach(function (id) {
      var c = document.createElement('button');
      c.className = 'chip' + (S.selected === id ? ' active' : '');
      c.textContent = C.PARTS[id].name;
      c.dataset.part = id;
      c.addEventListener('click', function () { selectPart(S.selected === id ? null : id); });
      box.appendChild(c);
    });
  }
  function selectPart(id) {
    S.selected = id;
    renderPartChips();
    renderPartDetail();
    sync();
  }
  function renderPartDetail() {
    var box = $('partDetail'); box.innerHTML = '';
    if (!S.selected) { box.innerHTML = '<p class="hint">未选中部件。</p>'; return; }
    var p = C.PARTS[S.selected];
    var h = document.createElement('h4'); h.textContent = p.name + '（' + p.en + '）';
    var d1 = document.createElement('div'); d1.innerHTML = '<b>结构：</b>' + p.desc;
    var d2 = document.createElement('div'); d2.innerHTML = '<b>作用：</b>' + p.role;
    var d3 = document.createElement('div'); d3.className = 'note'; d3.textContent = p.mistake;
    box.appendChild(h); box.appendChild(d1); box.appendChild(d2); box.appendChild(d3);
  }
  v2.onSelect = function (id) { selectPart(id); };
  v3.onSelect = function (id) { selectPart(id); };

  // ---------- 静态内容 ----------
  function renderStatics() {
    $('disclaimer').textContent = C.DISCLAIMER;
    var box = $('basicsText');
    var fb = C.FLOW_BASICS;
    box.innerHTML = '';
    [['简介', fb.intro], ['逆流', fb.counter], ['并流', fb.parallel], ['关系式', fb.formula],
     ['与实际多管程、多折流壳程的区别', fb.difference], ['注意', fb.caution]].forEach(function (kv) {
      var h = document.createElement('h3'); h.textContent = kv[0];
      var p = document.createElement('div'); p.textContent = kv[1];
      box.appendChild(h); box.appendChild(p);
    });
    var mbox = $('mistakes');
    C.MISCONCEPTIONS.forEach(function (m) {
      var d = document.createElement('details'); d.className = 'mistake';
      var s = document.createElement('summary'); s.textContent = m.q;
      var a = document.createElement('div'); a.className = 'ans'; a.textContent = m.a;
      d.appendChild(s); d.appendChild(a); mbox.appendChild(d);
    });
  }

  // ---------- 控件绑定 ----------
  function bind() {
    $('tab-v3d').addEventListener('click', function () { setView('v3d'); });
    $('tab-v2d').addEventListener('click', function () { setView('v2d'); });
    $('tab-vbasics').addEventListener('click', function () { setView('vbasics'); });

    $('btnPlay').addEventListener('click', function () {
      S.playing = !S.playing;
      $('btnPlay').textContent = S.playing ? '暂停' : '播放';
      sync();
    });
    $('btnReset').addEventListener('click', function () {
      var view = S.view;
      Object.assign(S, JSON.parse(JSON.stringify(DEFAULTS)));
      S.view = view;
      v2.time = 0; v3.time = 0; v2.resetView(); v3.setView('iso');
      $('speed').value = 1; $('speedVal').textContent = '1.0×';
      $('explode').value = 0; $('explodeVal').textContent = '0%';
      $('chkSection').checked = false; $('chkLabels').checked = true; $('chkTransparent').checked = true;
      $('chkTube').checked = true; $('chkShell').checked = true;
      $('btnPlay').textContent = '暂停';
      $('bThi').value = 120; $('bTho').value = 90; $('bTci').value = 25; $('bTco').value = 60;
      renderScenarioButtons(); renderScenarioPanel(); renderPartChips(); renderPartDetail();
      sync();
    });
    $('speed').addEventListener('input', function (e) {
      S.speed = parseFloat(e.target.value);
      $('speedVal').textContent = S.speed.toFixed(2).replace(/0$/, '') + '×';
      sync();
    });
    $('chkSection').addEventListener('change', function (e) { S.section = e.target.checked; sync(); });
    $('chkTransparent').addEventListener('change', function (e) { S.transparent = e.target.checked; sync(); });
    $('explode').addEventListener('input', function (e) {
      S.explode = parseFloat(e.target.value);
      $('explodeVal').textContent = Math.round(S.explode * 100) + '%';
      sync();
    });
    $('chkLabels').addEventListener('change', function (e) { S.showLabels = e.target.checked; sync(); });
    $('chkTube').addEventListener('change', function (e) { S.showTube = e.target.checked; sync(); });
    $('chkShell').addEventListener('change', function (e) { S.showShell = e.target.checked; sync(); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-cam]'), function (b) {
      b.addEventListener('click', function () { v3.setView(b.dataset.cam); });
    });
    ['bThi', 'bTho', 'bTci', 'bTco'].forEach(function (id) {
      $(id).addEventListener('input', function () {
        var v = parseFloat($(id).value);
        if (isNaN(v)) return;
        S[id] = v; sync();
      });
    });
    $('bReset').addEventListener('click', function () {
      S.bThi = 120; S.bTho = 90; S.bTci = 25; S.bTco = 60;
      $('bThi').value = 120; $('bTho').value = 90; $('bTci').value = 25; $('bTco').value = 60;
      sync();
    });
    window.addEventListener('resize', function () { v3.resize(); });
  }

  // ---------- 离线自检 ----------
  function checkOffline() {
    var el = $('offlineStatus');
    var ext = [];
    try {
      var res = performance.getEntriesByType('resource') || [];
      for (var i = 0; i < res.length; i++) {
        var u = res[i].name || '';
        if (/^https?:/i.test(u) && u.indexOf(location.origin) !== 0) ext.push(u);
      }
    } catch (e) { /* ignore */ }
    if (location.protocol === 'file:' || location.protocol === 'content:' || location.protocol === 'app:') {
      el.textContent = ext.length ? ('警告：检测到外部资源 ' + ext.length + ' 个') : '离线运行：本地文件，未请求外部资源';
    } else {
      el.textContent = ext.length ? ('检测到外部资源 ' + ext.length + ' 个') : '未检测到外部资源请求';
    }
  }

  // ---------- 主循环 ----------
  var last = 0;
  function loop(ts) {
    var dt = Math.min(0.05, (ts - last) / 1000 || 0);
    last = ts;
    if (S.view === 'v3d' && v3.ok) { v3.update(dt); v3.draw(); }
    else if (S.view === 'v2d') { v2.update(dt); v2.draw(); }
    else if (S.view === 'vbasics') { vb.update(dt); vb.draw(); }
    requestAnimationFrame(loop);
  }

  // ---------- 启动 ----------
  renderStatics();
  renderScenarioButtons();
  renderScenarioPanel();
  renderPartChips();
  renderPartDetail();
  bind();
  sync();
  setView(S.view);
  window.EX_APP = { S: S, v2: v2, v3: v3, vb: vb, setScenario: setScenario, setView: setView, sync: sync, selectPart: selectPart };
  requestAnimationFrame(loop);
  setTimeout(checkOffline, 800);
})();
