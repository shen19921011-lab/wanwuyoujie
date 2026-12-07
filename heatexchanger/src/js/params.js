/*
 * params.js —— 设备几何参数（教学示意尺寸，单位 mm）
 * 说明：尺寸为教学示意用的简化数值，不是任何标准设备的真实图纸数据。
 * 三维视图与二维剖面视图共用同一套参数，保证两者一致。
 */
(function (root) {
  'use strict';

  var P = {
    // 壳体
    shellID: 600,        // 壳体内径
    shellWall: 12,       // 壳体壁厚
    shellLen: 3250,      // 壳体长度（固定管板前端面 → 壳体后端）
    // 换热管
    tubeOD: 25,          // 换热管外径
    tubeWall: 2.5,       // 换热管壁厚
    tubeLen: 3000,       // 教学计算参考长度；实体模型贯通两管板
    tubePitch: 32,       // 管间距（正三角形排列）
    tubePasses: 2,       // 管程数
    // 管板
    tsFixedThick: 60,    // 固定管板厚度
    tsFloatThick: 60,    // 浮头管板厚度
    floatTsOD: 560,      // 浮头管板外径（小于壳体内径，可自由移动）
    // 管箱与浮头
    channelLen: 420,     // 管箱长度
    floatHeadDepth: 190, // 浮头盖深度
    floatHeadOD: 520,    // 浮头盖外径
    // 折流板
    baffleCount: 5,
    baffleThick: 10,
    baffleCut: 0.20,     // 弓形缺口高度占壳体内径比例
    baffleFirstX: 500,
    baffleSpacing: 500,
    // 接管
    nozzleTubeD: 180,    // 管程接管直径
    nozzleShellD: 180,   // 壳程接管直径
    nozzleLen: 160,
    tubeNozzleX: -210,   // 管程接管轴向位置（管箱中部）
    shellInX: 250,       // 壳程入口接管轴向位置
    shellOutX: 2950,     // 壳程出口接管轴向位置
    // 支座
    saddleX: [650, 2600],
    // 示意用：剖面中绘制的换热管根数（二维剖面仅画代表管）
    sectionTubesPerPass: 4,
    // 三维视图中绘制的管数（为保证清晰与流畅已减少）
    model3dTubeRows: 7
  };

  P.shellR = P.shellID / 2;                       // 壳体内半径
  P.shellOR = P.shellR + P.shellWall;             // 壳体外半径
  P.floatTsR = P.floatTsOD / 2;
  P.floatHeadR = P.floatHeadOD / 2;
  P.tubeID = P.tubeOD - 2 * P.tubeWall;
  P.holeR = P.tubeOD / 2 + 0.5; // 教学孔隙，非制造公差
  P.hookR = P.shellR - 8; // 教学径向间隙
  P.floatHeadInnerR = P.floatHeadR - 16;
  P.baffleCutH = P.baffleCut * P.shellID;         // 缺口高度
  P.xFixedTs = 0;                                 // 固定管板前端面
  P.xFixedTsBack = P.tsFixedThick;                // 固定管板后端面
  P.xFloatTs = P.tubeLen;                         // 浮头管板前端面
  P.xFloatTsBack = P.tubeLen + P.tsFloatThick;    // 浮头管板后端面
  P.xFloatHeadEnd = P.xFloatTsBack + P.floatHeadDepth;
  P.xChannelFront = -P.channelLen;
  P.visualDisplacement = function(d){return Math.max(-60,Math.min(70,d));}; // 仅动画裁限，非实际许用位移
  P.baffleX = [];
  for (var i = 0; i < P.baffleCount; i++) P.baffleX.push(P.baffleFirstX + i * P.baffleSpacing);
  // 折流板缺口方向：true = 缺口朝上，false = 缺口朝下（相邻交错）
  P.baffleCutUp = P.baffleX.map(function (x, idx) { return idx % 2 === 0; });

  // 三维管束布管：正三角形排列，y>0 为第一管程，y<0 为第二管程
  function layoutTubes3D() {
    var rows = P.model3dTubeRows, pitch = P.tubePitch * 2.6; // 示意放大管间距以便看清
    var list = [];
    var half = (rows - 1) / 2;
    for (var r = -half; r <= half; r++) {
      var y = r * pitch * 0.866;
      var cols = rows - Math.abs(r);
      for (var c = 0; c < cols; c++) {
        var z = (c - (cols - 1) / 2) * pitch;
        if (Math.abs(y) < pitch * 0.30) continue;        // 分程隔板位置不放管
        if (Math.sqrt(y * y + z * z) > P.floatHeadInnerR - P.holeR - 3) continue;
        list.push({ y: y, z: z, pass: y > 0 ? 1 : 2 });
      }
    }
    return list;
  }
  P.layoutTubes3D = layoutTubes3D;

  // 二维剖面中代表管的位置（y 坐标），第一管程 y>0，第二管程 y<0
  function layoutTubes2D() {
    var n = P.sectionTubesPerPass, list = [];
    var y0 = 45, step = (P.floatHeadInnerR - P.holeR - 3 - y0) / (n - 1);
    for (var i = 0; i < n; i++) {
      var y = y0 + i * step;
      list.push({ y: y, pass: 1 });
      list.push({ y: -y, pass: 2 });
    }
    return list;
  }
  P.layoutTubes2D = layoutTubes2D;

  var api = { P: P };
  root.EX_PARAMS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
