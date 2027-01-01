# TowardYou 整体架构 · 交互即引擎（IITE）

在 TowardYou 中，人所创造、观察和操作的开放世界直接构成智能体的运行核心：空间、个人陈设、工作材料、动态机构、表达视图、模型短板代偿与搭档自身的工作流，由同一套基础结构承载，界面与执行之间无外挂翻译层或隐藏主循环。高频连续操控在纯内存试探层内以 60fps 本地派生响应，零磁盘写入、零模型调用；语义提案、人的裁决与外部不可逆动作经显式门禁受控落盘，写回同构单元与候选叠层，下一帧即成为可走入、可拨动、可重组、可追问的输入。

[打开整张架构图](iite.svg)　·　[需求原点](../origin/next-generation-agent.md)　·　[架构取舍与验证](../research/iite-evaluation.md)　·　[第一阶段工程提案](overview.md)

![TowardYou · IITE 全局架构图：空间万物与搭档工作流同构为单元（Unit），上环 60fps 内存试探零模型直驱，右环经门禁（Gate）受控异步演进，一切输出写回同构单元与候选叠层直接成为下一次输入。](iite.svg)

## 1. 架构总纲与六条全局不变量

整套架构由 **4 个正交核心原语**——**单元（`Unit`）**、**叠层（`Overlay`）**、**算子（`Operator`）**、**门禁（`Gate`）**，配合内容寻址原件仓（`CAS Blob`）与单机 SQLite WAL 权威状态库构成，将空间营造、双向连续交互、可装卸模型代偿与自主工作推进收敛为同一套按需拉取求值机制。

| 核心原语 | 核心职责 | 权威状态归属 | 回答的架构问题 |
| :--- | :--- | :--- | :--- |
| **单元（`Unit`）** | 万物同构的持久身份、可走入复合层级（`parentId`）、自描述契约（`contract`）、按需拉取根（`root`）与槽位绑定（`slots`） | SQLite `unit_versions(id, rev, data)` + `blobs(hash, mime, bytes)` | 世界里有什么、如何嵌套连接、谁在驱动求值？ |
| **叠层（`Overlay`）** | 基于指定修订号的稀疏写时复制视图 `Base@rev ⊕ Δ` | `Scratch` 驻留纯内存；`Proposal` 随 `resolutions` 表留存；`Committed` 原子推进 `rev` | 瞬时试探、候选方案、在途锁定与历史定格如何无冲突并存？ |
| **算子（`Operator`）** | 无状态按需纯派生与多态视图投影（`get`，含直接依赖值摘要早停），以及受限可逆直驱（`put`） | 进程内纯函数注册表（零私有可变状态，不直接执行网络或磁盘写 I/O） | 状态如何局部更新、何时截断重算、画面操作如何 60fps 反向直驱？ |
| **门禁（`Gate`）** | 非确定性决议账本（`Resolution`）、并发冲突校验（`OCC / CAS`）与外部三态回执账本（`Receipt`） | SQLite `resolutions` 表 + `receipts` 表 + 内存飞行请求表 `inFlight` | 模型推理、人的拍板与外部不可逆动作如何安全跨越纯求值边界？ |

### 与外挂界面架构的两项可核验分野

`IITE` 与“外层三维界面 + 内层独立 Agent 主循环”的本质区别，由以下两项可机械核验的结构判据界定：

1. **撤根即静默，无隐藏接单主循环**：随产品交付的默认搭档本身就是种子库中的公开复合 `Unit`，无内核特权代码。将搭档上的活跃拉取根停用或拆下后，面对新目标的 CPU 求值次数与模型调用次数恒为 `0`，后台不存在脱离 `Unit` 图轮询接单的隐藏流程。
2. **重连即改实际执行路径，停用模型可离线完赛**：人在空间中重连搭档复合 `Unit` 内部步骤的槽位引用（如调换“挑选”与“筛选”次序，或拔除模型代偿单元），新引用关系直接支配工作推进；将提案步换为本地确定性候选或人给材料并硬禁用模型网关后，新委托仍按新拓扑完整走完检查、选路与交付，模型调用恒为 `0`。

### 六条全局不变量

微内核在代码结构层面强制维持以下六条不变量：

1. **活跃根唯一驱动（`I1`）**：内核无内置任务状态机；不在任何活跃根（`root.active === true`）传递 `$ref` 引用闭包内的单元，CPU 求值次数与模型输入字节增量恒为 `0`。
2. **单向权威晋升与对称门禁写隔离（`I2`）**：`Scratch` 与 `Proposal` 叠层同权威基线 `Base@head` 隔离（无根 `evalSlot` 产出的 `rootId: null` 待决项仅供只读诊断；`Gate` 的模型派发、模型落盘、人工拍板、外部放行与受托候选晋升五个入口均强制绑定 `Base@head` 中仍活跃且 `epoch` 匹配的特定 `task` 根 `(rootId, epoch)` 并从其 `root.target` 实时重求核验，唯 `actor === "human"` 本人直接采纳或本地撤回可在非 `view / watch` 下经 `CAS` 直写）；模型无 `commit()` 句柄，非人工直接提交的提案严禁增删改 `unit.root`、在途委托锁定规则闭包（含 `val` 规则阈值与代偿参数）或已有算子规则槽位（`expr` 及指向 `expr` 的 `ref` 链），不得创建、改写、删除或降级 `contract.disclose === "local_only"` 单元，亦不得新增任何指向 `local_only` 单元的 `$ref` 引用；`Gate.resolveHuman(req, answer, actor)` 在入口强制核验 `actor === "human"` 并绑定待决 `PendingReq` 的原始 `(rootId, epoch)` 身份，缺失 `rootId`、非 `task` 根或未委派主体调用绝不落库占键，原委托取消或换批后的迟到答复绝不顺延写入其他活跃委托。
3. **版本通道隔离早停与同委托纪元幂等恢复（`I3`）**：早停判脏按版本通道（现态 `live`、在途 `pinnedRev`、历史定格 `atRev`）、委托根 `rootId` 与纪元 `epoch` 隔离且仅取决于直接上游输出值摘要，单轮求值记忆化同时纳入 `rootId`、版本视界与叠层模式（严格隔离 `pinnedOverlay`、`liveOverlay` 与 `atRevOverlay`）及补丁内容摘要；跨单元经 `SlotHandle` 读取外部回执时登记反向依赖，`Gate.releaseExternal` 更新回执状态时同步失效依赖槽位早停缓存；`resolutions` 与 `receipts` 主键及内存缓存/读集键统一采用无分隔符碰撞的结构化 JSON 元组编码（同时绑定 `rootId` 与 `epoch`），对任意含 `:`、`|` 等字符的标识符消除撞键与串味，多个独立委托共指同一方法单元时决定互不串扰，同委托崩溃重启命中 `resolutions` 零重调续跑；`@atRev` 定格通道在任意纪元下（含内嵌 `filter / evalInOverlay` 叠层验算与 `SlotPtr.live` 引用）均全程钳位于 `Base@atRev` 视界，按 `rev <= atRev` 逐字节一致复现当刻状态、已落定决议与回执。
4. **对象能力（`OCap`）槽位与句柄定界（`I4`）**：`Operator.get` 与 `Gate.dispatchModel` 仅接收槽位显式 `$ref` 引用的上游值（或经 `SlotPtr.lazy` 签发给本槽位的不可伪造能力句柄 `SlotHandle`）及作用域内可披露（`disclose !== "local_only"`）契约；末端采纳信封 `AdoptEnvelope` 同样由内核私有 `WeakSet` 仅向声明 `allowAdopt: true` 的 `adopt_proposal` 算子签发，模型 JSON（在 `Gate.resolveModel` 入口拒收伪造 `kind: "adopt_proposal"`）与静态 `val` 永无采纳能力标记；`Gate.dispatchModel` 沿目标槽位生效版本的传递 `$ref` 闭包扫描，凡存在任一 `disclose === "local_only"` 上游单元即拒绝外发；`ctx.evalInOverlay` 与跨单元 `ctx.lookupReceipt` 拒收任何裸字符串、伪造对象或跨单元转交的句柄。
5. **受限可逆直驱与历史只读边界（`I5`）**：仅数学可逆的几何、位姿与单自由度运动学算子实现 `Operator.put` 并写回内存 `Scratch`；反写路径要求沿途上游 `$ref` 均已 `ready` 且输入与逆解数值满足有限数（`Number.isFinite`），触及 `SlotPtr.atRev` 定格引用、断链或非有限数时立即拒写并原子回滚 `Scratch`；不可逆算子不定义 `put`，仅经 `provenance` 指回上游来源。
6. **统一版本解析代数、显式受托采纳实时重验全单元 `CAS` 与归属回执（`I6`）**：普通求值与 `ctx.evalInOverlay` 共用同一版本边界——设 `pinnedRev` 的在途 `task` 在跨越显式 `SlotPtr.live: true` 材料输入边之前，将未标 `live: true` 的整个 `$ref` 闭包（工作流、检查算子及 `val` 规则阈值与代偿参数，与空间 `parentId` 无关）锁定于 `Base@pinnedRev`，忽略候选补丁对该闭包单元或槽位的覆写与删除且不记入现场材料 `CAS` 读集；跨越 `SlotPtr.live: true` 材料输入边后（或外层未设 `pinnedRev` 时）切换至 `Base@head ⊕ Proposal` 读取最新现场材料与候选改动，并继续锁定既有 `expr` 算子规则槽位防自判（`@atRev` 定格通道内全程钳位于 `Base@atRev` 视界）；`evalInOverlay` 为 100% 纯函数且零跨调用可变状态，单算子内混调 `evalInOverlay` 与 `lookupResolution` 或返回 `pending` 时自动将已执行的 `evalInOverlay` 轨迹摘要拼入有效 `inputDigest` 防短路绕过；`Proposal.baseRev` 强制满足整数区间 `0 <= baseRev <= horizonRev`，受托晋升在当刻 `Base@head` 跳过内存 `cutoffCache` 并携局部 `overlayTrace` 实时重求所属活跃 `task` 根（已完成模型与人工决议 $O(1)$ 命中 `resolutions` 零重调），确认未篡改在途锁定规则闭包、根输出为内核签发的不可伪造 `AdoptEnvelope` 能力（仅筛选列表 `Proposal[]`、仅挑选预览裸 `Proposal` 或伪造 JSON 字面量绝无采用授权），且路径上全部检查当刻均获 `ready: true`（或对返回 `ready: "unknown"` 的临界检查已在本次重求中经绑定该检查与候选 `subKey` 的真实 `actor === "human"` 布尔复核答 `true` 放行，且实读材料在 `(baseRev, headRev]` 无变更）后，对单元存在性与元数据、拟写槽位及显式 `readSet` 在 `(baseRev, headRev]` 执行 `CAS` 校验，并在同一 SQLite 原子事务中将该单次 `task` 根置为 `active: false` 完结；外部回执主键采用结构化元组绑定 `(rootId, epoch)`，放行前从活跃 `task` 根 `root.target` 重求确认无 `conflict` 且待决摘要一致，启动时将遗留 `in_flight` 原子清扫为 `unknown` 停机防重发。

