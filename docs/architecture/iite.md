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
2. **单向权威晋升与特权写隔离（`I2`）**：`Scratch` 与 `Proposal` 叠层同权威基线 `Base@head` 隔离（无根 `evalSlot` 产出的 `rootId: null` 待决项仅供只读诊断，一切 `Gate` 副作用派发与决议/回执落盘均须绑定 `Base@head` 中仍活跃且 `epoch` 匹配的 `task` 根并从其 `root.target` 重求确认无冲突可达待决）；模型无 `commit()` 句柄，非人工直接提交的提案严禁增删改 `unit.root` 或已有算子规则槽位（`expr` 及指向 `expr` 的 `ref` 链），不得创建、改写、删除或降级 `contract.disclose === "local_only"` 单元，亦不得新增任何指向 `local_only` 单元的 `$ref` 引用；`Gate.resolveHuman` 在写库入口强制核验 `actor === "human"` 与活跃 `task` 根，未委派调用绝不落库占键。
3. **版本通道隔离早停与同纪元幂等恢复（`I3`）**：早停判脏按版本通道（现态 `live`、在途 `pinnedRev`、历史定格 `atRev`）与纪元 `epoch` 隔离且仅取决于直接上游输出值摘要，单轮求值记忆化同时纳入 `rootId` 与叠层基准修订及补丁内容摘要；跨单元经 `SlotHandle` 读取外部回执时登记反向依赖，`Gate.releaseExternal` 更新回执状态时同步失效依赖槽位早停缓存；`@atRev` 定格通道在任意纪元下均按 `rev <= atRev` 一致复现已落定决议与回执，同纪元崩溃重启命中 `resolutions` 零重调续跑。
4. **对象能力（`OCap`）槽位与句柄定界（`I4`）**：`Operator.get` 与 `Gate.dispatchModel` 仅接收槽位显式 `$ref` 引用的上游值（或经 `SlotPtr.lazy` 签发给本槽位的不可伪造能力句柄 `SlotHandle`）及作用域内可披露（`disclose !== "local_only"`）契约；`Gate.dispatchModel` 沿目标槽位生效版本的传递 `$ref` 闭包扫描，凡存在任一 `disclose === "local_only"` 上游单元即拒绝外发；`ctx.evalInOverlay` 与跨单元 `ctx.lookupReceipt` 拒收任何裸字符串、伪造对象或跨单元转交的句柄。
5. **受限可逆直驱与历史只读边界（`I5`）**：仅数学可逆的几何、位姿与单自由度运动学算子实现 `Operator.put` 并写回内存 `Scratch`；反写路径要求沿途上游 `$ref` 均已 `ready` 且输入与逆解数值满足有限数（`Number.isFinite`），触及 `SlotPtr.atRev` 定格引用、断链或非有限数时立即拒写并原子回滚 `Scratch`；不可逆算子不定义 `put`，仅经 `provenance` 指回上游来源。
6. **在途依赖图锁定、逐槽 `readAtRev` 全单元 `CAS` 与纪元外部回执（`I6`）**：设 `pinnedRev` 的在途 `task` 默认将沿 `$ref` 直接求值的工作流、共享规则与代偿依赖图固定于 `Base@pinnedRev`（与空间 `parentId` 无关），仅显式 `SlotPtr.live` 引用与候选 `ctx.evalInOverlay` 现场材料验算读取 `Base@head`（`evalInOverlay` 前置锁定基准版已存在的检查算子规则不被候选补丁自判覆盖，并按实采基线槽位维护逐槽读取修订号表 `Map<"unitId:slot", readAtRev>`：仅当检查算子严格返回 `ready: true` 时才将当次实读槽位记录或刷新为当前 `headRev`，未读到的早期已采槽位与非布尔通过结果均保留原 `readAtRev`）；`Proposal.baseRev` 强制满足整数区间 `0 <= baseRev <= headRev`（且不大于各实采槽位 `readAtRev`），晋升覆盖单元存在性与元数据、拟写槽位、显式 `readSet` 及逐槽实采 `readAtRev` 做 `CAS` 校验（非人工委托晋升同时拦截最近一次验算未获 `ready: true` 的候选）；外部回执主键绑定 `epoch`，放行前从活跃 `task` 根 `root.target` 重求确认无 `conflict` 且待决摘要一致，启动时将遗留 `in_flight` 原子清扫为 `unknown` 停机防重发。

## 2. 四个正交原语与权威数据结构

以下 TypeScript 类型契约与可执行微内核及 SQLite 物理表逐字段一致，开发时直接作为微内核核心接口，不设计面向终端用户的专用脚本语言：

