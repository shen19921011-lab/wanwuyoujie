/*
 * viewbasics.js —— 逆流 / 并流基本原理示意（双管式换热器示意 + 沿程温度分布 + 对数平均温差）
 * 教学示意，非 CFD、非设计计算。
 */
(function (root) {
  'use strict';
  var F = root.EX_FLOW;

  function ViewBasics(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = { playing: true, speed: 1, Thi: 120, Tho: 90, Tci: 25, Tco: 60 };
    this.time = 0;
    this._bind();
  }

  ViewBasics.prototype._bind = function () {
    var self = this, cv = this.canvas;
    var drag = false, lx = 0, ly = 0;
    cv.addEventListener('pointerdown', function (e) { drag = true; lx = e.clientX; ly = e.clientY; });
    window.addEventListener('pointerup', function () { drag = false; });
    cv.addEventListener('pointermove', function (e) {
      if (!drag) return;
      self.panX = (self.panX || 0) + (e.clientX - lx); self.panY = (self.panY || 0) + (e.clientY - ly);
      lx = e.clientX; ly = e.clientY;
    });
  };

  ViewBasics.prototype.update = function (dt) {
    if (this.state.playing) this.time += dt * this.state.speed;
  };

  ViewBasics.prototype.draw = function () {
    var cv = this.canvas, ctx = this.ctx;
    var dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    ctx.save(); ctx.scale(dpr, dpr);
    ctx.fillStyle = '#f7f9fb'; ctx.fillRect(0, 0, w, h);
    var vertical = w < 720;
    var res = F.compareIdeal(this.state.Thi, this.state.Tho, this.state.Tci, this.state.Tco);
    if (vertical) {
      this._panel(ctx, 0, 0, w, h / 2, 'counter', res.counter);
      this._panel(ctx, 0, h / 2, w, h / 2, 'parallel', res.parallel);
    } else {
      this._panel(ctx, 0, 0, w / 2, h, 'counter', res.counter);
      this._panel(ctx, w / 2, 0, w / 2, h, 'parallel', res.parallel);
    }
    ctx.restore();
  };

  ViewBasics.prototype._panel = function (ctx, x0, y0, w, h, mode, lmtdVal) {
    var st = this.state;
    ctx.save();
    ctx.translate(x0, y0);
    ctx.strokeStyle = '#d5dde5'; ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.fillStyle = '#22303c'; ctx.font = 'bold 15px sans-serif';
    ctx.fillText(mode === 'counter' ? '逆流（两流体反向）' : '并流（两流体同向）', 14, 24);
    ctx.font = '12px sans-serif'; ctx.fillStyle = '#55606b';
    ctx.fillText('示意：同心套管式换热器，热流在管内，冷流在环隙', 14, 42);

    // 换热器示意
    var bx = 20, bw = w - 40, by = 62, bh = Math.min(70, h * 0.22);
    var inner = bh * 0.42;
    ctx.fillStyle = '#e8eef4'; ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#8d99a6'; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
    ctx.strokeStyle = '#5d6875'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx, by + (bh - inner) / 2); ctx.lineTo(bx + bw, by + (bh - inner) / 2);
    ctx.moveTo(bx, by + (bh + inner) / 2); ctx.lineTo(bx + bw, by + (bh + inner) / 2); ctx.stroke();

    // 颗粒
    var n = Math.max(6, Math.round(bw / 46));
    var hotDir = 1;                       // 热流始终从左向右
    var coldDir = (mode === 'counter') ? -1 : 1;
    for (var i = 0; i < n; i++) {
      var f = ((i / n) + this.time * 0.12 * hotDir) % 1; if (f < 0) f += 1;
      var px = bx + f * bw;
      var fT = f;                          // 热流温度沿程（从左到右降温）
      ctx.fillStyle = F.rgb(F.tubeColor(fT));
      ctx.beginPath(); ctx.arc(px, by + bh / 2, 5, 0, Math.PI * 2); ctx.fill();
      // 冷流
      var fc = ((i / n) + this.time * 0.12 * coldDir) % 1; if (fc < 0) fc += 1;
      var cxp = bx + fc * bw;
      var fTc = (mode === 'counter') ? (1 - fc) : fc;   // 冷流温度沿其流动方向升高
      ctx.fillStyle = F.rgb(F.shellColor(fTc));
      ctx.beginPath(); ctx.arc(cxp, by + (bh - inner) / 2 - 8, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cxp, by + (bh + inner) / 2 + 8, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    // 箭头与标注
    ctx.fillStyle = '#c0392b'; ctx.font = '12px sans-serif';
    ctx.fillText('热流 ' + st.Thi + '℃ → ' + st.Tho + '℃', bx, by - 8);
    ctx.fillStyle = '#1f6feb';
    var coldTxt = (mode === 'counter')
      ? '冷流 ' + st.Tci + '℃ ←（从右端进） ' + st.Tco + '℃'
      : '冷流 ' + st.Tci + '℃ → ' + st.Tco + '℃';
    ctx.fillText(coldTxt, bx, by + bh + 18);

    // 沿程温度图
    var gx = 40, gw = w - 60, gy = by + bh + 34, gh = Math.max(60, h - gy - 60);
    var Tmin = Math.min(st.Thi, st.Tho, st.Tci, st.Tco) - 10;
    var Tmax = Math.max(st.Thi, st.Tho, st.Tci, st.Tco) + 10;
    function ty(T) { return gy + gh - (T - Tmin) / (Tmax - Tmin) * gh; }
    ctx.strokeStyle = '#c8d1da'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx, gy + gh); ctx.lineTo(gx + gw, gy + gh); ctx.stroke();
    ctx.fillStyle = '#55606b'; ctx.font = '11px sans-serif';
    ctx.fillText('温度', gx - 32, gy + 8);
    ctx.fillText('沿程位置 x →', gx + gw - 80, gy + gh + 16);
    ctx.fillText(Tmax.toFixed(0) + '℃', 4, gy + 10);
    ctx.fillText(Tmin.toFixed(0) + '℃', 4, gy + gh);
    // 热流线（左 Thi → 右 Tho）
    ctx.strokeStyle = F.rgb(F.tubeColor(0)); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(gx, ty(st.Thi)); ctx.lineTo(gx + gw, ty(st.Tho)); ctx.stroke();
    // 冷流线
    ctx.strokeStyle = F.rgb(F.shellColor(0)); ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (mode === 'counter') { ctx.moveTo(gx, ty(st.Tco)); ctx.lineTo(gx + gw, ty(st.Tci)); }
    else { ctx.moveTo(gx, ty(st.Tci)); ctx.lineTo(gx + gw, ty(st.Tco)); }
    ctx.stroke();
    // 两端温差标注
    var d1 = (mode === 'counter') ? (st.Thi - st.Tco) : (st.Thi - st.Tci);
    var d2 = (mode === 'counter') ? (st.Tho - st.Tci) : (st.Tho - st.Tco);
    ctx.strokeStyle = '#d35400'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(gx, ty(mode === 'counter' ? st.Tco : st.Tci)); ctx.lineTo(gx, ty(st.Thi)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(gx + gw, ty(st.Tho)); ctx.lineTo(gx + gw, ty(mode === 'counter' ? st.Tci : st.Tco)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#d35400';
    ctx.fillText('ΔT1=' + d1.toFixed(1) + '℃', gx + 4, ty(st.Thi) - 4);
    ctx.fillText('ΔT2=' + d2.toFixed(1) + '℃', gx + gw - 90, ty(mode === 'counter' ? st.Tci : st.Tco) + 14);

    // 结果
    ctx.font = 'bold 13px sans-serif';
    if (isNaN(lmtdVal)) {
      ctx.fillStyle = '#c0392b';
      ctx.fillText('ΔTlm 无法计算：两端温差必须为正（请调整温度）', 14, h - 20);
    } else {
      ctx.fillStyle = '#22303c';
      ctx.fillText('ΔTlm = ' + lmtdVal.toFixed(2) + ' ℃', 14, h - 20);
    }
    ctx.restore();
  };

  root.EX_VIEWBASICS = { ViewBasics: ViewBasics };
})(window);