## 2. 四个正交原语与权威数据结构

以下 TypeScript 类型契约与可执行微内核及 SQLite 物理表逐字段一致，开发时直接作为微内核核心接口，不设计面向终端用户的专用脚本语言：

```ts
type UnitId = string;
type RootId = UnitId;
type SlotName = string;
type Rev = number;        // 严格单调递增的整数权威修订号：0, 1, 2, ...
type Epoch = number;      // 单次工作委托纪元：同委托同纪元崩溃幂等命中，新委托或换批递增
type Digest = string;     // 规范化结构值摘要（忽略对象 undefined 属性，数组内 undefined 归一为 null，-0 归一为 0，与 SQLite JSON 往返严格同构）
type RootKind = "view" | "task" | "watch";
type EffectKind = "model" | "human" | "external";

interface SlotPtr {
  readonly $ref: UnitId;
  readonly slot: SlotName;
  readonly atRev?: Rev;     // 可选：零拷贝只读历史定格引用（固定读取 Base@atRev ⊕ ∅，禁止 put 反写）
  readonly rootId?: RootId; // 可选：配合 atRev 指定优先回溯该委托根在 rev <= atRev 的已落定决议/回执
  readonly lazy?: boolean;  // 可选：延迟能力引用（校验已绑定后不急切求值，向算子签发本槽位专属 SlotHandle）
  readonly live?: boolean;  // 可选：观察/检查接入实时现场材料的输入边（UI 接入 UnitContract.accepts 材料插孔时自动绑定）；在锁 pinnedRev 的 task（含 evalInOverlay）中切换至 Base@head ⊕ Proposal（@atRev 定格内全程钳位于 Base@atRev）
}

interface SlotHandle {
  readonly __brand: "SlotHandle";
  readonly target: SlotPtr; // 由内核在解析 lazy SlotPtr 时通过私有 WeakMap 绑定所属 (unitId, slot)
}

interface BlobRef {
  readonly $blob: string;   // SHA-256 内容寻址摘要（重复摆放仅存 1 份原件字节）
  readonly mime: string;
  readonly bytes: number;
}

// 1. 单元（Unit）：统一承载空间、陈设、材料、活态机构、视图画框、模型代偿与搭档工作流
type SlotBinding =
  | { readonly kind: "val";  readonly value: unknown | BlobRef }
  | { readonly kind: "ref";  readonly ref: SlotPtr }
  | { readonly kind: "expr"; readonly op: string; readonly args: Readonly<Record<string, unknown | SlotPtr | ReadonlyArray<SlotPtr>>> };

interface UnitContract {
  readonly accepts?: Readonly<Record<SlotName, { role: string; schema?: string }>>;
  readonly produces?: Readonly<Record<SlotName, { role: string; schema: string }>>;
  readonly effect?: "none" | EffectKind;      // 默认 "none"（纯确定性只读）
  readonly disclose?: "scope" | "local_only"; // "local_only" 严禁非人工提案增删改或新增 $ref 引用；传递闭包触及该单元时 Gate.dispatchModel 拒绝外发
}

interface DiscoveryQuery {
  readonly scope?: UnitId | null;                                 // undefined 不限父级；null 精确限定顶层 parentId === null 单元；UnitId 限定直接子单元
  readonly readonly?: boolean;
  readonly forModel?: boolean;
  readonly openAcceptRole?: string;                               // 检索含该角色未绑定空槽且全部输入槽（递归覆盖 ref 与 expr 参数内嵌引用）均无 @atRev 冻结引用的单元
  readonly requireProduces?: { readonly schema: string; readonly role: string }; // 遍历 produces 任意输出槽名匹配
  readonly boundInputs?: Readonly<Record<string, UnitId>>;        // 角色名 -> 期望实时接入的目标 UnitId（其余输入槽须为空）
}

interface RootSpec {
  readonly kind: RootKind;
  readonly target: SlotPtr;
  readonly active: boolean;
  readonly pinnedRev?: Rev | null; // 仅 task 使用：在跨越 SlotPtr.live: true 前锁定未标 live 的整个 $ref 规则、阈值、工作流与代偿闭包于 Base@pinnedRev
  readonly epoch?: Epoch;          // 仅 task 使用：区分同次委托崩溃续跑与新委托/换批重求
}

interface Unit {
  readonly id: UnitId;
  readonly parentId: UnitId | null;
  readonly contract?: UnitContract;
  readonly root?: RootSpec | null;
  readonly slots: Readonly<Record<SlotName, SlotBinding>>;
}

// 2. 叠层（Overlay）：基于当前求值视界修订号的稀疏写时复制视图（Base@rev ⊕ units；Proposal.baseRev 专司 CAS 并发核验基线）
type OverlayTier = "scratch" | "proposal";

interface UnitPatch {
  readonly id?: UnitId; // 可选：省略或严格等于 Overlay.units 字典键 uid（合成与落盘强制盖戳 id = uid；patch 非 null/普通对象、patch.id !== uid 或 slots 非普通对象均判非法补丁拒收）
  readonly parentId?: UnitId | null;
  readonly contract?: UnitContract;
  readonly root?: RootSpec | null;
  readonly slots?: Readonly<Record<SlotName, SlotBinding | null>>; // null 表示卸载该槽位连接
}

type Overlay =
  | { readonly id: string; readonly tier: "scratch";  readonly units: Readonly<Record<UnitId, UnitPatch | null>>; readonly baseRev?: Rev }
  | { readonly id: string; readonly tier: "proposal"; readonly baseRev: Rev; readonly units: Readonly<Record<UnitId, UnitPatch | null>>; readonly readSet?: ReadonlyArray<SlotPtr> };
  // 注：Overlay.units 每个非空键 uid 须为 null 或普通对象（patch.id 须省略或严格等于 uid，合并末尾强制绑定 id: uid）；Proposal.baseRev 专司 (baseRev, headRev] CAS 并发校验基线（须满足整数 0 <= baseRev <= horizonRev，越界判 invalid_base_rev），现态预览与叠层验算统一在目标视界 Base@head ⊕ units（@atRev 定格内为 Base@atRev ⊕ units）上合成，零跨修订半旧半新撕裂读；单轮记忆化按版本模式（pinnedOverlay / liveOverlay / atRevOverlay）、视界修订与 (tier, id, baseRev, hash(units), hash(readSet)) 内容摘要隔离，ctx.evalInOverlay 纯函数求值不在内核留存任何跨调用可变状态

// 3. 算子（Operator）：无状态纯派生求值（get）与受限可逆直驱（put）
interface PendingReq {
  readonly kind: EffectKind;
  readonly unitId: UnitId;
  readonly slot: SlotName;
  readonly epoch: Epoch;
  readonly rootKind: RootKind | null;       // 无根只读诊断 evalSlot 下为 null；Gate 受托五入口（含 resolveHuman(req, answer, actor)）均强制绑定该请求携带的原始活跃 task 根 (rootId, epoch)
  readonly rootId: UnitId | null;           // 缺失非空字符串 rootId 或 rootKind !== "task" 的请求在门禁入口一律以 blocked_non_task_root 拒收
  readonly pinnedRev?: Rev | null;
  readonly overlayTier: OverlayTier | null; // 由内核按外层真实叠层优先强制盖戳（effOv?.tier ?? (rq.overlayTier || null)），阻止借空串 "" 或伪造值绕过叠层隔离
  readonly inputDigest: Digest;
  readonly subKey?: string;                 // 可选：同槽位多轮消歧澄清或候选级临界事实复核子键（纳入结构化元组 callKey 第 6 元）
  readonly payload?: unknown;               // 模型输入切片、澄清问题、临界复核 { check, candidate }、外部载荷或 watch 提示载荷
  readonly payloadDigest?: Digest;          // 外部不可逆动作的载荷摘要（绑定本人 Signoff 与回执主键）
  readonly options?: ReadonlyArray<unknown>;// 人工裁决合法取值集（挑选候选列表或事实复核 [true, false]，Gate.resolveHuman 强制校验所答属于该集合）
}

type Outcome<T = unknown> =
  | { readonly tag: "ready";    readonly value: T; readonly digest: Digest; readonly provenance: ReadonlyArray<SlotPtr> }
  | { readonly tag: "pending";  readonly requests: ReadonlyArray<PendingReq>; readonly provenance: ReadonlyArray<SlotPtr> }
  | { readonly tag: "conflict"; readonly reason: string; readonly evidence?: unknown; readonly provenance: ReadonlyArray<SlotPtr> };

type OpOutput<T = unknown> =
  | { readonly tag: "ready";    readonly value: T; readonly digest?: Digest }
  | { readonly tag: "pending";  readonly kind: EffectKind; readonly subKey?: string; readonly payload?: unknown; readonly payloadDigest?: Digest; readonly options?: ReadonlyArray<unknown> }
  | { readonly tag: "pending";  readonly requests: ReadonlyArray<PendingReq> }
  | { readonly tag: "conflict"; readonly reason: string; readonly evidence?: unknown };

interface EvalContext {
  readonly unitId: UnitId;
  readonly slot: SlotName;
  readonly epoch: Epoch;
  readonly rootKind: RootKind | null;
  readonly rootId: UnitId | null;
  readonly inputDigest: Digest;
  readonly overlay: Overlay | null;
  mintAdopt(proposal: Extract<Overlay, { readonly tier: "proposal" }>): AdoptEnvelope; // 仅对 allowAdopt: true 的 adopt_proposal 算子签发内核私有 WeakSet 登记的不可伪造采纳能力
  evalInOverlay(handle: SlotHandle, candidate: Overlay): Outcome; // 纯函数无跨调用副作用；同次 op.get 内已执行的 evalInOverlay 轨迹摘要自动拼入 lookupResolution 与 pending 的有效 inputDigest
  approveUnknown(handle: SlotHandle, candidate: Extract<Overlay, { readonly tier: "proposal" }>, subKey?: string): boolean; // 仅在同次 op.get 命中绑定该 (handle, candidate) 对应 subKey 的真实 actor === "human" 且值为 true 的决议时，将本次 value === "unknown" 检查标为人工核准
  lookupResolution(expectedActor?: "model" | "human", subKey?: string): Outcome | null; // 在途 task 按 JSON.stringify([rootId, epoch, unitId, slot, digest, subKey ?? null]) 精确匹配；@atRev 快照通道用 json_extract 匹配槽位与摘要按 rev <= effRev 回溯（指定 SlotPtr.rootId 时优先匹配该根）
  lookupReceipt(payloadDigest: Digest, targetHandle?: SlotHandle): Pick<ReceiptRow, "state" | "detail"> | null; // 按 JSON.stringify([rootId, epoch, unitId, slot, payloadDigest]) 匹配回执（@atRev 下用 json_extract 回溯）；跨单元查回执须传专属 lazy SlotHandle 并登记反向失效依赖
}

interface Operator<Args = Record<string, unknown>, Out = unknown> {
  readonly dynamicOverlay?: boolean; // 高阶筛选算子（如 filter）切入各候选 Proposal 叠层动态验算
  readonly allowAdopt?: boolean;     // 仅末端受托采用算子（adopt_proposal）声明，授权调用 ctx.mintAdopt 签发 AdoptEnvelope
  get(resolvedArgs: Args, ctx: EvalContext): OpOutput<Out>;
  put?(rawArgs: Record<string, unknown>, currentArgs: Args, desiredValue: Out): ReadonlyArray<{ ref: SlotPtr; value: unknown }>;
}

// 4. 门禁（Gate）：不可伪造采纳能力、对称晋升授权、结构化元组决议账本与外部三态回执账本
interface AdoptEnvelope {
  readonly __brand: "AdoptEnvelope"; // 内核私有 WeakSet 签发核验的运行期对象能力（模型 JSON 与静态 val 不可伪造）
  readonly kind: "adopt_proposal";
  readonly proposal: Extract<Overlay, { readonly tier: "proposal" }>;
}

type PromotionAuth =
  | { readonly actor: "human"; readonly rootKind?: "human" | "task" }
  | { readonly actor?: "task"; readonly rootKind?: "task"; readonly rootId: RootId; readonly epoch: Epoch };

type CallKeyTuple = readonly [RootId, Epoch, UnitId, SlotName, Digest, string | null];
type IntentKeyTuple = readonly [RootId, Epoch, UnitId, SlotName, Digest];

interface ResolutionRow {
  readonly callKey: string; // JSON.stringify(CallKeyTuple)，对任意含 ":" / "|" 字符的标识符零分隔符碰撞
  readonly actor: "model" | "human";
  readonly outcome: Outcome;
  readonly rev: Rev;
}

interface ReceiptRow {
  readonly intentKey: string; // JSON.stringify(IntentKeyTuple)，与 resolutions 同构无碰撞编码
  readonly state: "in_flight" | "confirmed" | "unknown";
  readonly detail: string;
  readonly rev: Rev;
}
```