```ts
type UnitId = string;
type SlotName = string;
type Rev = number;        // 严格单调递增的整数权威修订号：0, 1, 2, ...
type Epoch = number;      // 单次工作委托纪元：同纪元崩溃幂等命中，新委托或换批递增
type Digest = string;     // 规范化结构值摘要（忽略对象 undefined 属性，数组内 undefined 归一为 null，-0 归一为 0，与 SQLite JSON 往返严格同构）
type RootKind = "view" | "task" | "watch";
type EffectKind = "model" | "human" | "external";

interface SlotPtr {
  readonly $ref: UnitId;
  readonly slot: SlotName;
  readonly atRev?: Rev;     // 可选：零拷贝只读历史定格引用（固定读取 Base@atRev ⊕ ∅，禁止 put 反写）
  readonly lazy?: boolean;  // 可选：延迟能力引用（校验已绑定后不急切求值，向算子签发本槽位专属 SlotHandle）
  readonly live?: boolean;  // 可选：在锁 pinnedRev 的 task 中显式跟随实时 Base@head 材料（@atRev 快照内保持只读）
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
  readonly pinnedRev?: Rev | null; // 仅 task 使用：锁定沿 $ref 直接求值的工作流、共享规则与代偿依赖图版本
  readonly epoch?: Epoch;          // 仅 task 使用：区分同次委托崩溃续跑与新委托/换批重求
}

interface Unit {
  readonly id: UnitId;
  readonly parentId: UnitId | null;
  readonly contract?: UnitContract;
  readonly root?: RootSpec | null;
  readonly slots: Readonly<Record<SlotName, SlotBinding>>;
}

// 2. 叠层（Overlay）：基于基准修订号的稀疏写时复制视图（Base@baseRev ⊕ units）
type OverlayTier = "scratch" | "proposal";

interface UnitPatch {
  readonly id?: UnitId;
  readonly parentId?: UnitId | null;
  readonly contract?: UnitContract;
  readonly root?: RootSpec | null;
  readonly slots?: Readonly<Record<SlotName, SlotBinding | null>>; // null 表示卸载该槽位连接
}

type Overlay =
  | { readonly id: string; readonly tier: "scratch";  readonly units: Readonly<Record<UnitId, UnitPatch | null>>; readonly baseRev?: Rev }
  | { readonly id: string; readonly tier: "proposal"; readonly baseRev: Rev; readonly units: Readonly<Record<UnitId, UnitPatch | null>>; readonly readSet?: ReadonlyArray<SlotPtr> };
  // 注：baseRev 须为满足 0 <= baseRev <= headRev 的整数（越界统一判 invalid_base_rev）；单轮记忆化按 (tier, id, baseRev, hash(units)) 内容摘要隔离，候选经 ctx.evalInOverlay 验算时维护逐槽实采读取版本表 Map<"unitId:slot", readAtRev>（仅当当次检查严格返回 ready: true 时将当次实读基线槽位记录/刷新为当前 headRev，未读到的早期已采槽位与非布尔通过结果均保留原 readAtRev）

// 3. 算子（Operator）：无状态纯派生求值（get）与受限可逆直驱（put）
interface PendingReq {
  readonly kind: EffectKind;
  readonly unitId: UnitId;
  readonly slot: SlotName;
  readonly epoch: Epoch;
  readonly rootKind: RootKind | null;       // 无根只读诊断 evalSlot 下为 null；Gate 全入口强制要求 rootKind === "task" 且 rootId 非空并绑定 Base@head 活跃 task 根
  readonly rootId: UnitId | null;
  readonly pinnedRev?: Rev | null;
  readonly overlayTier: OverlayTier | null; // 由内核按外层真实叠层优先强制盖戳（effOv?.tier ?? (rq.overlayTier || null)），阻止借空串 "" 或伪造值绕过叠层隔离
  readonly inputDigest: Digest;
  readonly subKey?: string;                 // 可选：同槽位多轮消歧澄清子键（拼入 callKey 后缀 `#${subKey}`）
  readonly payload?: unknown;               // 模型输入切片、澄清问题、外部动作载荷或 watch 提示载荷
  readonly payloadDigest?: Digest;          // 外部不可逆动作的载荷摘要（绑定本人 Signoff 与回执主键）
  readonly options?: ReadonlyArray<unknown>;// 人工挑选候选列表（Gate.resolveHuman 强制校验所答属于该集合）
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
  evalInOverlay(handle: SlotHandle, candidate: Overlay): Outcome;
  lookupResolution(expectedActor?: "model" | "human", subKey?: string): Outcome | null; // 实际 actor 不符时返回 uncommissioned_actor；@atRev 快照通道下与调用方 epoch 无关，统一按 rev <= effRev 回溯最新已落定决议
  lookupReceipt(payloadDigest: Digest, targetHandle?: SlotHandle): Pick<ReceiptRow, "state" | "detail"> | null; // 缺省查本槽位同纪元回执（@atRev 下按 rev <= effRev 回溯）；跨单元协同查回执须传本槽位专属 lazy SlotHandle 并登记反向失效依赖
}

interface Operator<Args = Record<string, unknown>, Out = unknown> {
  readonly dynamicOverlay?: boolean; // 高阶筛选算子（如 filter）切入各候选 Proposal 叠层动态验算
  get(resolvedArgs: Args, ctx: EvalContext): OpOutput<Out>;
  put?(rawArgs: Record<string, unknown>, currentArgs: Args, desiredValue: Out): ReadonlyArray<{ ref: SlotPtr; value: unknown }>;
}

