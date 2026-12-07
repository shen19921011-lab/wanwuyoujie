/*
 * view2d.js —— 二维工程剖面（纵向剖视）动画视图
 * 采用 canvas 绘制真实比例的纵向剖面：壳体、管束、管板、浮头、折流板、管箱、分程隔板、接管、支座。
 * 流体用不同颜色的运动颗粒表示（教学示意，非 CFD）。
 */
(function (root) {
  'use strict';
  var P = (root.EX_PARAMS || require('./params.js')).P;
  var F = (root.EX_FLOW || require('./flow.js'));
  var C = (root.EX_CONTENT || require('./content.js'));

  var COL = {
    bg: '#f7f9fb', steel: '#8d99a6', steelDark: '#5d6875', steelLight: '#c9d2db',
    tube: '#b9c4cf', tubeIn: '#eef3f7', baffle: '#6b7b8c', partition: '#4a5562',
    saddle: '#9aa5b1', text: '#22303c', leader: '#55606b',
    foul: '#8a5a2b', leak: '#c0392b', dim: '#1f6feb'
  };

  function View2D(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = {
      scenario: 'normal', playing: true, speed: 1, showLabels: true,
      showTube: true, showShell: true, selected: null,
      expansion: null, fouling: null, leak: null,
      heat: F.solveHeat({})
    };
    this.time = 0;
    this.zoom = 1; this.panX = 0; this.panY = 0;
    this.regions = [];
    this.particles = { tube: [], shell: [] };
    this._initParticles();
    this._bind();
  }

  View2D.prototype._initParticles = function () {
    var tubes = P.layoutTubes2D();
    var self = this;
    this.tubePaths = [];
    var upper = tubes.filter(function (t) { return t.pass === 1; });
    upper.forEach(function (t) {
      var path = F.tubePath({ y: t.y, z: 0, pass: 1 });
      self.tubePaths.push(path);
      var n = 7;
      for (var i = 0; i < n; i++) {
        self.particles.tube.push({ path: path, s: path.total * (i / n + Math.random() * 0.03), speed: 1, lane: (Math.random() - 0.5) * 0.6 });
      }
    });
    for (var i = 0; i < 110; i++) {
      this.particles.shell.push({
        path: F.SHELL_PATH, s: F.SHELL_PATH.total * Math.random(),
        speed: 1, lane: (Math.random() - 0.5) * 2, jitter: Math.random() * Math.PI * 2
      });
    }
  };

  View2D.prototype._bind = function () {
    var self = this, cv = this.canvas;
    var dragging = false, lx = 0, ly = 0, moved = false;
    cv.addEventListener('pointerdown', function (e) { dragging = true; moved = false; lx = e.clientX; ly = e.clientY; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - lx, dy = e.clientY - ly;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      self.panX += dx; self.panY += dy; lx = e.clientX; ly = e.clientY;
    });
    cv.addEventListener('pointerup', function (e) {
      dragging = false;
      if (!moved) self._onClick(e);
    });
    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      var f = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      self.zoom = Math.max(0.5, Math.min(6, self.zoom * f));
    }, { passive: false });
  };

  View2D.prototype._onClick = function (e) {
    var rect = this.canvas.getBoundingClientRect();
    var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    var w = this._toWorld(sx, sy);
    var hit = null;
    for (var i = this.regions.length - 1; i >= 0; i--) {
      var r = this.regions[i];
      if (w.x >= r.x0 && w.x <= r.x1 && w.y >= r.y0 && w.y <= r.y1) { hit = r.id; break; }
    }
    this.state.selected = (hit === this.state.selected) ? null : hit;
    if (this.onSelect) this.onSelect(this.state.selected);
  };

  View2D.prototype.resetView = function () { this.zoom = 1; this.panX = 0; this.panY = 0; };

  // 世界坐标 → 屏幕坐标
  View2D.prototype._fit = function () {
    var cv = this.canvas;
    var dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    this.dpr = dpr; this.w = w; this.h = h;
    var xmin = P.xChannelFront - 420, xmax = P.shellLen + 430;
    var ymin = -(P.shellOR + P.nozzleLen + 230), ymax = P.shellOR + P.nozzleLen + 230;
    var scale = Math.min(w / (xmax - xmin), h / (ymax - ymin));
    this.scale = scale * this.zoom;
    this.cx = (xmin + xmax) / 2; this.cy = (ymin + ymax) / 2;
    this.ox = w / 2 + this.panX; this.oy = h / 2 + this.panY;
  };
  View2D.prototype._toScreen = function (x, y) {
    return { x: this.ox + (x - this.cx) * this.scale, y: this.oy - (y - this.cy) * this.scale };
  };
  View2D.prototype._toWorld = function (sx, sy) {
    return { x: (sx - this.ox) / this.scale + this.cx, y: -(sy - this.oy) / this.scale + this.cy };
  };

  View2D.prototype.update = function (dt) {
    if (!this.state.playing) return;
    this.time += dt * this.state.speed;
    var base = 420; // mm/s，示意速度
    var i, p;
    for (i = 0; i < this.particles.tube.length; i++) {
      p = this.particles.tube[i];
      p.s += base * dt * this.state.speed * 1.0;
      if (p.s > p.path.total) p.s -= p.path.total;
    }
    for (i = 0; i < this.particles.shell.length; i++) {
      p = this.particles.shell[i];
      p.s += base * 0.75 * dt * this.state.speed;
      if (p.s > p.path.total) p.s -= p.path.total;
    }
    if (this.state.leak) {
      for (i = 0; i < this.state.leak.particles.length; i++) {
        p = this.state.leak.particles[i];
        p.t += dt * this.state.speed * 0.9;
        if (p.t > 1) p.t = 0;
      }
    }
  };

  // ---------- 绘制 ----------
  View2D.prototype.draw = function () {
    this._fit();
    var ctx = this.ctx, s = this.state, st = this.state;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, this.w, this.h);
    this.regions = [];

    var disp = 0;
    if (s.scenario === 'expansion' && s.expansion) {
      disp = P.visualDisplacement(s.expansion.relative_mm * (s.expansion.exaggeration || 60));
    }

    this._drawShell(ctx);
    this._drawChannel(ctx);
    this._drawTubeSheets(ctx, disp);
    this._drawFloatingHead(ctx, disp);
    this._drawBaffles(ctx);
    this._drawTubes(ctx, disp);
    this._drawNozzles(ctx);
    this._drawSaddles(ctx);
    if (s.scenario === 'fouling' && s.fouling) this._drawFouling(ctx);
    if (s.showShell && s.scenario !== "expansion") this._drawShellFlow(ctx);
    if (s.showTube && s.scenario !== "expansion") this._drawTubeFlow(ctx);
    if (s.scenario === 'leak' && s.leak) this._drawLeak(ctx);
    if (s.scenario === 'expansion' && s.expansion) this._drawExpansionOverlay(ctx, disp);
    if (s.showLabels) this._drawLabels(ctx);
    this._drawTitle(ctx);
    ctx.restore();
  };

  View2D.prototype._rect = function (ctx, x0, y0, x1, y1, fill, id) {
    var a = this._toScreen(x0, y1), b = this._toScreen(x1, y0);
    ctx.fillStyle = fill;
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    if (id) this.regions.push({ id: id, x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
  };

  View2D.prototype._line = function (ctx, x0, y0, x1, y1, color, width) {
    var a = this._toScreen(x0, y0), b = this._toScreen(x1, y1);
    ctx.strokeStyle = color; ctx.lineWidth = width || 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };

  View2D.prototype._highlight = function (id) { return this.state.selected === id; };

  View2D.prototype._drawShell = function (ctx) {
    var R = P.shellR, W = P.shellWall, sel = this._highlight('shell');
    var fill = sel ? '#e07b39' : COL.steel;
    this._rect(ctx, 0, R, P.shellInX-P.nozzleShellD/2, R+W, fill, "shell");
    this._rect(ctx, P.shellInX+P.nozzleShellD/2,R,P.shellLen,R+W,fill,"shell");
    this._rect(ctx,0,-R-W,P.shellOutX-P.nozzleShellD/2,-R,fill,"shell");
    this._rect(ctx,P.shellOutX+P.nozzleShellD/2,-R-W,P.shellLen,-R,fill,"shell");
    // 壳体后端封头（椭圆封头）
    var a = this._toScreen(P.shellLen, R + W), b = this._toScreen(P.shellLen, -(R + W));
    var rx = 170 * this.scale, ry = (R + W) * this.scale;
    ctx.save();
    ctx.strokeStyle = sel ? '#e07b39' : COL.steelDark; ctx.lineWidth = Math.max(2, W * this.scale);
    ctx.beginPath();
    ctx.ellipse(a.x, a.y + (b.y - a.y) / 2, rx, ry, 0, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.restore();
    this.regions.push({ id: 'rearHead', x0: P.shellLen, y0: -(R + W), x1: P.shellLen + 170, y1: R + W });
  };

  View2D.prototype._drawChannel = function (ctx) {
    var R = P.shellR, W = P.shellWall, sel = this._highlight('channel');
    var fill = sel ? '#e07b39' : COL.steel;
    var xf = P.xChannelFront;
    this._rect(ctx,xf,R,P.tubeNozzleX-P.nozzleTubeD/2,R + W,fill,"channel");
    this._rect(ctx,P.tubeNozzleX+P.nozzleTubeD/2,R,0,R + W,fill,"channel");
    this._rect(ctx,xf,-R - W,P.tubeNozzleX-P.nozzleTubeD/2,-R,fill,"channel");
    this._rect(ctx,P.tubeNozzleX+P.nozzleTubeD/2,-R - W,0,-R,fill,"channel");
    // 管箱前封头
    var a = this._toScreen(xf, R + W), b = this._toScreen(xf, -(R + W));
    ctx.save();
    ctx.strokeStyle = sel ? '#e07b39' : COL.steelDark; ctx.lineWidth = Math.max(2, W * this.scale);
    ctx.beginPath();
    ctx.ellipse(a.x, a.y + (b.y - a.y) / 2, 150 * this.scale, (R + W) * this.scale, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    ctx.restore();
    // 管箱内腔底色
    this._rect(ctx, xf, -R, 0, R, 'rgba(255,255,255,0.55)', 'channel');
    // 分程隔板
    var psel = this._highlight('partition');
    this._rect(ctx, xf-138, -6, 0, 6, psel ? '#e07b39' : COL.partition, 'partition');
  };

  View2D.prototype._drawTubes = function (ctx, disp) {
    var tubes = P.layoutTubes2D();
    var sel = this._highlight('tubes');
    var x0 = 0, x1 = P.xFloatTsBack + disp;
    var ro = P.tubeOD / 2, ri = P.tubeID / 2;
    for (var i = 0; i < tubes.length; i++) {
      var y = tubes[i].y;
      this._rect(ctx, x0, y - ro, x1, y + ro, sel ? '#f0b27a' : COL.tube, 'tubes');
      this._rect(ctx, x0, y - ri, x1, y + ri, COL.tubeIn, 'tubes');
    }
  };

  View2D.prototype._drawTubeSheets = function (ctx, disp) {
    var R = P.shellR, W = P.shellWall;
    var selF = this._highlight('tsFixed');
    this._rect(ctx, 0, -R - W, P.tsFixedThick, R + W, selF ? '#e07b39' : COL.steelDark, 'tsFixed');
    var selFl = this._highlight('tsFloat');
    this._rect(ctx, P.xFloatTs + disp, -P.floatTsR, P.xFloatTsBack + disp, P.floatTsR, selFl ? '#e07b39' : COL.steelDark, 'tsFloat');
  };

  View2D.prototype._drawFloatingHead = function (ctx, disp) {
    var x0 = P.xFloatTsBack + disp, r = P.floatHeadR, R = P.shellR;
    var selH = this._highlight('floatHead');
    var selRing = this._highlight('hookRing');
    // 对开背环在纵剖面为两段；垫片与盖法兰单独着色，非制造详图。
    this._rect(ctx,P.xFloatTs+disp-12,P.floatTsR-5,P.xFloatTs+disp+8,P.hookR,selRing?'#e07b39':'#7d6b5d','hookRing');
    this._rect(ctx,P.xFloatTs+disp-12,-P.hookR,P.xFloatTs+disp+8,-P.floatTsR+5,selRing?'#e07b39':'#7d6b5d','hookRing');
    var ri=P.floatHeadInnerR, depth=P.floatHeadDepth;
    this._rect(ctx,x0,ri+2,x0+3,P.floatTsR-2,'#9d5035','floatHead');
    this._rect(ctx,x0,-P.floatTsR+2,x0+3,-ri-2,'#9d5035','floatHead');
    this._rect(ctx,x0+3,ri,x0+15,P.hookR,selH?'#e07b39':COL.steel,'floatHead');
    this._rect(ctx,x0+3,-P.hookR,x0+15,-ri,selH?'#e07b39':COL.steel,'floatHead');
    var a=this._toScreen(x0+3, r), b=this._toScreen(x0+3,-r);
    ctx.save();ctx.strokeStyle=selH?'#e07b39':COL.steelDark;ctx.lineWidth=Math.max(2,16*this.scale);
    ctx.beginPath();ctx.ellipse(a.x,a.y+(b.y-a.y)/2,depth*this.scale,r*this.scale,0,-Math.PI/2,Math.PI/2);ctx.stroke();ctx.restore();
    // 本两管程回流腔保持连通。
  };

  View2D.prototype._drawBaffles = function (ctx) {
    var R = P.shellR, sel = this._highlight('baffle');
    var t = P.baffleThick, cut = P.baffleCutH;
    for (var i = 0; i < P.baffleX.length; i++) {
      var x = P.baffleX[i], up = P.baffleCutUp[i];
      var y0 = up ? -R : -R + cut, y1 = up ? R - cut : R;
      this._rect(ctx, x - t / 2, y0, x + t / 2, y1, sel ? '#e07b39' : COL.baffle, 'baffle');
    }
  };

  View2D.prototype._drawNozzles = function (ctx) {
    var R = P.shellR, W = P.shellWall, r = P.nozzleTubeD / 2, len = P.nozzleLen;
    var nx = P.tubeNozzleX;
    function noz(x, yTop, id, sel) {
      var y0 = yTop > 0 ? R + W : -R - W - len, y1 = yTop > 0 ? R + W + len : -R - W;
      View2D.prototype._rect.call(this, ctx, x - r - 12, y0, x - r, y1, sel ? '#e07b39' : COL.steel, id);
      View2D.prototype._rect.call(this, ctx, x + r, y0, x + r + 12, y1, sel ? '#e07b39' : COL.steel, id);
      View2D.prototype._rect.call(this, ctx, x - r, y0, x + r, y1, 'rgba(255,255,255,0.5)', id);
    }
    noz.call(this, nx, 1, 'nozzleTubeIn', this._highlight('nozzleTubeIn'));
    noz.call(this, nx, -1, 'nozzleTubeOut', this._highlight('nozzleTubeOut'));
    noz.call(this, P.shellInX, 1, 'nozzleShellIn', this._highlight('nozzleShellIn'));
    noz.call(this, P.shellOutX, -1, 'nozzleShellOut', this._highlight('nozzleShellOut'));
  };

  View2D.prototype._drawSaddles = function (ctx) {
    var R = P.shellR, W = P.shellWall, sel = this._highlight('saddle');
    for (var i = 0; i < P.saddleX.length; i++) {
      var x = P.saddleX[i];
      var a = this._toScreen(x - 90, -R - W), b = this._toScreen(x + 90, -R - W - 130);
      ctx.fillStyle = sel ? '#e07b39' : COL.saddle;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.lineTo(this._toScreen(x + 130, -R - W - 130).x, b.y);
      ctx.lineTo(this._toScreen(x + 90, -R - W).x, a.y);
      ctx.closePath(); ctx.fill();
      this.regions.push({ id: 'saddle', x0: x - 130, y0: -R - W - 130, x1: x + 130, y1: -R - W });
    }
  };

  View2D.prototype._drawFouling = function (ctx) {
    var tubes = P.layoutTubes2D();
    var th = Math.min(11, 2 + this.state.fouling.Rf * 20000); // 示意放大
    var ri = P.tubeID / 2;
    for (var i = 0; i < tubes.length; i++) {
      var y = tubes[i].y;
      this._rect(ctx, P.xFixedTsBack, y + ri - th, P.xFloatTs, y + ri, COL.foul, null);
      this._rect(ctx, P.xFixedTsBack, y - ri, P.xFloatTs, y - ri + th, COL.foul, null);
    }
  };

  View2D.prototype._drawTubeFlow = function (ctx) {
    var heat = this.state.heat;
    var arr = this.particles.tube;
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      var f = p.s / p.path.total;
      var pt = F.pointAt(p.path, p.s);
      var sc = this._toScreen(pt.x, pt.y + p.lane * 8);
      var c = F.tubeColor(f);
      ctx.fillStyle = F.rgb(c);
      ctx.beginPath(); ctx.arc(sc.x, sc.y, Math.max(2.2, 11 * this.scale * 0.9), 0, Math.PI * 2); ctx.fill();
    }
  };

  View2D.prototype._drawShellFlow = function (ctx) {
    var arr = this.particles.shell;
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      var f = p.s / p.path.total;
      var pt = F.pointAt(p.path, p.s);
      var lane = p.lane * (P.shellR - 40) * 0.85;
      var sc = this._toScreen(pt.x + Math.sin(this.time * 1.3 + p.jitter) * 14, pt.y + lane * 0.35);
      var c = F.shellColor(f);
      ctx.fillStyle = F.rgb(c, 0.9);
      ctx.beginPath(); ctx.arc(sc.x, sc.y, Math.max(2.2, 12 * this.scale * 0.9), 0, Math.PI * 2); ctx.fill();
    }
  };

  View2D.prototype._drawLeak = function (ctx) {
    var L = this.state.leak;
    var x = L.x, y = L.y;
    var a = this._toScreen(x, y), b = this._toScreen(x, y + 60);
    ctx.save();
    ctx.strokeStyle = COL.leak; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(a.x - 6, a.y); ctx.lineTo(a.x + 6, a.y); ctx.stroke();
    // 串流颗粒
    var dir = L.direction;
    for (var i = 0; i < L.particles.length; i++) {
      var p = L.particles[i];
      var t = p.t;
      var px, py;
      if (dir === 'tube2shell') { py = y + t * 70; px = x + p.off; }
      else if (dir === 'shell2tube') { py = y + 70 - t * 70; px = x + p.off; }
      else { py = y + 35 + Math.sin(this.time * 3 + i) * 4; px = x + p.off; }
      var sc = this._toScreen(px, py);
      ctx.fillStyle = dir === 'tube2shell' ? F.rgb(F.tubeColor(0.35)) : (dir === 'shell2tube' ? F.rgb(F.shellColor(0.5)) : '#888');
      ctx.beginPath(); ctx.arc(sc.x, sc.y, Math.max(2.5, 9 * this.scale), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 文字
    var tp = this._toScreen(x + 60, y + 150);
    ctx.fillStyle = COL.leak; ctx.font = '13px sans-serif';
    ctx.fillText('泄漏点（示意）', tp.x, tp.y);
    ctx.fillText(L.label, tp.x, tp.y + 18);
  };

  View2D.prototype._drawExpansionOverlay = function (ctx, disp) {
    var e = this.state.expansion;
    var y = P.shellR + P.shellWall + 210;
    var x0 = 0, x1 = P.xFloatTs;
    var a = this._toScreen(x0, y), b = this._toScreen(x1 + disp, y);
    ctx.save();
    ctx.strokeStyle = COL.dim; ctx.fillStyle = COL.dim; ctx.lineWidth = 1.5; ctx.font = '13px sans-serif';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a.x, a.y - 6); ctx.lineTo(a.x, a.y + 6); ctx.moveTo(b.x, b.y - 6); ctx.lineTo(b.x, b.y + 6); ctx.stroke();
    ctx.fillText('管束伸长 ΔL管 = ' + e.dLtube_mm.toFixed(2) + ' mm', a.x + 8, a.y - 8);
    var y2 = y - 60;
    var a2 = this._toScreen(x0, y2), b2 = this._toScreen(P.shellLen + e.dLshell_mm * (e.exaggeration || 60), y2);
    ctx.beginPath(); ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, a2.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a2.x, a2.y - 6); ctx.lineTo(a2.x, a2.y + 6); ctx.moveTo(b2.x, b2.y - 6); ctx.lineTo(b2.x, b2.y + 6); ctx.stroke();
    ctx.fillText('壳体伸长 ΔL壳 = ' + e.dLshell_mm.toFixed(2) + ' mm', a2.x + 8, a2.y - 8);
    // 浮头位移
    var fx = this._toScreen(P.xFloatTs + disp, 0), fx0 = this._toScreen(P.xFloatTs, 0);
    ctx.strokeStyle = '#d35400';
    ctx.beginPath(); ctx.moveTo(fx0.x, fx.y); ctx.lineTo(fx.x, fx.y); ctx.stroke();
    ctx.fillStyle = '#d35400';
    ctx.fillText('浮头端位移 ' + e.relative_mm.toFixed(2) + ' mm（图中放大 ' + (e.exaggeration || 60) + ' 倍，示意裁限）', fx.x - 60, fx.y - 20);
    ctx.restore();
  };

  View2D.prototype._drawLabels = function (ctx) {
    var labels = [
      { id: 'channel', text: '管箱', x: -210, y: P.shellR + 60, dx: -150, dy: -120 },
      { id: 'nozzleTubeIn', text: '管程入口', x: P.tubeNozzleX, y: P.shellR + P.nozzleLen, dx: -40, dy: -60 },
      { id: 'nozzleTubeOut', text: '管程出口', x: P.tubeNozzleX, y: -(P.shellR + P.nozzleLen), dx: -40, dy: 70 },
      { id: 'tsFixed', text: '固定管板', x: 30, y: 0, dx: 0, dy: -260 },
      { id: 'partition', text: '分程隔板', x: -210, y: 0, dx: 0, dy: 240 },
      // V1.2 O1：V1.1 中“壳体”(dx 0, dy -150)与“折流板”(dx 0, dy -250)的
      // 标注框在顶部中央重叠（锚点仅差 200 mm）。改为纵向分开：壳体向右下
      // 方引出（dx 160、dy -60），折流板向上引出（dx -40、dy -300），
      // 两框纵向间距约 55 px；折流板不向左移，避免在窄屏下撞上左上角的
      // “固定管板”标注。锚点、引出线起点与部件本身均未动，只改标注框偏移。
      { id: 'shell', text: '壳体', x: 1700, y: P.shellR + 6, dx: 160, dy: -60 },
      { id: 'baffle', text: '折流板', x: P.baffleX[2], y: 0, dx: -40, dy: -300 },
      { id: 'tubes', text: '换热管（管束）', x: 1300, y: 120, dx: 0, dy: 250 },
      { id: 'nozzleShellIn', text: '壳程入口', x: P.shellInX, y: P.shellR + P.nozzleLen, dx: 60, dy: -60 },
      { id: 'nozzleShellOut', text: '壳程出口', x: P.shellOutX, y: -(P.shellR + P.nozzleLen), dx: 60, dy: 70 },
      { id: 'tsFloat', text: '浮头管板', x: P.xFloatTs + 30, y: 150, dx: -130, dy: -240 },
      { id: 'floatHead', text: '浮头盖', x: P.xFloatTsBack + 100, y: -100, dx: 20, dy: 210 },
      { id: 'hookRing', text: '钩圈', x: P.xFloatTs + 30, y: P.floatTsR + 20, dx: 40, dy: -150 },
      { id: 'rearHead', text: '壳体后端封头', x: P.shellLen + 120, y: 0, dx: -130, dy: 70 },
      { id: 'saddle', text: '支座', x: P.saddleX[0], y: -P.shellR - 90, dx: 0, dy: 90 }
    ];
    ctx.save();
    ctx.font = '13px sans-serif';
    this.labelRects = [];
    for (var i = 0; i < labels.length; i++) {
      var L = labels[i];
      var a = this._toScreen(L.x, L.y);
      var tw0 = ctx.measureText(L.text).width;
      // V1.2 O1/O2：标注框中心钳制在画布内（窄屏下“固定管板”“管程入口/
      // 出口”“壳程出口”等也不再被画布边缘裁切）；只改屏上位置，不改锚点。
      var tx = Math.max(tw0 / 2 + 6, Math.min(this.w - tw0 / 2 - 6, a.x + L.dx * 0.5));
      var ty = Math.max(16, Math.min(this.h - 16, a.y + L.dy * 0.5));
      ctx.strokeStyle = COL.leader; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = COL.leader; ctx.beginPath(); ctx.arc(a.x, a.y, 2.5, 0, Math.PI * 2); ctx.fill();
      var tw = ctx.measureText(L.text).width;
      var bx = tx - tw / 2 - 4, by = ty - 10;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(bx, by, tw + 8, 20);
      ctx.strokeStyle = '#c8d1da'; ctx.strokeRect(bx, by, tw + 8, 20);
      ctx.fillStyle = (this.state.selected === L.id) ? '#c0562b' : COL.text;
      ctx.fillText(L.text, tx - tw / 2, ty + 4);
      this.labelRects.push({ id: L.id, x: bx, y: by, w: tw + 8, h: 20 });
    }
    ctx.restore();
  };

  View2D.prototype._drawTitle = function (ctx) {
    ctx.save();
    ctx.fillStyle = '#55606b'; ctx.font = '12px sans-serif';
    var sc = this.state;
    var txt = '纵向剖面（示意比例）· 场景：' + (C.SCENARIOS[sc.scenario] ? C.SCENARIOS[sc.scenario].title : '');
    ctx.fillText(txt, 12, 20);
    ctx.fillText('滚轮/双指缩放，拖动平移，点击部件查看说明', 12, this.h - 12);
    ctx.restore();
  };

  var api = { View2D: View2D };
  root.EX_VIEW2D = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
