import type {Unit,Proposal,PendingReq,Outcome,Finding,Adoption} from '@towardyou/kernel'
import type {SetData} from '@towardyou/ops-std'
export interface Wiring {
  order:'pre'|'post'|'off'
  pick:'pick_first'|'human_pick'|'none'
  adopt:boolean
  mode:'hide'|'glimpse'|'margin'
  batch:'AB'|'BC'|'ABC'
}
export type Field='height'|'letter'|'offset'|'cameraX'|'eyeX'
export type Command=
  |{action:'move';field:Field;value:number}
  |{action:'wire';wiring:Wiring}
  |{action:'answer';request:PendingReq;answer:unknown}
  |{action:'run'|'stop'|'apply'|'restore'}
export interface StudioState {
  rev:number
  units:Unit[]
  wiring:Wiring
  current:Wiring|null
  epoch:number
  candidates:Proposal[]
  outcome:Outcome|null
  checked:Finding[]
  adopted:(Adoption & {method:Wiring;views:Record<string,SetData>})|null
  actual:SetData
  frameDigest:string
  edition:string
  root:string
  control:string
  source:string
}