// 4. 门禁（Gate）：非确定性决议账本与外部不可逆动作三态回执账本
interface ResolutionRow {
  readonly callKey: `${Epoch}:${UnitId}:${SlotName}:${Digest}` | `${Epoch}:${UnitId}:${SlotName}:${Digest}#${string}`;
  readonly actor: "model" | "human";
  readonly outcome: Outcome;
  readonly rev: Rev;
}

interface ReceiptRow {
  readonly intentKey: `${Epoch}:${UnitId}:${SlotName}:${Digest}`;
  readonly state: "in_flight" | "confirmed" | "unknown";
  readonly detail: string;
  readonly rev: Rev;
}
```

SQLite 权威库仅维护 5 张物理表：`meta(k, v)` 记录单调递增修订号 `rev`；`unit_versions(id, rev, data)` 以追加行保存发生变更的单元版本；`blobs(hash, mime, bytes)` 按 SHA-256 去重存放图片、网格与长文原件；`resolutions(call_key, actor, outcome, rev)` 持久化模型与人工决议（含候选 `Proposal`）；`receipts(intent_key, state, detail, rev)` 记录外部不可逆动作的三态回执。

### 单元与复合可走入层级

`Unit` 是系统中唯一的对象结构，统一承载空间物品与运行机制，不另设独立的事实表、端口表、连线表或观察者表：

1. **持久身份与同构 `parentId` 层级**：`Unit.id` 独立于名称、坐标和渲染节点，删除后永不重用。`parentId` 同时表达**空间归属**（画挂在房间内、信封放在桌上）与**复合机制嵌套**（连杆在发动机内、挑选与筛选步骤在搭档工作流内）。人既能从外部整体摆放，也能走入发动机内部观察机构联动，或走入搭档的复合 `Unit` 内部查看、重连其工作步骤。
2. **槽位引用与延迟能力句柄**：从单元 `A` 的 `out` 连接到单元 `B` 的 `in`，直接表示为 `B.slots.in` 持有 `{ $ref: "A", slot: "out" }`。普通 `SlotPtr` 由求值器急切拉取目标值；高阶算子（如在候选叠层上运行检查的 `filter`）通过声明 `lazy: true` 接收引用——求值器先校验该引用非 `$unbound` 待绑缺口，再向算子签发绑定当前 `(unitId, slot)` 的 `SlotHandle`。由此使高阶检查引用与普通数据连线统一走正式 `$ref` 拓扑，完整纳入视图连线投影、`cloneRecipe` 重映射与 `OCap` 校验。一件个人陈设只要被其他单元的 `$ref` 引用，即刻从纯欣赏物件变成工作材料或校验依据，同一 `UnitId` 原样延续。
3. **自描述契约与跨领域双向零菜单发现**：新创造的对照视图、检查规则或模型代偿单元只需声明 `UnitContract`，无需改代码、加菜单或另配模型工具注册表，人和搭档即可通过 `discover(query, atRev)` 按任意领域角色名与输出槽名动态选用（无匹配契约的纯装饰单元永不进入候选集）：
   - **人手试接查询**：检索当前 `scope` 内只读无副作用（`effect === "none"`）、全部输入槽均无 `@atRev` 历史定格（递归检查 `ref` 与 `expr` 参数内嵌引用），且含指定 `openAcceptRole` 未绑定空槽的单元（含 `disclose: "local_only"` 的本机私有用具）；
   - **模型选用查询**：在当前委托生效版本下，进一步排除 `disclose === "local_only"`、无匹配 `requireProduces` 输出槽，或其它输入槽已被无关绑定占用的单元（`boundInputs` 指定角色允许为空，或已实时绑定目标活单元）。

### 叠层与四类状态隔离

未落定的瞬时试探、候选方案与历史读取统一按稀疏补丁 `View(id) = Base@rev ⊕ Δ` 合成，无需深层覆盖栈或运行时热迁移：

1. **权威基线（`Committed`：`Base@head`）**：所有已生效的创造与采纳结果。每次确认提交在单条 SQLite `IMMEDIATE` 短事务内仅追加变更单元行、推进修订号至 `head + 1`，并以 JSON 规范化结果同步更新内存 `headMap`（消除 `undefined` 字段带来的内存与历史行序列化偏斜）；撤回本地可逆修改时经并发校验追加恢复旧值的新修订，已放行的外部动作不承诺撤回。
2. **瞬时试探（`Scratch`：`Base@head ⊕ Δ_scratch`）**：鼠标拖拽隔板、正反拨动机构或预演连线重排时，仅在纯内存 `Δ_scratch` 上覆写上游槽位，跳过持久摘要计算与磁盘事务；取消即 $O(1)$ 丢弃内存对象，松手确认则合并为单次原子提交。
3. **候选方案（`Proposal`：`Base@head ⊕ Δ_proposal` 现场验算）**：模型提案或本地枚举产出的候选本身即 `Overlay[]` 数据流，未采纳前随 `resolutions` 表留存而不污染 `Base@head`。`filter` 等算子调用 `ctx.evalInOverlay(handle, candidate)` 时，内核先校验 `candidate.baseRev` 满足整数区间 `0 <= baseRev <= headRev`，再按候选补丁内容摘要隔离记忆化并在最新现场材料 `Base@head` 叠加 `candidate` 上求值；对基准版（在途 `pinnedRev` 或现态基线）中已存在的算子规则槽位（`expr` 及指向 `expr` 的 `ref` 链）前置锁定原定义，严禁候选夹带补丁把检查算子覆写为常量自判过筛（基准版原本不存在的新增动态算子单元仍可从 `candidate` 读取试算），同时在内核维护该候选的逐槽实采读取版本表 `Map<"unitId:slot", readAtRev>`——仅当检查算子严格返回布尔通过（`tag === "ready" && value === true`）时，才将当次实际读到的基线槽位 `(unitId, slot)` 记录或刷新为当前 `headRev`；当次未读到的早期其他检查已采槽位保持其原有旧 `readAtRev` 不被覆盖，返回 `false / "unknown" / pending / conflict` 时仅首次登记尚未记录的槽位修订号供防篡改而绝不刷新已有 `readAtRev`，无需模型或调用方手工维护 `readSet`。
4. **在途锁定与历史定格（`@pinnedRev` / `@snapshotRev`：`Base@R ⊕ ∅`）**：二者均为空补丁只读历史投影。在途委托以 `pinnedRev` 固定启动当刻的规则与代偿图；作品定格或新旧对照仅在 `SlotPtr` 记录 `atRev: R_old`，后续现场公共隔板移走、原委托停用或进入新纪元 `task` 后，读取定格版仍按 `rev <= R_old` 精确复现当刻状态、已落定决议与外部回执。

### 算子求值代数与受限可逆直驱

空间连续派生与搭档工作流推进共用同一个按需增量求值函数 `evalSlot`：

1. **三态纯求值代数与未知算子局部隔离**：槽位求值统一返回 `Outcome`——就绪值 `ready`（带值摘要 `digest`）、待决请求 `pending`（由内核统一为 `requests: PendingReq[]` 盖上 `unitId / slot / epoch / rootKind / rootId / pinnedRev / inputDigest` 并保留 `subKey`，其中 `overlayTier` 按外层活跃叠层优先强制盖戳为 `effOv?.tier ?? (rq.overlayTier || null)`，无根求值产出的 `rootId: null` 仅供只读诊断）、或确定性冲突 `conflict`（带原因、证据与来源链 `provenance`）。若动态提案或损坏单元引用了未注册算子名，`evalSlot` 当场返回局部 `conflict: unknown_operator`（在 `filter` 内自动剔除该坏候选），绝不抛出未捕获异常中断其他活跃根。
2. **数学可逆边界内的 `Operator.put` 双向直驱与定格保护**：2D 画布、3D 视口与未来 XR 手势均是挂载在 `view` 根上的无状态投影算子。人推拉画面派生结果时，仅数学可逆的几何投影、位姿变换与单自由度运动学算子实现 `put(rawArgs, currentArgs, desiredValue)`，先核验沿途上游 `$ref` 参数均已 `ready` 且输入与逆解数值均满足 `Number.isFinite`，再将目标值逆解回上游自由度槽位（多解处按当前相位连续选支，超行程确定性钳位）写入 `Scratch`。若反写路径途经任何 `SlotPtr.atRev !== undefined` 的定格引用、缺失上游或算出 `NaN / Infinity`，内核立即抛错中止并原子回滚本次 `Scratch` 改动；不可逆算子（面积遮挡比、多候选筛选、文本核查、模型生成）不定义 `put`，人指向其输出时沿 `provenance` 直接定位上游原件与规则。

## 3. 双环同源运行机制

系统运行由两条在 `Unit` 状态库上同源交汇的回路构成：

- **上环（60fps 本地确定性热回路）**：指针或手势经 `Operator.put` 覆写内存 `Scratch` 叠层，`view` 根立即通过 `Operator.get` 局部派生新画面与姿态（帧预算 `< 16.7 ms`，实测 600 帧双向运动学求值约 `12 ms`，`0` 模型调用、`0` 磁盘写入）。
- **右环（受控异步演进回路）**：每当 `commit` 推进 `Base@head`，或 `Gate` 向 `resolutions / receipts` 写入新决议与回执时，本地主机执行 `stabilize()` 拉取全部活跃根；遇到 `pending` 槽位即交由 `Gate` 异步派发模型、呈递人工裁决或核验外部放行，落盘后触发下一轮拉取直至就绪或停在明确 `conflict` 处。

### 活跃根三形态与值摘要早停

求值器仅从 `root.active === true` 的活跃根沿 `$ref` 按需拉取，不做全库扫描。单修订版内的 `$ref` 引用图严格保持有向无环（DAG）：求值与反写入口均维护调用栈环路检测，遇直接或间接递归引用立即返回 `conflict: cycle_detected`；双向耦合机构通过共挂上游自由度单元配合 `Operator.put` 反解实现，引用图本身无环。

三种活跃根形态的生命周期与读写权限彼此独立：

| 活跃根形态 | 触发与停止条件 | 版本读取规则 | 允许的副作用与隔离边界 |
| :--- | :--- | :--- | :--- |
| **`view`（视图根）** | 打开视口或画框激活；收起画框或关窗即停绘并释放帧缓冲 | 读 `Base@head`（拖拽期叠加 `Scratch` 或指定预览 `Proposal`；`SlotPtr.atRev` 读定格版） | 纯只读派生与内存 `Scratch` 覆写（`Gate` 拦截来自 `view` 根的一切模型、人工决议与外发写入）；**关窗不停工**，关闭全部 `view` 不中断后台 `task` 与 `watch` |
| **`task`（单次委托根）** | 人发起工作委托时创建并分配新纪元 `epoch`；完成或取消即置 `active: false` | 设 `pinnedRev` 时，沿 `$ref` 直接求值的整个工作流、工作室共享规则与代偿依赖图默认读 `Base@pinnedRev`；显式 `SlotPtr.live: true` 引用及 `evalInOverlay` 现场材料验算读最新 `Base@head` | 仅 `Base@head` 中仍满足 `kind === "task" && active === true && epoch === req.epoch` 且从 `root.target` 重求仍无冲突可达待决的 `task` 根，允许向 `Gate` 派发并落盘 `model / human / external` 请求；在途工作不受后续工作流或共享代偿改连干扰 |
| **`watch`（持续留意根）** | 人交代“改完也替我看”时启用并做基准求值；拆下入口即撤除提示 | 全程跟随最新 `Base@head` 当前定义与材料（不锁 `pinnedRev`） | **纯只读确定性求值**，仅更新自身待决提示；禁止调用模型、写入决议账本、改写任何 `Unit`、级联触发其他 `watch` 或放行外部动作 |

局部更新、纪元续跑与并发等待遵循三条确定性规则：

1. **版本通道隔离的值摘要早停（`Early Cutoff`）**：每次权威提交后，每个活跃根至多重算一次。早停缓存 `cutoffCache` 按 `(revLane, epoch, unitId, slot)` 分桶（区分现态 `live`、在途 `pin:R` 与历史定格 `at:R`，且临时 `Scratch / Proposal` 叠层不污染持久早停缓存），单轮记忆化 `valueMemo` 同时纳入 `rootId` 与叠层基准修订及补丁内容摘要。门口隔板从 `1.60 m` 降至 `1.40 m` 时，遮挡算子重算一次仍得出露出率 `0%`（输出 `digest` 未变），下游模型步骤与 `watch` 提示命中早停重算 `0` 次；同屏并排打开现态 `@head` 与历史定格 `@atRev` 新旧对照视口时，提交无关装饰触发的算子重算同样恒为 `0` 次。
2. **委托纪元 `epoch` 与多活跃 `task` 隔离**：`task` 根在 `unit_versions` 中持久化当次 `epoch`。进程崩溃重启后以原 `epoch` 恢复拉取，已完成步骤直接命中 `resolutions` 零重调续跑；人新开委托或点“换一批”时递增 `epoch`，正常求取新提案并拒收旧纪元迟到返回；两个并行活跃 `task` 共指同一模型算子时，在途请求按 `rootId` 独立盖戳，取消其一绝不误杀另一活跃委托的返回。
3. **正交分支并发等待与冲突即报**：聚合算子（如 `tuple`）遍历全部上游分支：若任一必需分支已得出确定性 `conflict`，当场向上暴露冲突而无需等待旁路慢分支答完；若无冲突，则汇总全部未决分支的 `pending.requests` 并发推进。单组材料变更仅使该组 `inputDigest` 重求，其余分支结果原样复用。

### 输出即输入的双向交互闭环

搭档呈现工作进展、待决问题或讲解事物时，直接将结构化 `Unit` 与 `Proposal` 叠层写回权威状态库，经 `view` 根由同一个 `Operator.get` 投回空间，使每次输出在下一帧直接成为人可走入、可拨动、可追问的输入。搭档在空间中的朝向、共指目标与等待姿态由视图算子从活跃根 `Outcome` 与 `provenance` 本地派生，既不消耗模型 Token 逐帧指挥动作，也不让动画进度反过来决定工作状态。同一微内核在三类场景下零内核改动同构运行：

1. **空间双面观察与工作流换序**：相机视点与角色眼点观察组合成工作室共享单元 `P`，画格翻看入口 `F` 与遮挡检查 `J` 共指 `P`。搭档交来候选 `Proposal` 时，人翻看背面所见的 `30%` 露边与 `filter` 算子（持 `lazy` 句柄调用 `J`）筛除该版的几何依据同源；人调换搭档复合单元内筛选与挑选的 `$ref` 次序，或修改工作室共享检查/代偿单元，在途 `task` 受 `pinnedRev` 保护平稳跑完，下一单即按新规则推进。
2. **活态机构 60fps 双向直驱与指物追问**：共挂相位单元 `phase.theta` 的曲轴与活塞均实现可逆 `Operator.put`，人既可正拧曲轴看活塞升降，也可反推活塞逆解曲轴转角；停在任意角度松手落定并指着活塞追问时，`Gate` 仅切片被指机构参数送模型，现场增量挂上侧推力算子后，人可继续拨动机构亲手验证受力随角度实时变化。
3. **二维文稿数字与承诺语气核验**：不加载三维渲染器，将原稿与摘要草稿接入 `text_claim_check` 算子，直接复用同一套 `filter / pick_first / human_pick` 算子组合核验数字区间与“争取”等承诺限定词。

### 共享引用、克隆做法与静态定格

人把眼前的作品或搭档刚用过的做法拿来再用时，内核按意图严格区分三种原语操作：

| 人的意图 | 内核原语操作 | 对引用关系、未走分支与答题身份的后果 |
| :--- | :--- | :--- |
| **多处共用同一定义**（一改俱改） | 多个槽位的 `$ref` 共指同一 `UnitId` | 修改共享单元即同步影响全部引用处（提交前可沿反向 `$ref` 展示受影响范围）；若只改本处呈现而不改共享检查，仅将本处槽位改绑独立单元 |
| **拿走完整做法换材料再用** | `cloneRecipe(rootId, newParentId, prefix, rebind)` | 沿 `parentId` 克隆复合 `Unit` 子树，同步重映射内部 `slots` 与内部子单元 `root.target` 中的 `$ref`（含 `lazy: true` 高阶检查引用；克隆出的子 `task` 根重置 `active: false, pinnedRev: null, epoch: 0`）；未在 `rebind` 显式重绑的外部引用转为 `$unbound` 待绑缺口（返回 `unbound_external_ref`，绝不偷偷回读旧房间） |
| **只留当刻静态结果** | `takeSnapshot(refP, mode, opts?)` | `'val'` 模式读取指定 `epoch`（未传 `epoch` 时按 `rev <= atRev` 回溯最新已落定决议与已确认外部回执）的就绪值，遇未就绪槽位直接拒绝抓拍；`'atRev'` 模式绑定只读 `SlotPtr.atRev`，在快照通道内不依赖调用方 `epoch` 统一按 `rev <= atRev` 回溯当刻决议与回执，无论由 `view` 还是后续新纪元 `task` 读取均逐字节一致且永不退回 `pending` |

`cloneRecipe` 克隆的是复合 `Unit` 子树结构而非单次执行轨迹，天然保证两项性质：一是**首次未走到的分支完整保留**（如首次仅 1 张候选图未触发的“多张候选问人挑选”分支，换到 3 张候选的新现场自动激活）；二是**选择共享拓扑精确保持**——复合双页模板内两页共指同一选择子单元，克隆后仍共指同一新子单元，命中同一 `callKey` 只问人 **1 次**且共享原图 `UnitId`；单页模板分别克隆两次则生成**两个独立 `UnitId`**，即使候选像素完全相同（`inputDigest` 相同）也生成两条独立 `callKey`，精确问人 **2 次**且不继承旧委托题号或外部回执。

### 受控门禁与并发晋升及外部回执边界

一切跨越纯确定性求值边界的请求，统一在 `Gate` 处通过四道确定性关卡：

1. **模型最小披露切片、披露污点阻断、同槽位多轮澄清 `subKey` 与返回校验**：`Gate.dispatchModel` 拦截一切携带 `overlayTier`（来自 `Scratch / Proposal`）、无根请求（`rootKind !== "task" || rootId === null`）、源自 `view / watch` 根或非活跃/过期纪元 `task` 根的调用，先读取 `Base@head` 确认 `rootId` 仍为活跃且 `epoch` 匹配的 `task` 根并从 `root.target` 按其生效版本重求确认结果确为 `pending`（无上游 `conflict`）且该 `(unitId, slot, inputDigest, subKey)` 请求仍可达待决，再沿目标槽位生效版本的传递 `$ref` 闭包（含 `live` 与 `atRev` 分支）执行披露污点扫描——凡闭包内任一上游单元声明 `contract.disclose === "local_only"`，一律以 `local_only_disclosure_blocked` 拒绝外发（本地确定性算子对本人试接 `local_only` 单元照常可用）。合法请求仅提取显式 `$ref` 值与可披露契约，在数据库写事务外调用模型；返回结果逐项校验种类、候选 `Proposal.baseRev` 合法区间（整数 `0 <= baseRev <= headRev`）、局部引用、单位与可写槽位，禁止注入代码文本或文件路径。模型若返回消歧提问（`{ kind: "clarify", question }`），算子使用派生轮次子键 `subKey`（如 `h0:...`）转入 `pending: human` 交所有者作答，答复落入 `${callKey}#${subKey}` 后拼入下一轮模型载荷并推进 `m1:...` 子键重求候选——零新增表、不改动 `@pinnedRev` 单元，也不与首轮模型决议发生 `actor` 冲突；上游材料一旦改动，`inputDigest` 变更使整组澄清子键一并自动失效。
2. **异步返回 `OCC` 防过期、特权写屏障与逐槽 `readAtRev` 全单元 `CAS`**：
   - **异步返回防过期（`OCC`）**：`Gate.resolveModel` 收到返回时读取 `Base@head` 复核 `job.rootId` 仍满足 `root.kind === "task" && root.active === true && (root.epoch ?? 0) === job.epoch`（若在途根已被改为 `watch / view` 或停用则当场拒收），并从 `root.target` 按该根生效版本重求确认结果仍为 `pending` 且目标 `(unitId, slot, inputDigest, subKey)` 仍可达待决（若根目标已改绑至其他单元、上游已陷 `conflict` 或人已改料/换批，当场拒收丢弃），同时校验所含候选 `Proposal.baseRev` 满足 `0 <= baseRev <= headRev`。
   - **特权写屏障与逐槽 `readAtRev` 完整 `CAS`**：`Gate.promoteProposal` 拦截一切来自 `view / watch` 上下文的调用（非人工直接提交还要求 `rootKind === "task"` 且当前 `Base@head` 存在活跃 `task` 根；`actor === "human"` 人工直接提交允许用于本地撤回补丁或显式人手采纳），强制核验 `Proposal.baseRev` 为满足 `0 <= baseRev <= headRev`（且不大于各实采槽位 `readAtRev`）的整数（越界报 `invalid_base_rev`），并对非人工直接提交（`actor !== "human"`）拦截四类越权补丁：增删改 `unit.root`（`forbidden_root_mutation`）、增删改或降级 `contract.disclose === "local_only"` 单元（`forbidden_local_only_mutation`）、在任何槽位或根中新增指向 `local_only` 单元的 `$ref`（`forbidden_local_only_reference`），以及覆写、解绑或删除已有算子规则槽位（`expr` 及指向 `expr` 的 `ref` 链，`forbidden_rule_mutation`）。随后核对拟写单元存在性与元数据（`$exists / $parentId / $contract / $root`）、全部拟写槽位及显式 `readSet` 在 `(baseRev, head]` 期间是否变化，并对 `ctx.evalInOverlay` 维护的逐槽实采读取版本表中的每个基线槽位 `(u, s)` 逐一核对其在各自 `(readAtRev, head]` 期间是否变化（一旦任一槽位变化立即报 `cas_slot_conflict`；若非人工晋升候选的任一已执行检查最近一次结果非严格布尔通过 `ready: true`，亦以 `unpassed_overlay_validation` 拒绝放行）。**无冲突交集**（如人挪了无关挂画、改了未来工作流或改了同单元无关颜色槽位）则原子合入 `head + 1`；**有冲突**（如人已删改目标单元或降了现场隔板）则拦截覆盖，保留人手新改动并附差异证据转入 `conflict` 待人裁决。