SQLite 权威库仅维护 5 张物理表：`meta(k, v)` 记录单调递增修订号 `rev`；`unit_versions(id, rev, data)` 以追加行保存发生变更的单元版本；`blobs(hash, mime, bytes)` 按 SHA-256 去重存放图片、网格与长文原件；`resolutions(call_key, actor, outcome, rev)` 持久化模型与人工决议（含候选 `Proposal`）；`receipts(intent_key, state, detail, rev)` 记录外部不可逆动作的三态回执。

### 单元与复合可走入层级

`Unit` 是系统中唯一的对象结构，统一承载空间物品与运行机制，不另设独立的事实表、端口表、连线表或观察者表：

1. **持久身份与同构 `parentId` 层级**：`Unit.id` 独立于名称、坐标和渲染节点，删除后永不重用。`parentId` 同时表达**空间归属**（画挂在房间内、信封放在桌上）与**复合机制嵌套**（连杆在发动机内、挑选与筛选步骤在搭档工作流内）。人既能从外部整体摆放，也能走入发动机内部观察机构联动，或走入搭档的复合 `Unit` 内部查看、重连其工作步骤。
2. **槽位引用与延迟能力句柄**：从单元 `A` 的 `out` 连接到单元 `B` 的 `in`，直接表示为 `B.slots.in` 持有 `{ $ref: "A", slot: "out" }`（人在空间或面板中将现场活材料接入观察或检查单元的 `UnitContract.accepts` 材料插孔时，连接自动绑定 `live: true`，无需手工维护底层指针字段；连接工作流步骤、共享规则阈值与代偿参数则保持普通 `$ref`）。普通 `SlotPtr` 由求值器急切拉取目标值；高阶算子（如在候选叠层上运行检查的 `filter`）通过声明 `lazy: true` 接收引用——求值器先校验该引用非 `$unbound` 待绑缺口，再向算子签发绑定当前 `(unitId, slot)` 的 `SlotHandle`。由此使高阶检查引用与普通数据连线统一走正式 `$ref` 拓扑，完整纳入视图连线投影、`cloneRecipe` 重映射与 `OCap` 校验。一件个人陈设无需预设永久类别标签，被普通 `$ref` 引用即成为在途委托锁定的验收基准，被 `live: true` 引用即成为实时跟随的现场材料，同一 `UnitId` 原样延续。
3. **自描述契约与跨领域双向零菜单发现**：新创造的对照视图、检查规则或模型代偿单元只需声明 `UnitContract`，无需改代码、加菜单或另配模型工具注册表，人和搭档即可通过 `discover(query, atRev)` 按任意领域角色名与输出槽名动态选用（无匹配契约的纯装饰单元永不进入候选集）：
   - **人手试接查询**：检索当前 `scope` 内只读无副作用（`effect === "none"`）、全部输入槽均无 `@atRev` 历史定格（递归检查 `ref` 与 `expr` 参数内嵌引用），且含指定 `openAcceptRole` 未绑定空槽的单元（含 `disclose: "local_only"` 的本机私有用具）；
   - **模型选用查询**：在当前委托生效版本下，进一步排除 `disclose === "local_only"`、无匹配 `requireProduces` 输出槽，或其它输入槽已被无关绑定占用的单元（`boundInputs` 指定角色允许为空，或已实时绑定目标活单元）。

