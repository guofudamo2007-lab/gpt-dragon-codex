// A notification sink. Never send an approval decision or a message back to Codex.
import { createHash, randomUUID } from 'node:crypto';
import { writeFile, rename, unlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const guid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function action(name, command) {
  if (/^(apply_patch|Write|Edit)$/.test(name)) return 'writing';
  if (/^(view_image|Read|Glob|Grep|read_file|list_dir|grep_files)$/.test(name)) return 'reading';
  if (name !== 'Bash' && name !== 'exec_command') return 'running';
  const shell = command.replace(/@['"]\r?\n[\s\S]*?\n['"]@/g, '');
  if (/(?:^|[|;\n])\s*(?:Set-Content|Add-Content|Out-File)\b/i.test(shell)) return 'writing';
  if (/^\s*(Get-Content|Get-ChildItem|Select-String|rg|cat|head|tail|ls)\b/i.test(shell)) return 'reading';
  return 'running';
}
async function notify() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return;
  const chunks=[];
  let size=0;
  for await (const buf of process.stdin) {
    size+=buf.length;
    if (size>8*1024*1024) return;
    chunks.push(buf);
  }
  const msg=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!guid.test(msg.session_id)||!guid.test(msg.turn_id)) return;
  const dir=join(process.env.LOCALAPPDATA,'GPTDragonCompanion','follow',msg.session_id.toLowerCase());
  const files=await readdir(dir).catch(()=>[]);
  const alive=files.some(file=>{
    if (!/^\d+\.watch$/.test(file)) return false;
    try { process.kill(Number(file.split('.')[0]),0); return true; } catch (error) { return error.code==='EPERM'; }
  });
  if (!alive) return;
  const turn=msg.turn_id.toLowerCase();
  const tool=String(msg.tool_name || '');
  const input=msg.tool_input || {};
  const command=String(input.command || input.cmd || '');
  // PermissionRequest can omit tool_use_id. Match the PostToolUse payload by
  // stable tool arguments, excluding descriptions added only to approval requests.
  const args=Object.keys(input).filter(k=>!['description','justification','sandbox_permissions','prefix_rule'].includes(k)).sort();
  const key=createHash('sha256').update(tool+'\n'+(command || JSON.stringify(args.map(k=>[k,input[k]])))).digest('hex');
  const prefix=join(dir,turn+'-');
  const token=String(msg.tool_use_id||'');
  const unique=token?createHash('sha256').update(token).digest('hex').slice(0,20):randomUUID();
  const match=turn+'-'+key+'-';
  if (msg.hook_event_name==='PermissionRequest') {
    await writeFile(join(dir,match+unique+'.wait'),'');
  } else if (msg.hook_event_name==='PostToolUse') {
    const matches=files.filter(f=>f.startsWith(match)&&f.endsWith('.wait')).sort();
    const flag=matches.find(f=>f===match+unique+'.wait') || matches[0];
    if(flag) await unlink(join(dir,flag)).catch(()=>{});
  } else if (msg.hook_event_name==='PreToolUse') {
    const work=action(tool,command);
    if(work==='running') return;
    const temp=prefix+randomUUID()+'.tmp';
    await writeFile(temp,work);
    try {await rename(temp,prefix+'latest.work');} finally {await unlink(temp).catch(()=>{});}
  }
}
await notify().catch(()=>{});
