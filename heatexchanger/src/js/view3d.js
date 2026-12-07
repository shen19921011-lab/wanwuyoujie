/*
 * view3d.js —— 真实三维结构视图（three.js，本地打包，离线运行）
 * 模型由参数化几何体（回转体、拉伸体、圆柱、方板）在浏览器中实时生成，属于真实三维几何：
 * 支持旋转、缩放、平移、剖视（几何裁剪）、拆解（爆炸图）、部件点选与名称标注。
 * 说明：剖视采用几何裁剪，未生成剖面填充线；模型尺寸为教学示意。
 */
(function (root) {
  'use strict';
  var P = root.EX_PARAMS.P, F = root.EX_FLOW, C = root.EX_CONTENT;
  var THREE = root.THREE;
  var S = 0.001; // mm → m

  function View3D(container, labelLayer) {
    this.container = container;
    this.labelLayer = labelLayer;
    this.state = {
      scenario: 'normal', playing: true, speed: 1, showLabels: true,
      showTube: true, showShell: true, section: false, explode: 0, selected: null, transparent: true,
      expansion: null, fouling: null, leak: null, heat: F.solveHeat({})
    };
    this.time = 0;
    this.parts = {};      // partId → { meshes:[], group }
    this.explodeVec = {};
    this.labels = [];
    this.ok = false;
    this._init();
  }

  View3D.prototype._init = function () {
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch (e) {
      this.ok = false; this.error = '当前浏览器或设备无法创建 WebGL 上下文，三维视图不可用，已自动使用二维剖面视图。';
      return;
    }
    var r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0xf2f5f8, 1);
    r.localClippingEnabled = true;
    this.container.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
    this.orbit = { theta: 0.85, phi: 1.18, radius: 4.4, target: new THREE.Vector3(1.45, 0, 0) };
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    this._lights();
    this._materials();
    this._build();
    this._buildFlow();
    this._bind();
    this.ok = true;
    this.resize();
    // V1.2 O2：默认取景按当前视口宽高比适配（见 _applyFraming），
    // 窄屏竖屏下自动拉远，不再用固定 radius 4.4 裁切两端。
    this._manualFraming = false;
    this._framedExplode = 0;
    this._applyFraming();
  };

  // V1.2 O2/O4：按当前拆解量与视口宽高比计算整机取景。
  // 轴向范围：装配态管箱前封头 -0.57 m 至后端封头 3.42 m；拆解 e 时
  // 管箱再 -0.95e m、后端封头再 +1.5e m。半径取“水平视场角恰好放下
  // 全长 + 0.65 m 标注余量”与“垂直方向放下设备高度”两者较大值，
  // 保守按全长计（等轴测下轴向投影只会更短），不改几何与视角方向。
  View3D.prototype._framingFor = function (explode) {
    var e = explode || 0;
    var minX = -0.57 - 0.95 * e, maxX = 3.42 + 1.5 * e;
    var span = maxX - minX, centre = (minX + maxX) / 2;
    var aspect = (this.w && this.h) ? this.w / this.h : 1.33;
    var halfH = Math.atan(Math.tan(19 * Math.PI / 180) * aspect);
    var radiusH = (span / 2 + 0.65) / Math.tan(halfH);
    var radiusV = 1.05 / Math.tan(19 * Math.PI / 180);
    return { radius: Math.max(radiusH, radiusV, 2.2), targetX: centre };
  };
  View3D.prototype._applyFraming = function () {
    var f = this._framingFor(this.state.explode || 0);
    this.orbit.radius = f.radius;
    this.orbit.target.set(f.targetX, 0, 0);
    this._framedExplode = this.state.explode || 0;
    this._manualFraming = false;
  };

  View3D.prototype._lights = function () {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    var d1 = new THREE.DirectionalLight(0xffffff, 0.9); d1.position.set(4, 6, 5); this.scene.add(d1);
    var d2 = new THREE.DirectionalLight(0xffffff, 0.35); d2.position.set(-4, -2, -5); this.scene.add(d2);
  };

  View3D.prototype._materials = function () {
    var self = this;
    function mat(color, opt) {
      var m = new THREE.MeshStandardMaterial({
        color: color, metalness: 0.25, roughness: 0.65, side: THREE.DoubleSide, transparent: true, opacity: 1
      });
      // V1.2 O3 修复：emissive 在 three.js 中是 Color 对象，直接赋值数字
      // 会覆盖它，导致泄漏标记失去自发光、渲染成黑点；须用 setHex 写入。
      if (opt) for (var k in opt) {
        if (k === 'emissive') m.emissive.setHex(opt[k]);
        else m[k] = opt[k];
      }
      return m;
    }
    this.mat = {
      shell: mat(0x9aa7b4), channel: mat(0x8d99a6), tube: mat(0xc3ccd6, { opacity: 1 }),
      tsFixed: mat(0x5d6875), tsFloat: mat(0x6c7a89), floatHead: mat(0x7f8c99),
      hookRing: mat(0x8a7566), baffle: mat(0x6b7b8c), partition: mat(0x4a5562),
      nozzle: mat(0x8d99a6), saddle: mat(0x9aa5b1), rearHead: mat(0x9aa7b4),
      foul: mat(0x8a5a2b, { opacity: 0.95 }),
      leakMark: mat(0xc0392b, { emissive: 0x881111 })
    };
  };

  // 回转体：profile 为 [半径, 轴向] 数组，轴向映射到世界 X
  View3D.prototype._lathe = function (profile, material, partId) {
    var pts = profile.map(function (p) { return new THREE.Vector2(p[0] * S, p[1] * S); });
    var g = new THREE.LatheGeometry(pts, 56);
    g.rotateZ(-Math.PI / 2);
    var m = new THREE.Mesh(g, material);
    return this._reg(m, partId);
  };

  View3D.prototype._reg = function (mesh, partId) {
    mesh.userData.partId = partId;
    (this.parts[partId] = this.parts[partId] || { meshes: [] }).meshes.push(mesh);
    return mesh;
  };

  // 空心圆筒（带壁厚）
  View3D.prototype._hollowCyl = function (rIn, rOut, x0, x1, material, partId) {
    return this._lathe([[rIn, x0], [rOut, x0], [rOut, x1], [rIn, x1], [rIn, x0]], material, partId);
  };

  // 椭圆封头（空心），朝 +x 方向
  View3D.prototype._dome = function (rIn, rOut, x0, depth, dir, material, partId) {
    var pts = [], n = 18, i;
    for (i = 0; i <= n; i++) {
      var t = (i / n) * Math.PI / 2;
      pts.push([rOut * Math.cos(t), x0 + dir * depth * Math.sin(t)]);
    }
    for (i = n; i >= 0; i--) {
      var t2 = (i / n) * Math.PI / 2;
      pts.push([rIn * Math.cos(t2), x0 + dir * (depth - (rOut - rIn)) * Math.sin(t2)]);
    }
    pts.push(pts[0]);
    return this._lathe(pts, material, partId);
  };

  // 横截面形状在局部 (u=-z,v=y) 平面；挤出后转向 X 轴。
  View3D.prototype._plate = function (radius, thick, cutUp) {
    var shape = new THREE.Shape(), r = radius * S;
    var h = P.shellR - P.baffleCutH;
    var low = -radius, high = radius;
    if (cutUp === true) high = h;
    if (cutUp === false) low = -h;
    // 保留圆盘或弓形的边界，切边与管孔不相交。
    var start = cutUp === true ? Math.asin(h/radius) : (cutUp === false ? -Math.asin(h/radius) : 0);
    var span = cutUp === undefined ? 2*Math.PI : (cutUp ? -(Math.PI+2*start) : Math.PI-2*start);
    for (var i=0;i<=128;i++) {
      var a=start+span*i/128, x=r*Math.cos(a), y=r*Math.sin(a);
      if (i===0) shape.moveTo(x,y); else shape.lineTo(x,y);
    }
    shape.closePath();
    P.layoutTubes3D().forEach(function(t){
      if (t.y-P.holeR >= low && t.y+P.holeR <= high) {
        var path=new THREE.Path(); path.absarc(-t.z*S,t.y*S,P.holeR*S,0,2*Math.PI,true); shape.holes.push(path);
      }
    });
    var g=new THREE.ExtrudeGeometry(shape,{depth:thick*S,bevelEnabled:false,curveSegments:16});
    g.rotateY(Math.PI/2); return g;
  };

  // 壁面用轴向切片与角度参数生成。接管孔为近似圆柱相贯开口，非焊接详图。
  View3D.prototype._portedShell = function (rIn,rOut,x0,x1,ports,material,partId) {
    var xs=[x0,x1], verts=[];
    ports.forEach(function(p){ for(var j=0;j<=48;j++) xs.push(p.x+p.r*Math.cos(Math.PI*j/48)); });
    xs=xs.sort(function(a,b){return a-b;}).filter(function(x,i,a){return i===0||x-a[i-1]>1e-7;});
    function angle(x,r,up){var a=0;ports.forEach(function(p){if(p.up===up&&Math.abs(x-p.x)<p.r) a=Math.max(a,Math.asin(Math.sqrt(Math.max(0,p.r*p.r-(x-p.x)*(x-p.x)))/r));});return a;}
    function pt(x,r,a,up){return [x*S,(up?1:-1)*r*Math.cos(a)*S,r*Math.sin(a)*S];}
    function tri(a,b,c){verts.push.apply(verts,a.concat(b,c));}
    function quad(a,b,c,d){tri(a,b,c);tri(a,c,d);}
    [true,false].forEach(function(up){
      for(var i=0;i<xs.length-1;i++){
        var a=xs[i],b=xs[i+1];
        [rIn,rOut].forEach(function(r){
          var aa=angle(a,r,up), ab=angle(b,r,up);
          [-1,1].forEach(function(sign){for(var j=0;j<28;j++){
            var t=j/28,u=(j+1)/28;
            function th(h,v){return sign*(h+(Math.PI/2-h)*v);}
            quad(pt(a,r,th(aa,t),up),pt(b,r,th(ab,t),up),pt(b,r,th(ab,u),up),pt(a,r,th(aa,u),up));
          }});
        });
        if(angle((a+b)/2,rIn,up)>0){[-1,1].forEach(function(sign){quad(pt(a,rIn,sign*angle(a,rIn,up),up),pt(b,rIn,sign*angle(b,rIn,up),up),pt(b,rOut,sign*angle(b,rOut,up),up),pt(a,rOut,sign*angle(a,rOut,up),up));});}
      }
      [x0,x1].forEach(function(x){for(var j=0;j<56;j++){var a=-Math.PI/2+Math.PI*j/56,b=-Math.PI/2+Math.PI*(j+1)/56;quad(pt(x,rIn,a,up),pt(x,rOut,a,up),pt(x,rOut,b,up),pt(x,rIn,b,up));}});
    });
    var g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));g.computeVertexNormals();
    return this._reg(new THREE.Mesh(g,material),partId);
  };

  View3D.prototype._build = function () {
    var R = P.shellR, W = P.shellWall, M = this.mat;
    this.root = new THREE.Group();
    this.scene.add(this.root);
    var self = this;

    // 壳体
    this.shellMesh = this._portedShell(R,R+W,0,P.shellLen,[{x:P.shellInX,r:P.nozzleShellD/2,up:true},{x:P.shellOutX,r:P.nozzleShellD/2,up:false}],M.shell,'shell');
    this.root.add(this.shellMesh);
    // 壳体后端封头
    this.rearHead = this._dome(R, R + W, P.shellLen, 170, 1, M.rearHead, 'rearHead');
    this.root.add(this.rearHead);

    // 管箱（空心圆筒 + 前封头）
    this.channel = this._portedShell(R,R+W,P.xChannelFront,0,[{x:P.tubeNozzleX,r:P.nozzleTubeD/2,up:true},{x:P.tubeNozzleX,r:P.nozzleTubeD/2,up:false}],M.channel,'channel');
    this.root.add(this.channel);
    this.channelHead = this._dome(R, R + W, P.xChannelFront, 150, -1, M.channel, 'channel');
    this.root.add(this.channelHead);

    // 固定管板
    var g = this._plate(R+W,P.tsFixedThick);
    var tsF = this._reg(new THREE.Mesh(g, M.tsFixed), 'tsFixed');
    tsF.position.x = 0;
    this.root.add(tsF);

    // 浮头组（可随管束移动）
    this.floatGroup = new THREE.Group();
    this.root.add(this.floatGroup);
    var g2 = this._plate(P.floatTsR,P.tsFloatThick);
    var tsFl = this._reg(new THREE.Mesh(g2, M.tsFloat), 'tsFloat');
    tsFl.position.x = P.xFloatTs*S;
    this.floatGroup.add(tsFl);
    // 对开背环示意，保留径向间隙。垫片/盖法兰单独表达；省略螺栓及详细止口。
    for(var side=0;side<2;side++){
      var prof=[[P.floatTsR-5,P.xFloatTs-12],[P.hookR,P.xFloatTs-12],[P.hookR,P.xFloatTs+8],[P.floatTsR-5,P.xFloatTs+8],[P.floatTsR-5,P.xFloatTs-12]].map(function(p){return new THREE.Vector2(p[0]*S,p[1]*S);});
      var rg=new THREE.LatheGeometry(prof,48,side*Math.PI+0.025,Math.PI-0.05);rg.rotateZ(-Math.PI/2);
      this.floatGroup.add(this._reg(new THREE.Mesh(rg,M.hookRing),'hookRing'));
    }
    var fh=this._dome(P.floatHeadInnerR,P.floatHeadR,P.xFloatTsBack+3,P.floatHeadDepth,1,M.floatHead,'floatHead');
    this.floatGroup.add(fh);
    this.floatGroup.add(this._hollowCyl(P.floatHeadInnerR,P.hookR,P.xFloatTsBack+3,P.xFloatTsBack+15,M.floatHead,'floatHead'));
    this.floatGroup.add(this._hollowCyl(P.floatHeadInnerR+2,P.floatTsR-2,P.xFloatTsBack,P.xFloatTsBack+3,new THREE.MeshStandardMaterial({color:0x9d5035,side:THREE.DoubleSide,transparent:true}),'floatHead'));
    // 一壳程两管程：浮头端是贯通回流腔，不设分程隔板。

    // 管箱内分程隔板
    var ps=new THREE.Shape(); ps.moveTo(0,-R*S);ps.lineTo(P.xChannelFront*S,-R*S);
    for(var k=0;k<=64;k++){var a=-Math.PI/2+Math.PI*k/64;ps.lineTo((P.xChannelFront-138*Math.cos(a))*S,R*Math.sin(a)*S);}
    ps.lineTo(0,R*S);ps.closePath();
    var gpc=new THREE.ExtrudeGeometry(ps,{depth:0.012,bevelEnabled:false});gpc.rotateX(-Math.PI/2);gpc.translate(0,-0.006,0);
    var partC = this._reg(new THREE.Mesh(gpc, M.partition), 'partition');
    partC.position.set(0,0,0);
    this.root.add(partC);

    // 换热管
    this.tubesGroup = new THREE.Group();
    this.tubesGroup.position.x = 0;
    this.root.add(this.tubesGroup);
    var tubeLen=P.xFloatTsBack;
    var tg=new THREE.LatheGeometry([[P.tubeID/2,0],[P.tubeOD/2,0],[P.tubeOD/2,tubeLen],[P.tubeID/2,tubeLen],[P.tubeID/2,0]].map(function(p){return new THREE.Vector2(p[0]*S,p[1]*S);}),24);
    tg.rotateZ(-Math.PI/2);
    this.tubes3d = P.layoutTubes3D();
    this.tubeMeshes = [];
    this.foulMeshes = [];
    var fg = new THREE.CylinderGeometry((P.tubeID / 2 - 0.5) * S, (P.tubeID / 2 - 0.5) * S, tubeLen * S, 12, 1, true);
    fg.rotateZ(-Math.PI / 2);
    fg.translate(tubeLen / 2 * S, 0, 0);
    for (var i = 0; i < this.tubes3d.length; i++) {
      var t = this.tubes3d[i];
      var m = this._reg(new THREE.Mesh(tg, M.tube), 'tubes');
      m.position.set(0, t.y * S, t.z * S);
      this.tubesGroup.add(m);
      this.tubeMeshes.push(m);
      var fm = new THREE.Mesh(fg, M.foul);
      fm.position.set(0, t.y * S, t.z * S);
      fm.visible = false;
      this.tubesGroup.add(fm);
      this.foulMeshes.push(fm);
    }

    // 折流板（弓形）
    var bg = this._baffleGeometry(true);
    var bg2 = this._baffleGeometry(false);
    for (var b = 0; b < P.baffleX.length; b++) {
      var bm = this._reg(new THREE.Mesh(P.baffleCutUp[b] ? bg : bg2, M.baffle), 'baffle');
      bm.position.x = P.baffleX[b] * S;
      this.root.add(bm);
    }

    // 接管
    var nr = P.nozzleTubeD / 2;
    function noz(x, up, id) {
      var y0 = up ? (R - 20) : -(R + W) - P.nozzleLen;
      var y1 = up ? (R + W) + P.nozzleLen : -(R - 20);
      var pts = [[nr, y0], [nr + 12, y0], [nr + 12, y1], [nr, y1], [nr, y0]].map(function (p) { return new THREE.Vector2(p[0] * S, p[1] * S); });
      var gg = new THREE.LatheGeometry(pts, 28);
      var mm = self._reg(new THREE.Mesh(gg, M.nozzle), id);
      mm.position.x = x * S;
      self.root.add(mm);
      return mm;
    }
    noz(P.tubeNozzleX, true, 'nozzleTubeIn');
    noz(P.tubeNozzleX, false, 'nozzleTubeOut');
    noz(P.shellInX, true, 'nozzleShellIn');
    noz(P.shellOutX, false, 'nozzleShellOut');

    // 支座
    for (var s = 0; s < P.saddleX.length; s++) {
      var sg = new THREE.BoxGeometry(0.26, 0.16, 0.7);
      var sm = this._reg(new THREE.Mesh(sg, M.saddle), 'saddle');
      sm.position.set(P.saddleX[s] * S, -(R + W + 80) * S, 0);
      this.root.add(sm);
    }

    // 泄漏标记（V1.2 O3）：位置与泄漏点坐标不变（x=1.8 m，见 app.js），
    // 只改可视性。球体略放大至 32 mm 并关闭深度测试（depthTest=false，
    // renderOrder 置顶），使标记在管束遮挡下仍可辨认；另加一层半透明
    // 红色光晕（半径 75 mm，呼吸脉动）与 HTML“泄漏点（示意）”角标。
    // 球体/光晕/角标均为示意标记，不代表泄漏孔的真实尺寸与形状。
    this.leakMark = new THREE.Mesh(new THREE.SphereGeometry(0.032, 20, 14), M.leakMark);
    this.leakMark.visible = false;
    this.leakMark.renderOrder = 999;
    this.leakMark.material.depthTest = false;
    this.leakMark.material.depthWrite = false;
    this.root.add(this.leakMark);
    this.leakHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xc0392b, transparent: true, opacity: 0.25, depthTest: false, depthWrite: false })
    );
    this.leakHalo.visible = false;
    this.leakHalo.renderOrder = 998;
    this.root.add(this.leakHalo);

    // 拆解方向（e=1 时的位移，米）
    this.explodeVec = {
      channel: [-0.95, 0, 0], partition: [-0.95, 0, 0], tsFixed: [-0.42, 0, 0],
      shell: [0, 0, 0], baffle: [0, 0, 0], tubes: [0, 0, 0],
      tsFloat: [0.45, 0, 0], hookRing: [0.45, 0, 0], floatHead: [0.95, 0, 0],
      rearHead: [1.5, 0, 0],
      nozzleTubeIn: [-0.95, 0.35, 0], nozzleTubeOut: [-0.95, -0.35, 0],
      nozzleShellIn: [0, 0.35, 0], nozzleShellOut: [0, -0.35, 0],
      saddle: [0, -0.35, 0]
    };
    // 管箱内的隔板随管箱一起拆解
    this._partBase = {};
    for (var pid in this.parts) {
      this._partBase[pid] = this.parts[pid].meshes.map(function (m) { return m.position.clone(); });
    }
    this._buildLabels();
  };

  View3D.prototype._baffleGeometry = function (cutUp) {
    var g=this._plate(P.shellR-2,P.baffleThick,cutUp);
    g.translate(-P.baffleThick*S/2,0,0);return g;
  };

  View3D.prototype._buildLabels = function () {
    var anchors = [
      ['channel', '管箱', -210, P.shellR + 40, 0, -45, -14],
      ['nozzleTubeIn', '管程入口', P.tubeNozzleX, P.shellR + P.nozzleLen, 0, -55, -34],
      ['nozzleTubeOut', '管程出口', P.tubeNozzleX, -(P.shellR + P.nozzleLen), 0, -45, 34],
      ['tsFixed', '固定管板', 30, P.shellR + 20, 0, -10, -48],
      ['partition', '分程隔板', -210, 0, 0, -40, 30],
      ['shell', '壳体', 1700, P.shellR + 30, 0, 0, -30],
      ['baffle', '折流板', P.baffleX[2], P.shellR * 0.6, 0, 0, -22],
      ['tubes', '换热管（管束）', 1300, 0, P.shellR * 0.7, 0, 26],
      ['nozzleShellIn', '壳程入口', P.shellInX, P.shellR + P.nozzleLen, 0, 55, -18],
      ['nozzleShellOut', '壳程出口', P.shellOutX, -(P.shellR + P.nozzleLen), 0, 40, 30],
      ['tsFloat', '浮头管板', P.xFloatTs + 30, P.floatTsR, 0, -30, -30],
      ['floatHead', '浮头盖', P.xFloatTsBack + 120, P.floatHeadR, 0, 30, 26],
      ['hookRing', '钩圈', P.xFloatTs + 30, P.shellR - 10, 0, 30, -12],
      ['rearHead', '壳体后端封头', P.shellLen + 150, 0, 0, 40, 0],
      ['saddle', '支座', P.saddleX[0], -(P.shellR + 120), 0, 0, 30]
    ];
    this.labels = [];
    var layer = this.labelLayer;
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      var el = document.createElement('div');
      el.className = 'label3d';
      el.textContent = a[1];
      el.dataset.part = a[0];
      layer.appendChild(el);
      this.labels.push({ id: a[0], text: a[1], pos: new THREE.Vector3(a[2] * S, a[3] * S, a[4] * S), dx: a[5] || 0, dy: a[6] || 0, el: el });
    }
    // V1.2 O3：内漏角标（HTML 层，始终在画布之上），仅内漏场景显示。
    var badge = document.createElement('div');
    badge.className = 'label3d leak-badge';
    badge.textContent = '泄漏点（示意）';
    badge.style.display = 'none';
    layer.appendChild(badge);
    this.leakBadge = badge;
  };

  View3D.prototype._buildFlow = function () {
    // 管程颗粒
    this.tubeParticles = [];
    var upper = this.tubes3d.filter(function (t) { return t.pass === 1; });
    for (var i = 0; i < upper.length; i++) {
      var path = F.tubePath({ y: upper[i].y, z: upper[i].z, pass: 1 });
      for (var k = 0; k < 5; k++) {
        this.tubeParticles.push({ path: path, s: path.total * ((k + Math.random() * 0.6) / 5) });
      }
    }
    // 壳程颗粒
    this.shellParticles = [];
    for (var j = 0; j < 260; j++) {
      this.shellParticles.push({
        path: F.SHELL_PATH, s: F.SHELL_PATH.total * Math.random(),
        z: (Math.random() - 0.5) * 2 * (P.shellR - 45) * 0.85,
        phase: Math.random() * Math.PI * 2
      });
    }
    var mk = function (n) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      return g;
    };
    this.tubeGeo = mk(this.tubeParticles.length);
    this.shellGeo = mk(this.shellParticles.length);
    var pm = new THREE.PointsMaterial({ size: 0.045, vertexColors: true, sizeAttenuation: true });
    this.tubePoints = new THREE.Points(this.tubeGeo, pm);
    this.shellPoints = new THREE.Points(this.shellGeo, pm.clone());
    this.scene.add(this.tubePoints);
    this.scene.add(this.shellPoints);
  };

  View3D.prototype._bind = function () {
    var self = this, dom = this.renderer.domElement;
    var pts = {}, lastDist = 0, moved = false, downPos = null;
    dom.addEventListener('pointerdown', function (e) {
      dom.setPointerCapture(e.pointerId);
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      downPos = { x: e.clientX, y: e.clientY }; moved = false;
    });
    dom.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      var prev = pts[e.pointerId];
      var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length === 1) {
        if (Math.abs(e.clientX - downPos.x) + Math.abs(e.clientY - downPos.y) > 4) moved = true;
        if (e.buttons === 2 || e.shiftKey) {
          self.orbit.target.x -= dx * 0.0025 * self.orbit.radius * 0.3;
          self.orbit.target.y += dy * 0.0025 * self.orbit.radius * 0.3;
          self._manualFraming = true; // V1.2：用户手动平移后不再自动重取景
        } else {
          self.orbit.theta -= dx * 0.006;
          self.orbit.phi = Math.max(0.12, Math.min(Math.PI - 0.12, self.orbit.phi - dy * 0.006));
        }
      } else if (ids.length === 2) {
        moved = true;
        var a = pts[ids[0]], b = pts[ids[1]];
        var d = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
        if (lastDist > 0) self.orbit.radius = Math.max(1.2, Math.min(16, self.orbit.radius * (lastDist / d)));
        self._manualFraming = true; // V1.2：用户手动捏合缩放后不再自动重取景
        lastDist = d;
      }
    });
    function up(e) {
      delete pts[e.pointerId];
      lastDist = 0;
      if (!moved && downPos) self._onClick(e);
    }
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', function (e) { delete pts[e.pointerId]; });
    dom.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    dom.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.orbit.radius = Math.max(1.2, Math.min(16, self.orbit.radius * (e.deltaY > 0 ? 1.1 : 1 / 1.1)));
      self._manualFraming = true; // V1.2：用户手动滚轮缩放后不再自动重取景
    }, { passive: false });
  };

  View3D.prototype._onClick = function (e) {
    var rect = this.renderer.domElement.getBoundingClientRect();
    var nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    var ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    var rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    var meshes = [];
    for (var pid in this.parts) meshes = meshes.concat(this.parts[pid].meshes);
    var hits = rc.intersectObjects(meshes, false);
    var chosen = null;
    for (var i = 0; i < hits.length; i++) {
      if (this.state.section && this.clipPlane.distanceToPoint(hits[i].point) < 0) continue;
      chosen = hits[i].object.userData.partId; break;
    }
    this.state.selected = (chosen === this.state.selected) ? null : chosen;
    if (this.onSelect) this.onSelect(this.state.selected);
  };

  View3D.prototype.resize = function () {
    if (!this.renderer) return;
    var w = this.container.clientWidth || 800, h = this.container.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.w = w; this.h = h;
    // V1.2 O2：视口尺寸变化时，若用户未手动调过取景，按新宽高比重取景；
    // 用户手动缩放/平移过则不打扰（_manualFraming 为 true 时跳过）。
    if (this._framedExplode !== undefined && !this._manualFraming) this._applyFraming();
  };

  View3D.prototype.setView = function (preset) {
    // V1.2 O2/O4：等轴测/正视/俯视均按当前拆解量与视口宽高比取景
    // （_applyFraming），不再用固定 radius 4.4/5.2/5.0；浮头端为
    // 局部近景视角，保持原 radius 2.2 / target 2.95 不变。
    if (preset === 'iso') { this.orbit.theta = 0.85; this.orbit.phi = 1.18; this._applyFraming(); }
    else if (preset === 'front') { this.orbit.theta = Math.PI / 2; this.orbit.phi = Math.PI / 2; this._applyFraming(); }
    else if (preset === 'top') { this.orbit.theta = 0.001; this.orbit.phi = 0.15; this._applyFraming(); }
    else if (preset === 'float') {
      this.orbit.theta = 0.5; this.orbit.phi = 1.25;
      if (this.state.scenario === 'leak' && this.state.leak) {
        // V1.2 O3：内漏场景下“浮头端”视角以泄漏点为中心（x=1.8 m，
        // 半径 2.6 m），使标记落在画布中央而非左边缘；非内漏场景
        // 保持原 radius 2.2 / target 2.95 不变。只改取景，不改标记位置。
        this.orbit.radius = 2.6; this.orbit.target.set(this.state.leak.x * S, 0, 0);
      } else { this.orbit.radius = 2.2; this.orbit.target.set(2.95, 0, 0); }
    }
  };

  View3D.prototype.update = function (dt) {
    if (!this.ok) return;
    var st = this.state;
    if (st.playing) this.time += dt * st.speed;
    var base = 420 * S; // m/s 示意
    var i, p;
    if (st.playing) {
      for (i = 0; i < this.tubeParticles.length; i++) {
        p = this.tubeParticles[i]; p.s += base * dt * st.speed;
        if (p.s > p.path.total) p.s -= p.path.total;
      }
      for (i = 0; i < this.shellParticles.length; i++) {
        p = this.shellParticles[i]; p.s += base * 0.75 * dt * st.speed;
        if (p.s > p.path.total) p.s -= p.path.total;
      }
    }
  };

  View3D.prototype._applyState = function () {
    var st = this.state, M = this.mat;
    // 拆解
    var e = st.explode || 0;
    for (var pid in this.parts) {
      var v = this.explodeVec[pid] || [0, 0, 0];
      var meshes = this.parts[pid].meshes, base = this._partBase[pid];
      for (var i = 0; i < meshes.length; i++) {
        var m = meshes[i];
        var b = base[i];
        m.position.set(b.x+v[0]*e,b.y+v[1]*e,b.z+v[2]*e);
      }
    }
    // 浮头组与管束的热膨胀位移
    var disp = 0;
    if (st.scenario === 'expansion' && st.expansion) disp = st.expansion.relative_mm * (st.expansion.exaggeration || 60);
    // 仅显示位移限制，不修改计算值；避免夸张位移造成封头相交。
    disp=P.visualDisplacement(disp);
    this.floatGroup.position.x = disp * S;
    this.tubesGroup.scale.x = (P.xFloatTsBack + disp) / P.xFloatTsBack;
    // 结垢
    var foul = st.scenario === 'fouling' && st.fouling;
    for (var f = 0; f < this.foulMeshes.length; f++) {
      var fm = this.foulMeshes[f];
      fm.visible = !!foul;
      if (foul) {
        var k = Math.min(0.75, 0.15 + st.fouling.Rf * 1200);
        fm.scale.set(1, k, k);
      }
    }
    M.tube.opacity = foul ? 0.32 : 1;
    // 内漏标记（V1.2 O3：位置/坐标不变，光晕与标记同显同隐、同位置）
    if (st.scenario === 'leak' && st.leak) {
      this.leakMark.visible = true;
      this.leakMark.position.set(st.leak.x * S, st.leak.y * S, 0);
      this.leakHalo.visible = true;
      this.leakHalo.position.copy(this.leakMark.position);
    } else { this.leakMark.visible = false; this.leakHalo.visible = false; }
    // 管程/壳程独立显示 + 外壳透明
    var tubeSideParts = ['channel', 'partition', 'nozzleTubeIn', 'nozzleTubeOut'];
    var shellSideParts = ['shell', 'baffle', 'nozzleShellIn', 'nozzleShellOut', 'rearHead'];
    var glassParts = ['shell', 'channel', 'rearHead', 'floatHead', 'nozzleTubeIn', 'nozzleTubeOut', 'nozzleShellIn', 'nozzleShellOut'];
    var tf = st.transparent ? 0.42 : 1;
    for (var pid0 in this.parts) {
      var f = 1;
      if (tubeSideParts.indexOf(pid0) >= 0) f = st.showTube ? 1 : 0.15;
      else if (shellSideParts.indexOf(pid0) >= 0) f = st.showShell ? 1 : 0.15;
      if (glassParts.indexOf(pid0) >= 0) f *= tf;
      var ms0 = this.parts[pid0].meshes;
      for (var k0 = 0; k0 < ms0.length; k0++) {
        var m0 = ms0[k0].material;
        if (m0 === M.tube || m0 === M.foul) continue;
        m0.opacity = f;
      }
    }
    // 选中高亮
    for (var pid2 in this.parts) {
      var sel = st.selected === pid2;
      var ms = this.parts[pid2].meshes;
      for (var j = 0; j < ms.length; j++) {
        var mm = ms[j].material;
        if (!mm.emissive) continue;
        mm.emissive.setHex(sel ? 0x7a3b12 : 0x000000);
      }
    }
    // 剖视
    this.renderer.clippingPlanes = st.section ? [this.clipPlane] : [];
    // 流动颗粒显隐
    this.tubePoints.visible = st.showTube && !e && st.scenario !== "expansion";
    this.shellPoints.visible = st.showShell && !e && st.scenario !== "expansion";
  };

  View3D.prototype._dim = function (ids, opacity) {
    for (var i = 0; i < ids.length; i++) {
      var p = this.parts[ids[i]];
      if (!p) continue;
      for (var j = 0; j < p.meshes.length; j++) {
        var m = p.meshes[j].material;
        if (m === this.mat.tube || m === this.mat.foul) continue;
        m.opacity = opacity;
      }
    }
  };

  View3D.prototype._updateFlow = function () {
    var st = this.state, i, p, c, pos, col;
    pos = this.tubeGeo.attributes.position.array;
    col = this.tubeGeo.attributes.color.array;
    for (i = 0; i < this.tubeParticles.length; i++) {
      p = this.tubeParticles[i];
      var pt = F.pointAt(p.path, p.s);
      pos[i * 3] = pt.x * S; pos[i * 3 + 1] = pt.y * S; pos[i * 3 + 2] = pt.z * S;
      c = F.tubeColor(p.s / p.path.total);
      col[i * 3] = c[0] / 255; col[i * 3 + 1] = c[1] / 255; col[i * 3 + 2] = c[2] / 255;
    }
    this.tubeGeo.attributes.position.needsUpdate = true;
    this.tubeGeo.attributes.color.needsUpdate = true;

    pos = this.shellGeo.attributes.position.array;
    col = this.shellGeo.attributes.color.array;
    for (i = 0; i < this.shellParticles.length; i++) {
      p = this.shellParticles[i];
      var ps = F.pointAt(p.path, p.s);
      pos[i * 3] = (ps.x + Math.sin(this.time * 1.2 + p.phase) * 20) * S;
      pos[i * 3 + 1] = ps.y * S;
      pos[i * 3 + 2] = p.z * S;
      c = F.shellColor(p.s / p.path.total);
      col[i * 3] = c[0] / 255; col[i * 3 + 1] = c[1] / 255; col[i * 3 + 2] = c[2] / 255;
    }
    this.shellGeo.attributes.position.needsUpdate = true;
    this.shellGeo.attributes.color.needsUpdate = true;
  };

  View3D.prototype.draw = function () {
    if (!this.ok) return;
    // V1.2 O4：拆解量变化时自动重取景（保留当前旋转角，只调 radius/target），
    // 使拆解 100% 的后端封头回到画布内；用户手动缩放/平移后、拆解量
    // 不变时不重取景。滑杆、重置、直接改状态均经此路径生效。
    if ((this.state.explode || 0) !== this._framedExplode) this._applyFraming();
    this._applyState();
    // V1.2 O3：光晕呼吸脉动（仅显隐与透明度变化，位置/尺寸不变）。
    if (this.leakHalo && this.leakHalo.visible) {
      this.leakHalo.material.opacity = 0.18 + 0.12 * (0.5 + 0.5 * Math.sin(this.time * 3));
    }
    this._updateFlow();
    var o = this.orbit;
    var x = o.radius * Math.sin(o.phi) * Math.sin(o.theta);
    var y = o.radius * Math.cos(o.phi);
    var z = o.radius * Math.sin(o.phi) * Math.cos(o.theta);
    this.camera.position.set(o.target.x + x, o.target.y + y, o.target.z + z);
    this.camera.lookAt(o.target);
    this.renderer.render(this.scene, this.camera);
    this._updateLabels();
  };

  View3D.prototype._updateLabels = function () {
    var show = this.state.showLabels;
    var v = new THREE.Vector3();
    // V1.2 O2：窄屏（画布宽 < 520 px）用紧凑标注（小一号字），15 个
    // 固定尺寸标注框在 375/390 画布上更不易互相遮挡。
    if (this.labelLayer) this.labelLayer.classList.toggle('compact', this.w < 520);
    var placed = [];
    for (var i = 0; i < this.labels.length; i++) {
      var L = this.labels[i];
      if (!show) { L.el.style.display = 'none'; continue; }
      v.copy(L.pos);
      v.project(this.camera);
      if (v.z > 1 || v.z < -1) { L.el.style.display = 'none'; continue; }
      var sx = (v.x * 0.5 + 0.5) * this.w, sy = (-v.y * 0.5 + 0.5) * this.h;
      L.el.style.display = 'block';
      // V1.2 O2：标注框钳制在画布内（按实测 offsetWidth/Height），
      // 两端标注即使锚点贴近画布边缘也不被裁切；只改屏上位置，不改锚点。
      var ew = L.el.offsetWidth || 60, eh = L.el.offsetHeight || 20;
      var lx = Math.max(ew / 2 + 2, Math.min(this.w - ew / 2 - 2, sx + L.dx));
      var ly = Math.max(eh / 2 + 2, Math.min(this.h - eh / 2 - 2, sy + L.dy));
      L.el.classList.toggle('sel', this.state.selected === L.id);
      // V1.2 O1/O2：若标注框与已放置的框重叠，纵向微调（先下移，
      // 到底则上移），仍钳制在画布内。桌面默认视角下 V1.1 已有
      // “壳体/折流板”“换热管（管束）/支座”两对轻微重叠，一并消除；
      // 窄屏下配合紧凑标注使用。
      var rect = { x: lx - ew / 2, y: ly - eh / 2, w: ew, h: eh };
      // 轮数须够：拆解态窄屏下标注可叠 4 层以上，3 轮会在中途停下、
      // 落在下一框上；8 轮内逐框下移直至无重叠（每轮只下移或上移一次）。
      for (var pass = 0; pass < 8; pass++) {
        var hit = null;
        for (var j = 0; j < placed.length; j++) {
          var q = placed[j];
          // 要求留出 1 px 间隙：亚像素相接也算重叠，错开后留出可见间隙。
          if (!(rect.x + rect.w + 1 <= q.x || q.x + q.w + 1 <= rect.x || rect.y + rect.h + 1 <= q.y || q.y + q.h + 1 <= rect.y)) { hit = q; break; }
        }
        if (!hit) break;
        var down = hit.y + hit.h - rect.y + 3;
        if (rect.y + down + rect.h <= this.h - 2) rect.y += down;
        else rect.y = Math.max(2, hit.y - rect.h - 3);
      }
      lx = rect.x + rect.w / 2; ly = rect.y + rect.h / 2;
      placed.push(rect);
      L.el.style.left = lx + 'px';
      L.el.style.top = ly + 'px';
    }
    // V1.2 O3：内漏角标跟随泄漏标记投影，位于标记上方 30 px，钳制在画布内。
    if (this.leakBadge) {
      if (!show || !this.leakMark || !this.leakMark.visible) { this.leakBadge.style.display = 'none'; return; }
      v.copy(this.leakMark.position);
      v.project(this.camera);
      if (v.z > 1 || v.z < -1) { this.leakBadge.style.display = 'none'; return; }
      var bx = (v.x * 0.5 + 0.5) * this.w, by = (-v.y * 0.5 + 0.5) * this.h;
      this.leakBadge.style.display = 'block';
      var bw = this.leakBadge.offsetWidth || 90, bh = this.leakBadge.offsetHeight || 20;
      this.leakBadge.style.left = Math.max(bw / 2 + 2, Math.min(this.w - bw / 2 - 2, bx)) + 'px';
      this.leakBadge.style.top = Math.max(bh / 2 + 2, Math.min(this.h - bh / 2 - 2, by - 30)) + 'px';
    }
  };

  var api = { View3D: View3D };
  root.EX_VIEW3D = api;
})(window);