### 叠层与四类状态隔离

未落定的瞬时试探、候选方案与历史读取统一按稀疏补丁 `View(id) = Base@rev ⊕ Δ` 合成，无需深层覆盖栈或运行时热迁移：

1. **权威基线（`Committed`：`Base@head`）**：所有已生效的创造与采纳结果。每次确认提交在单条 SQLite `IMMEDIATE` 短事务内校验 `Overlay.units` 字典键 `uid` 与 `UnitPatch.id` 恒等约束、在合并末尾强制盖戳 `id: uid` 后仅追加变更单元行、推进修订号至 `head + 1`，并以 JSON 规范化结果同步更新内存 `headMap`（彻底消除 `undefined` 字段、省略可选 `patch.id` 丢件或异名 `patch.id` 冷重启劫持）；撤回本地可逆修改时经并发校验追加恢复旧值的新修订，已放行的外部动作不承诺撤回。
2. **瞬时试探（`Scratch`：`Base@head ⊕ Δ_scratch`）**：鼠标拖拽隔板、正反拨动机构或预演连线重排时，仅在纯内存 `Δ_scratch` 上覆写上游槽位并仅向 `view` 视图根投射预览（`task` 与 `watch` 根始终只读已落盘权威态，零试探泄漏），跳过持久摘要计算与磁盘事务；取消即 $O(1)$ 丢弃内存对象，松手确认则合并为单次原子提交。
3. **候选方案（`Proposal`：统一版本边界下的纯函数叠层验算与零撕裂预览）**：模型提案或本地枚举产出的候选本身即 `Overlay[]` 数据流，未采纳前随 `resolutions` 表留存而不污染 `Base@head`；其中 `Proposal.baseRev` 专用于 `(baseRev, headRev]` `CAS` 并发核验基线，而在 `view` 根直接预览或 `liveOverlay` 验算时，对补丁未改槽位与未触及单元统一在当刻视界 `Base@head ⊕ candidate` 上合成（消除跨修订半旧半新撕裂读）。`filter` 等算子调用 `ctx.evalInOverlay(handle, candidate)` 时，内核先校验 `candidate.baseRev` 满足整数区间 `0 <= baseRev <= horizonRev` 及 `candidate.units` 字典键 `uid` 与 `patch.id` 恒等结构，再与普通 `evalSlot` 严格遵循同一套四态版本解析规则：当外层为设 `pinnedRev` 的 `task` 时，在跨越 `SlotPtr.live: true` 材料输入边之前处于 `pinnedOverlay` 态——无论 `expr`、`ref` 还是 `val` 规则阈值与代偿参数，一律读取 `Base@pinnedRev`，完全忽略 `candidate.units` 对该锁定闭包内单元或槽位的覆写与删除，亦不记入现场材料 `CAS` 读集；一旦跨越观察/检查接入现场材料的显式 `SlotPtr.live: true` 输入边（或外层未设 `pinnedRev`），即切入 `liveOverlay` 态在 `Base@head ⊕ candidate` 上读取最新现场材料与候选提议改动（含候选新增临时现场单元），将实读 `Base@head` 材料槽位记入局部读集供晋升诊断改料 `CAS`，并继续锁定 `Base@head` 既有 `expr`（及 `ref -> expr`）算子槽位防自判（基准版原本不存在的新增动态算子单元仍可从 `candidate` 试算）。`evalInOverlay` 不在内核维护任何跨调用可变校验表：人在 `Scratch`、`view`、`watch` 或无根诊断中拿同一候选试跑个人严苛检查或非布尔预览算子后关闭，对搭档正式委托 **0 残留、0 干扰**，进程重启亦 **0 内存校验状态丢失**；若同一算子 `op.get` 内既调用 `evalInOverlay` 又调用 `lookupResolution`（或返回 `pending`），内核将该次已执行的 `evalInOverlay` 调用轨迹摘要拼入有效 `inputDigest`，杜绝未重跑现场检查即命中旧决议短路过关。
4. **在途锁定与历史定格（`@pinnedRev` / `@snapshotRev`：`Base@R ⊕ ∅`）**：二者均为空补丁只读历史投影。在途委托以 `pinnedRev` 统一锁定跨越 `SlotPtr.live: true` 前的整个工作流、检查算子、`val` 规则阈值与代偿闭包；作品定格或新旧对照仅在 `SlotPtr` 记录 `atRev: R_old` 将求值视界 `horizonRev` 固定为 `R_old`——在定格通道内跨越 `SlotPtr.live: true` 仍保持 `Base@R_old`，调用 `ctx.evalInOverlay(handle, candidate)` 则在历史视界 `Base@R_old ⊕ candidate` 上纯函数求值（同时使候选内任何更早 `@atRev: R_earlier` 引用剥离 `candidate` 回退至 `Base@R_earlier ⊕ ∅` 防基线伪造），后续现场隔板移走、共享规则修改、原委托停用或进入新纪元 `task` 并冷重启后，读取定格版始终按 `rev <= R_old` 逐字节复现当刻状态、筛选结果、已落定决议与外部回执。

### 算子求值代数与受限可逆直驱

空间连续派生与搭档工作流推进共用同一个按需增量求值函数 `evalSlot`：

1. **三态纯求值代数与未知算子局部隔离**：槽位求值统一返回 `Outcome`——就绪值 `ready`（带值摘要 `digest`）、待决请求 `pending`（由内核统一为 `requests: PendingReq[]` 盖上 `unitId / slot / epoch / rootKind / rootId / pinnedRev / inputDigest` 并保留 `subKey`，其中 `overlayTier` 按外层活跃叠层优先强制盖戳为 `effOv?.tier ?? (rq.overlayTier || null)`，无根求值产出的 `rootId: null` 仅供只读诊断）、或确定性冲突 `conflict`（带原因、证据与来源链 `provenance`）。若动态提案或损坏单元引用了未注册算子名，`evalSlot` 当场返回局部 `conflict: unknown_operator`（在 `filter` 内自动剔除该坏候选），绝不抛出未捕获异常中断其他活跃根。
2. **数学可逆边界内的 `Operator.put` 双向直驱与定格保护**：2D 画布、3D 视口与未来 XR 手势均是挂载在 `view` 根上的无状态投影算子。人推拉画面派生结果时，仅数学可逆的几何投影、位姿变换与单自由度运动学算子实现 `put(rawArgs, currentArgs, desiredValue)`，先核验沿途上游 `$ref` 参数均已 `ready` 且输入与逆解数值均满足 `Number.isFinite`，再将目标值逆解回上游自由度槽位（多解处按当前相位连续选支，超行程确定性钳位）写入 `Scratch`。若反写路径途经任何 `SlotPtr.atRev !== undefined` 的定格引用、缺失上游或算出 `NaN / Infinity`，内核立即抛错中止并原子回滚本次 `Scratch` 改动；不可逆算子（面积遮挡比、多候选筛选、文本核查、模型生成）不定义 `put`，人指向其输出时沿 `provenance` 直接定位上游原件与规则。

## 3. 双环同源运行机制

系统运行由两条在 `Unit` 状态库上同源交汇的回路构成：

- **上环（60fps 本地确定性热回路）**：指针或手势经 `Operator.put` 覆写内存 `Scratch` 叠层，`view` 根立即通过 `Operator.get` 局部派生新画面与姿态（帧预算 `< 16.7 ms`，实测 600 帧双向运动学求值约 `12 ms`，`0` 模型调用、`0` 磁盘写入）。
- **右环（受控异步演进与显式采纳回路）**：每当 `commit` 推进 `Base@head`，或 `Gate` 向 `resolutions / receipts` 写入新决议与回执时，本地主机执行只读拉取 `stabilize()` 并推进主机步进 `stepHost()`（向 `stabilize(overlay)` 传入瞬时 `Scratch` 或预览 `Proposal` 时，该 `overlay` **仅注入 `view` 视图根**，`task` 与 `watch` 根始终只针对已落盘权威态 `overlay = null` 求值）。对每个活跃 `task` 根：遇 `pending` 即经门禁异步派发模型、呈递人工裁决或核验外部放行；遇 `ready` 且值为末端 `adopt_proposal` 经内核签发的不可伪造 `AdoptEnvelope` 能力时，右环自动调用 `Gate.promoteProposal(proposal, { rootId, epoch })` 完成当刻实时重验与 `CAS` 合入，并在同一 SQLite 事务中将该单次 `task` 根置为 `active: false` 完结（纯本地确定性零 `pending` 工作流亦一步到位落盘完结，零重复触发；同轮并发采纳遇同槽 `CAS` 冲突时保留胜出态且不误停被拦委托，同步将 `stepHost().outcomes[rootId]` 更新为 `conflict`，成功合入后亦同步刷新活跃 `view / watch` 根输出）；遇其他 `ready` 值（如 `filter` 产出的候选列表 `Proposal[]`、`pick_first / human_pick` 产出的推荐预览 `Proposal` 或任何未经内核签发的普通 JSON 对象）则作为只读或待试看成果留在空间现场供人检视，零 `Base@head` 写入。

