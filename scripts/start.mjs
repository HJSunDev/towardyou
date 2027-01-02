import {existsSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const local='./node_modules/node-win-x64/bin/node.exe'
const exe=process.platform==='win32'&&existsSync(local)?local:process.execPath
const child=spawn(exe,['host/main.ts',...process.argv.slice(2)],{stdio:'inherit',windowsHide:true})
child.on('exit',code=>{process.exitCode=code??0})
