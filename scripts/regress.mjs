import {spawnSync} from 'node:child_process'
const start=performance.now()
const proc=spawnSync(process.execPath,['tests/regress.ts'],{stdio:'inherit'})
const ms=performance.now()-start
console.log('Headless full regression (including child startup): '+ms.toFixed(1)+' ms')
process.exitCode=proc.status||proc.error||ms>=1000?1:0