### 活跃根三形态与值摘要早停

求值器仅从 `root.active === true` 的活跃根沿 `$ref` 按需拉取，不做全库扫描。单修订版内的 `$ref` 引用图严格保持有向无环（DAG）：求值与反写入口均维护调用栈环路检测，遇直接或间接递归引用立即返回 `conflict: cycle_detected`；双向耦合机构通过共挂上游自由度单元配合 `Operator.put` 反解实现，引用图本身无环。

三种活跃根形态的生命周期与读写权限彼此独立：

| 活跃根形态 | 触发与停止条件 | 版本读取规则 | 允许的副作用与隔离边界 |
| :--- | :--- | :--- | :--- |
| **`view`（视图根）** | 打开视口或画框激活；收起画框或关窗即停绘并释放帧缓冲 | 读 `Base@head`（拖拽期叠加 `Scratch` 或指定预览 `Proposal`；`SlotPtr.atRev` 读定格版） | 纯只读派生与内存 `Scratch` 覆写（`Gate` 拦截来自 `view` 根的一切模型、人工决议与外发写入）；**关窗不停工**，关闭全部 `view` 不中断后台 `task` 与 `watch` |
| **`task`（单次委托根）** | 人发起工作委托时创建并分配新纪元 `epoch`；受托采纳落盘、完成或取消即置 `active: false` | 设 `pinnedRev` 时（含 `evalInOverlay` 内），跨越 `SlotPtr.live: true` 前未标 `live` 的整个 `$ref` 闭包（工作流、共享检查算子、`val` 规则阈值与代偿参数）一律读 `Base@pinnedRev` 并无条件忽略外部 `Overlay`；跨越显式 `SlotPtr.live: true` 材料输入边后切换读已落盘最新 `Base@head`（仅 `evalInOverlay` 候选验算中为 `Base@head ⊕ Proposal`，`stabilize(overlay)` 不向 `task` 注入瞬时 `Scratch`） | 仅 `Base@head` 中仍满足 `kind === "task" && active === true && epoch === req.epoch` 的特定 `task` 根，经 `root.target` 实时重求核验后允许向 `Gate` 派发/落盘 `model / human / external` 请求，或在末端显式连接 `adopt_proposal` 时受托晋升所选 `Proposal` 并同事务停用完结；在途工作不受后续工作流、共享规则阈值、代偿改连或未落盘 `Scratch` 干扰 |
| **`watch`（持续留意根）** | 人交代“改完也替我看”时启用并做基准求值；拆下入口即撤除提示 | 全程跟随已落盘最新 `Base@head` 当前定义与材料（不锁 `pinnedRev`，`stabilize(overlay)` 不注入未提交 `Scratch` 或预览 `Proposal`） | **纯只读确定性求值**，仅在改动正式落盘后更新自身待决提示；禁止调用模型、写入决议账本、改写任何 `Unit`、级联触发其他 `watch` 或放行外部动作 |

局部更新、纪元续跑与并发等待遵循三条确定性规则：

1. **版本通道与委托隔离的值摘要早停（`Early Cutoff`）**：每次权威提交后，每个活跃根至多重算一次。早停缓存 `cutoffCache`、单轮记忆化 `valueMemo`、在途锁定槽位集与叠层现场读集均采用无分隔符碰撞的结构化 JSON 元组编码，按 `(revLane, epoch, rootId)` 与 `(unitId, slot)` 精确分桶（区分现态 `live`、在途 `pin` 与历史定格 `at`，且临时 `Scratch / Proposal` 叠层不污染持久早停缓存；单轮记忆化同时纳入 `rootId`、视界 `horizonRev`、叠层求值模式 `pinnedOverlay / liveOverlay / atRevOverlay` 及补丁内容摘要）。门口隔板从 `1.60 m` 降至 `1.40 m` 时，遮挡算子重算一次仍得出露出率 `0%`（输出 `digest` 未变），下游模型步骤与 `watch` 提示命中早停重算 `0` 次；同屏并排打开现态 `@head` 与历史定格 `@atRev` 新旧对照视口时，提交无关装饰触发的算子重算同样恒为 `0` 次。
2. **委托归属 `(rootId, epoch)` 与共享方法独立决定**：`task` 根在 `unit_versions` 中持久化当次 `epoch`，`resolutions.callKey` 与 `receipts.intentKey` 统一采用 `JSON.stringify([rootId, epoch, unitId, slot, digest, ...])` 结构化元组编码（彻底消除含 `:` 或 `|` 命名空间 ID 的前缀歧义与撞键）。同一次委托进程崩溃重启后以原 `(rootId, epoch)` 恢复拉取，已完成步骤直接命中 `resolutions` 零重调续跑；人点“换一批”时递增 `epoch`，正常求取新提案并拒收旧纪元迟到返回；甲、乙两份独立委托（`rootId` 不同，哪怕初始 `epoch` 同为 `1` 且候选相同）直接共指工作室里同一个挑选、模型推理或外发单元时，无需克隆整套工作流即可各自独立拍板与记录回执（甲选 A、乙选 B 跨重启互不串答），取消其一亦绝不误杀另一活跃委托。
3. **正交分支并发等待与冲突即报**：聚合算子（如 `tuple`）遍历全部上游分支：若任一必需分支已得出确定性 `conflict`，当场向上暴露冲突而无需等待旁路慢分支答完；若无冲突，则汇总全部未决分支的 `pending.requests` 并发推进。单组材料变更仅使该组 `inputDigest` 重求，其余分支结果原样复用。

### 输出即输入的双向交互闭环

搭档呈现工作进展、待决问题或讲解事物时，直接将结构化 `Unit` 与 `Proposal` 叠层写回权威状态库，经 `view` 根由同一个 `Operator.get` 投回空间，使每次输出在下一帧直接成为人可走入、可拨动、可追问的输入。搭档在空间中的朝向、共指目标与等待姿态由视图算子从活跃根 `Outcome` 与 `provenance` 本地派生，既不消耗模型 Token 逐帧指挥动作，也不让动画进度反过来决定工作状态。同一微内核在三类场景下零内核改动同构运行：

1. **空间双面观察与工作流换序**：相机视点与角色眼点观察组合成工作室共享单元 `P`，画格翻看入口 `F` 与遮挡检查 `J` 共指 `P`。搭档交来候选 `Proposal` 时，人翻看背面所见的 `30%` 露边与 `filter` 算子（持 `lazy` 句柄调用 `J`）筛除该版的几何依据同源；人调换搭档复合单元内筛选与挑选的 `$ref` 次序，或修改工作室共享检查/代偿单元，在途 `task` 受 `pinnedRev` 保护平稳跑完，下一单即按新规则推进。
2. **活态机构 60fps 双向直驱与指物追问**：共挂相位单元 `phase.theta` 的曲轴与活塞均实现可逆 `Operator.put`，人既可正拧曲轴看活塞升降，也可反推活塞逆解曲轴转角；停在任意角度松手落定并指着活塞追问时，`Gate` 仅切片被指机构参数送模型，现场增量挂上侧推力算子后，人可继续拨动机构亲手验证受力随角度实时变化。
3. **二维文稿数字与承诺语气核验**：不加载三维渲染器，将原稿与摘要草稿接入 `text_claim_check` 算子，直接复用同一套 `filter / pick_first / human_pick / adopt_proposal` 算子组合核验数字区间与“争取”等承诺限定词。

围绕候选检查、挑选试看与受托正式落盘三种不同工作意图，`@towardyou/ops-std` 将标准流转算子严格拆分为三层可自由装卸的边界：

