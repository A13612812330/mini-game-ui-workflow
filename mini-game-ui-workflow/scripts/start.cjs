const fs=require('node:fs');
const path=require('node:path');

const config=JSON.parse(fs.readFileSync(path.join(__dirname,'workbench.json'),'utf8'));
const userArgs=process.argv.slice(2);
const defaultArgs=[];
if(!userArgs.includes('--port'))defaultArgs.push('--port',String(config.port));
const session=path.resolve(__dirname,config.manifest);
if(!userArgs.includes('--session')&&fs.existsSync(session))defaultArgs.push('--session',session);
process.argv.splice(2,process.argv.length,...defaultArgs,'--runtime',path.join(__dirname,'.runtime'),...userArgs);
require('./workbench/server.cjs');
