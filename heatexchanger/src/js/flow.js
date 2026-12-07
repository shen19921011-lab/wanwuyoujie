/*
 * flow.js —— 教学示意用的计算与流动路径逻辑（纯函数，可在浏览器与 node 中运行）
 * 重要：所有计算均为教学示意，不是 CFD、不是设计计算、不是检修指导。
 */
(function (root) {
  'use strict';
  var PARAMS = (root.EX_PARAMS || require('./params.js')).P;

  // ---------- 路径工具 ----------
  function buildPath(pts) {
    var path = [], total = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (i > 0) {
        var q = pts[i - 1];
        total += Math.sqrt((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y) + ((p.z || 0) - (q.z || 0)) * ((p.z || 0) - (q.z || 0)));
      }
      path.push({ x: p.x, y: p.y, z: p.z || 0, s: total });
    }
    path.total = total;
    return path;
  }

  // 沿路径取点；s 为弧长；smooth=true 时在拐点附近做余弦插值使运动更自然
  function pointAt(path, s) {
    if (s <= 0) return { x: path[0].x, y: path[0].y, z: path[0].z };
    if (s >= path.total) { var e = path[path.length - 1]; return { x: e.x, y: e.y, z: e.z }; }
    var lo = 0, hi = path.length - 1;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (path[mid].s <= s) lo = mid; else hi = mid;
    }
    var a = path[lo], b = path[hi];
    var f = (s - a.s) / Math.max(1e-9, b.s - a.s);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  }

  // ---------- 壳程流动路径（弓形折流板，缺口上下交错） ----------
  var R = PARAMS.shellR;
  var cutY = R - PARAMS.baffleCutH / 2;   // 缺口中心高度（≈ 0.75R）
  function shellWaypoints() {
    var pts = [];
    pts.push({ x: PARAMS.shellInX, y: R + PARAMS.nozzleLen });          // 壳程入口接管
    pts.push({ x: PARAMS.shellInX, y: cutY });
    for (var i = 0; i < PARAMS.baffleX.length; i++) {
      var up = PARAMS.baffleCutUp[i];
      pts.push({ x: PARAMS.baffleX[i], y: up ? cutY : -cutY });          // 穿过缺口
    }
    pts.push({ x: PARAMS.shellOutX, y: -cutY });
    pts.push({ x: PARAMS.shellOutX, y: -R - PARAMS.nozzleLen });        // 壳程出口接管
    return pts;
  }
  var SHELL_PATH = buildPath(shellWaypoints());

  // ---------- 管程流动路径（两管程：上半束 → 浮头 → 下半束返回） ----------
  function tubeWaypoints(tube) {
    var y = tube.y, z = tube.z || 0, x0 = PARAMS.xFixedTs, x1 = PARAMS.xFloatTsBack;
    var nx = PARAMS.tubeNozzleX, ny = R + PARAMS.nozzleLen;
    var pts;
    if (tube.pass === 1) {
      pts = [
        { x: nx, y: ny, z: 0 },            // 管程入口接管
        { x: nx, y: y, z: z * 0.4 },       // 管箱内分配
        { x: x0, y: y, z: z },             // 进入换热管
        { x: x1, y: y, z: z },             // 到达浮头管板
        { x: x1 + 90, y: y * 0.55, z: z * 0.6 },  // 浮头盖内转向
        { x: x1 + 90, y: -y * 0.55, z: z * 0.6 },
        { x: x1, y: -y, z: z },            // 第二管程
        { x: x0, y: -y, z: z },
        { x: nx, y: -y, z: z * 0.4 },
        { x: nx, y: -ny, z: 0 }            // 管程出口接管
      ];
    } else {
      // 第二管程的管子在二维/三维中作为独立路径：与其对称的流道一起构成回路，
      // 这里给出的是同一根管在“上半束进、下半束回”回路中的位置；单独绘制时按反向处理。
      pts = [
        { x: nx, y: ny, z: 0 },
        { x: nx, y: -y, z: z * 0.4 },
        { x: x0, y: -y, z: z },
        { x: x1, y: -y, z: z },
        { x: x1 + 90, y: -y * 0.55, z: z * 0.6 },
        { x: x1 + 90, y: y * 0.55, z: z * 0.6 },
        { x: x1, y: y, z: z },
        { x: x0, y: y, z: z },
        { x: nx, y: y, z: z * 0.4 },
        { x: nx, y: -ny, z: 0 }
      ];
    }
    return pts;
  }
  function tubePath(tube) { return buildPath(tubeWaypoints(tube)); }

  // ---------- 传热示意计算（效能-传热单元数法） ----------
  var DEFAULTS = {
    Thi: 120, Tho: null, Tci: 25, Tco: null,
    Ch: 150,  // 热流（管程）热容流率 kW/K，示意值
    Cc: 120,  // 冷流（壳程）热容流率 kW/K，示意值
    Uclean: 600, // 洁净总传热系数 W/(m²·K)，示意值
    area: 120,   // 传热面积 m²，示意值
    Rf: 0        // 污垢热阻 m²·K/W
  };

  function lmtd(d1, d2) {
    if (d1 <= 0 || d2 <= 0) return NaN;
    if (Math.abs(d1 - d2) < 1e-9) return d1;
    return (d1 - d2) / Math.log(d1 / d2);
  }

  // 单壳程、任意偶数管程的效能关联式（Kays & London 形式），教学示意使用
  function effectivenessOneShellPass(NTU, Cr) {
    var s = Math.sqrt(1 + Cr * Cr);
    var x = NTU * s / 2;
    var coth = (Math.exp(2 * x) + 1) / (Math.exp(2 * x) - 1);
    return 2 / (1 + Cr + s * coth);
  }
  function effectivenessCounterflow(NTU, Cr) {
    if (Math.abs(1 - Cr) < 1e-9) return NTU / (1 + NTU);
    var e = Math.exp(-NTU * (1 - Cr));
    return (1 - e) / (1 - Cr * e);
  }
  function effectivenessParallel(NTU, Cr) {
    return (1 - Math.exp(-NTU * (1 + Cr))) / (1 + Cr);
  }

  // 给定工况返回温度与温差结果
  function solveHeat(o) {
    var p = {};
    for (var k in DEFAULTS) p[k] = (o && o[k] !== undefined && o[k] !== null) ? o[k] : DEFAULTS[k];
    var U = 1 / (1 / p.Uclean + p.Rf);
    var UA = U * p.area / 1000;           // kW/K
    var Cmin = Math.min(p.Ch, p.Cc), Cmax = Math.max(p.Ch, p.Cc);
    var Cr = Cmin / Cmax;
    var NTU = UA / Cmin;
    var eps = effectivenessOneShellPass(NTU, Cr);
    var epsCF = effectivenessCounterflow(NTU, Cr);
    var epsPF = effectivenessParallel(NTU, Cr);
    var Q = eps * Cmin * (p.Thi - p.Tci);
    var Tho = p.Thi - Q / p.Ch;
    var Tco = p.Tci + Q / p.Cc;
    // 纯逆流对数平均温差（按本工况进出口温度）
    var dT1cf = p.Thi - Tco, dT2cf = Tho - p.Tci;
    var lmtdCF = lmtd(dT1cf, dT2cf);
    var lmtdPF = lmtd(p.Thi - p.Tci, Tho - Tco);
    var F = (UA > 0 && lmtdCF > 0) ? Q / (UA * lmtdCF) : NaN;
    return {
      U: U, UA: UA, NTU: NTU, Cr: Cr, eps: eps, epsCF: epsCF, epsPF: epsPF,
      Ch: p.Ch, Cc: p.Cc, Uclean: p.Uclean, area: p.area, Rf: p.Rf,
      Q: Q, Thi: p.Thi, Tho: Tho, Tci: p.Tci, Tco: Tco,
      lmtdCF: lmtdCF, lmtdPF: lmtdPF, F: F,
      Qcf: epsCF * Cmin * (p.Thi - p.Tci), Qpf: epsPF * Cmin * (p.Thi - p.Tci)
    };
  }

  // 理想逆流/并流对比（给定两端温度，求 LMTD）
  function compareIdeal(Thi, Tho, Tci, Tco) {
    return {
      counter: lmtd(Thi - Tco, Tho - Tci),
      parallel: lmtd(Thi - Tci, Tho - Tco)
    };
  }

  // ---------- 热膨胀示意计算 ----------
  var ALPHA = 12.0e-6; // 碳钢线膨胀系数 1/K，示意值
  function solveExpansion(o) {
    var L = PARAMS.tubeLen / 1000; // m
    var Tref = o.Tref, Tt = o.Ttube, Ts = o.Tshell;
    var dLt = ALPHA * L * (Tt - Tref) * 1000;   // mm
    var dLs = ALPHA * L * (Ts - Tref) * 1000;   // mm
    return {
      L: L, alpha: ALPHA, Tref: Tref, Ttube: Tt, Tshell: Ts,
      dLtube_mm: dLt, dLshell_mm: dLs, relative_mm: dLt - dLs,
      absRelative_mm: Math.abs(dLt - dLs)
    };
  }

  // ---------- 结垢示意 ----------
  function solveFouling(o) {
    var r = solveHeat(o);
    var base = solveHeat({ Thi: o.Thi, Tci: o.Tci, Ch: o.Ch, Cc: o.Cc, Uclean: o.Uclean, area: o.area, Rf: 0 });
    return {
      Rf: o.Rf, Uclean: base.U, Udirty: r.U,
      Uratio: r.U / base.U,
      Qclean: base.Q, Qdirty: r.Q,
      TcoClean: base.Tco, TcoDirty: r.Tco,
      ThoClean: base.Tho, ThoDirty: r.Tho
    };
  }

  // ---------- 内漏（串流）示意 ----------
  function solveLeak(dP) {  // dP = 管程压力 − 壳程压力（泄漏点处），MPa
    var dir = dP > 1e-6 ? 'tube2shell' : (dP < -1e-6 ? 'shell2tube' : 'none');
    return {
      dP: dP, direction: dir,
      label: dir === 'tube2shell' ? '管程介质 → 壳程' : (dir === 'shell2tube' ? '壳程介质 → 管程' : '两侧压力相等，无净串流'),
      rateIndex: Math.sqrt(Math.abs(dP))  // 泄漏量与压差平方根近似成正比（孔流示意）
    };
  }

  // ---------- 颜色 ----------
  function lerp(a, b, f) { return a + (b - a) * f; }
  function mixColor(c1, c2, f) {
    return [Math.round(lerp(c1[0], c2[0], f)), Math.round(lerp(c1[1], c2[1], f)), Math.round(lerp(c1[2], c2[2], f))];
  }
  function rgb(c, a) {
    return a === undefined ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')' : 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }
  // 管程（热流）：进口红 → 出口橙
  var TUBE_HOT = [214, 48, 49], TUBE_COOL = [243, 156, 18];
  // 壳程（冷流）：进口蓝 → 出口青
  var SHELL_COLD = [41, 128, 185], SHELL_WARM = [26, 188, 156];
  function tubeColor(f) { return mixColor(TUBE_HOT, TUBE_COOL, f); }
  function shellColor(f) { return mixColor(SHELL_COLD, SHELL_WARM, f); }

  var api = {
    buildPath: buildPath, pointAt: pointAt,
    SHELL_PATH: SHELL_PATH, shellWaypoints: shellWaypoints,
    tubeWaypoints: tubeWaypoints, tubePath: tubePath,
    DEFAULTS: DEFAULTS, lmtd: lmtd, solveHeat: solveHeat, compareIdeal: compareIdeal,
    effectivenessOneShellPass: effectivenessOneShellPass,
    effectivenessCounterflow: effectivenessCounterflow,
    effectivenessParallel: effectivenessParallel,
    ALPHA: ALPHA, solveExpansion: solveExpansion,
    solveFouling: solveFouling, solveLeak: solveLeak,
    tubeColor: tubeColor, shellColor: shellColor, mixColor: mixColor, rgb: rgb
  };
  root.EX_FLOW = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