1. **形状保持筛选与 `'unknown'` 临界布尔事实复核（`filter`）**：`filter` 只负责按条件判断事实真伪并筛选集合，绝不越权替下游做单选。绑定 `check`（`SlotHandle`）时，每个候选 `Proposal` 必须经 `ctx.evalInOverlay(check, candidate)` 实测（严禁任何包裹 `Proposal` 或伪造信封的非提案对象借 `verdict: true` 绕过检查）：确定性 `true` 保留，确定性 `false` 或局部 `conflict` 剔除；当检查遇到几何贴边或超出解析覆盖范围而诚实返回 `ready: "unknown"` 时，按 `(check, candidate)` 逐项派生确定性子键 `subKey`（`unk:...`）查询 `ctx.lookupResolution("human", subKey)`——凡存在未决项即汇总返回 `pending`（每条请求 `kind: "human"`、`subKey`、`options: [true, false]`，`payload` 携带 `{ check, candidate }`，支持同批多待定项并发呈递与单待定项答 `false` 合法否决）；人工答 `true` 时调用 `ctx.approveUnknown(check, candidate, subKey)` 登记该候选的该项检查获核准，并按**原始输入相对顺序**与确定性通过项一并保留（人工答 `false` 则剔除，全部未过或被否决返 `conflict: all_filtered`）。输入为候选列表 `Proposal[]` 时始终返回数组 `Proposal[]`（如 `A` 确定性通过、`B` 复核为 `true` 返回 `[A, B]`，`B` 复核为 `false` 返回 `[A]`，仅剩单项亦返回 `[B]` 而不自动获得采用授权）；输入为单个非数组 `Proposal`（如 `S -> pick_first -> filter` 或 `filter({ item })`）时，通过则原样返回该单个 `Proposal`，未过或人工答 `false` 则停在 `conflict: all_filtered` 绝不静默偷换次项。
2. **单项收敛挑选（`pick_first / human_pick / choose_one_or_ask`）**：统一从非空列表 `T[]` 中选出并返回**单个非数组元素 `T`**（空列表返 `conflict: empty`）。工作流以挑选算子结尾而未连接 `adopt_proposal` 时，`ready` 输出为裸 `Proposal`，代表将推荐方案递到人手边供 `view` 预览试摆（人确认后可以 `{ actor: "human" }` 手动采纳），主机右环绝不自动改写 `Base@head`。
3. **显式受托采用（`adopt_proposal`）**：作为唯一声明 `allowAdopt: true` 的可装卸末端授权算子，仅接收非数组的单个合法 `Proposal` 并调用 `ctx.mintAdopt(proposal)` 签发内核私有 `WeakSet` 登记的不可伪造 `AdoptEnvelope` 能力（冷重启后实时重求 `root.target` 自动重新执行 `adopt_proposal` 签发合法能力，而任何模型输出或静态 `val` JSON 永无该能力标记），驱动主机右环经 `Gate.promoteProposal` 核验落盘并同事务停用该单次委托；若跳过挑选步直接将 `filter` 产出的数组（哪怕是长度为 1 的 `[B]`）连入 `adopt_proposal`，当场返回 `conflict: unpicked_proposal_list` 阻断晋升。

### 共享引用、克隆做法与静态定格

人把眼前的作品或搭档刚用过的做法拿来再用时，内核按意图严格区分三种原语操作，并将“共用工作方法”与“共用同一次决定”彻底分开：

| 人的意图 | 内核原语操作 | 对引用关系、未走分支与答题身份的后果 |
| :--- | :--- | :--- |
| **多处共用同一定义**（共用能力、独立决定） | 多个槽位或独立 `task` 根的 `$ref` 共指同一 `UnitId` | 修改共享单元即同步影响全部新引用处；甲、乙两份独立 `task` 根共指同一挑选/方法单元时，因 `rootId` 不同天然拥有独立 `callKey`，甲选 A、乙选 B 各自独立保持 |
| **拿走完整做法换材料再用** | `cloneRecipe(rootId, newParentId, prefix, rebind)` | 沿 `parentId` 克隆复合 `Unit` 子树，同步重映射内部 `slots` 与内部子单元 `root.target` 中的 `$ref`（含 `lazy: true` 高阶检查引用；克隆出的子 `task` 根重置 `active: false, pinnedRev: null, epoch: 0`）；未在 `rebind` 显式重绑的外部引用转为 `$unbound` 待绑缺口（返回 `unbound_external_ref`，绝不偷偷回读旧房间） |
| **只留当刻静态结果或跨委托共用已拍板决定** | `takeSnapshot(refP, mode, opts?)`（或 `$ref` 引用已采纳产出槽位） | `'val'` 模式读取指定 `(rootId, epoch)`（传入 `opts.rootId` 时自动读取该根在 `snapRev` 的 `pinnedRev` 对齐求值视界；未传时按 `rev <= atRev` 回溯）的就绪值，遇未就绪槽位直接拒绝抓拍；`'atRev'` 模式绑定只读 `SlotPtr.atRev`（可选附 `rootId`），在快照通道内用 `json_extract` 精确匹配槽位与摘要（并按 `$[0] === rootId` 优先匹配指定委托根）按 `rev <= atRev` 回溯当刻决议与回执，`view` 与后续新 `task` 读取逐字节一致且永不退回 `pending` |

若用户明确希望**多处共用同一次决定**：在**同一次联合委托内**，令多处分支槽位 `$ref` 共指同一选择子单元 `C`，因 `rootId + epoch + unitId` 完全相同而命中同一 `callKey`，只问人 **1 次**且多处同时生效（同一次委托内若需各自独立挑选，则用 `cloneRecipe` 克隆出两个独立 `unitId`）；**跨委托或长期共用同一已拍板结果**时，下游或乙委托通过 `$ref` 直接引用已采纳落盘的产出槽位或 `@atRev` 定格快照即可。`cloneRecipe` 克隆的是复合 `Unit` 子树结构而非单次执行轨迹，天然保证首次未走到的问人分支完整保留，且双页共指子单元与双克隆独立子单元的选择拓扑精确保持。

### 受控门禁与并发晋升及外部回执边界

一切跨越纯确定性求值边界的请求，统一在 `Gate` 处通过四道确定性关卡：

1. **模型最小披露切片、披露污点阻断、同槽位多轮澄清 `subKey` 与返回校验**：`Gate.dispatchModel` 拦截一切携带 `overlayTier`（来自 `Scratch / Proposal`）、无根请求（`rootKind !== "task" || rootId === null`）、源自 `view / watch` 根或非活跃/过期纪元 `task` 根的调用，先读取 `Base@head` 确认 `rootId` 仍为活跃且 `epoch` 匹配的 `task` 根并从 `root.target` 按其生效版本重求确认结果确为 `pending`（无上游 `conflict`）且该 `(unitId, slot, inputDigest, subKey)` 请求仍可达待决，再沿目标槽位生效版本的传递 `$ref` 闭包（含 `live` 与 `atRev` 分支）执行披露污点扫描——凡闭包内任一上游单元声明 `contract.disclose === "local_only"`，一律以 `local_only_disclosure_blocked` 拒绝外发（本地确定性算子对本人试接 `local_only` 单元照常可用）。合法请求仅提取显式 `$ref` 值与可披露契约，在数据库写事务外调用模型；返回结果逐项校验种类、候选 `Proposal.baseRev` 合法区间（整数 `0 <= baseRev <= headRev`）、局部引用、单位与可写槽位，禁止注入代码文本、文件路径或伪造 `kind: "adopt_proposal"` 采纳信封。模型若返回消歧提问（`{ kind: "clarify", question }`），算子使用派生轮次子键 `subKey`（如 `h0:...`）转入 `pending: human` 交所有者作答，答复落入结构化元组主键第 6 元 `subKey` 后拼入下一轮模型载荷并推进 `m1:...` 子键重求候选——零新增表、不改动 `@pinnedRev` 单元，也不与首轮模型决议发生 `actor` 冲突；上游材料一旦改动，`inputDigest` 变更使整组澄清子键一并自动失效。
2. **异步返回 `OCC` 防过期、对称晋升授权与当刻实时重验全单元 `CAS`**：
   - **异步返回防过期（`OCC`）、伪造采纳拦截与补丁键恒等校验**：`Gate.resolveModel` 收到返回时读取 `Base@head` 复核 `job.rootId` 仍满足 `root.kind === "task" && root.active === true && (root.epoch ?? 0) === job.epoch`（若在途根已被改为 `watch / view` 或停用则当场拒收），并从 `root.target` 按该根生效版本重求确认结果仍为 `pending` 且目标 `(unitId, slot, inputDigest, subKey)` 仍可达待决（若根目标已改绑至其他单元、上游已陷 `conflict` 或人已改料/换批，当场拒收丢弃），同时递归拦截任何伪造 `kind === "adopt_proposal"` 的模型载荷（`forged_adopt_envelope`），并校验所含候选 `Proposal.baseRev` 满足整数 `0 <= baseRev <= headRev`（`invalid_base_rev`）且 `Proposal.units` 每个非空字典键 `uid` 的补丁均为 `null` 或满足 `(patch.id === undefined || patch.id === uid)` 与普通对象 `slots` 的合法补丁（`invalid_proposal`）。
   - **对称晋升授权、不可伪造采纳能力核验、当刻实时重验全单元 `CAS` 与同事务委托完结**：`Gate.promoteProposal(proposal, auth: PromotionAuth)` 与其余门禁入口对齐为对称授权结构。对**本人直接采纳或本地撤回**（`{ actor: "human", rootKind?: "human" | "task" }`），拦截 `view / watch` 上下文（`blocked_non_task_root`），校验整数 `0 <= proposal.baseRev <= headRev`（`invalid_base_rev`）及 `proposal.units` 字典键恒等结构（`invalid_proposal`），并对 `proposal.units`（存在性、元数据与拟写槽位）及显式 `proposal.readSet` 执行 `(baseRev, headRev]` `CAS`（`cas_slot_conflict`）。对**受托活跃 `task` 根自动晋升**（`{ actor?: "task", rootKind?: "task", rootId, epoch }`），依次核验五步：先拦截 `view / watch` 上下文与缺失 `(rootId, epoch)` 的调用（`blocked_non_task_root`），校验整数 `0 <= baseRev <= headRev`（`invalid_base_rev`）与 `proposal.units` 字典键 `uid === patch.id` 恒等结构（`invalid_proposal`，彻底根除借异名键伪造 `UnitPatch.id` 的冷重启劫持），并前置拦截四类非人工越权补丁——增删改 `unit.root`（`forbidden_root_mutation`）、增删改或降级 `contract.disclose === "local_only"` 单元（`forbidden_local_only_mutation`）、新增指向 `local_only` 单元的 `$ref`（`forbidden_local_only_reference`），以及覆写、解绑或删除已有算子规则槽位（`forbidden_rule_mutation`）；再在 `Base@head` 核验 `rootId` 仍满足 `kind === "task" && active === true && (epoch ?? 0) === auth.epoch`（否则报 `stale_epoch_or_inactive_root`，阻断已取消或已完结委托重放与借旁路活跃任务偷渡候选）；随后跳过内存 `cutoffCache`（已完成模型与人工决议照常 $O(1)$ 命中 SQLite `resolutions` 零重调），携仅驻留本次调用栈的局部 `overlayTrace`（返回即销毁）在当刻 `Base@head` 实时重求 `root.target`，同时采集该委托在跨越 `SlotPtr.live: true` 前锁定的在途规则闭包单元与槽位（含 `val` 规则阈值与代偿参数）——凡 `proposal.units` 企图删除该闭包内任何单元、修改其 `contract` 或覆写/解绑其中任何锁定槽位，一律以 `forbidden_rule_mutation` 拦截；再核验重求结果在 `tag === "ready"` 下**产出经内核私有 `WeakSet` 签发的不可伪造 `AdoptEnvelope` 能力**且 `propKey(selected) === propKey(proposal)`，同时局部 `overlayTrace` 中该候选的全部检查当刻均满足 `ready: true`，或为在本次重求中经绑定该检查与候选 `subKey` 的真实 `actor === "human"` 布尔复核答 `true` 放行且实读基线材料在 `(baseRev, headRev]` 无 `CAS` 变更的 `'unknown'` 临界检查（严禁跨候选或跨检查串用 `subKey` 核准，严禁将仅完成筛选的单元素数组 `[Proposal]`、仅完成挑选预览的裸 `Proposal` 或未经签发的伪造 JSON 视为采用授权——凡检查通过而未获合法 `AdoptEnvelope` 能力的 `ready` 输出一律报 `uncommissioned_adoption`；若检查未过或人工核准 `'unknown'` 的实读基线槽位在 `(baseRev, headRev]` 发生变更，按 `JSON.stringify([unitId, slot])` 无损还原读集直报 `cas_slot_conflict` 并附三方差异证据，无需手填 `readSet` 亦不会被共用材料的后项检查掩盖前项失效，且后续规则阈值修改不误触在途委托 `CAS`；基线未变而检查未过或 `'unknown'` 未经人工拍板报 `unpassed_overlay_validation`；其余情况按根状态报 `task_in_conflict` 或 `unselected_proposal`）；最后对 `proposal.units`（`$exists / $parentId / $contract / $root` 与拟写槽位）及显式 `proposal.readSet` 在 `(baseRev, headRev]` 执行 `CAS`，**无冲突交集**则在同一条 SQLite `IMMEDIATE` 事务（`head + 1`）中原子合入 `proposal.units` 并将该单次委托根 `rootId` 置为 `active: false` 完结，**有冲突**则拦截覆盖、保留人手新改动并转入 `conflict` 待人裁决。
