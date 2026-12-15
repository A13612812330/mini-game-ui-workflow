const {spawn}=require('child_process'),readline=require('readline'),fs=require('fs'),path=require('path'),os=require('os');
function codexLaunch(){
 const custom=process.env.ART_WORKFLOW_CODEX;
 if(custom){
  if(/\.m?js$/i.test(custom)&&fs.existsSync(custom))return [process.execPath,[custom,'app-server','--stdio']];
  if(!fs.existsSync(custom))throw Error('ART_WORKFLOW_CODEX 指定的文件不存在');
  return [custom,['app-server','--stdio']];
 }
 const windows=process.platform==='win32';
 const npm=windows?process.env.APPDATA&&path.join(process.env.APPDATA,'npm/node_modules/@openai/codex/bin/codex.js'):null;
 if(npm&&fs.existsSync(npm))return [process.execPath,[npm,'app-server','--stdio']];
 return [windows?'codex.exe':'codex',['app-server','--stdio']];
}
const WORKFLOW_MODEL='gpt-6.1-sol';
function requireModel(cap){
 if(!cap.models?.some(m=>m.id===WORKFLOW_MODEL))throw Error('当前 Codex 账号无法使用固定模型 '+WORKFLOW_MODEL+'，请检查账号权限和 CLI 版本。');
 return WORKFLOW_MODEL;
}
class CodexRPC{constructor(onEvent=()=>{}){this.onEvent=onEvent;this.pending=new Map;this.seq=0;const [command,args]=codexLaunch();this.child=spawn(command,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});this.lines=readline.createInterface({input:this.child.stdout});this.lines.on('line',line=>{let m;try{m=JSON.parse(line)}catch{return}if(m.method&&m.id!==undefined){const result=m.method.includes('requestApproval')?{decision:'decline'}:null;this.child.stdin.write(JSON.stringify(result?{id:m.id,result}:{id:m.id,error:{code:-32601,message:'本连接器不处理交互审批；请缩小任务范围或在Codex中执行'}})+'\n');this.onEvent({method:'connector/blockedRequest',params:{method:m.method}});return}if(m.id!==undefined&&this.pending.has(m.id)){const p=this.pending.get(m.id);this.pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message||JSON.stringify(m.error))):p.resolve(m.result)}else this.onEvent(m)});this.child.stderr.on('data',()=>{});this.child.stdin.on('error',e=>this.fail(e));this.child.on('error',e=>this.fail(e.code==='ENOENT'?Error('未找到本机 Codex CLI。可设置 ART_WORKFLOW_CODEX，并重试。'):e));this.child.on('exit',code=>{if(this.pending.size)this.fail(Error('Codex服务已退出：'+code));this.onEvent({method:'connector/exited',params:{code}})})}
fail(error){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error)}this.pending.clear()}
call(method,params={},timeout=45000){return new Promise((resolve,reject)=>{const id=++this.seq,timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Codex请求超时：'+method))},timeout);this.pending.set(id,{resolve,reject,timer});this.child.stdin.write(JSON.stringify({id,method,params})+'\n')})}
async initialize(){await this.call('initialize',{clientInfo:{name:'psd_design_connector',title:'PSD Design Connector',version:'0.1.0'},capabilities:{experimentalApi:true}});this.child.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');const account=await this.call('account/read',{refreshToken:false}),cap=await this.call('modelProvider/capabilities/read',{}),models=[];
 let cursor;
 do {
  const page=await this.call('model/list',{limit:25,cursor});
  models.push(...(page.data||[]));
  cursor=page.nextCursor;
 } while(cursor);
 return {authType:account.account?.type||null,loggedIn:!!account.account,imageGeneration:!!cap.imageGeneration,defaultModel:WORKFLOW_MODEL,selectedModel:WORKFLOW_MODEL,modelAvailable:models.some(m=>m.model===WORKFLOW_MODEL),models:models.map(m=>({id:m.model,name:m.displayName||m.model}))}}
close(){if(this.closed)return;this.closed=true;this.fail(Error('连接器已关闭'));this.child.stdin.end();const timer=setTimeout(()=>this.child.kill(),1000);timer.unref()}}
module.exports={CodexRPC,requireModel};
