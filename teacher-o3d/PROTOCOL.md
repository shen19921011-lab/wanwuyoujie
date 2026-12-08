# TEACHER-01 V0.1 · teacher-cmd/1（私有联调草案）
目标固定 `o3d-pump-v1`，基线 O-3D V1.0，非泵管网。仅本地教学，不提供现场控制、LLM、API、密钥或网络。

## 消息契约
请求为 UTF-8 JSON **字符串**（最多 2048 字节），根对象仅允许 `protocol,target,id,action,params` 五个键。`protocol="teacher-cmd/1"`、`target="o3d-pump-v1"`；`id` 为 1–64 ASCII 字符 `[A-Za-z0-9_-]`，每页面生命周期唯一。严格 JSON，不接受重复键、危险键、额外属性、数组、NaN/Infinity、字符串数字、隐式转换。仅下表动作；参数必须精确匹配。数字采用十进制整数词法（例如 `30`；拒绝 `30.0`、`3e1` 及非格点小数，错误 INVALID_JSON），防止浮点舍入把非格点变成合法值；安全整数本身即规范值（-0 规范为 0），不静默钳制。最多 1024 个已接受信封 ID，满后拒绝新 ID、重载开启新会话；无淘汰。合法信封占用 ID，即使动作参数失败；重复 ID 不重放、不执行。无任意方法映射、eval、脚本或 URL 参数。

| action | params | 语义 |
|---|---|---|
| rotate | {"kind":"view","azimuthDeg":30,"polarDeg":80} | 绝对相机方位 -180..180°、自+Y轴极角3..177°，整数1°；保留目标与缩放 |
| rotate | {"kind":"rotor","running":true} | 原模型定性播放/暂停布尔量；仅整机/原理模式，动画时间不是转速控制 |
| highlight | {"partId":"impeller"} 或 {"partId":null} | 原部件选择高亮或清除；仅可见组、非剖切/局部观察；选中和材质状态不承诺可见像素 |
| explode | {"amountPct":40} | 0..100整数百分比，绝对拆解量；进入拆解模式时沿原逻辑复位选择/动画，已有拆解模式仅改变滑块量 |
| reset | {} | 原整机模式+视角归位、停止并回零定性动画、清除选择/隐藏/透明/拆解 |
| readState | {} | 读原引擎状态，无模型写入；未初始化或上下文丢失明确 unavailable |

部件 ID：case,impeller,shaft,chamber,sleeve,rotating,seat,gland,bearings,housing,coupling,base。未实现的剖切控制、缩放、平移、指定真实转速、求解设备/管网或其他动作一律拒绝，非白名单能力不可用。

响应 JSON 字符串：`{"protocol":"teacher-cmd/1","target":"o3d-pump-v1","id":"r1","ok":true,"code":"OK","state":{...}}`。失败 ok=false、code 明确、message 中文、state 为实际可读状态或 null。状态包括 available、mode、selected、explosionPct、camera（原始方位角/极角/目标/zoom，读回不人为舍入）、running、animationTimeS、angleRad、hidden、ghost、solo、study、cut、cutValue、partStates（可见性/位置/材质高亮数），非渲染像素。错误：INVALID_JSON、INVALID_ENVELOPE、VERSION、TARGET、DUPLICATE_ID、SESSION_FULL、UNKNOWN_ACTION、INVALID_PARAMS、UNAVAILABLE、INVALID_STATE、EXECUTION_FAILED、ROLLBACK_FAILED。不可用读回不得假成功。面板启动会占用一个内部 `demo-1` ID；外部集成请使用独立前缀如 `site-`，不得复用 `demo-` 前缀。验证拒绝完全不写模型；运行时异常尽力恢复原引擎状态并核对，恢复失败必须明确 ROLLBACK_FAILED、锁定后续写入，不能声称状态未变。正在播放时自然动画推进与命令的同步失败状态区分。

## 来源边界
本地文件直接打开，用同页内置 JSON 模拟面板提交；不对 file:// 的 `null` origin 信任任何跨窗消息。以后仅在可信、同一非 opaque HTTP(S) origin 的私有父子页面联调时：子页只接受 `event.source === window.parent` 且 `event.origin === location.origin`，并且确实位于 iframe；父页只接受 `event.source === iframe.contentWindow` 且精确 origin，校验协议、目标和待处理 ID。回复用精确 origin，不使用 `*`。不接受嵌套陌生窗、跨域、null、字符串伪来源；来源拒绝静默丢弃不回执。信任整个同源父页面，不是身份认证或针对恶意同源脚本的隔离。本阶段不部署；实际父子浏览器联调待授权环境验证。

版本草案：先供 SITE/MAP 接口匹配，最终以随包测试和实现为准。仅离线模型教学。