3. **受控人工决定入口主体核验、原始委托 `(rootId, epoch)` 强制绑定、单次有效写入与防篡改**：`Gate.resolveHuman(req, answer, actor = "human")` 与其余四个门禁受托入口完全对称，不接受不带委托身份的位置参数或活跃根反扫猜测。门禁按固定次序核验五步：非三参结构化调用或首参非普通对象请求直接以 `blocked_non_task_root` 拒收；`actor !== "human"` 立即返回 `uncommissioned_actor` 且**绝不写入 `resolutions` 表**，杜绝未获委派主体抢占单次 `callKey` 锁死真人拍板；`req.overlayTier != null` 以 `blocked_in_overlay` 拒收，非 `task` 根（含 `view / watch` 与无根诊断）或缺失非空字符串 `req.rootId` 一律以 `blocked_non_task_root` 拒收；读取 `Base@head` 核验 `req.rootId` 仍满足 `kind === "task" && active === true && (epoch ?? 0) === (req.epoch ?? 0)`，凡原委托已取消、完结、变更为 `view / watch` 或递增 `epoch` 换批，迟到答复精准以 `stale_epoch_or_inactive_root` 拒收，绝不顺延归属到共指同一挑选或 `'unknown'` 复核单元的其他活跃委托；核验结构化主键 `JSON.stringify([rootId, epoch, unitId, slot, inputDigest, subKey ?? null])` 尚未落库（重复作答报 `already_resolved`，不同 `rootId` 共用同一方法单元互不抢键），再从 `Base@head` 按该根生效版本重求 `root.target` 确认无上游 `conflict`（否则报 `task_in_conflict`）、目标 `(kind === "human", unitId, slot, inputDigest, subKey)` 仍可达待决（否则报 `no_matching_pending_human`）且 `answer` 属于 `options`（否则报 `invalid_option`），写入决议（对 `'unknown'` 事实复核答 `true` 同步绑定该检查与候选摘要的 `approvedFor`）并失效该槽位内存求值与早停缓存。读侧 `ctx.lookupResolution("human", subKey)` 同步保留 `actor === "human"` 与槽位身份复核作为纵深防御；下游模型制表经 `controlled_deliverable` 核对原选 `UnitId`，任何偷换一律判 `conflict`。
4. **外部不可逆动作协同放行、能力化回执查询、启动清扫与归属回执（`in_flight | confirmed | unknown`）**：
   - **协同放行屏障与能力化回执失效闭环**：多项外部动作共享未决前提时，默认待全部前提就绪且无 `conflict` 后放行；显式允许先行放行且需协同核查另一外部动作单元回执时，算子须持经 `SlotPtr.lazy: true` 签发给本槽位的专属 `SlotHandle` 调用 `ctx.lookupReceipt(payloadDigest, targetHandle)`（严禁跨单元裸传字符串越权查回执）。内核在读取时以 `JSON.stringify([unitId, slot])` 登记反向回执依赖，每当 `Gate.releaseExternal` 写入 `in_flight / confirmed / unknown` 即同步失效所有依赖该回执的下游早停缓存，确保首项落入 `confirmed` 或 `unknown` 且共享前提被改料推翻时当场报 `conflict`，内存求值与重启 SQLite 恢复零脑裂。
   - **崩溃启动清扫与 `(rootId, epoch)` 结构化元组回执**：微内核启动时原子将 `receipts` 表中遗留的 `in_flight` 行清扫为 `unknown`（`interrupted_in_flight`）。`Gate.releaseExternal` 在落盘前强制核验 `req.overlayTier == null`、`req.rootKind === "task" && req.rootId != null`，读取 `Base@head` 确认 `rootId` 仍满足 `kind === "task" && active === true && (epoch ?? 0) === req.epoch`，匹配 `payloadDigest` 的本人 `Signoff` 且当前委托纪元主键 `JSON.stringify([rootId, epoch, unitId, slot, payloadDigest])` 无记录，并从该根 `root.target` 按其生效版本重求确认结果确为 `tag === "pending"`（未被任何上游或协同前提 `conflict` 抢占）且 `requests` 中仍存在 `unitId / slot / inputDigest / payloadDigest` 完全一致的实时待决外部请求后，才先落盘 `in_flight` 再调外部适配器；获明确外部回执才标 `confirmed`，超时、断连或崩溃无回执一律记 `unknown` 并返回 `conflict: unknown_external_outcome` 停机防重发。人在核实外部未送达或删除本地旧导出文件后，显式新开委托（`epoch + 1`）并配新 `Signoff` 即可受控执行，既不在同纪元盲目重发，也不跨委托永久锁死或静默跳过。

## 4. 跨交互形态演进边界

将具有创作与工作意义的领域关系保存在 `Unit` 图中，将特定设备的瞬时输入输出封装为无状态视图投影算子，使“交互即运行核心”与跨设备形态演进同时成立：

