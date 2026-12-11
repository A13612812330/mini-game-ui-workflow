const fs=require('node:fs');
const path=require('node:path');

const bundled=[
  'workflow.cjs','build-workbench.cjs','start.cjs',
  ...['server.cjs','codex-bridge-service.cjs','codex-rpc.cjs','psd-generation-policy.js',
    'decomposition.cjs','semantic-decomposition.cjs','decompose_pixels.py'].map(name=>'workbench/'+name),
  ...['index.html','studio.css','studio.js','storage.js','pixels.js','extract-worker.js','batch-plan.js',
    'vendor/ag-psd.js','vendor/ag-psd.LICENSE'].map(name=>'workbench/public/'+name),
];

function buildWorkbench({project,output,port}){
  const directory=path.resolve(output||path.join(project,'ui-workbench'));
  const relativeManifest=path.relative(directory,path.join(project,'mini-game-ui.workflow.json'));
  const entries=bundled.map(name=>({name,content:fs.readFileSync(path.join(__dirname,name))}));
  entries.push({name:'workbench.json',content:Buffer.from(JSON.stringify({port,manifest:relativeManifest},null,2)+'\n')});
  for(const {name,content} of entries){
    const target=path.join(directory,name);
    if(fs.existsSync(target)&&(!fs.statSync(target).isFile()||!fs.readFileSync(target).equals(content))){
      throw Error(`已保留原文件 ${target}。如需生成新版，请用 --out-dir 指定新目录。`);
    }
  }
  for(const {name,content} of entries){
    const target=path.join(directory,name);
    if(fs.existsSync(target))continue;
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,content,{flag:'wx'});
  }
  const launcher=path.join(directory,'start.cjs');
  return {directory,html:path.join(directory,'workbench/public/index.html'),launcher,url:`http://127.0.0.1:${port}/`,launchArgs:[process.execPath,launcher]};
}
module.exports={buildWorkbench};