3. **受控人工决定入口主体核验、单次有效写入与防篡改**：`Gate.resolveHuman` 在写库前首先强制校验 `actor === "human"`——未获委派主体调用立即返回 `uncommissioned_actor` 且**绝不写入 `resolutions` 表**，杜绝旁路调用抢占单次 `callKey` 锁死真人拍板；同时拒绝 `overlayTier != null`、无根请求（`rootKind !== "task" || rootId === null`）、`view / watch` 根及已取消、变种或纪元不符的 `task` 根写入（全库零活跃 `task` 根时绝不回退无根直写）。对合法人工提交严格执行单次插入（重复作答报 `already_resolved`），从 `Base@head` 活跃且 `epoch` 匹配的 `task` 根 `root.target` 重求确认无上游 `conflict`、目标 `(unitId, slot, inputDigest, subKey)` 确处于可达 `pending: human` 且所答属于 `options`（若声明了候选集），落盘同时失效该槽位内存求值与早停缓存。读侧 `ctx.lookupResolution("human", subKey)` 同步保留 `actor === "human"` 与槽位身份复核作为纵深防御；下游模型制表经 `controlled_deliverable` 核对原选 `UnitId`，任何偷换一律判 `conflict`。
4. **外部不可逆动作协同放行、能力化回执查询、启动清扫与纪元回执（`in_flight | confirmed | unknown`）**：
   - **协同放行屏障与能力化回执失效闭环**：多项外部动作共享未决前提时，默认待全部前提就绪且无 `conflict` 后放行；显式允许先行放行且需协同核查另一外部动作单元回执时，算子须持经 `SlotPtr.lazy: true` 签发给本槽位的专属 `SlotHandle` 调用 `ctx.lookupReceipt(payloadDigest, targetHandle)`（严禁跨单元裸传字符串越权查回执）。内核在读取时登记反向回执依赖，每当 `Gate.releaseExternal` 写入 `in_flight / confirmed / unknown` 即同步失效所有依赖该回执的下游早停缓存，确保首项落入 `confirmed` 或 `unknown` 且共享前提被改料推翻时当场报 `conflict`，内存求值与重启 SQLite 恢复零脑裂。
   - **崩溃启动清扫与纪元绑定回执**：微内核启动时原子将 `receipts` 表中遗留的 `in_flight` 行清扫为 `unknown`（`interrupted_in_flight`）。`Gate.releaseExternal` 在落盘前强制核验 `req.overlayTier == null`、`req.rootKind === "task" && req.rootId != null`，读取 `Base@head` 确认 `rootId` 仍满足 `kind === "task" && active === true && (epoch ?? 0) === req.epoch`，匹配 `payloadDigest` 的本人 `Signoff` 且当前纪元主键 `${epoch}:${unitId}:${slot}:${payloadDigest}` 无记录，并从该根 `root.target` 按其生效版本重求确认结果确为 `tag === "pending"`（未被任何上游或协同前提 `conflict` 抢占）且 `requests` 中仍存在 `unitId / slot / inputDigest / payloadDigest` 完全一致的实时待决外部请求后，才先落盘 `in_flight` 再调外部适配器；获明确外部回执才标 `confirmed`，超时、断连或崩溃无回执一律记 `unknown` 并返回 `conflict: unknown_external_outcome` 停机防重发。人在核实外部未送达或删除本地旧导出文件后，显式新开委托（`epoch + 1`）并配新 `Signoff` 即可受控执行，既不在同纪元盲目重发，也不跨委托永久锁死或静默跳过。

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
   (标准可插拔纯算子包：流式 filter/pick、解析几何遮挡、可逆运动学、多轮澄清模型步、文本与受控交付核验)
                                │
                                ▼
                      @towardyou/kernel
   (四原语微内核 < 800 LOC：SQLite WAL + CAS 仓、Overlay 合成、按需早停求值、受限 put、Gate 决议与回执账本)