| 演进层次 | 永久延续的核心资产（`@towardyou/kernel` + `ops-std`） | 切换设备或渲染形态时重做的薄层（`@towardyou/views-*`） |
| :--- | :--- | :--- |
| **工作与创作真值** | `Unit` 持久身份、`parentId` 层级、`$ref`（含 `lazy / live / atRev`）连接拓扑、`UnitContract`、带工作后果的空间几何与机构自由度、修订历史与 `Gate` 账本 | 鼠标射线拾取、键盘映射、头显手势追踪、镜头过渡动画、字体排版、WebGL / 原生渲染材质与离屏帧缓冲管理 |
| **二维与三维互补（首期桌面端）** | 同一份 `Unit` 状态图同时挂接 3D 与 2D `view` 根；两端操作同一待决请求（单次有效写入）或 `Scratch` 槽位，关闭任一视口工作约定不变 | **3D 空间视口**负责走进现场查遮挡、拨动机构与搭档共指；**2D 精读画布**负责长文正对排版、句段并排核对与复合连线检视 |
| **演进至空间计算（未来 XR）** | 用户长期积累的空间、作品、自创表达与搭档工作流复合 `Unit` 原样延续，无需逐件迁移 | 新增 `@towardyou/views-xr` 无状态投影与手势映射算子（如把鼠标“按住翻面”映射为双手“捏住对比”） |

若用户自创的某种交互明确依赖特定身体尺度（如双手真实张开距离），其量纲与设备要求保存在 `UnitContract` 中；退回普通桌面屏幕时保留原定义并提供显式数值输入替代，不静默篡改原含义。因浏览器后台可能暂停帧回调，正式求值推进与 `Gate` 调度均运行在本地主机进程内；卸载全部视图层无头运行时，同一委托得出逐字节一致的结果。

## 5. 模块架构、增量成本与适用边界

### 四包单向依赖架构

代码库划分为单向无环依赖的四个轻量模块，其中公开种子数据包 `@towardyou/bootstrap` 与无状态视图投影包 `@towardyou/views-*` 并列单向依赖 `ops-std / kernel`、彼此零依赖，由单机本地 Node.js 24 主机入口（唯一 SQLite 写入者，仅监听本地回环地址）与浏览器窗口统一装配：

```text
@towardyou/bootstrap                         @towardyou/views-*
(公开种子数据：默认工作室空间 + 默认搭档复合 Unit) (2D DOM / 3D Three.js / 导出及未来 XR 无状态视图投影算子)
          │                                            │
          └─────────────────────┬──────────────────────┘  (并列单向依赖，彼此零依赖，由本地宿主入口装配)
                                ▼
                      @towardyou/ops-std
   (标准可插拔纯算子包：流式 filter / pick / adopt_proposal、解析几何遮挡、可逆运动学、多轮澄清模型步、文本与受控交付核验)
                                │
                                ▼
                      @towardyou/kernel
   (四原语微内核 < 800 LOC：SQLite WAL + CAS 仓、Overlay 合成、按需早停求值、受限 put、Gate 决议与回执账本)
```

四类常见演进的改动范围按依赖方向严格隔离：

1. **更换大模型供应方**：仅改主机侧 `Gate` 模型请求适配器（密钥只驻留本地主机），`Unit` 定义零改动。
2. **模型能力增强后退场旧代偿**：直接拆下 `@towardyou/bootstrap` 或用户工作流复合 `Unit` 中的代偿子单元，内核与视图包均零改动；替换或清空默认种子包不影响 `@towardyou/views-*` 编译与运行。
3. **扩展新工作领域**：仅在 `@towardyou/ops-std` 注册新领域的纯计算与校验算子，声明 `UnitContract` 后即可被通用 `discover` 检索并与 `filter / pick_first / human_pick / choose_one_or_ask / adopt_proposal` 自由组合，不在 `@towardyou/kernel` 中增设业务分支。
4. **浏览器与本地主机协同**：浏览器加载同一套纯函数算子跑 60fps `Scratch` 内存同步预演；一切正式 `commit`、单次人工裁决、本人 `Signoff` 与外部放行均由本地主机复核版本与契约后原子落盘，通过修订序号流通知视图按需重读。

### 用户创造的增量成本结构

每项用户新增创造的开销按**原件存储、单元定义、模型上下文与活动视口**四项独立受控（实测字节与页增量核账见[架构取舍与验证](../research/iite-evaluation.md#34-持续创造的存储上下文与显存增量实测套件-eg)）：

1. **同素材重复陈设**：原件经 `CAS blobs` 按 SHA-256 去重，重复摆放千处原件增量为 `+0 B`，`unit_versions` 仅增轻量位姿与 `$blob` 引用行；GPU 共享单一纹理走 `InstancedMesh` 合批；无活跃根引用故后台求值 `0 次`、模型提示词输入增量恒为 `+0 B`。
2. **多实时画框 vs 定格作品**：两者均不落盘渲染像素（定格仅在 `SlotPtr` 多存一个 `atRev` 整数，同屏并排对照时早停缓存按版本通道隔离零互踩）。实时画框采用单画布分区按需重绘，静止期 `0` 重绘，拖拽期仅焦点视口跑满 60fps、其余降频，离屏即释放帧缓冲；正式几何遮挡走 CPU 解析求交（`< 0.05 ms`）而不回读 GPU 像素，收起画框不影响搭档检查精度。
3. **留存新做法与候选方案**：闲置复合做法无活跃根挂载时活动算力为 `0`；候选 `Proposal` 仅随 `resolutions` 存相对基线的稀疏补丁 `Δ`，慢速模型请求全程脱离渲染线程与 SQLite 写事务。

### 架构适用前提与扩展边界

当前四原语微内核建立在三项明确前提之上；未来需求越过边界时按以下方式扩展，不在核心内硬塞特例：

1. **单帧有向无环图（DAG）前提**：单修订版内 `$ref` 依赖图无环，足以覆盖空间遮挡、工作流编排与树状/单自由度耦合机构；若未来引入多刚体闭环碰撞物理沙盒，须将单步物理求解封装为单个原子 `Operator` 按时间步推进。
2. **细粒度槽位引用前提**：值摘要早停与槽位级 `CAS` 要求算子按目标槽位显式 `$ref` 取材；严禁将整间房全部子物件塞入单个巨型数组槽位整包读取（大规模邻近检索须经空间分桶索引算子按局部切片读取）。
3. **单人本机单权威前提**：针对单人拥有并持续塑造的个人开放世界，采用本机单 SQLite 序列化事务而省去分布式锁与多角色动态撤权矩阵；若未来扩展至多人实时共编同一房间，在 `Overlay` 晋升入口之上接入跨节点冲突合并协议，底层 `Unit` 与纯 `Operator` 语义不变。

## 6. 首期交付切口与迭代速度门禁

### 首日与首周最小完整切口

开发直接从正式四原语 `@towardyou/kernel` 起步，每步交出人可亲手操作并留存成果的真实闭环（详细验收标准见[第一阶段交付与验收](../delivery/first-stage.md)）：

1. **第 1 天切口（双环同源最小闭环）**：落地 `@towardyou/kernel`（`< 800 LOC`）+ 核心 `ops-std`（解析矩形遮挡 `geom_occlusion`、形状保持 `filter`、单项收敛 `pick_first / human_pick` 及可装卸受托采纳 `adopt_proposal`）+ 单工作室按需渲染视口。当天即可在 60fps `Scratch` 下拖板看遮挡变化、将双面观察装入搭档复合 `Unit`，亲手调换“挑选”“检查”与“是否受托直接采用”的 `$ref` 连接直接改变交付与落盘行为，重开后摆设与规则原样恢复。
2. **第 1 周切口（达到预期核心体验的 70%～80%）**：接通受 `Gate` 切片与结构化返回校验约束的真实模型提案（含 `subKey` 多轮澄清回流）、可插拔模型代偿单元、单次有效人工待决接手、`watch` 持续留意与早停、`cloneRecipe` 跨场复用做法（含高阶检查重映射与未走分支激活）及同版排演单受控导出；同时在无三维场景、无浏览器的无头环境下用同一微内核跑通二维文稿数字与承诺语气核验回归测试。

### 迭代速度守护门禁

从第 1 轮迭代起将反馈速度作为硬工程门禁持续度量：

1. **无头内核全量确定性回归恒 `< 1 秒`**：`@towardyou/kernel` 与 `@towardyou/ops-std` 零浏览器依赖、零在线模型依赖；将模型提案与人工裁决固化为 `resolutions` 夹具后，覆盖次序重组、高阶做法克隆、防篡改防代答、多轮澄清、600 帧双向运动学、千件陈设 `0 B` 上下文增量、对称委托晋升实时重验与全单元 `CAS`、同屏 `@atRev` 对照零重算、崩溃 `in_flight -> unknown` 清扫与跨纪元恢复的全量回归须在 **`< 1 s`** 内跑完。
2. **零服务端编译链与按包定向验证**：基于 Node.js 24 原生类型擦除直接运行 TypeScript 源码，以 `tsc --noEmit` 独立做类型检查；改算子不重编视图，调视图不消耗真实模型等待时间。
3. **六项耗时指标逐轮核查**：持续记录**改视图到可见耗时、改规则到无头判例返回耗时、全量离线测试耗时、全量构建耗时、真实模型端到端等待耗时，以及留存单元从 `1 -> 10 -> 100 -> 1,000` 增长时的帧耗时、落盘字节与提示词字节增量**；任一指标出现连续退化或单次明显跳涨，当轮定位增长源并解决。
