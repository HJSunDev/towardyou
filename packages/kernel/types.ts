export type UnitId = string;
export type RootId = UnitId;
export type SlotName = string;
export type Rev = number;
export type Epoch = number;
export type Digest = string;
export type RootKind = "view" | "task" | "watch";
export type EffectKind = "model" | "human" | "external";
export interface SlotPtr {
  readonly $ref: UnitId;
  readonly slot: SlotName;
  readonly atRev?: Rev;
  readonly rootId?: RootId;
  readonly lazy?: boolean;
  readonly live?: boolean;
}
export interface SlotHandle {
  readonly __brand: "SlotHandle";
  readonly target: SlotPtr;
}
export interface BlobRef {
  readonly $blob: string;
  readonly mime: string;
  readonly bytes: number;
}
export type SlotBinding =
  | { readonly kind: "val";  readonly value: unknown | BlobRef }
  | { readonly kind: "ref";  readonly ref: SlotPtr }
  | { readonly kind: "expr"; readonly op: string; readonly args: Readonly<Record<string, unknown | SlotPtr | ReadonlyArray<SlotPtr>>> };
export interface UnitContract {
  readonly accepts?: Readonly<Record<SlotName, { role: string; schema?: string }>>;
  readonly produces?: Readonly<Record<SlotName, { role: string; schema: string }>>;
  readonly effect?: "none" | EffectKind;
  readonly disclose?: "scope" | "local_only";
}
export interface DiscoveryQuery {
  readonly scope?: UnitId | null;
  readonly readonly?: boolean;
  readonly forModel?: boolean;
  readonly openAcceptRole?: string;
  readonly requireProduces?: { readonly schema: string; readonly role: string };
  readonly boundInputs?: Readonly<Record<string, UnitId>>;
}
export interface RootSpec {
  readonly kind: RootKind;
  readonly target: SlotPtr;
  readonly active: boolean;
  readonly pinnedRev?: Rev | null;
  readonly epoch?: Epoch;
}
export interface Unit {
  readonly id: UnitId;
  readonly parentId: UnitId | null;
  readonly contract?: UnitContract;
  readonly root?: RootSpec | null;
  readonly slots: Readonly<Record<SlotName, SlotBinding>>;
}
export type OverlayTier = "scratch" | "proposal";
export interface UnitPatch {
  readonly id?: UnitId;
  readonly parentId?: UnitId | null;
  readonly contract?: UnitContract;
  readonly root?: RootSpec | null;
  readonly slots?: Readonly<Record<SlotName, SlotBinding | null>>;
}
export type Overlay =
  | { readonly id: string; readonly tier: "scratch";  readonly units: Readonly<Record<UnitId, UnitPatch | null>>; readonly baseRev?: Rev }
  | { readonly id: string; readonly tier: "proposal"; readonly baseRev: Rev; readonly units: Readonly<Record<UnitId, UnitPatch | null>>; readonly readSet?: ReadonlyArray<SlotPtr> };
  // 注：Overlay.units 每个非空键 uid 须为 null 或普通对象（patch.id 须省略或严格等于 uid，合并末尾强制绑定 id: uid）；Proposal.baseRev 专司 (baseRev, headRev] CAS 并发校验基线（须满足整数 0 <= baseRev <= horizonRev，越界判 invalid_base_rev），现态预览与叠层验算统一在目标视界 Base@head ⊕ units（@atRev 定格内为 Base@atRev ⊕ units）上合成，零跨修订半旧半新撕裂读；单轮记忆化按版本模式（pinnedOverlay / liveOverlay / atRevOverlay）、视界修订与 (tier, id, baseRev, hash(units), hash(readSet)) 内容摘要隔离，ctx.evalInOverlay 纯函数求值不在内核留存任何跨调用可变状态
export interface PendingReq {
  readonly kind: EffectKind;
  readonly unitId: UnitId;
  readonly slot: SlotName;
  readonly epoch: Epoch;
  readonly rootKind: RootKind | null;
  readonly rootId: UnitId | null;
  readonly pinnedRev?: Rev | null;
  readonly overlayTier: OverlayTier | null;
  readonly inputDigest: Digest;
  readonly subKey?: string;
  readonly payload?: unknown;
  readonly payloadDigest?: Digest;
  readonly options?: ReadonlyArray<unknown>;
}
export type Outcome<T = unknown> =
  | { readonly tag: "ready";    readonly value: T; readonly digest: Digest; readonly provenance: ReadonlyArray<SlotPtr> }
  | { readonly tag: "pending";  readonly requests: ReadonlyArray<PendingReq>; readonly provenance: ReadonlyArray<SlotPtr> }
  | { readonly tag: "conflict"; readonly reason: string; readonly evidence?: unknown; readonly provenance: ReadonlyArray<SlotPtr> };
export type OpOutput<T = unknown> =
  | { readonly tag: "ready";    readonly value: T; readonly digest?: Digest }
  | { readonly tag: "pending";  readonly kind: EffectKind; readonly subKey?: string; readonly payload?: unknown; readonly payloadDigest?: Digest; readonly options?: ReadonlyArray<unknown> }
  | { readonly tag: "pending";  readonly requests: ReadonlyArray<PendingReq> }
  | { readonly tag: "conflict"; readonly reason: string; readonly evidence?: unknown };
export interface EvalContext {
  readonly unitId: UnitId;
  readonly slot: SlotName;
  readonly epoch: Epoch;
  readonly rootKind: RootKind | null;
  readonly rootId: UnitId | null;
  readonly inputDigest: Digest;
  readonly overlay: Overlay | null;
  mintAdopt(proposal: Extract<Overlay, { readonly tier: "proposal" }>): AdoptEnvelope;
  evalInOverlay(handle: SlotHandle, candidate: Overlay): Outcome;
  approveUnknown(handle: SlotHandle, candidate: Extract<Overlay, { readonly tier: "proposal" }>, subKey?: string): boolean;
  lookupResolution(expectedActor?: "model" | "human", subKey?: string): Outcome | null;
  lookupReceipt(payloadDigest: Digest, targetHandle?: SlotHandle): Pick<ReceiptRow, "state" | "detail"> | null;
}
export interface Operator<Args = Record<string, unknown>, Out = unknown> {
  readonly dynamicOverlay?: boolean;
  readonly allowAdopt?: boolean;
  get(resolvedArgs: Args, ctx: EvalContext): OpOutput<Out>;
  put?(rawArgs: Record<string, unknown>, currentArgs: Args, desiredValue: Out): ReadonlyArray<{ ref: SlotPtr; value: unknown }>;
}
export interface AdoptEnvelope {
  readonly __brand: "AdoptEnvelope";
  readonly kind: "adopt_proposal";
  readonly proposal: Extract<Overlay, { readonly tier: "proposal" }>;
}
export type PromotionAuth =
  | { readonly actor: "human"; readonly rootKind?: "human" | "task" }
  | { readonly actor?: "task"; readonly rootKind?: "task"; readonly rootId: RootId; readonly epoch: Epoch };
export type CallKeyTuple = readonly [RootId, Epoch, UnitId, SlotName, Digest, string | null];
export type IntentKeyTuple = readonly [RootId, Epoch, UnitId, SlotName, Digest];
export interface ResolutionRow {
  readonly callKey: string;
  readonly actor: "model" | "human";
  readonly outcome: Outcome;
  readonly rev: Rev;
}
export interface ReceiptRow {
  readonly intentKey: string;
  readonly state: "in_flight" | "confirmed" | "unknown";
  readonly detail: string;
  readonly rev: Rev;
}