```

四类常见演进的改动范围按依赖方向严格隔离：

1. **更换大模型供应方**：仅改主机侧 `Gate` 模型请求适配器（密钥只驻留本地主机），`Unit` 定义零改动。
2. **模型能力增强后退场旧代偿**：直接拆下 `@towardyou/bootstrap` 或用户工作流复合 `Unit` 中的代偿子单元，内核与视图包均零改动；替换或清空默认种子包不影响 `@towardyou/views-*` 编译与运行。
3. **扩展新工作领域**：仅在 `@towardyou/ops-std` 注册新领域的纯计算与校验算子，声明 `UnitContract` 后即可被通用 `discover` 检索并与 `filter / pick_first / human_pick / choose_one_or_ask` 自由组合，不在 `@towardyou/kernel` 中增设业务分支。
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

1. **第 1 天切口（双环同源最小闭环）**：落地 `@towardyou/kernel`（`< 800 LOC`）+ 核心 `ops-std`（解析矩形遮挡 `geom_occlusion`、持 `lazy` 句柄验算的流式 `filter` 及 `pick_first / human_pick`）+ 单工作室按需渲染视口。当天即可在 60fps `Scratch` 下拖板看遮挡变化、将双面观察装入搭档复合 `Unit`，亲手调换“挑选”与“检查”的 `$ref` 次序直接改变交付结果，重开后摆设与规则原样恢复。
2. **第 1 周切口（达到预期核心体验的 70%～80%）**：接通受 `Gate` 切片与结构化返回校验约束的真实模型提案（含 `subKey` 多轮澄清回流）、可插拔模型代偿单元、单次有效人工待决接手、`watch` 持续留意与早停、`cloneRecipe` 跨场复用做法（含高阶检查重映射与未走分支激活）及同版排演单受控导出；同时在无三维场景、无浏览器的无头环境下用同一微内核跑通二维文稿数字与承诺语气核验回归测试。

### 迭代速度守护门禁

从第 1 轮迭代起将反馈速度作为硬工程门禁持续度量：

1. **无头内核全量确定性回归恒 `< 1 秒`**：`@towardyou/kernel` 与 `@towardyou/ops-std` 零浏览器依赖、零在线模型依赖；将模型提案与人工裁决固化为 `resolutions` 夹具后，覆盖次序重组、高阶做法克隆、防篡改防代答、多轮澄清、600 帧双向运动学、千件陈设 `0 B` 上下文增量、全单元与实采 `readSet` `CAS`、同屏 `@atRev` 对照零重算、崩溃 `in_flight -> unknown` 清扫与跨纪元恢复的全量回归须在 **`< 1 s`** 内跑完。
2. **零服务端编译链与按包定向验证**：基于 Node.js 24 原生类型擦除直接运行 TypeScript 源码，以 `tsc --noEmit` 独立做类型检查；改算子不重编视图，调视图不消耗真实模型等待时间。
3. **六项耗时指标逐轮核查**：持续记录**改视图到可见耗时、改规则到无头判例返回耗时、全量离线测试耗时、全量构建耗时、真实模型端到端等待耗时，以及留存单元从 `1 -> 10 -> 100 -> 1,000` 增长时的帧耗时、落盘字节与提示词字节增量**；任一指标出现连续退化或单次明显跳涨，当轮定位增长源并解决。
