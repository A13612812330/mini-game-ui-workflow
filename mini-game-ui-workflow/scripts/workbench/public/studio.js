import {save,loadAll,dataURL,pack,unpack,trashProject,restoreProject,purgeProject,wasPurged} from './storage.js';
import {canvas,png,bitmap,openRaster,leaves,paintNodes,paintItem,extract,photoPoint,cropArea,localRegions,mergeGenerated,tracePolygon} from './pixels.js';

const $=id=>document.getElementById(id);
const sharedPreview=document.querySelector('meta[name="studio-mode"]')?.content==='lan-preview';
const lanAccess=!sharedPreview&&!['127.0.0.1','localhost','[::1]'].includes(location.hostname);
const localModelOnly=sharedPreview||lanAccess;
const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const copy=value=>structuredClone(value);
function node(tag,content,className){const n=document.createElement(tag);if(content)n.textContent=content;if(className)n.className=className;return n}
function button(label,action){const b=node('button',label);b.onclick=guard(action);return b}
function image(blob){const img=node('img');img.alt='';img.loading='lazy';img.src=url(blob);return img}
const links=new Map();
function url(blob){if(!links.has(blob))links.set(blob,URL.createObjectURL(blob));return links.get(blob)}
function say(message){$('status').textContent=message}
function guard(fn){return async (...args)=>{try{await fn(...args)}catch(error){say(error.message||String(error))}}}
function bind(id,fn,event='onclick'){$(id)[event]=guard(fn)}
function download(blob,name){const a=node('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
function kind(file){return /\.psd$/i.test(file.name)?'psd':'image'}
function now(){return Date.now()}
function fresh(){return {id:id(),name:'未命名项目',refs:[],runs:[],finals:[],donors:[],assets:[],edits:[],versions:[],settings:{scope:'materials',strength:'balanced',variants:2,title:'',prompt:'',editRegions:[],protectRegions:[]},updated:now()}}

let projects=[],project,base=null,page='generate',assetId=null,layerId=null,nativePath=null,sourceId='',source=null;
let undo=[],redo=[],visualRevision=0,sourceRevision=0,baseRevision=0;
const rasterCache=new WeakMap();
function decoded(blob,format='image'){
  if(!rasterCache.has(blob))rasterCache.set(blob,openRaster(blob,format).catch(error=>{rasterCache.delete(blob);throw error}));
  return rasterCache.get(blob);
}
function assetFor(key){return project.assets.find(a=>a.id===key)}
async function persist(owner=project){owner.updated=now();await save(owner)}
function persistSoon(){const owner=project;persist(owner).catch(e=>say('保存失败：'+e.message))}
async function activate(next){
  const revision=++baseRevision;
  sourceRevision++;visualRevision++;
  project=next;base=null;assetId=layerId=nativePath=null;sourceId=localStorage.getItem('art-canvas-source:'+next.id)||'';source=null;
  undo=[];redo=[];pending=[];draft=null;selectionMode=null;zoomFactor=null;resetRefineSelection();setTool('select');setInspector('assets');toggleSource(false);
  $('canvas-zoom').value='fit';$('asset-query').value='';
  localStorage.setItem('art-canvas-active',next.id);
  if(next.base){const decodedBase=await decoded(next.base.blob,next.base.kind);if(revision!==baseRevision)return;base=decodedBase}
  if(revision!==baseRevision)return;
  render();say('项目保存在本机浏览器');
}
function lastPage(owner){
  const stored=localStorage.getItem('art-canvas-page:'+owner.id);
  return stored==='finished'?'finished':lastWorkspace(owner);
}
function lastWorkspace(owner){
  const saved=localStorage.getItem('art-canvas-workspace:'+owner.id);
  const previous=localStorage.getItem('art-canvas-page:'+owner.id);
  if(['generate','canvas'].includes(saved))return saved;
  if(['generate','canvas'].includes(previous))return previous;
  return owner.base?'canvas':'generate';
}
async function show(pageName){
  page=pageName;
  localStorage.setItem('art-canvas-page:'+project.id,pageName);
  if(pageName!=='finished')localStorage.setItem('art-canvas-workspace:'+project.id,pageName);
  for(const section of document.querySelectorAll('.step'))section.hidden=section.id!==page;
  for(const tab of document.querySelectorAll('[data-step]')){if(tab.dataset.step===page)tab.setAttribute('aria-current','step');else tab.removeAttribute('aria-current')}
  if(page==='canvas'){await selectSource(sourceId);if(source)toggleSource(true);await redraw()}
  window.scrollTo(0,0);
  if(page==='canvas')setNavLocation($('canvas-nav'),'composition-stage');
  render();
}
function render(){
  if(!project)return;
  renderProjects();
  if(page==='generate')renderGeneration();
  if(page==='finished')renderFinished();
  if(page==='canvas'){renderInspector();renderSources();updateToolbar();renderRefineStage()}
}
function setSidebar(open){
  document.body.classList.toggle('sidebar-open',open);
  $('toggle-sidebar').setAttribute('aria-expanded',String(open));
  $('toggle-sidebar').setAttribute('aria-label',open?'收起项目导航':'打开项目导航');
}
async function openProject(item){
  setSidebar(false);
  const destination=lastWorkspace(item);
  if(item===project&&page===destination)return;
  if(item!==project)await activate(item);
  if(item===project)await show(destination);
}
function renderProjects(){
  const rows=activeProjects().map(item=>{
    const row=node('div','','project-row');
    const entry=button('',()=>openProject(item));
    entry.className='project-open';
    entry.dataset.project=item.id;entry.title=item.name;
    if(item===project)entry.setAttribute('aria-current','true');
    const glyph=node('span',item.base?'▣':'▢','project-glyph');glyph.setAttribute('aria-hidden','true');
    entry.append(glyph,node('span',item.name));
    const actions=button('⋯',()=>openProjectSettings(item));
    actions.className='project-actions';
    actions.title='项目操作';
    actions.setAttribute('aria-label','项目操作 · '+item.name);
    actions.setAttribute('aria-haspopup','dialog');
    row.append(entry,actions);
    return row;
  });
  $('project-list').replaceChildren(...rows);
  $('project-title').textContent=project.name;renderTrash();
}
bind('toggle-sidebar',()=>setSidebar(!document.body.classList.contains('sidebar-open')));
document.addEventListener('pointerdown',e=>{
  if(document.body.classList.contains('sidebar-open')&&!e.target.closest('#project-sidebar,#toggle-sidebar,dialog'))setSidebar(false);
});

function activeProjects(){return projects.filter(item=>!item.deletedAt)}
let settingsProject=null;
function openProjectSettings(item){
  settingsProject=item;
  $('project-name').value=item.name;
  $('project-settings').showModal();
}
bind('project-settings-form',async e=>{
  e.preventDefault();
  const item=settingsProject,name=$('project-name').value.trim();
  if(!item||item.deletedAt||!name){$('project-name').focus();return}
  const control=$('save-project-name');control.disabled=true;
  const previous=item.name;
  try{
    item.name=name;
    try{await persist(item)}catch(error){item.name=previous;throw error}
    $('project-settings').close();render();
  }finally{control.disabled=false}
},'onsubmit');
bind('backup',async()=>{
  const item=settingsProject;if(!item||item.deletedAt)return;
  download(await pack(item),item.name+'.art-canvas.json');
});
let projectAction=null;
function confirmProjectAction(type,item){
  projectAction={type,id:item.id};
  $('project-confirm-heading').textContent=type==='purge'?'彻底删除项目？':'移到回收站？';
  $('project-confirm-message').textContent=type==='purge'
    ?`「${item.name}」将从此浏览器彻底删除，无法从回收站恢复。`
    :`「${item.name}」会移到回收站，可以恢复。导入前的原始文件不会被删除。`;
  $('project-confirm-submit').textContent=type==='purge'?'彻底删除':'移到回收站';
  $('project-confirm').showModal();
}
function renderTrash(){
  const retired=projects.filter(item=>item.deletedAt).sort((a,b)=>b.deletedAt-a.deletedAt);
  $('open-project-trash').textContent=retired.length?`回收站（${retired.length}）`:'回收站';
  $('project-trash-list').replaceChildren(...retired.map(item=>{
    const row=node('div','','trash-row');
    const metadata=node('div','','trash-meta');metadata.append(node('strong',item.name),node('span',new Date(item.deletedAt).toLocaleString(),'meta'));
    const actions=node('div','','button-row');
    actions.append(button('恢复',async()=>{
      const restored=await restoreProject(item.id);
      if(!restored)throw Error('项目已在其他页面处理，请刷新后重试');
      projects=projects.map(previous=>previous.id===restored.id?restored:previous);
      renderProjects();
      if(page==='finished')renderFinished();
      say(`已恢复「${restored.name}」`);
    }));
    const purge=button('彻底删除',()=>confirmProjectAction('purge',item));purge.className='danger-outline';
    actions.append(purge);row.append(metadata,actions);return row;
  }));
  if(!retired.length)$('project-trash-list').append(node('p','回收站为空。','meta'));
}
bind('delete-project',()=>{
  const item=settingsProject;if(!item||item.deletedAt)return;
  $('project-settings').close();
  confirmProjectAction('trash',item);
});
bind('open-project-trash',()=>{
  renderTrash();$('project-trash').showModal();
});
$('project-confirm').addEventListener('close',()=>{projectAction=null});
bind('project-confirm-submit',async()=>{
  const action=projectAction;if(!action)return;
  const item=projects.find(candidate=>candidate.id===action.id);if(!item)return;
  const confirm=$('project-confirm-submit');confirm.disabled=true;
  try{
    if(action.type==='purge'){
      if(!await purgeProject(item.id))throw Error('项目已在其他页面处理，请刷新后重试');
      projects=projects.filter(candidate=>candidate.id!==item.id);
      localStorage.removeItem('art-canvas-page:'+item.id);localStorage.removeItem('art-canvas-workspace:'+item.id);localStorage.removeItem('art-canvas-source:'+item.id);
      $('project-confirm').close();renderProjects();say(`已彻底删除「${item.name}」`);return;
    }
    const deleted=await trashProject(item.id);
    if(!deleted)throw Error('项目已在其他页面处理，请刷新后重试');
    Object.assign(item,deleted);
    $('project-confirm').close();setSidebar(false);
    if(project===item){
      const next=activeProjects().sort((a,b)=>(b.updated||0)-(a.updated||0))[0]||fresh();
      const destination=page==='finished'?'finished':lastWorkspace(next);
      if(!projects.includes(next)){await persist(next);projects.push(next)}
      await activate(next);await show(destination);
    }else render();
    say(`「${item.name}」已移到回收站`);
  }finally{confirm.disabled=false}
});

for(const tab of document.querySelectorAll('[data-step]'))tab.onclick=guard(()=>
  tab.dataset.step==='canvas'&&generationMain()?continueWithMain():show(tab.dataset.step));
for(const close of document.querySelectorAll('[data-close]'))close.onclick=()=>close.closest('dialog').close();
bind('new-project',async()=>{const next=fresh();projects.push(next);await persist(next);await activate(next);await show('generate');setSidebar(false)});
bind('restore-trigger',()=>$('restore').click());
bind('restore',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;const next=await unpack(file);next.id=id();delete next.deletedAt;delete next.purged;next.name+='（恢复）';projects.push(next);await persist(next);await activate(next);await show('generate');setSidebar(false)},'onchange');
let baseChange=0;
async function setBaseAsset({blob,format,name,resultId}){
  const owner=project,change=++baseChange;
  if(resultId&&owner.base?.resultId===resultId){await show('canvas');return}
  const parsed=await decoded(blob,format);
  const preview=resultId?blob:await png(parsed.image);
  if(project!==owner||change!==baseChange)return;
  const previous={base:owner.base,edits:owner.edits,settings:copy(owner.settings)};
  const priorMain=owner.generationMain;
  const version=owner.base?{id:id(),name:'更换底板前 · '+owner.base.name,date:now(),...previous}:null;
  if(version)owner.versions.unshift(version);
  const {width,height}=parsed.image;
  owner.base={blob,kind:format,name,preview,width,height,resultId,layerCount:leaves(parsed.doc?.children).length};
  if(resultId)owner.generationMain=owner.base;
  owner.edits=[];owner.settings.editRegions=[];owner.settings.protectRegions=[];owner.settings.title='';
  try{await persist(owner)}catch(error){
    Object.assign(owner,previous);owner.generationMain=priorMain;
    if(version)owner.versions=owner.versions.filter(entry=>entry.id!==version.id);
    throw error;
  }
  if(project!==owner||change!==baseChange)return;
  base=parsed;undo=[];redo=[];layerId=nativePath=null;zoomFactor=null;resetRefineSelection();setTool('select');$('canvas-zoom').value='fit';
  if(resultId){sourceId='cell:'+resultId;await show('canvas');say(version?'已设为主图，原画布已保存到版本':'已设为主图');return}
  await selectSource(sourceId);render();say('底板已固定');
}
function generationMain(owner=project){return owner.generationMain||owner.base}
function renderMainPreview(preview,info,main,layerCount=main?.layerCount||0){
  preview.replaceChildren();
  if(main){const img=image(main.preview);img.alt=main.name;preview.append(img)}
  else preview.append(node('div','导入图片或 PSD','empty'));
  info.textContent=main?`${main.name} · ${main.width} × ${main.height} px${layerCount?` · ${layerCount} 个原有图层`:''}`:'';
}
function refreshGenerationMain(){
  const main=generationMain();
  const layerCount=main?.layerCount??(main===project.base?leaves(base?.doc?.children).length:0);
  renderMainPreview($('base-preview'),$('base-info'),main,layerCount);
}
async function prepareMain(file){
  const format=kind(file),parsed=await decoded(file,format);
  const {width,height}=parsed.image;
  return {blob:file,kind:format,name:file.name,preview:await png(parsed.image),width,height,layerCount:leaves(parsed.doc?.children).length};
}
function transferFiles(transfer){
  if(!transfer)return [];
  if(transfer.files.length)return [...transfer.files];
  return [...transfer.items].filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter(Boolean);
}
function bindImageImport(area,input,label,receive,{main=false}={}){
  area.classList.add('image-import-zone');
  area.tabIndex=0;area.setAttribute('role','group');area.setAttribute('aria-label',label);
  area.append(node('p','拖入文件，或点击区域后按 Ctrl / Cmd + V','image-import-hint'));
  area.addEventListener('click',e=>{
    if(!e.target.closest('button,label,input,select,textarea,a'))area.focus({preventScroll:true});
  });
  const load=guard(async files=>{
    if(!files.length)return;
    if(main&&files.length!==1)throw Error('主图每次只能导入一张');
    if(files.some(file=>!(/^image\/(?:png|jpe?g|webp)$/i.test(file.type)||/\.(?:png|jpe?g|webp)$/i.test(file.name)||(main&&kind(file)==='psd')))){
      throw Error(main?'请选择 PNG、JPG、WebP 或 PSD':'参考图支持 PNG、JPG 和 WebP');
    }
    await receive(files);
  });
  input.onchange=()=>{
    const files=[...input.files];input.value='';return load(files);
  };
  area.addEventListener('dragover',e=>{
    if(!e.dataTransfer?.types.includes('Files'))return;
    e.preventDefault();e.dataTransfer.dropEffect='copy';area.classList.add('is-drag-over');
  });
  area.addEventListener('dragleave',e=>{
    if(!area.contains(e.relatedTarget))area.classList.remove('is-drag-over');
  });
  area.addEventListener('drop',e=>{
    area.classList.remove('is-drag-over');
    const files=transferFiles(e.dataTransfer);
    if(!files.length)return;
    e.preventDefault();load(files);
  });
  area.addEventListener('paste',e=>{
    if(e.target.closest('input,textarea,[contenteditable]'))return;
    const files=transferFiles(e.clipboardData);
    if(!files.length)return;
    e.preventDefault();load(files);
  });
}
const mainInput=$('import-base');
bindImageImport(mainInput.closest('.generation-main'),mainInput,'任务 A 主图',async ([file])=>{
  const owner=project;
  const main=await prepareMain(file);
  if(owner!==project||owner.deletedAt)return;
  owner.generationMain=main;await persist(owner);
  if(owner===project&&page==='generate'){renderGeneration();say('已选择本轮生图主图')}
},{main:true});
async function continueWithMain(main=generationMain()){
  if(!base){
    if(!main)throw Error('先选择一张主图');
    await setBaseAsset({blob:main.blob,format:main.kind,name:main.name});
  }
  await show('canvas');
}
bind('go-canvas',()=>continueWithMain());

function chosenReferences(owner=project){
  const keys=owner.settings.referenceIds;
  return keys===undefined?owner.refs:owner.refs.filter(ref=>keys.includes(ref.id));
}
function numberReferences(holder,refs){
  let next=Math.max(holder.nextRefNumber||1,...refs.map(ref=>(ref.number||0)+1));
  for(const ref of refs)if(!ref.number)ref.number=next++;
  const changed=holder.nextRefNumber!==next;
  holder.nextRefNumber=next;return changed;
}
function referenceCards(container,summary,refs,isSelected,onToggle,onRemove){
  const total=refs.filter(isSelected).length;
  summary.textContent=refs.length?`已选 ${total} / ${refs.length} 张 · 提示词可用参考图编号`:'可按编号在提示词中指定参考用途。';
  container.replaceChildren(...refs.map(ref=>{
    const card=node('div','','reference-item'),label=node('label'),check=node('input');
    check.type='checkbox';check.checked=isSelected(ref);check.setAttribute('aria-label',ref.name);
    check.onchange=()=>{
      const index=refs.indexOf(ref);
      onToggle(ref,check.checked);
      container.querySelectorAll('input')[index]?.focus({preventScroll:true});
    };
    const remove=button('×',()=>onRemove(ref));remove.className='reference-remove';remove.setAttribute('aria-label','移除参考图 '+ref.name);
    label.title=`参考图${ref.number} · ${ref.name}`;
    label.append(image(ref.blob),check,node('span',ref.name));
    card.append(label,node('strong','参考图'+ref.number,'reference-number'),remove);return card;
  }));
}
async function prepareReferences(files){
  return Promise.all(files.map(async file=>{
    const decoded=await bitmap(file);decoded.close?.();
    return {id:id(),name:file.name,blob:file};
  }));
}
const generationReferenceInput=$('generation-reference-upload');
bindImageImport(generationReferenceInput.closest('.generation-reference-section'),generationReferenceInput,'任务 A 参考图',async files=>{
  const owner=project;
  const prepared=await prepareReferences(files);
  if(owner.deletedAt)return;
  if(owner.refs.length+files.length>8)throw Error('每个项目最多 8 张风格参考');
  const selected=chosenReferences(owner).map(ref=>ref.id);
  owner.refs.push(...prepared);
  numberReferences(owner.settings,owner.refs);
  owner.settings.referenceIds=[...selected,...prepared.map(ref=>ref.id)];
  await persist(owner);if(owner===project&&page==='generate')renderReferencePicker();
});
function renderReferencePicker(){
  const chosen=new Set(chosenReferences().map(ref=>ref.id));
  if(numberReferences(project.settings,project.refs))persistSoon();
  referenceCards($('generation-references'),$('reference-summary'),project.refs,ref=>chosen.has(ref.id),(ref,enabled)=>{
    if(enabled)chosen.add(ref.id);else chosen.delete(ref.id);
    project.settings.referenceIds=[...chosen];persistSoon();renderReferencePicker();
  },ref=>{
    project.refs=project.refs.filter(item=>item.id!==ref.id);
    if(project.settings.referenceIds)project.settings.referenceIds=project.settings.referenceIds.filter(key=>key!==ref.id);
    persistSoon();renderReferencePicker();
  });
}
let startingGeneration=false;
$('prompt').oninput=e=>{project.settings.prompt=e.target.value;persistSoon()};
$('output-count').oninput=e=>{project.settings.count=Number(e.target.value);persistSoon()};
const generationPresets=[
  ['基础模板','修改范围：【要修改的控件、角色或背景】\n目标效果：【期望的风格、材质和配色】\n参考图用法：【参考哪张图的哪些特点】\n保留内容：原有布局、功能、标题、文案和数字。'],
  ['更换风格','将界面美术改成【目标风格】。修改范围为【背景、角色、道具或控件】，从轮廓、材质和线条体现新风格，保留原有布局、功能、文案和数字。'],
  ['重做 UI','重新设计【要调整的按钮、图标或面板】，更新边框、底板、图标和材质。保留原位置、尺寸、功能层级和文案，确保实机界面文字清晰。'],
  ['替换美术素材','将【原素材】换成【新素材】，使造型和材质明显变化。保留界面布局、控件、文字和其它未指定区域。'],
  ['指定参考用法','参考【参考图编号或文件名】的【配色、材质、线条、图标造型或其它特征】，用于主图中的【目标元素】。'],
];
const promptShortcutKey='art-canvas-custom-prompt-shortcuts',promptShortcutLimit=10;
const shortcutFields=new WeakMap();
function readPromptShortcuts(){
  try{
    const items=JSON.parse(localStorage.getItem(promptShortcutKey)||'[]');
    if(Array.isArray(items))return items.filter(item=>item&&typeof item.id==='string'&&typeof item.label==='string'&&typeof item.text==='string').slice(0,promptShortcutLimit);
  }catch{}
  return [];
}
let promptShortcuts=readPromptShortcuts(),editingShortcut=null;
function insertGenerationShortcut(field,template){
      const existing=field.value.indexOf(template);
      let start=existing;
      if(existing<0){
        const prefix=!field.value.trim()||field.value.endsWith('\n\n')?'':field.value.endsWith('\n')?'\n':'\n\n';
        start=field.value.length+prefix.length;
        field.value+=prefix+template;
        field.dispatchEvent(new Event('input',{bubbles:true}));
      }
      const slot=/【[^】]+】/.exec(template);
      field.focus({preventScroll:true});
      if(slot)field.setSelectionRange(start+slot.index,start+slot.index+slot[0].length);
      else field.setSelectionRange(start+template.length,start+template.length);
}
function refreshPromptShortcutGroup(group){
  const field=shortcutFields.get(group);
  const custom=group.querySelector('.custom-prompt-buttons'),actions=group.querySelector('.prompt-shortcut-actions');
  custom.hidden=!promptShortcuts.length;
  custom.replaceChildren(...promptShortcuts.map(item=>{
    const control=button(item.label,()=>insertGenerationShortcut(field,item.text));
    control.title=item.text;return control;
  }));
  const saveButton=actions.querySelector('.save-prompt-shortcut'),editButton=actions.querySelector('.edit-prompt-shortcut');
  saveButton.disabled=promptShortcuts.length>=promptShortcutLimit;
  saveButton.title=saveButton.disabled?'已保存 10 个快捷项，可编辑或删除后再添加':'保存当前提示词';
  editButton.disabled=!promptShortcuts.length;
  actions.querySelector('.prompt-shortcut-total').textContent=`${promptShortcuts.length}/${promptShortcutLimit}`;
}
function generationPromptShortcuts(field){
  const group=node('div','','prompt-shortcuts generation-shortcuts'),head=node('div','','prompt-shortcuts-heading');
  const options=node('div','','button-row'),custom=node('div','','button-row custom-prompt-buttons');
  const actions=node('div','','button-row prompt-shortcut-actions');
  options.setAttribute('role','group');options.setAttribute('aria-label','生图提示词快捷输入');
  custom.setAttribute('role','group');custom.setAttribute('aria-label','自定义快捷输入');
  const add=button('保存当前提示词',()=>openPromptShortcutDialog(field));
  const edit=button('编辑按钮',()=>openPromptShortcutDialog());add.className='save-prompt-shortcut';edit.className='edit-prompt-shortcut';
  actions.append(node('span','','meta prompt-shortcut-total'),add,edit);
  head.append(node('span','快捷输入'),actions);group.append(head,options,custom);
  for(const [label,template] of generationPresets){
    const control=button(label,()=>insertGenerationShortcut(field,template));
    control.title=template;options.append(control);
  }
  shortcutFields.set(group,field);refreshPromptShortcutGroup(group);
  return group;
}
function updatePromptShortcuts(next){
  localStorage.setItem(promptShortcutKey,JSON.stringify(next));promptShortcuts=next;
  document.querySelectorAll('.generation-shortcuts').forEach(refreshPromptShortcutGroup);
}
function editPromptShortcut(id){
  const item=promptShortcuts.find(entry=>entry.id===id);if(!item)return;
  editingShortcut=item.id;
  $('prompt-shortcut-name').value=item.label;$('prompt-shortcut-text').value=item.text;
  $('delete-prompt-shortcut').textContent='删除快捷项';
}
function openPromptShortcutDialog(field){
  const fresh=Boolean(field);
  if(fresh&&promptShortcuts.length>=promptShortcutLimit)return;
  if(fresh&&!field.value.trim()){say('请先填写要保存的提示词');field.focus();return}
  if(!fresh&&!promptShortcuts.length)return;
  $('prompt-shortcut-heading').textContent=fresh?'保存提示词快捷项':'编辑快捷按钮';
  $('prompt-shortcut-picker').hidden=fresh;$('delete-prompt-shortcut').hidden=fresh;
  if(fresh){
    editingShortcut=null;
    $('prompt-shortcut-name').value='';$('prompt-shortcut-text').value=field.value.trim();
  }else{
    const select=$('prompt-shortcut-select');
    select.replaceChildren(...promptShortcuts.map(item=>new Option(item.label,item.id)));
    editPromptShortcut(select.value);
  }
  $('prompt-shortcut-dialog').showModal();$('prompt-shortcut-name').focus();$('prompt-shortcut-name').select();
}
bind('prompt-shortcut-select',e=>editPromptShortcut(e.target.value),'onchange');
bind('prompt-shortcut-form',e=>{
  e.preventDefault();
  const name=$('prompt-shortcut-name'),text=$('prompt-shortcut-text'),label=name.value.trim(),content=text.value.trim();
  if(!label||!content){say('请输入按钮名称和提示词');(!label?name:text).focus();return}
  if(!editingShortcut&&promptShortcuts.length>=promptShortcutLimit)throw Error('最多保存 10 个快捷项');
  const item={id:editingShortcut||id(),label,text:content};
  updatePromptShortcuts(editingShortcut?promptShortcuts.map(previous=>previous.id===item.id?item:previous):[...promptShortcuts,item]);
  $('prompt-shortcut-dialog').close();say('提示词快捷项已保存');
},'onsubmit');
bind('delete-prompt-shortcut',()=>{
  if(!editingShortcut)return;
  const control=$('delete-prompt-shortcut');
  if(control.textContent!=='确认删除'){control.textContent='确认删除';return}
  updatePromptShortcuts(promptShortcuts.filter(item=>item.id!==editingShortcut));
  $('prompt-shortcut-dialog').close();say('已删除提示词快捷项');
});
$('prompt').closest('label').after(generationPromptShortcuts($('prompt')));
const generationTasks=owner=>owner.generationTasks||[];
const taskLetter=index=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[index];
const taskTone=index=>String(index%4);
let generationNavOwner=null,generationNavTarget='generation-task-0';
function setNavLocation(nav,target){
  for(const control of nav.querySelectorAll('button')){
    if(control.getAttribute('aria-controls')===target)control.setAttribute('aria-current','location');
    else control.removeAttribute('aria-current');
  }
}
function setGenerationNav(target){generationNavTarget=target;setNavLocation($('generation-nav'),target)}
function jumpGenerationNav(target){
  const section=$(target);if(!section)return;
  setGenerationNav(target);
  section.scrollIntoView({block:'start'});
}
bind('generation-results-nav',()=>jumpGenerationNav('generation-results'));
const workspaceNavs=[...document.querySelectorAll('.workspace-nav')],appHeader=document.querySelector('.top');
function syncWorkspaceNavSize(){
  for(const nav of workspaceNavs){
    nav.parentElement.style.setProperty('--workspace-header-height',appHeader.offsetHeight+'px');
    if(nav.offsetHeight)nav.parentElement.style.setProperty('--workspace-nav-height',nav.offsetHeight+'px');
  }
}
const workspaceNavObserver=new ResizeObserver(syncWorkspaceNavSize);
workspaceNavObserver.observe(appHeader);
for(const nav of workspaceNavs)workspaceNavObserver.observe(nav);
function jumpCanvasNav(target){
  const section=$(target);
  if(!section||section.hidden)return;
  setNavLocation($('canvas-nav'),target);
  syncWorkspaceNavSize();section.scrollIntoView({block:'start'});
}
for(const control of $('canvas-nav').querySelectorAll('button')){
  control.onclick=()=>jumpCanvasNav(control.getAttribute('aria-controls'));
}
function renderGenerationNav(){
  if(generationNavOwner!==project){generationNavOwner=project;generationNavTarget='generation-task-0'}
  const buttons=Array.from({length:generationTasks(project).length+1},(_,index)=>{
    const target='generation-task-'+index;
    const link=button('任务 '+taskLetter(index),()=>jumpGenerationNav(target));
    link.setAttribute('aria-controls',target);link.dataset.taskTone=taskTone(index);return link;
  });
  $('generation-task-nav').replaceChildren(...buttons);
  setGenerationNav($(generationNavTarget)?generationNavTarget:'generation-task-0');
  syncWorkspaceNavSize();
}
bind('add-generation-task',()=>{
  const tasks=generationTasks(project);
  if(tasks.length>=25)throw Error('每批最多 26 项任务');
  project.generationTasks=[...tasks,{prompt:'',count:1,refs:[]}];
  persistSoon();renderGenerationTasks();
  const card=$('generation-tasks').lastElementChild;
  jumpGenerationNav(card.id);card.querySelector('textarea').focus({preventScroll:true});
});
function renderGenerationTasks(){
  const owner=project,tasks=generationTasks(owner),sharedMain=generationMain(owner),canSubmit=!localModelOnly&&!startingGeneration;
  $('generate-task-a').disabled=!sharedMain||!canSubmit;
  const batch=$('generate-now');
  batch.hidden=!tasks.length;batch.disabled=!sharedMain||!canSubmit||!tasks.length;
  batch.title=localModelOnly?'生图使用主机本机入口':'';
  $('generation-tasks').replaceChildren(...tasks.map((task,index)=>{
    const card=node('section','','card generation-card generation-task'),head=node('div','','section-head');
    card.id='generation-task-'+(index+1);card.dataset.taskTone=taskTone(index+1);
    const actions=node('div','','button-row generation-task-actions');
    const start=button('开始生图',()=>startGeneration(index+1));
    start.className='primary';start.disabled=!(task.main||sharedMain)||!canSubmit;
    start.setAttribute('aria-label','任务 '+taskLetter(index+1)+' 开始生图');
    actions.append(button('移除任务',()=>{
      owner.generationTasks=generationTasks(owner).filter(item=>item!==task);persistSoon();renderGenerationTasks();
    }),start);
    head.append(node('h3','任务 '+taskLetter(index+1),'generation-task-label'),actions);
    const inputs=node('div','','generation-inputs'),mainColumn=node('div','','generation-main'),mainHead=node('div','','section-head');
    const main=button('选择主图',()=>mainFile.click());
    const mainFile=node('input');mainFile.type='file';mainFile.accept='.psd,image/png,image/jpeg,image/webp';mainFile.hidden=true;
    mainHead.append(node('h2','主图'),main,mainFile);
    const preview=node('div','','base-preview'),info=node('p','','meta');
    renderMainPreview(preview,info,task.main||sharedMain);
    const source=node('div','','button-row generation-main-source');
    source.append(node('span',task.main?'独立主图':'共用任务 A 的主图','meta'));
    if(task.main)source.append(button('改回共用主图',()=>{delete task.main;persistSoon();renderGenerationTasks()}));
    mainColumn.append(mainHead,preview,info,source);
    bindImageImport(mainColumn,mainFile,'任务 '+taskLetter(index+1)+' 主图',async ([file])=>{
      const prepared=await prepareMain(file);
      if(owner.deletedAt||!generationTasks(owner).includes(task))return;
      task.main=prepared;await persist(owner);
      if(owner===project&&page==='generate'){
        const focused=mainColumn===document.activeElement;
        renderGenerationTasks();
        if(focused)$(card.id)?.querySelector('.generation-main').focus({preventScroll:true});
      }
    },{main:true});
    const brief=node('div','','generation-brief'),label=node('label','提示词','prompt-label'),prompt=node('textarea');
    prompt.rows=6;prompt.placeholder=$('prompt').placeholder;prompt.value=task.prompt;prompt.oninput=()=>{task.prompt=prompt.value;persistSoon()};label.append(prompt);
    const countRow=node('div','','button-row generation-count'),countLabel=node('label','输出数量'),count=node('input');
    count.type='number';count.min=1;count.max=32;count.value=task.count;count.oninput=()=>{task.count=Number(count.value);persistSoon()};
    countLabel.append(count);countRow.append(countLabel);brief.append(label,generationPromptShortcuts(prompt),countRow);
    inputs.append(mainColumn,brief);
    const refs=node('div','','generation-reference-section'),refsHead=node('div','','section-head'),refsTitle=node('div');
    const summary=node('p','','meta'),grid=node('div','','generation-references');
    refsTitle.append(node('h2','参考图'),summary);
    const file=node('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.multiple=true;file.hidden=true;
    function renderRefs(){
      referenceCards(grid,summary,task.refs,ref=>ref.enabled!==false,(ref,enabled)=>{
        ref.enabled=enabled;persistSoon();renderRefs();
      },ref=>{task.refs=task.refs.filter(item=>item!==ref);persistSoon();renderRefs()});
    }
    if(numberReferences(task,task.refs))persistSoon();
    refsHead.append(refsTitle,button('添加参考图',()=>file.click()),file);
    refs.append(refsHead,grid);renderRefs();
    bindImageImport(refs,file,'任务 '+taskLetter(index+1)+' 参考图',async files=>{
      const prepared=await prepareReferences(files);
      if(owner.deletedAt||!generationTasks(owner).includes(task))return;
      if(task.refs.length+prepared.length>8)throw Error('每项任务最多 8 张参考图');
      task.refs.push(...prepared);numberReferences(task,task.refs);
      await persist(owner);
      if(owner===project&&page==='generate'){
        if(refs.isConnected)renderRefs();else renderGenerationTasks();
      }
    });
    card.append(head,inputs,refs);return card;
  }));
  renderGenerationNav();
}
function renderGeneration(){
  const main=generationMain();
  refreshGenerationMain();renderReferencePicker();
  $('generation-source').textContent=project.base?`画布当前底板 · ${project.base.name}`:'选择生图输入，完成后再决定用哪张做画布底板。';
  $('go-canvas').disabled=!main&&!base;
  if(document.activeElement!==$('prompt'))$('prompt').value=project.settings.prompt||'';
  if(document.activeElement!==$('output-count'))$('output-count').value=project.settings.count??1;
  renderGenerationTasks();
  renderRuns();
}

let bridgeKey=null,modelStatus=null,pollBusy=false;
async function api(path,body,retry=true){
  if(localModelOnly)throw Error('生图与解析使用主机本机入口');
  await bridgeToken();
  const response=await fetch('/api/codex/'+path,{method:body===undefined?'GET':'POST',headers:{'X-PSD-Bridge-Key':bridgeKey,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  if(response.status===403&&retry){bridgeKey=null;modelStatus=null;return api(path,body,false)}
  if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||`生图服务返回 ${response.status}`)}
  return response;
}
async function connect(){
  if(modelStatus)return;
  const info=await(await api('connect',{})).json();
  if(info.loggedIn && !info.modelAvailable)throw Error('当前账号无法使用固定模型 '+info.selectedModel+'，请检查账号权限和 CLI 版本。');
  if(!info.loggedIn||!info.imageGeneration)throw Error('本机 Codex 尚未启用可用的生图账号或模型');
  modelStatus=info;
}
const terminal=new Set(['completed','failed','cancelled','interrupted']);
const jobStates={queued:'排队',running:'生成中',failed:'失败',cancelled:'取消',interrupted:'中断',completed:'已生成',draft:'待提交'};
const putting=new WeakSet();
const distinctVariant='以本任务之前的成图作对照，在这次允许改动的范围内，明显改变主体轮廓、造型结构与材质细节，至少让其中两项一眼可辨。参考图表达的设计意图仍需保留。只换颜色、表情、局部饰品或微调光影不算新方案。保留主图中锁定的布局、文字和非目标区域。';
function nextCandidate(run){return run.cells.find(cell=>!cell.result)}
async function inputImage(blob,area){
  if(!area)return blob;
  const {image}=await decoded(blob),{x,y,w,h}=area,c=canvas(w,h);
  c.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h);
  return png(c);
}
async function refineReferences(run,input){
  const {underlay,overlay}=run.replacementGuide||{};
  const refs=[];
  for(const [name,referenceKind,blob] of [['替换前底板','refine-underlay',underlay],['新素材位置层','refine-overlay',overlay]]){
    if(!blob)continue;
    const input=await inputImage(blob,run.area);
    if(input.size<=16*1024*1024)refs.push({name,referenceKind,png:await dataURL(input)});
  }
  if(run.refineRound>1||run.settings.editRegions?.some(region=>region.points)){
    const {image}=await decoded(input),guide=canvas(image.width,image.height),ctx=guide.getContext('2d');
    ctx.drawImage(image,0,0);
    const scale=Math.max(12,Math.round(Math.min(image.width,image.height)*.03));
    ctx.strokeStyle='#0073ff';ctx.lineWidth=Math.max(2,Math.round(scale/6));
    ctx.font=`bold ${scale}px sans-serif`;ctx.textBaseline='middle';ctx.textAlign='center';
    for(const [index,{x,y,w,h,points}] of localRegions(run.settings.editRegions,run.area).entries()){
      if(points){tracePolygon(ctx,points);ctx.stroke()}else ctx.strokeRect(x,y,w,h);
      const left=Math.min(x,Math.max(0,guide.width-2*scale)),top=Math.min(y,Math.max(0,guide.height-scale));
      ctx.fillStyle='#005ac9';ctx.fillRect(left,top,2*scale,scale);
      ctx.fillStyle='#fff';ctx.fillText(String(index+1),left+scale,top+scale/2);
    }
    const marked=await png(guide);
    if(marked.size<=16*1024*1024)refs.push({name:'编号选区参考',referenceKind:'refine-selection',png:await dataURL(marked)});
  }
  for(const ref of run.refineRefs||[]){
    refs.push({name:`参考图${ref.number} · ${ref.name}`,referenceKind:'refine-user-style',png:await dataURL(ref.blob)});
  }
  return refs;
}
async function generationInput(before,area){
  const input=await inputImage(before,area),preview=await dataURL(input);
  const digest=await crypto.subtle.digest('SHA-256',await before.arrayBuffer());
  const baseHash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  return {input,preview,baseHash};
}
async function submit(owner,run,requested=run.cells){
  if(putting.has(run))return;
  putting.add(run);
  const eligible=cell=>cell&&!cell.result&&(!cell.bridge||terminal.has(cell.state));
  const cells=(run.sequential?[nextCandidate(run)]:requested).filter(eligible);
  let sharedInput,sharedReferences,submitting=cells[0];
  try{
    await connect();
    for(const cell of cells){
      if(owner.deletedAt)return;
      submitting=cell;
      const before=cell.main?.preview||run.before;
      const {input,preview,baseHash}=run.refine?(sharedInput??=await generationInput(before,run.area)):await generationInput(before,run.area);
      const references=run.refine?(sharedReferences??=await refineReferences(run,input)):await Promise.all((cell.references||(cell.reference?[cell.reference]:[])).map(async ref=>({name:ref.number?`参考图${ref.number} · ${ref.name}`:ref.name,focus:ref.focus||'',png:await dataURL(ref.blob)})));
      const prior=run.sequential&&run.cells.find(item=>item.task===cell.task&&item.variation===cell.variation-1)?.result;
      if(prior&&prior.size<=16*1024*1024)references.push({name:'同任务上一张候选',referenceKind:'variant-contrast',png:await dataURL(prior)});
      const lassoNote=run.refine&&run.settings.editRegions?.some(region=>region.points)?'\n带编号的套索蓝线是实际修补边界，对应矩形坐标只用于定位。只修改轮廓内要修的像素，避免让文字或控件跨出轮廓。':'';
      const numberedRefs=run.refine?[]:references.flatMap((ref,index)=>/^参考图\d+ · /.test(ref.name)?[`第 ${index+2} 张输入图片对应「${ref.name}」`]:[]);
      const repairRefs=references.flatMap((ref,index)=>ref.referenceKind==='refine-user-style'?[`第 ${index+2} 张输入图片对应「${ref.name}」`]:[]);
      const referenceNote=numberedRefs.length?'\n界面参考图编号与附件顺序的对应关系：'+numberedRefs.join('；')+'。':'';
      const repairNote=repairRefs.length?'\n精修参考：'+repairRefs.join('；')+'。按用户指定用途参考这些图片的局部颜色、纹理和造型，保留当前画布布局和非目标内容。':'';
      const batchNote=run.refine&&run.cells.length>1?`\n这是本轮第 ${cell.variant} 张方案，独立完成同一精修要求，保留指定位置、大小、配色和文案。`:'';
      const prompt=(cell.prompt??run.settings.prompt)+(run.refine?lassoNote+repairNote+batchNote:referenceNote+'\n变体 '+(cell.variation||cell.variant)+(cell.variation>1?'。'+distinctVariant:'。'));
      const response=await api('jobs',{clientJobId:cell.id,projectId:owner.id,baseHash,preview,scope:'concept',designMode:run.refine?'composition-refine':'scoped-edit',followup:run.refineRound>1,style:cell.name.slice(0,180),editScope:run.settings.scope,styleStrength:run.settings.strength,focusMode:run.area?'region':'full',gameTitle:run.settings.title,prompt,editRegions:localRegions(run.settings.editRegions,run.area),protectRegions:localRegions(run.settings.protectRegions,run.area),targets:[],references});
      const job=await response.json();cell.bridge=job.id;cell.state=job.state;cell.error='';cell.checked=now();
      await persist(owner);refreshRuns(owner);
    }
  }catch(error){
    if((run.sequential||run.refine)&&submitting&&!submitting.result){
      submitting.state='failed';submitting.error=error.message;submitting.checked=now();
      await persist(owner);refreshRuns(owner);
    }
    throw error;
  }finally{putting.delete(run)}
}
function runActions(owner,run,cells=run.cells){
  const actions=node('div','','button-row run-actions');
  if(localModelOnly||run.sample||run.inputOnly)return actions;
  const next=nextCandidate(run);
  const retry=run.sequential?next&&(run.paused||terminal.has(next.state)):cells.some(c=>!c.result&&(!c.bridge||terminal.has(c.state)));
  if(retry)actions.append(button('提交／重试',async()=>{run.paused=false;await submit(owner,run,cells)}));
  if(cells.some(c=>c.bridge&&!terminal.has(c.state)))actions.append(button('取消',async()=>{
    if(run.sequential){run.paused=true;await persist(owner)}
    for(const cell of cells.filter(c=>c.bridge&&!terminal.has(c.state))){const result=await(await api(`jobs/${cell.bridge}/cancel`,{})).json();cell.state=result.state;cell.checked=now()}
    await persist(owner);refreshRuns(owner);
  }));
  return actions;
}
function refreshRuns(owner){
  if(page==='finished'){updateFinishedProject(owner);return}
  if(owner!==project)return;
  if(page==='generate')renderRuns();
  if(page==='canvas'){renderSources();renderRefineGallery()}
}
async function beginGeneration(selected){
  const owner=project,main=generationMain(owner);
  const defaultPrompt='沿用主图的布局与文案，在指定参考范围内做界面视觉变体。';
  const tasks=[{main,prompt:owner.settings.prompt,count:owner.settings.count??1,refs:chosenReferences(owner)},...generationTasks(owner)]
    .map((entry,task)=>({...entry,task,main:entry.main||main}))
    .filter(entry=>selected===undefined||entry.task===selected);
  if(!tasks.length)return;
  for(const entry of tasks){
    if(!entry.main)throw Error('请为任务 '+taskLetter(entry.task)+' 选择主图');
    if(!Number.isInteger(entry.count)||entry.count<1||entry.count>32)throw Error('任务 '+taskLetter(entry.task)+' 的输出数量须为 1–32 的整数');
  }
  const settings={scope:'directed',strength:'balanced',title:'',prompt:defaultPrompt,editRegions:[],protectRegions:[]};
  const input=tasks[0].main;
  const run={id:id(),before:input.preview,main:input,created:now(),settings,sequential:true,cells:[]};
  for(let variation=1;variation<=Math.max(...tasks.map(task=>task.count));variation++){
    for(const entry of tasks){
      if(variation>entry.count)continue;
      const {task}=entry;
      const name=taskLetter(task)+variation;
      run.cells.push({id:id(),name,task,variation,main:entry.main,prompt:entry.prompt?.trim()||defaultPrompt,references:entry.refs.filter(ref=>ref.enabled!==false),state:'draft'});
    }
  }
  owner.runs.unshift(run);await persist(owner);
  if(owner===project&&page==='generate'){renderRuns();jumpGenerationNav('generation-results')}
  await submit(owner,run);
}
async function startGeneration(selected){
  if(startingGeneration||localModelOnly)return;
  startingGeneration=true;renderGeneration();
  try{await beginGeneration(selected)}finally{startingGeneration=false;if(page==='generate')renderGeneration()}
}
bind('generate-now',()=>startGeneration());
bind('generate-task-a',()=>startGeneration(0));
function generationProgress(run){
  const unfinished=run.cells.filter(cell=>!cell.result);
  const ready=run.cells.length-unfinished.length;
  const current=unfinished.find(cell=>cell.state==='running')
    ||unfinished.find(cell=>cell.state==='completed'||cell.state==='queued')||unfinished[0];
  const state=current?.state||'completed';
  const running=['draft','queued','running','completed'].includes(state);
  const labels={draft:'待提交',queued:'排队中',running:'生成中',completed:'收录中',failed:'生成失败',cancelled:'已取消',interrupted:'已中断'};
  let label=current?labels[state]||state:'已完成';
  if(current&&current.name)label+=` · ${current.name}`;

  const lastCheck=Math.max(0,...run.cells.map(cell=>cell.checked||0));
  const clock=current&&running?now():lastCheck;
  return {
    ready,state,label,lastCheck,
    elapsed:clock>=run.created?clock-run.created:null,
    error:current&&!running?current.error:'',
  };
}
function progressDuration(milliseconds){
  const seconds=Math.floor(milliseconds/1000);
  const minutes=Math.floor(seconds/60);
  return minutes?`${minutes} 分 ${seconds%60} 秒`:`${seconds} 秒`;
}
function updateGenerationProgress(section,run){
  const {ready,state,label,lastCheck,elapsed,error}=generationProgress(run);
  const count=`${ready} / ${run.cells.length} 张`;
  const bar=section.querySelector('progress');
  section.dataset.state=state;
  section.querySelector('.run-progress-state').textContent=label;
  section.querySelector('.run-progress-count').textContent=count;
  bar.max=run.cells.length;bar.value=ready;
  bar.setAttribute('aria-valuetext',`已完成 ${count}`);
  section.querySelector('.run-progress-time').textContent=[
    elapsed===null?'':`耗时 ${progressDuration(elapsed)}`,
    lastCheck?`检查 ${new Date(lastCheck).toLocaleTimeString('zh-CN',{hour12:false})}`:'',
  ].filter(Boolean).join(' · ');
  const details=section.querySelector('.run-progress-error');
  details.hidden=!error;
  details.querySelector('p').textContent=error||'';
}
function renderGenerationProgress(run){
  const section=node('div','','run-progress');
  section.id='run-progress-'+run.id;
  const summary=node('div','','run-progress-summary');
  summary.append(node('span','','run-progress-state'),node('span','','run-progress-count'));
  const bar=node('progress');
  bar.setAttribute('aria-label','已完成图片数');
  const error=node('details','','run-progress-error');
  error.append(node('summary','查看错误'),node('p'));
  section.append(summary,bar,node('span','','run-progress-time'),error);
  updateGenerationProgress(section,run);
  return section;
}
function generationRuns(owner){
  return owner.runs.filter(run=>!run.refine&&!run.inputOnly);
}
function renderRuns(){
  if(!project)return;
  const el=$('runs');
  const scrolls=new Map([...el.querySelectorAll('[data-gallery]')].map(grid=>[grid.dataset.gallery,grid.scrollLeft]));
  el.replaceChildren();
  updateImageTrashButton('generation');
  const history=generationRuns(project).filter(run=>run.cells.some(cell=>!cell.removedAt));
  if(!history.length){el.append(node('p','暂无生成结果。','empty'));return}
  for(const run of history){
    const visible=run.cells.filter(cell=>!cell.removedAt);
    const panel=node('article','','card run task-row');
    const status=node('div','','task-status');
    const labels=node('div','','run-task-labels');
    const groups=[...new Set(visible.map(cell=>cell.task??0))];
    if(run.sample)labels.append(node('strong','风格范例'));
    else for(const task of groups){
      const tag=node('strong','任务 '+taskLetter(task),'run-task-label');
      tag.dataset.taskTone=taskTone(task);labels.append(tag);
    }
    status.append(labels);
    if(run.sample||run.external)status.append(node('span',`${run.cells.filter(cell=>cell.result).length}/${run.cells.length} 张`,'meta'));
    else status.append(renderGenerationProgress(run));
    status.append(node('span',new Date(run.created).toLocaleString(),'meta'));
    if(run.main)status.append(node('span',run.main.name,'task-main'));
    status.append(runActions(project,run));panel.append(status);
    const grid=node('div','','run-grid');grid.dataset.gallery=run.id;
    grid.tabIndex=0;grid.setAttribute('aria-label','任务结果，可横向滚动');
    for(const cell of visible){
      const card=node('article','','run-cell');
      if(!run.sample)card.dataset.taskTone=taskTone(cell.task??0);
      const tile=button('',()=>cell.result?openResult(cell.main?{...run,main:cell.main,before:cell.main.preview}:run,cell):say(`${jobStates[cell.state]||cell.state} · ${cell.error||cell.message||'暂无结果'}`));
      tile.className='run-preview';tile.title=cell.error||cell.name;
      tile.append(cell.result?image(cell.result):node('span',jobStates[cell.state]||cell.state,'pending'),node('span',cell.name));
      card.append(tile);
      if(cell.result){
        const current=project.base?.resultId===cell.id;
        const pick=button(current?'当前主图':'设为主图',()=>useResultAsBase(cell));
        pick.className='run-promote';pick.disabled=current;
        const actions=node('div','','run-cell-actions');
        actions.append(pick,imageRemoveButton(project,cell,'generation'));card.append(actions);
      }
      grid.append(card);
    }
    panel.append(grid);el.append(panel);grid.scrollLeft=scrolls.get(run.id)||0;
  }
}

const previousRefineAspectError='模型返回的比例与输入不符，未合入结果。可重试，局部精修也可重新框选。';
const checkedRefineFits=new WeakSet();
const maxRefineAspectDrift=.06;
function canRecoverRefine(run,cell){
  return run.refine&&cell.state==='failed'&&cell.error===previousRefineAspectError&&!checkedRefineFits.has(cell);
}
async function pollGeneration(owner){
  const active=owner.runs.flatMap(run=>run.cells.filter(c=>c.bridge&&!c.result&&(!terminal.has(c.state)||c.state==='completed'||canRecoverRefine(run,c))).map(cell=>[run,cell]));
  let changed=false;
  try{
    for(const [run,cell] of active){
      if(canRecoverRefine(run,cell))checkedRefineFits.add(cell);
      const job=await(await api(`jobs/${cell.bridge}`)).json();
      if(cell.bridge!==job.id||cell.state==='cancelled')continue;
      const message=job.events?.at(-1)?.message;
      if(cell.state!==job.state||cell.error!==job.error||cell.message!==message)changed=true;
      cell.state=job.state;cell.error=job.error;cell.message=message;cell.checked=now();
      if(job.outputs?.some(o=>o.targetId==='concept')){
        const raw=await(await api(`jobs/${cell.bridge}/images/concept.png`)).blob();
        const original=(await decoded(cell.main?.preview||run.before)).image,returned=await bitmap(raw);
        if(cell.bridge!==job.id||cell.state==='cancelled')continue;
        const {w,h}=run.area||{w:original.width,h:original.height};
        const ratio=(returned.width/returned.height)/(w/h);
        const ratioDrift=Math.max(ratio,1/ratio)-1;
        if(run.refine&&ratioDrift>maxRefineAspectDrift){
          cell.state='failed';
          cell.error=`模型返回的比例与输入不符（输入 ${w} × ${h}，返回 ${returned.width} × ${returned.height}），未合入。可重试或缩小圈选范围。`;
          changed=true;
          continue;
        }
        const result=await png(mergeGenerated(original,returned,run.area,run.settings.editRegions,run.settings.protectRegions,run.refine));
        if(cell.bridge!==job.id||cell.state==='cancelled')continue;
        cell.result=result;
        cell.width=original.width;cell.height=original.height;
        cell.state='completed';
        changed=true;
      }
    }
    if(active.length)await persist(owner);
    if(changed)refreshRuns(owner);
    else if(owner===project&&page==='generate'){
      for(const run of new Set(active.map(([run])=>run))){
        const section=$('run-progress-'+run.id);
        if(section)updateGenerationProgress(section,run);
      }
    }
    if(owner===project&&page==='canvas'&&!source&&sources().length){await selectSource('');toggleSource(true)}
  }catch(e){if(owner===project||page==='finished')say('生成状态暂时无法同步，将重试。'+e.message)}
  for(const run of owner.runs){
    if(!run.sequential||run.paused||nextCandidate(run)?.state!=='draft')continue;
    try{await submit(owner,run)}catch(e){if(owner===project)say(e.message)}
  }
}
async function poll(){
  if(pollBusy||localModelOnly)return;
  pollBusy=true;
  try{for(const owner of activeProjects())await pollGeneration(owner)}
  finally{pollBusy=false}
}
setInterval(poll,2200);
let viewed=null;
const resultViewport=$('result-viewport'),resultImage=$('result-image');
let resultScale=null,resultDrag=null;
const resultCenter=()=>({x:resultViewport.clientWidth/2,y:resultViewport.clientHeight/2});
function resultAnchor(point){
  const wrap=resultViewport.getBoundingClientRect(),image=resultImage.getBoundingClientRect();
  if(!image.width||!image.height)return null;
  return {point,u:(wrap.left+point.x-image.left)/image.width,v:(wrap.top+point.y-image.top)/image.height};
}
function fitResult(anchor){
  if(!resultViewport.clientWidth||!resultImage.naturalWidth)return;
  const fit=Math.min(resultViewport.clientWidth/resultImage.naturalWidth,resultViewport.clientHeight/resultImage.naturalHeight,1);
  const scale=resultScale??fit;
  resultImage.style.width=Math.max(1,resultImage.naturalWidth*scale)+'px';
  $('result-zoom-readout').textContent=Math.round(scale*100)+'%';
  if(anchor){
    const wrap=resultViewport.getBoundingClientRect(),image=resultImage.getBoundingClientRect();
    resultViewport.scrollLeft+=image.left+anchor.u*image.width-wrap.left-anchor.point.x;
    resultViewport.scrollTop+=image.top+anchor.v*image.height-wrap.top-anchor.point.y;
  }
}
function zoomResult(scale,point=resultCenter()){
  const anchor=resultAnchor(point);
  resultScale=scale===null?null:Math.min(12,Math.max(.02,scale));
  fitResult(resultScale===null?null:anchor);
  if(resultScale===null)resultViewport.scrollTo(0,0);
}
function currentResultScale(){return resultImage.clientWidth/Math.max(1,resultImage.naturalWidth)||1}
bind('result-zoom-in',()=>zoomResult(currentResultScale()*1.25));
bind('result-zoom-out',()=>zoomResult(currentResultScale()/1.25));
bind('result-zoom-fit',()=>zoomResult(null));
bind('result-zoom-original',()=>zoomResult(1));
new ResizeObserver(()=>fitResult()).observe(resultViewport);
resultViewport.addEventListener('wheel',e=>{
  if(!resultImage.naturalWidth)return;
  e.preventDefault();
  const wrap=resultViewport.getBoundingClientRect(),delta=e.deltaY*(e.deltaMode===1?16:1);
  zoomResult(currentResultScale()*Math.exp(-Math.max(-250,Math.min(250,delta))*.0025),{x:e.clientX-wrap.left,y:e.clientY-wrap.top});
},{passive:false});
resultViewport.onpointerdown=e=>{
  if(e.button!==0||resultDrag)return;
  resultDrag={id:e.pointerId,x:e.clientX+resultViewport.scrollLeft,y:e.clientY+resultViewport.scrollTop};
  resultViewport.setPointerCapture(e.pointerId);resultViewport.classList.add('is-grabbing');
};
resultViewport.onpointermove=e=>{
  if(resultDrag?.id!==e.pointerId)return;
  resultViewport.scrollTo(resultDrag.x-e.clientX,resultDrag.y-e.clientY);
};
resultViewport.onlostpointercapture=()=>{resultDrag=null;resultViewport.classList.remove('is-grabbing')};
resultViewport.onkeydown=e=>{
  const change={'+':()=>zoomResult(currentResultScale()*1.25),'=':()=>zoomResult(currentResultScale()*1.25),'-':()=>zoomResult(currentResultScale()/1.25),'0':()=>zoomResult(null)}[e.key];
  if(change){e.preventDefault();change()}
};
function displayResult(before){
  const next=url(before?viewed.run.before:viewed.cell.result);
  if(resultImage.src!==next){
    const anchor=resultScale===null?null:resultAnchor(resultCenter());
    resultImage.onload=()=>fitResult(anchor);
    resultImage.src=next;
  }
  $('result-before').setAttribute('aria-pressed',String(before));
  $('result-after').setAttribute('aria-pressed',String(!before));
}
function openResult(run,cell,owner=project){
  resultScale=null;
  viewed={run,cell,owner};$('result-name').textContent=cell.name;displayResult(false);
  $('result-before').hidden=!!(run.inputOnly||run.sample);$('result-after').hidden=!!(run.inputOnly||run.sample);$('result-use').hidden=!!run.finalOnly;
  $('result-use').textContent=base?'沿用画布底板，作为来源':'沿用主图，作为来源';
  $('result-main').hidden=!!run.finalOnly&&!run.draft;
  $('delete-finished-image').hidden=!run.finalOnly||!!run.draft;
  $('result-main').disabled=project.base?.resultId===cell.id;
  $('result-main').textContent=$('result-main').disabled?'当前主图':'设为主图';
  renderAnalysis();$('result-dialog').showModal();zoomResult(null);
}
bind('result-before',()=>displayResult(true));
bind('result-after',()=>displayResult(false));
bind('result-download',()=>download(viewed.cell.result,viewed.cell.name+'.png'));
async function useResultAsBase(cell){
  if(!cell?.result||!cell.id)return;
  await setBaseAsset({blob:cell.result,format:'image',name:cell.name,resultId:cell.id});
  if($('result-dialog').open)$('result-dialog').close();
}
bind('result-main',()=>useResultAsBase(viewed?.cell));
bind('result-use',async()=>{
  const {cell,run}=viewed;
  $('result-dialog').close();sourceId='cell:'+cell.id;
  await continueWithMain(run.main||generationMain());
  toggleSource(true);
});
async function bridgeToken(){
  if(!bridgeKey){
    const hello=await(await fetch('/api/codex/hello')).json();bridgeKey=hello.key;
    if(!bridgeKey)throw Error('本机服务不可用');
  }
  return bridgeKey;
}
async function analysisRequest(path='',blob,retry=true){
  if(localModelOnly)throw Error('生图与解析使用主机本机入口');
  const response=await fetch('/api/decompositions'+path,{method:blob?'POST':'GET',headers:{'X-PSD-Bridge-Key':await bridgeToken(),...(blob?{'Content-Type':'image/png'}:{})},body:blob});
  if(response.status===403&&retry){bridgeKey=null;return analysisRequest(path,blob,false)}
  if(!response.ok){const data=await response.json().catch(()=>({}));const error=Error(data.error||`解析请求失败（${response.status}）`);error.status=response.status;throw error}
  return response;
}
const parsingCells=new WeakSet();
let analysisBusy=false;
function renderAnalysis(){
  const cell=viewed?.cell,active=!!cell?.id&&!!viewed.run?.finalOnly&&!viewed.run.draft;
  $('parse-controls').hidden=!active;
  $('manual-psd-source').hidden=!active;
  if(!active||localModelOnly)return;
  const status=cell.decomposition;
  $('parse-result').hidden=!!status?.psd;
  $('parse-result').disabled=parsingCells.has(cell)||!!(status?.id&&!status.psd&&status.state!=='failed');
  $('parse-result').textContent=status?.state==='failed'?'重试解析':'解析成 PSD';
  $('download-layered').hidden=!status?.psd;
  $('parse-status').textContent=status?.message||'从这张图识别和分离元素，生成独立 PSD。';
}
async function startAnalysis(){
  const {owner,cell,run}=viewed||{};
  if(!run?.finalOnly||owner?.deletedAt||!cell?.result||parsingCells.has(cell)||cell.decomposition?.psd)return;
  parsingCells.add(cell);renderAnalysis();
  try{
    const status=await(await analysisRequest('',cell.result)).json();
    const hash=await crypto.subtle.digest('SHA-256',await cell.result.arrayBuffer());
    const expected=Array.from(new Uint8Array(hash),part=>part.toString(16).padStart(2,'0')).join('');
    if(status.hash!==expected)throw Error('解析任务的来源图校验失败');
    cell.decomposition={id:status.id,hash:expected,state:status.state,message:status.message};
    await persist(owner);
  }catch(error){cell.decomposition={state:'failed',message:error.message};await persist(owner)}
  finally{
    parsingCells.delete(cell);
    if(viewed?.cell===cell)renderAnalysis();
    if(page==='finished')updateFinishedProject(owner);
  }
}
async function layerCanvas(job,layer){return bitmap(await(await analysisRequest(`/${job}/images/${layer}.png`)).blob())}
async function analysisPsd(job,cell){
  const manifest=await(await analysisRequest(`/${job}/manifest`)).json();
  const {width,height,layers}=manifest;
  const original=(await decoded(cell.result)).image;
  if(width!==original.width||height!==original.height||!Array.isArray(layers)||!layers.length)throw Error('解析图层尺寸或清单无效');
  const background=await layerCanvas(job,'background');
  const children=[{name:'背景（补底待复核）',left:0,top:0,canvas:background}];
  for(const layer of layers){
    children.push({name:layer.name,left:layer.left,top:layer.top,canvas:await layerCanvas(job,layer.id)});
  }
  const composite=canvas(width,height);paintNodes(composite.getContext('2d'),children,width,height);
  children.push({name:'原图参考',hidden:true,left:0,top:0,canvas:original});
  const bytes=agPsd.writePsdUint8Array({width,height,canvas:composite,children},{generateThumbnail:false});
  return {psd:new Blob([bytes],{type:'application/octet-stream'}),message:`${layers.length} 个独立 UI 像素层 · 边缘、漏项和补底待复核`};
}
async function pollProjectAnalysis(owner){
  const cells=[...finals(owner),...owner.runs.flatMap(run=>run.cells)].filter(cell=>cell.decomposition?.id&&!cell.decomposition.psd&&cell.decomposition.state!=='failed');
  if(!cells.length)return;
  try{
    let changed=false;
    for(const cell of cells){
      const job=cell.decomposition;
      try{
        const next=await(await analysisRequest(`/${job.id}`)).json();
        if(next.hash!==job.hash)throw Error('解析源图与选中成品不一致');
        if(next.state!=='completed'&&job.attempts){job.attempts=0;changed=true}
        if(next.state!==job.state||next.message!==job.message){Object.assign(job,{state:next.state,message:next.message});changed=true}
        if(next.state==='completed'){
          job.message='元素已分离，正在打包 PSD…';if(viewed?.cell===cell)renderAnalysis();
          Object.assign(job,await analysisPsd(job.id,cell));changed=true;
        }
      }catch(error){
        job.attempts=(job.attempts||0)+1;
        if(error.status===404||job.attempts>=3){job.state='failed';job.message='解析结果读取失败，可以重试：'+error.message}
        else job.message='暂时无法读取解析：'+error.message;
        changed=true;
      }
    }
    if(changed){
      await persist(owner);
      if(viewed?.owner===owner)renderAnalysis();
      if(page==='finished')updateFinishedProject(owner);
    }
  }catch(error){if(owner===project||page==='finished')say(error.message)}
}
async function pollAnalysis(){
  if(analysisBusy||localModelOnly)return;
  analysisBusy=true;
  try{for(const owner of activeProjects())await pollProjectAnalysis(owner)}
  finally{analysisBusy=false}
}
setInterval(pollAnalysis,2400);
bind('parse-result',startAnalysis);
bind('download-layered',()=>{
  const cell=viewed?.cell;
  if(cell?.decomposition?.psd)download(cell.decomposition.psd,cell.name+'-分层.psd');
});

let savingFinished=false,composingRefine=false,lastCapture=null;
const finals=owner=>owner.finals||[];
const drafts=owner=>owner.refineDrafts||[];
const refineSettings=owner=>owner.refineSettings??={prompt:'',refs:[]};

async function captureDraft(owner){
  const fixed=base,underlay=owner.base.preview,edits=copy(owner.edits),layout=JSON.stringify(edits);
  if(lastCapture?.owner===owner&&lastCapture.base===fixed&&lastCapture.layout===layout&&!lastCapture.cell.removedAt)return lastCapture.cell;
  const rows=await resolveLayers(edits);
  if(project!==owner||owner.deletedAt||base!==fixed)return;
  const composed=await composition(rows),result=await png(composed);
  const pasted=rows.filter(({edit})=>!edit.target&&!edit.hidden&&(edit.alpha??1)>0);
  let replacementGuide;
  if(pasted.length){
    const overlay=canvas(composed.width,composed.height),ctx=overlay.getContext('2d');
    for(const {edit,image} of pasted)paintItem(ctx,edit,image);
    replacementGuide={underlay,overlay:await png(overlay)};
  }
  if(project!==owner||owner.deletedAt||base!==fixed)return;
  const previous=drafts(owner),name=owner.name+' · 组合稿 '+(previous.length+1);
  const cell={id:id(),name,result,width:composed.width,height:composed.height,created:now(),state:'completed'};
  if(replacementGuide)cell.replacementGuide=replacementGuide;
  owner.refineDrafts=[cell,...previous];
  try{await persist(owner)}catch(error){owner.refineDrafts=previous;throw error}
  lastCapture={owner,base:fixed,layout,cell};
  return cell;
}
bind('finish-canvas',async()=>{
  if(!base||savingFinished||composingRefine)return;
  const owner=project;
  savingFinished=true;updateToolbar();
  try{
    if(!await captureDraft(owner)||project!==owner)return;
    renderRefineGallery();jumpCanvasNav('canvas-gallery-section');say('组合稿已保存到成品展示');
  }finally{savingFinished=false;updateToolbar()}
});
function showFinishedResult(owner,cell,before,draft=false){
  openResult({finalOnly:true,before,inputOnly:!before,draft},cell,owner);
}
function renderRefineStage(){
  const settings=refineSettings(project),field=$('refine-prompt');
  if(field.value!==settings.prompt)field.value=settings.prompt;
  $('refine-count').value=settings.count??1;
  syncRefinePresets();renderRefineReferences();drawRefineBoxes();renderRefineGallery();
}
function renderRefineReferences(){
  const settings=refineSettings(project);
  referenceCards($('refine-references'),$('refine-reference-summary'),settings.refs,ref=>ref.enabled!==false,(ref,enabled)=>{
    ref.enabled=enabled;persistSoon();renderRefineReferences();
  },ref=>{
    settings.refs=settings.refs.filter(item=>item.id!==ref.id);persistSoon();renderRefineReferences();
  });
}
const refineReferenceInput=$('refine-reference-upload');
bindImageImport(refineReferenceInput.closest('.refine-ref-panel'),refineReferenceInput,'精修参考图',async files=>{
  const owner=project,settings=refineSettings(owner);
  if(files.some(file=>file.size>16*1024*1024))throw Error('每张精修参考图最多 16 MB');
  const refs=await prepareReferences(files);
  if(owner!==project||owner.deletedAt)return;
  if(settings.refs.length+refs.length>5)throw Error('最多添加 5 张精修参考图');
  settings.refs.push(...refs);numberReferences(settings,settings.refs);
  await persist(owner);if(owner===project)renderRefineReferences();
});
async function publishFinished(owner,cell,before){
  if(finals(owner).some(item=>item.sourceId===cell.id&&!item.removedAt))return;
  const previous=finals(owner);
  const saved={id:id(),sourceId:cell.id,name:cell.name,result:cell.result,before,width:cell.width,height:cell.height,created:now()};
  owner.finals=[saved,...previous];
  try{await persist(owner)}catch(error){owner.finals=previous;throw error}
  if(owner===project&&page==='canvas')renderRefineGallery();
  say('已加入成品管理');
}
function galleryEntries(owner){
  return [
    ...drafts(owner).map(cell=>({cell,date:cell.created})),
    ...owner.runs.filter(run=>run.stage).flatMap(run=>run.cells.map(cell=>({cell,run,date:run.created}))),
  ];
}
function renderRefineGallery(){
  const owner=project,entries=galleryEntries(owner);
  const cards=entries.filter(({cell})=>!cell.removedAt).sort((a,b)=>b.date-a.date);
  $('canvas-gallery-section').hidden=!entries.length;
  document.querySelector('[aria-controls="canvas-gallery-section"]').disabled=!entries.length;
  updateImageTrashButton('gallery');
  if(!cards.length){$('refine-gallery').replaceChildren(node('p','暂无成品，可从回收站恢复。','empty'));return}
  const saved=new Set(finals(owner).filter(cell=>!cell.removedAt).map(cell=>cell.sourceId));
  $('refine-gallery').replaceChildren(...cards.map(({cell,run})=>{
    const card=node('article','','card refine-result');
    const current=cell.id===owner.base?.resultId;
    if(current)card.dataset.current='true';
    const heading=node('h3',cell.name);heading.title=cell.name;card.append(heading);
    if(!cell.result){
      card.append(node('p',(jobStates[cell.state]||cell.state)+(cell.error?' · '+cell.error:''),'meta'),runActions(owner,run,[cell]));return card;
    }
    const preview=button('',()=>showFinishedResult(owner,cell,run?.before,true));
    preview.className='finished-preview';preview.setAttribute('aria-label','预览 '+cell.name);preview.append(image(cell.result));card.append(preview);
    const actions=node('div','','button-row');
    const promote=button(current?'当前主图':'设为主图',()=>useResultAsBase(cell));
    promote.className='promote-refinement';promote.disabled=current;actions.append(promote);
    const add=button(saved.has(cell.id)?'已加入':'加入成品管理',()=>publishFinished(owner,cell,run?.before));
    add.disabled=saved.has(cell.id);actions.append(add,imageRemoveButton(owner,cell,'gallery'));card.append(actions);return card;
  }));
}
const maxRefineRegions=32;
let refineDrag=null,refineRects=[];
const refinePresets=[
  ['价签置顶','把选区内的价签放到卡面最上层，保留完整票角、描边和数字。'],
  ['替换旧卡框','去掉选区内被覆盖的旧卡面、边框和底座，补齐背景后保留一份完整的新控件。'],
  ['清理残影','清除选区内的旧框、悬浮阴影和箭头残片，用周围纹理补齐。'],
  ['接缝补底','补齐选区内的接缝和断边，沿用周围的色彩、纹理和光照。'],
  ['保留文字数字','保留所有未指定编辑的文案、数字和标签，沿用原位置、字号与颜色。'],
];
function syncRefinePresets(){
  const lines=$('refine-prompt').value.split('\n');
  let count=0;
  $('refine-presets').querySelectorAll('button').forEach((control,index)=>{
    const active=lines.includes(refinePresets[index][1]);
    control.setAttribute('aria-pressed',String(active));count+=Number(active);
  });
  const badge=$('refine-preset-count');badge.hidden=!count;badge.textContent=`已应用 ${count} 项`;
}
$('refine-presets').append(...refinePresets.map(([label,tip])=>{
  const control=button(label,()=>{
    const field=$('refine-prompt'),lines=field.value.split('\n');
    field.value=lines.includes(tip)?lines.filter(line=>line!==tip).join('\n'):[field.value.trimEnd(),tip].filter(Boolean).join('\n');
    field.dispatchEvent(new Event('input'));
  });
  control.title=tip;control.setAttribute('aria-controls','refine-prompt');return control;
}));
$('refine-prompt').addEventListener('input',e=>{
  refineSettings(project).prompt=e.target.value;persistSoon();syncRefinePresets();
});
$('refine-count').addEventListener('input',e=>{
  if(e.target.validity.valid){refineSettings(project).count=e.target.valueAsNumber;persistSoon()}
});
function resetRefineSelection(){
  refineDrag=null;refineRects=[];
  $('refine-marks').replaceChildren();
}
function drawRefineBoxes(pending){
  const boxes=pending?[...refineRects,pending]:refineRects;
  $('refine-marks').replaceChildren(...boxes.map((rect,index)=>{
    const mark=node('div','','refine-mark');
    for(const [property,amount,limit] of [['left',rect.x,board.width],['top',rect.y,board.height],['width',rect.w,board.width],['height',rect.h,board.height]]){
      mark.style[property]=100*amount/limit+'%';
    }
    if(rect.points&&rect.w&&rect.h){
      mark.classList.add('refine-lasso-mark');
      const namespace='http://www.w3.org/2000/svg',svg=document.createElementNS(namespace,'svg'),shape=document.createElementNS(namespace,'polygon');
      svg.setAttribute('viewBox',`0 0 ${rect.w} ${rect.h}`);svg.setAttribute('preserveAspectRatio','none');
      shape.setAttribute('points',rect.points.map(point=>`${point.x-rect.x},${point.y-rect.y}`).join(' '));
      shape.setAttribute('vector-effect','non-scaling-stroke');
      svg.append(shape);mark.append(svg);
    }
    mark.append(node('span',String(index+1)));return mark;
  }));
  const count=refineRects.length;
  $('refine-clear').disabled=$('refine-undo').disabled=!count;
  $('refine-submit').disabled=!base||localModelOnly||composingRefine||savingFinished;
  $('refine-area-status').textContent=count?`已选 ${count} 处，选区外保留原像素`:'未圈选时精修整张画布';
}
function refineBox(a,b){
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)};
}
function currentRefineShape(drag,point){
  if(!drag.points)return refineBox(drag.start,point);
  const points=drag.points;
  const last=points.at(-1);
  if(points.length<600&&(last.x!==point.x||last.y!==point.y))points.push(point);
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  return {...refineBox({x:Math.min(...xs),y:Math.min(...ys)},{x:Math.max(...xs),y:Math.max(...ys)}),points};
}
bind('refine-undo',()=>{refineRects.pop();drawRefineBoxes()});
bind('refine-clear',()=>{resetRefineSelection();drawRefineBoxes()});
bind('refine-submit',async()=>{
  if(!base||composingRefine||savingFinished||localModelOnly)return;
  const quantity=$('refine-count');
  if(!quantity.reportValidity())return;
  const count=quantity.valueAsNumber;
  const owner=project,fixed=base,{width,height}=fixed.image;
  const editRegions=copy(refineRects),area=cropArea(editRegions,width,height);
  const input=refineSettings(owner);
  const settings={scope:'directed',strength:'balanced',title:'',prompt:input.prompt.trim(),editRegions,protectRegions:[]};
  const refineRefs=input.refs.filter(ref=>ref.enabled!==false).map(ref=>({...ref}));
  const resultId=owner.edits.length?null:owner.base.resultId;
  const prior=resultId&&owner.runs.find(run=>run.stage&&run.cells.some(cell=>cell.id===resultId));
  const fromDraft=resultId&&drafts(owner).find(cell=>cell.id===resultId);
  composingRefine=true;updateToolbar();
  try{
    const cell=prior?.cells.find(item=>item.id===resultId)||fromDraft||await captureDraft(owner);
    if(!cell||project!==owner||owner.deletedAt||base!==fixed)return;
    const finalId=prior?.finalId||cell.id,refineRound=(prior?.refineRound||0)+1;
    const name=(drafts(owner).find(item=>item.id===finalId)?.name||cell.name)+' · '+(refineRound>1?'精修第 '+refineRound+' 轮':'精修');
    const cells=Array.from({length:count},(_,index)=>({
      id:id(),name:count===1?name:`${name} · ${index+1}/${count}`,variant:index+1,column:index,state:'draft',
    }));
    const run={id:id(),before:cell.result,created:now(),settings,area,refine:true,stage:true,refineRound,refineRefs,finalId,cols:count,cells};
    if(refineRound===1&&cell.replacementGuide)run.replacementGuide=cell.replacementGuide;
    owner.runs.unshift(run);
    try{await persist(owner)}catch(error){owner.runs=owner.runs.filter(item=>item!==run);throw error}
    refreshRuns(owner);
    if(project===owner&&page==='canvas')jumpCanvasNav('canvas-gallery-section');
    await submit(owner,run);
  }finally{composingRefine=false;updateToolbar()}
});
const imageTrashSections={generation:'生成结果',gallery:'成品展示'};
let pendingImageRemoval=null,openImageTrash=null;
function imageRemoveButton(owner,cell,section){
  const remove=button('删除',()=>confirmImageRemoval(owner,cell,section));
  remove.className='danger-outline';remove.setAttribute('aria-label','删除 '+cell.name);return remove;
}
function confirmImageRemoval(owner,cell,section){
  if(owner.deletedAt||!cell.result||cell.removedAt)return;
  pendingImageRemoval={owner,cell,section};
  $('finished-delete-name').textContent=cell.name;
  $('finished-delete-hint').textContent=section?('可以从「'+imageTrashSections[section]+'」右上方的回收站恢复。'):'可以从对应项目卡片的「已删除」恢复。';
  $('finished-delete').showModal();
}
bind('delete-finished-image',()=>{
  if(viewed?.run?.finalOnly&&!viewed.run.draft)confirmImageRemoval(viewed.owner,viewed.cell);
});
bind('finished-delete-confirm',async()=>{
  if(!pendingImageRemoval)return;
  const {owner,cell,section}=pendingImageRemoval,control=$('finished-delete-confirm');
  if(owner.deletedAt||cell.removedAt)return;
  control.disabled=true;cell.removedAt=now();
  try{
    try{await persist(owner)}catch(error){delete cell.removedAt;throw error}
    pendingImageRemoval=null;
    $('finished-delete').close();
    if($('result-dialog').open&&viewed?.cell===cell)$('result-dialog').close();
    refreshImageSection(owner,section);
    say(section?'图片已移到回收站':'图片已删除，可在成品管理恢复');
  }finally{control.disabled=false}
});
function removedImageCells(owner,section){
  const cells=section==='generation'?generationRuns(owner).flatMap(run=>run.cells):galleryEntries(owner).map(({cell})=>cell);
  return cells.filter(cell=>cell.removedAt).sort((a,b)=>b.removedAt-a.removedAt);
}
function updateImageTrashButton(section){
  const count=removedImageCells(project,section).length;
  $(section+'-image-trash').textContent=count?`回收站（${count}）`:'回收站';
}
function refreshImageSection(owner,section){
  if(!section)updateFinishedProject(owner);
  else if(owner===project){
    if(section==='generation')renderRuns();else renderRefineGallery();
  }
}
async function restoreImage(owner,cell,section){
  const removedAt=cell.removedAt;
  if(!removedAt||owner.deletedAt)return;
  delete cell.removedAt;
  try{await persist(owner)}catch(error){cell.removedAt=removedAt;throw error}
  refreshImageSection(owner,section);say('图片已恢复');
}
function renderImageTrash(owner,section){
  const cells=removedImageCells(owner,section),list=$('image-trash-list');
  $('image-trash-heading').textContent=imageTrashSections[section]+'回收站';
  list.replaceChildren(...cells.map(cell=>{
    const row=node('div','','image-trash-row'),preview=image(cell.result);
    preview.alt='';
    const restore=button('恢复',async()=>{
      restore.disabled=true;
      try{
        await restoreImage(owner,cell,section);
        if(openImageTrash?.owner===owner&&openImageTrash.section===section&&$('image-trash').open){
          renderImageTrash(owner,section);
          ($('image-trash-list').querySelector('button')||$('image-trash').querySelector('[data-close]')).focus();
        }
      }finally{restore.disabled=false}
    });
    restore.setAttribute('aria-label','恢复 '+cell.name);
    row.append(preview,node('span',cell.name),restore);return row;
  }));
  if(!cells.length)list.append(node('p','回收站为空。','empty'));
}
for(const section of Object.keys(imageTrashSections)){
  bind(section+'-image-trash',()=>{
    openImageTrash={owner:project,section};
    renderImageTrash(project,section);$('image-trash').showModal();
  });
}
function finishedActions(owner,cell,before){
  const actions=node('div','','button-row finished-actions');
  const downloadPNG=button('下载 PNG',()=>download(cell.result,cell.name+'.png'));
  downloadPNG.className='primary';actions.append(downloadPNG);
  const psd=button(cell.decomposition?.psd?'下载分层 PSD':'解析成 PSD',()=>{
    if(cell.decomposition?.psd){download(cell.decomposition.psd,cell.name+'-分层.psd');return}
    showFinishedResult(owner,cell,before);$('parse-result').focus();
  });
  psd.disabled=localModelOnly&&!cell.decomposition?.psd;actions.append(psd);
  return actions;
}
function resultCard(owner,cell,before){
  const card=node('article','','finished-card');
  const picture=button('',()=>showFinishedResult(owner,cell,before));picture.className='finished-preview';picture.setAttribute('aria-label','预览 '+cell.name);picture.append(image(cell.result));
  const body=node('div','','finished-body'),heading=node('div','','section-head');
  const prefix=owner.name+' · ',name=cell.name.startsWith(prefix)?cell.name.slice(prefix.length):cell.name;
  heading.append(node('h3',name),node('span',cell.width&&cell.height?`${cell.width} × ${cell.height} px`:'PNG','meta'));
  body.append(heading,finishedActions(owner,cell,before));
  if(cell.decomposition?.message)body.append(node('p',cell.decomposition.message,'meta'));
  card.append(picture,body);return {card,body};
}
function renderRemovedImages(owner,entries){
  const removed=node('details','','finished-removed');
  removed.append(node('summary',`已删除（${entries.length}）`));
  for(const {cell} of entries){
    const restore=button('恢复',()=>restoreImage(owner,cell));
    const row=node('div','','finished-removed-row');
    row.append(node('span',cell.name),restore);removed.append(row);
  }
  return removed;
}
function finishedProject(owner){
  const group=node('section','','card finished-project-card'),heading=node('div','','section-head finished-project-heading');
  group.id='finished-project-'+owner.id;group.dataset.project=owner.id;
  const title=node('h2'),open=button(owner.name,()=>openProject(owner));
  title.id=group.id+'-title';open.title='打开项目';title.append(open);
  group.setAttribute('aria-labelledby',title.id);heading.append(title);
  const list=node('div','','finished-project-results');
  const entries=finals(owner).map(cell=>({cell,before:cell.before}));
  for(const run of owner.runs.filter(run=>!run.stage&&(run.refine||run.inputOnly))){
    for(const cell of run.cells)if(cell.result)entries.push({cell,before:run.refine?run.before:null});
  }
  const visible=entries.filter(({cell})=>!cell.removedAt);
  for(const {cell,before} of visible)list.append(resultCard(owner,cell,before).card);
  const count=visible.length,removed=entries.filter(({cell})=>cell.removedAt);
  if(count)heading.append(node('span',`${count} 张成品`,'meta'));
  if(!list.children.length)list.append(node('p','暂无成品','finished-empty'));
  if(removed.length)list.append(renderRemovedImages(owner,removed));
  group.append(heading,list);return group;
}
function getFinishedProject(owner){return $('finished-project-'+owner.id)}
function updateFinishedProject(owner){
  const current=getFinishedProject(owner);
  if(current&&!owner.deletedAt)current.replaceWith(finishedProject(owner));
}
function renderFinished(){
  $('finished-list').replaceChildren(...activeProjects().map(finishedProject));
}

const board=$('workspace'),sourceCanvas=$('source-image'),sourceMark=$('source-mark'),sourceViewport=$('source-viewport');
let selectionMode=null,selectionDrag=null,draft=null,pending=[],extractRevision=0,committing=false;
let sourceScale=1,sourcePan=null,sourceSpace=false;
let inspectorTab='assets';
function setInspector(tab,focus=false){
  inspectorTab=tab;
  for(const key of ['assets','layers']){
    const active=tab===key,control=$('tab-'+key);
    control.setAttribute('aria-selected',String(active));control.tabIndex=active?0:-1;
    $(key+'-panel').hidden=!active;
  }
  if(focus)$('tab-'+tab).focus();
}
for(const tab of ['assets','layers']){
  bind('tab-'+tab,()=>setInspector(tab));
  $('tab-'+tab).onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setInspector(tab==='assets'?'layers':'assets',true)}};
}
function toggleSource(open){
  $('source-body').hidden=!open;
  $('toggle-source').setAttribute('aria-expanded',String(open));
  $('source-chevron').textContent=open?'▾':'▸';
  $('canvas').classList.toggle('source-open',open);
  if(open){fitSource();requestAnimationFrame(fitSource)}
  else{selectionMode=null;selectionDrag=null;sourceSpace=false;sourcePan=null;drawSourceMarks()}
  renderSources();
}
bind('toggle-source',()=>toggleSource($('source-body').hidden));
bind('canvas-import-base',()=>generationMain()?continueWithMain():show('generate'));
bind('focus-mode',()=>{
  const enabled=$('canvas').classList.toggle('focus-mode');
  $('focus-mode').setAttribute('aria-pressed',String(enabled));
  $('focus-mode').textContent=enabled?'退出专注':'专注';
  fitBoard();fitSource();
});

function sources(){
  const generated=generationRuns(project).flatMap(run=>run.cells.filter(cell=>cell.result&&!cell.removedAt).map(cell=>({
    id:'cell:'+cell.id,name:`${cell.name} · ${new Date(run.created).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}`,blob:cell.result,
  })));
  return [...generated,...finals(project).filter(cell=>!cell.removedAt).map(cell=>({id:'final:'+cell.id,name:'成品 · '+cell.name,blob:cell.result}))];
}
function renderSources(){
  const available=sources();
  const select=$('source-select');select.replaceChildren();
  if(!available.length)select.append(new Option('暂无来源图',''));
  else for(const item of available)select.append(new Option(item.name,item.id));
  select.value=sourceId;
  $('source-wrap').hidden=!source;$('source-empty').hidden=!!source;
  for(const control of ['rect','lasso','source-pan','source-zoom','source-zoom-in','source-zoom-out','expand-source'])$(control).disabled=!source;
  for(const [control,mode] of [['rect','rect'],['lasso','lasso'],['source-pan','pan']])$(control).setAttribute('aria-pressed',String(selectionMode===mode));
  updateSourceCursor();
  const item=available.find(s=>s.id===sourceId);
  const size=source?`${source.width} × ${source.height} px`:'';
  $('source-summary').textContent=item?($('source-body').hidden?[item.name,size].filter(Boolean).join(' · '):size):'';
  $('save-pending').textContent=`收录待处理 ${pending.length} 个`;
  $('save-pending').hidden=$('clear-pending').hidden=!pending.length;
  $('export-selection-psd').hidden=!sourceId.startsWith('final:');
  $('export-selection-psd').disabled=!source;
}
async function selectSource(key){
  const revision=++sourceRevision;
  const available=sources(),item=available.find(s=>s.id===key)||available[0];
  sourceId=item?.id||'';source=null;selectionMode=null;selectionDrag=null;
  sourceScale=1;sourceSpace=false;sourcePan=null;
  localStorage.setItem('art-canvas-source:'+project.id,sourceId);
  if(item){const parsed=await decoded(item.blob);if(revision!==sourceRevision)return;source=parsed.image}
  if(revision!==sourceRevision)return;
  if(source){
    sourceCanvas.width=source.width;sourceCanvas.height=source.height;
    sourceCanvas.getContext('2d').drawImage(source,0,0);
  }
  renderSources();fitSource();sourceViewport.scrollTo(0,0);
}
function fitSource(){
  if(!source||!sourceViewport.clientWidth)return;
  const width=Math.max(1,Math.min(sourceViewport.clientWidth,sourceViewport.clientHeight*source.width/source.height));
  $('source-wrap').style.width=Math.max(1,Math.floor(width*sourceScale))+'px';
  sourceMark.width=sourceCanvas.clientWidth||1;sourceMark.height=sourceCanvas.clientHeight||1;
  $('source-zoom').textContent=sourceScale===1?'适应':Math.round(sourceScale*100)+'%';
  drawSourceMarks(selectionDrag||[]);
}
function zoomSource(next,event){
  if(!source||selectionDrag)return;
  const viewport=sourceViewport.getBoundingClientRect(),image=sourceCanvas.getBoundingClientRect();
  if(!image.width||!image.height)return;
  const x=event?.clientX??viewport.x+viewport.width/2,y=event?.clientY??viewport.y+viewport.height/2;
  const u=Math.min(1,Math.max(0,(x-image.x)/image.width)),v=Math.min(1,Math.max(0,(y-image.y)/image.height));
  sourceScale=Math.max(.15,Math.min(10,next));fitSource();
  const resized=sourceCanvas.getBoundingClientRect();
  sourceViewport.scrollLeft+=resized.x+u*resized.width-x;
  sourceViewport.scrollTop+=resized.y+v*resized.height-y;
}
function resetSourceZoom(){sourceScale=1;fitSource();sourceViewport.scrollTo(0,0)}
function updateSourceCursor(){
  sourceViewport.classList.toggle('source-hand',!!source&&(selectionMode==='pan'||sourceSpace||!!sourcePan));
  sourceViewport.classList.toggle('source-dragging',!!sourcePan);
  sourceCanvas.classList.toggle('source-crosshair',selectionMode==='rect'||selectionMode==='lasso');
}
bind('expand-source',()=>{
  if(!source)return;
  $('source-fullscreen').append($('source-body'));
  $('source-dialog').showModal();sourceViewport.focus({preventScroll:true});resetSourceZoom();
});
$('source-dialog').addEventListener('close',()=>{$('source-tray').append($('source-body'));sourceSpace=false;updateSourceCursor();resetSourceZoom()});
new ResizeObserver(fitSource).observe(sourceViewport);
bind('source-select',e=>selectSource(e.target.value),'onchange');
bind('source-zoom',resetSourceZoom);
bind('source-zoom-in',()=>zoomSource(sourceScale*1.25));
bind('source-zoom-out',()=>zoomSource(sourceScale/1.25));
sourceViewport.addEventListener('wheel',e=>{
  if(!source)return;
  e.preventDefault();
  const step=e.deltaMode===1?e.deltaY*16:e.deltaY;
  zoomSource(sourceScale*Math.exp(-Math.max(-150,Math.min(150,step))*.0025),e);
},{passive:false});
sourceViewport.addEventListener('keydown',e=>{
  if(e.code==='Space'){e.preventDefault();e.stopPropagation();sourceSpace=true;updateSourceCursor()}
  if(e.key==='Escape'&&(selectionMode||selectionDrag)){e.preventDefault();e.stopPropagation();selectionMode=null;selectionDrag=null;drawSourceMarks();renderSources()}
});
function releaseSourceSpace(){sourceSpace=false;updateSourceCursor()}
document.addEventListener('keyup',e=>{if(e.code==='Space')releaseSourceSpace()});
sourceViewport.addEventListener('blur',releaseSourceSpace);
window.addEventListener('blur',releaseSourceSpace);
sourceViewport.addEventListener('pointerdown',e=>{
  if(!source||selectionDrag||!(e.button===1||e.button===0&&(selectionMode==='pan'||sourceSpace)))return;
  e.preventDefault();e.stopPropagation();
  sourceViewport.focus({preventScroll:true});
  sourcePan={id:e.pointerId,x:e.clientX,y:e.clientY,left:sourceViewport.scrollLeft,top:sourceViewport.scrollTop};
  sourceViewport.setPointerCapture(e.pointerId);updateSourceCursor();
},true);
sourceViewport.addEventListener('pointermove',e=>{
  if(sourcePan?.id!==e.pointerId)return;
  sourceViewport.scrollLeft=sourcePan.left+sourcePan.x-e.clientX;
  sourceViewport.scrollTop=sourcePan.top+sourcePan.y-e.clientY;
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])sourceViewport.addEventListener(event,e=>{
  if(sourcePan?.id===e.pointerId){sourcePan=null;updateSourceCursor()}
});
for(const [control,mode] of [['rect','rect'],['lasso','lasso'],['source-pan','pan']])bind(control,()=>{
  selectionMode=selectionMode===mode?null:mode;selectionDrag=null;drawSourceMarks();renderSources();
  sourceViewport.focus({preventScroll:true});
});
function drawSourceMarks(points=[]){
  const ctx=sourceMark.getContext('2d');ctx.clearRect(0,0,sourceMark.width,sourceMark.height);
  if(!points.length)return;
  ctx.strokeStyle='#1469ee';ctx.lineWidth=2;
  ctx.scale(sourceMark.width/sourceCanvas.width,sourceMark.height/sourceCanvas.height);
  ctx.lineWidth=2*sourceCanvas.width/sourceMark.width;
  if(selectionMode==='rect'){
    const [start,end]=[points[0],points.at(-1)];
    ctx.strokeRect(start.x,start.y,end.x-start.x,end.y-start.y);
  }
  else{ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke()}
  ctx.resetTransform();
}
sourceCanvas.onpointerdown=e=>{
  if(e.button!==0||!['rect','lasso'].includes(selectionMode)||!source)return;
  selectionDrag=[photoPoint(e,sourceCanvas)];sourceCanvas.setPointerCapture(e.pointerId);
};
sourceCanvas.onpointermove=e=>{
  if(!selectionDrag)return;
  const p=photoPoint(e,sourceCanvas);
  if(selectionMode==='rect')selectionDrag[1]=p;
  else if(selectionDrag.length<10000)selectionDrag.push(p);
  drawSourceMarks(selectionDrag);
};
sourceCanvas.onpointercancel=()=>{selectionDrag=null;drawSourceMarks()};
sourceCanvas.onpointerup=guard(e=>{
  if(!selectionDrag)return;
  const end=photoPoint(e,sourceCanvas),lasso=selectionMode==='lasso';
  const points=lasso?[...selectionDrag,end]:[selectionDrag[0],end];
  const shot=extract(source,points,lasso);selectionDrag=null;drawSourceMarks();
  if(!shot||lasso&&points.length<4)return;
  draft={...shot,owner:project,sourceId,points:lasso?points:undefined,output:shot.image};
  $('extract-name').value=lasso?'套索素材':'矩形素材';$('extract-mode').value='crop';
  $('extract-size').textContent=`原图 ${shot.rect.w} × ${shot.rect.h} px`;
  $('extract-save').textContent=pending.length?`收录全部 ${pending.length+1} 个`:'收录';
  previewDraft(shot.image,'保留选区的全部像素。');$('extract-dialog').showModal();
});
function previewDraft(c,label){
  const shown=$('extract-image'),factor=Math.min(1,1000/Math.max(c.width,c.height));
  shown.width=Math.max(1,Math.round(c.width*factor));shown.height=Math.max(1,Math.round(c.height*factor));
  shown.getContext('2d').drawImage(c,0,0,shown.width,shown.height);$('extract-meta').textContent=label;
}
async function background(image){
  const input=await createImageBitmap(image),worker=new Worker('/extract-worker.js');
  try{return await new Promise((resolve,reject)=>{
    worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data.blob);
    worker.onerror=e=>reject(Error(e.message));worker.postMessage(input,[input]);
  })}finally{worker.terminate()}
}
bind('extract-mode',async()=>{
  const active=draft,revision=++extractRevision;
  const canSave=enabled=>{$('extract-next').disabled=$('extract-save').disabled=!enabled};
  if($('extract-mode').value==='crop'){active.output=active.image;previewDraft(active.image,'保留选区原像素。');canSave(true);return}
  canSave(false);
  try{
    const output=await bitmap(await background(active.image));
    if(revision!==extractRevision||draft!==active)return;
    active.output=output;previewDraft(output,'已处理边缘背景，请检查预览。');
  }catch(e){if(revision===extractRevision&&draft===active){active.output=active.image;$('extract-mode').value='crop';previewDraft(active.image,e.message)}}
  finally{if(revision===extractRevision&&draft===active)canSave(true)}
},'onchange');
function currentDraft(){if(!draft||draft.owner!==project)throw Error('请重新圈选');return {...draft,name:$('extract-name').value.trim()||'选区素材'}}
async function commitSelections(selections){
  if(committing||!selections.length)return;
  const owner=project;committing=true;
  $('extract-save').disabled=$('extract-next').disabled=true;
  try{
    const entries=[];
    for(const item of selections)entries.push({id:id(),name:item.name,blob:await png(item.output),rect:item.rect,points:item.points,sourceId:item.sourceId});
    if(owner!==project)return;
    const old=owner.assets;
    owner.assets=[...old,...entries];
    try{await persist(owner)}catch(e){owner.assets=old;throw e}
    if(owner!==project)return;
    pending=[];assetId=entries.at(-1).id;$('asset-query').value='';$('extract-dialog').close();
    renderInspector();renderSources();say(`已收录 ${entries.length} 个选区`);
  }finally{committing=false;$('extract-save').disabled=$('extract-next').disabled=false}
}
bind('extract-next',()=>{if(pending.length>=15)throw Error('已有 15 个待收录选区，请先保存');pending.push(currentDraft());$('extract-dialog').close();renderSources()});
bind('extract-save',()=>commitSelections([...pending,currentDraft()]));
bind('save-pending',()=>commitSelections(pending));
bind('clear-pending',()=>{pending=[];renderSources()});
$('extract-dialog').addEventListener('cancel',e=>{if(committing)e.preventDefault()});
$('extract-dialog').addEventListener('close',()=>{draft=null;extractRevision++;$('extract-save').disabled=$('extract-next').disabled=false});
bind('import-asset',async e=>{
  const owner=project,files=[...e.target.files];e.target.value='';const entries=[];
  for(const file of files){await bitmap(file);entries.push({id:id(),name:file.name,blob:file})}
  owner.assets.push(...entries);await persist(owner);
  if(owner===project&&entries.length){assetId=entries.at(-1).id;$('asset-query').value='';renderInspector()}
},'onchange');
bind('collect-native',async()=>{
  const owner=project;
  const rows=leaves(base?.doc?.children).filter(({path,node})=>!node.hidden&&node.canvas&&node.canvas.width*node.canvas.height<base.image.width*base.image.height&&!owner.assets.some(a=>a.native===path&&a.original===owner.base.blob));
  const entries=[];
  for(const {path,node} of rows)entries.push({id:id(),name:node.name||'PSD 图层',blob:await png(node.canvas),native:path,original:owner.base.blob});
  owner.assets.push(...entries);await persist(owner);
  if(owner===project){renderInspector();say(`已收录 ${entries.length} 个原有图层`)}
});

function saveUndo(){undo.push(copy(project.edits));if(undo.length>40)undo.shift();redo=[]}
function selectedLayer(){return project.edits.find(e=>e.id===layerId)}
function pickLayer(edit,native=null){
  layerId=edit?.id||null;nativePath=native;
  if(edit||native!==null)setInspector('layers');
  renderInspector();drawSelection();
  const list=$('layers'),selected=list.querySelector('.selected');
  if(!selected)return;
  const bounds=list.getBoundingClientRect(),row=selected.getBoundingClientRect();
  if(row.top<bounds.top)list.scrollTop+=row.top-bounds.top;
  else if(row.bottom>bounds.bottom)list.scrollTop+=row.bottom-bounds.bottom;
}
function layerRows(){return leaves(base?.doc?.children).filter(({node})=>node.canvas&&!node.hidden)}
function reorder(delta){
  const edit=selectedLayer();if(!edit||edit.target)return;
  const list=project.edits,index=list.indexOf(edit),target=index+delta;
  if(target<0||target>=list.length||list[target].target)return;
  saveUndo();[list[index],list[target]]=[list[target],list[index]];changeCanvas();
}
function renderInspector(){
  const q=$('asset-query').value.trim().toLowerCase();
  const assetsTop=$('assets').scrollTop,layersTop=$('layers').scrollTop;
  $('asset-count').textContent=project.assets.filter(a=>!a.removed).length||'';
  $('layer-count').textContent=(layerRows().length||Number(!!base))+project.edits.filter(e=>!e.target).length||'';
  $('assets').replaceChildren(...project.assets.filter(a=>!a.removed&&a.name.toLowerCase().includes(q)).map(a=>{
    const b=button('',()=>{assetId=a.id;renderInspector()});b.classList.toggle('selected',a.id===assetId);
    b.setAttribute('aria-pressed',String(a.id===assetId));
    b.title=a.name;b.append(image(a.blob),node('span',a.name));b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData('application/x-art-canvas',a.id);return b;
  }));
  $('assets').scrollTop=assetsTop;
  if(!$('assets').children.length)$('assets').append(node('p',q?'没有匹配素材':'圈选后收录素材。','meta'));
  const asset=assetFor(assetId);$('asset-actions').hidden=!asset;
  $('place').disabled=!base;
  const edits=project.edits,edited=new Map(edits.filter(e=>e.target).map(e=>[e.target,e]));
  const layers=$('layers');layers.replaceChildren();
  const addLayerButton=(name,action,selected,badge='')=>{
    const el=button('',action);el.className='layer-entry';el.classList.toggle('selected',selected);el.append(node('span',name,'layer-name'));
    el.setAttribute('aria-pressed',String(selected));
    if(badge){el.append(node('small',badge));el.setAttribute('aria-label',name)}
    layers.append(el);
  };
  for(const e of [...edits].reverse().filter(e=>!e.target))addLayerButton(e.label||assetFor(e.asset)?.name||'素材',()=>pickLayer(e),layerId===e.id,e.hidden?'隐藏':'素材');
  for(const {path,node:layer} of [...layerRows()].reverse()){
    const e=edited.get(path);
    if(e)addLayerButton('替换 · '+(assetFor(e.asset)?.name||layer.name),()=>pickLayer(e),layerId===e.id);
    else addLayerButton(layer.name||'原有图层',()=>pickLayer(null,path),nativePath===path,'PSD');
  }
  if(base&&!layerRows().length)layers.append(node('div','底板 · 已锁定','meta'));
  if(!layers.children.length)layers.append(node('p','尚无底板','meta'));
  $('collect-native').hidden=!base?.doc||layerRows().length<2;
  $('native-actions').hidden=nativePath===null;$('replace-layer').disabled=!asset;
  const edit=selectedLayer();$('properties').hidden=!edit;$('layer-up').disabled=$('layer-down').disabled=!!edit?.target;
  $('geometry').replaceChildren();
  if(edit){
    $('layer-label').textContent=edit.label||assetFor(edit.asset)?.name||'素材';
    for(const [key,label]of Object.entries({x:'X',y:'Y',w:'宽',h:'高',angle:'角度',alpha:'不透明 %'})){
      const el=node('label',label),input=node('input');input.type='number';input.value=key==='alpha'?Math.round(edit.alpha*100):Math.round(edit[key]);
      input.onchange=()=>{
        let value=input.valueAsNumber;if(!Number.isFinite(value))return;
        if(key==='w'||key==='h')value=Math.max(1,Math.min(value,6000));
        if(key==='alpha')value=Math.max(0,Math.min(100,value))/100;
        saveUndo();edit[key]=value;changeCanvas();
      };
      el.append(input);$('geometry').append(el);
    }
    const toggle=node('label','显示'),check=node('input');check.type='checkbox';check.checked=!edit.hidden;check.onchange=()=>{saveUndo();edit.hidden=!check.checked;changeCanvas()};toggle.append(check);$('geometry').append(toggle);
  }
  $('version-list').replaceChildren(...project.versions.map(v=>button(`${v.name} · ${new Date(v.date).toLocaleString()}`,async()=>{
    const parsed=await decoded(v.base.blob,v.base.kind);project.base=v.base;base=parsed;project.edits=copy(v.edits);project.settings=copy(v.settings||project.settings);
    layerId=assetId=nativePath=null;undo=[];redo=[];resetRefineSelection();setTool('select');await persist();await selectSource('base');zoomTo(null);changeCanvas();renderRefineGallery();
  })));
  layers.scrollTop=layersTop;
}
$('asset-query').oninput=renderInspector;
bind('download-asset',()=>{const a=assetFor(assetId);if(a)download(a.blob,a.name.replace(/\.png$/i,'')+'.png')});
bind('remove-asset',async()=>{const asset=assetFor(assetId);if(!asset)return;asset.removed=true;assetId=null;await persist();renderInspector();say('素材已从库中移除，已放入画布的图层仍可编辑')});
async function place(key,at){
  if(!base)throw Error('先固定底板');
  const owner=project,a=assetFor(key);if(!a)return;
  const {image}=await decoded(a.blob);if(project!==owner)return;
  const {width,height}=base.image;
  const fraction=Math.min(1,width*.75/image.width,height*.75/image.height),w=Math.round(image.width*fraction),h=Math.round(image.height*fraction);
  saveUndo();
  const e={id:id(),asset:key,x:Math.round((at?.x??width/2)-w/2),y:Math.round((at?.y??height/2)-h/2),w,h,angle:0,alpha:1,hidden:false};
  project.edits.push(e);layerId=e.id;nativePath=null;setInspector('layers');changeCanvas();
}
bind('place',()=>place(assetId));
bind('replace-layer',()=>{
  const row=layerRows().find(r=>r.path===nativePath),a=assetFor(assetId);if(!row||!a)return;
  saveUndo();
  const {node:layer,path}=row,e={id:id(),asset:a.id,target:path,x:layer.left||0,y:layer.top||0,w:layer.canvas.width,h:layer.canvas.height,angle:0,alpha:layer.opacity??1,hidden:false};
  project.edits.push(e);layerId=e.id;nativePath=null;changeCanvas();
});
function duplicateLayer(edit=selectedLayer()){
  if(!edit)return;
  saveUndo();
  const duplicate={...edit,id:id(),target:undefined,x:edit.x+12,y:edit.y+12};
  project.edits.push(duplicate);layerId=duplicate.id;nativePath=null;setInspector('layers');changeCanvas();
}
bind('duplicate-layer',()=>duplicateLayer());
bind('layer-up',()=>reorder(1));bind('layer-down',()=>reorder(-1));
bind('remove-layer',()=>{if(!selectedLayer())return;saveUndo();project.edits=project.edits.filter(e=>e.id!==layerId);layerId=null;changeCanvas()});
bind('undo',()=>{if(!undo.length)return;redo.push(copy(project.edits));project.edits=undo.pop();changeCanvas()});
bind('redo',()=>{if(!redo.length)return;undo.push(copy(project.edits));project.edits=redo.pop();changeCanvas()});
function updateToolbar(){
  $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;
  const layers=base?(leaves(base.doc?.children).length||1)+project.edits.filter(e=>!e.target).length:0;
  $('output-info').textContent=base?`${base.image.width} × ${base.image.height} px · ${layers} 个图层`:'先导入底板';
  for(const control of ['save-version','zoom-out','zoom-in','canvas-zoom','tool-pan','tool-select','tool-refine-rect','tool-refine-lasso'])$(control).disabled=!base;
  $('finish-canvas').disabled=!base||savingFinished||composingRefine;
  $('refine-submit').disabled=!base||localModelOnly||savingFinished||composingRefine;
  $('refine-submit').textContent=composingRefine?'正在提交…':'开始精修';
}
bind('save-version',async()=>{
  if(!base)return;
  project.versions.unshift({id:id(),date:now(),name:'画布 '+(project.versions.length+1),base:project.base,edits:copy(project.edits),settings:copy(project.settings)});
  await persist();renderInspector();say('已保存一个独立画布版本');
});
function changeCanvas(){persistSoon();renderInspector();updateToolbar();redraw().catch(e=>say(e.message))}
async function resolveLayers(edits=project.edits){
  return Promise.all(edits.map(async edit=>{const asset=assetFor(edit.asset);return asset?{edit,image:(await decoded(asset.blob)).image,name:asset.name}:null})).then(rows=>rows.filter(Boolean));
}
async function composition(resolved=undefined){
  if(!base)throw Error('尚无底板');
  const fixed=base;
  const rows=resolved||await resolveLayers();
  const {width,height}=fixed.image,c=canvas(width,height),ctx=c.getContext('2d');
  const replacements=new Map(rows.filter(r=>r.edit.target).map(r=>[r.edit.target,r]));
  if(replacements.size)paintNodes(ctx,fixed.doc.children,width,height,replacements);
  else ctx.drawImage(fixed.image,0,0);
  for(const r of rows)if(!r.edit.target)paintItem(ctx,r.edit,r.image);
  return c;
}
const viewport=$('canvas-viewport');
let zoomFactor=null,tool='select',spaceHeld=false,panDrag=null;
function fitScale(){
  const css=getComputedStyle(viewport);
  const horiz=parseFloat(css.paddingLeft)+parseFloat(css.paddingRight),vert=parseFloat(css.paddingTop)+parseFloat(css.paddingBottom);
  return Math.max(.01,Math.min((viewport.clientWidth-horiz)/board.width,(viewport.clientHeight-vert)/board.height));
}
function actualZoom(){return zoomFactor??fitScale()}
function fitBoard(){
  if(!base||$('canvas').hidden)return;
  const factor=actualZoom(),width=Math.max(1,Math.floor(board.width*factor));
  $('canvas-wrap').style.width=width+'px';
  $('zoom-readout').textContent=Math.max(1,Math.round(factor*100))+'%';
  drawSelection();
}
function zoomTo(value,anchor){
  if(!base)return;
  const bounds=board.getBoundingClientRect(),v=viewport.getBoundingClientRect();
  const center={x:v.left+v.width/2,y:v.top+v.height/2},p=anchor||center;
  const ax=(p.x-bounds.left)/Math.max(1,bounds.width),ay=(p.y-bounds.top)/Math.max(1,bounds.height);
  zoomFactor=value===null?null:Math.max(.05,Math.min(6,value));
  const select=$('canvas-zoom');
  if(zoomFactor===null)select.value='fit';
  else if([...select.options].some(o=>o.value===String(zoomFactor)))select.value=String(zoomFactor);
  else{select.value='custom';select.selectedOptions[0].textContent=Math.round(zoomFactor*100)+'%'}
  fitBoard();
  if(zoomFactor===null){viewport.scrollTo(0,0);return}
  const after=board.getBoundingClientRect();
  viewport.scrollLeft+=after.left+after.width*ax-p.x;
  viewport.scrollTop+=after.top+after.height*ay-p.y;
}
new ResizeObserver(fitBoard).observe(viewport);
bind('canvas-zoom',()=>{const value=$('canvas-zoom').value;if(value!=='custom')zoomTo(value==='fit'?null:Number(value))},'onchange');
bind('zoom-out',()=>zoomTo(actualZoom()/1.25));
bind('zoom-in',()=>zoomTo(actualZoom()*1.25));
viewport.addEventListener('wheel',e=>{if(!base||(!e.ctrlKey&&!e.metaKey))return;e.preventDefault();zoomTo(actualZoom()*Math.exp(-e.deltaY*.002),{x:e.clientX,y:e.clientY})},{passive:false});
function updateHand(){
  viewport.classList.toggle('is-hand',tool==='pan'||spaceHeld);
  viewport.classList.toggle('is-grabbing',!!panDrag);
}
function usingRefineTool(){return tool==='refine-rect'||tool==='refine-lasso'}
function setTool(next){
  if(refineDrag){refineDrag=null;drawRefineBoxes()}
  tool=next;
  for(const value of ['select','pan','refine-rect','refine-lasso'])$('tool-'+value).setAttribute('aria-pressed',String(value===next));
  viewport.classList.toggle('is-refine',usingRefineTool());
  drawSelection();updateHand();
}
bind('tool-select',()=>setTool('select'));bind('tool-pan',()=>setTool('pan'));
for(const mode of ['refine-rect','refine-lasso'])bind('tool-'+mode,()=>{
  setTool(mode);viewport.focus({preventScroll:true});
});
viewport.addEventListener('pointerdown',e=>{
  if(!base||(!(tool==='pan'||spaceHeld)&&e.button!==1)||(e.button!==0&&e.button!==1))return;
  e.preventDefault();e.stopPropagation();
  panDrag={pointer:e.pointerId,x:e.clientX,y:e.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};
  viewport.setPointerCapture(e.pointerId);updateHand();
},true);
viewport.addEventListener('pointermove',e=>{
  if(panDrag?.pointer!==e.pointerId)return;
  viewport.scrollLeft=panDrag.left+panDrag.x-e.clientX;
  viewport.scrollTop=panDrag.top+panDrag.y-e.clientY;
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(event,e=>{
  if(panDrag?.pointer===e.pointerId){panDrag=null;updateHand()}
});

async function redraw(){
  const revision=++visualRevision;
  $('canvas-wrap').hidden=!base;$('canvas-empty').hidden=!!base;
  if(!base){$('canvas-info').textContent='尚未设置底板';$('zoom-readout').textContent='';return}
  const result=await composition();if(revision!==visualRevision)return;
  if(board.width!==result.width||board.height!==result.height){board.width=result.width;board.height=result.height}
  const ctx=board.getContext('2d');ctx.clearRect(0,0,board.width,board.height);ctx.drawImage(result,0,0);
  $('canvas-info').textContent=`${result.width} × ${result.height} px · 底板已锁定${project.edits.some(e=>e.target)?' · PSD 的部分复杂效果需在 Photoshop 复核':''}`;fitBoard();
}
function drawSelection(){
  const e=selectedLayer(),box=$('selection-box');box.hidden=!base||!e||usingRefineTool();
  if(e){Object.assign(box.style,{left:`${e.x/board.width*100}%`,top:`${e.y/board.height*100}%`,width:`${e.w/board.width*100}%`,height:`${e.h/board.height*100}%`,transform:`rotate(${e.angle}deg)`})}
}
function workspacePoint(e){
  const box=board.getBoundingClientRect();
  return {x:(e.clientX-box.left)*board.width/box.width,y:(e.clientY-box.top)*board.height/box.height};
}
let redrawPending=false;
function queueRedraw(){
  if(redrawPending)return;
  redrawPending=true;
  requestAnimationFrame(()=>{redrawPending=false;redraw().catch(error=>say(error.message))});
}
let resizeDrag=null;
for(const handle of document.querySelectorAll('[data-resize]')){
  handle.onpointerdown=e=>{
    const edit=selectedLayer();if(!edit||e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    const {x,y,w,h,angle}=edit;
    resizeDrag={pointer:e.pointerId,id:edit.id,start:workspacePoint(e),x,y,w,h,angle,corner:handle.dataset.resize,started:false};
    handle.setPointerCapture(e.pointerId);
  };
  handle.onpointermove=e=>{
    if(resizeDrag?.pointer!==e.pointerId)return;
    const d=resizeDrag,edit=selectedLayer();if(edit?.id!==d.id)return;
    const p=workspacePoint(e),a=d.angle*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
    const dx=p.x-d.start.x,dy=p.y-d.start.y;
    const sx=d.corner.endsWith('e')?1:-1,sy=d.corner.startsWith('s')?1:-1;
    let w=Math.max(1,Math.min(6000,d.w+sx*(dx*cos+dy*sin)));
    let h=Math.max(1,Math.min(6000,d.h+sy*(-dx*sin+dy*cos)));
    if(e.shiftKey){
      const factor=Math.abs(w/d.w-1)>Math.abs(h/d.h-1)?w/d.w:h/d.h;
      const next=Math.max(1/Math.min(d.w,d.h),Math.min(factor,6000/Math.max(d.w,d.h)));
      w=d.w*next;h=d.h*next;
    }
    if(!d.started&&Math.abs(w-d.w)+Math.abs(h-d.h)<1)return;
    if(!d.started){saveUndo();d.started=true}
    const mx=sx*(w-d.w)/2,my=sy*(h-d.h)/2;
    edit.w=Math.round(w);edit.h=Math.round(h);
    edit.x=Math.round(d.x+d.w/2+mx*cos-my*sin-edit.w/2);
    edit.y=Math.round(d.y+d.h/2+mx*sin+my*cos-edit.h/2);
    drawSelection();queueRedraw();
  };
  handle.onpointerup=handle.onpointercancel=()=>{if(resizeDrag?.started)changeCanvas();resizeDrag=null};
}

let canvasDrag=null;
board.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-art-canvas'))e.preventDefault()};
board.ondrop=guard(e=>{const key=e.dataTransfer.getData('application/x-art-canvas');if(key){e.preventDefault();return place(key,photoPoint(e,board))}});
board.onpointerdown=e=>{
  if(e.button!==0||!base)return;
  if(usingRefineTool()){
    if(refineRects.length>=maxRefineRegions){$('refine-area-status').textContent='已达到 32 处，可先撤回或清除选区。';return}
    viewport.focus({preventScroll:true});
    const start=photoPoint(e,board);
    refineDrag={id:e.pointerId,start,points:tool==='refine-lasso'?[start]:null};
    board.setPointerCapture(e.pointerId);return;
  }
  const p=workspacePoint(e);
  const hit=[...project.edits].reverse().find(o=>{
    if(o.hidden)return false;
    const a=-(o.angle||0)*Math.PI/180,x=p.x-o.x-o.w/2,y=p.y-o.y-o.h/2;
    return Math.abs(x*Math.cos(a)-y*Math.sin(a))<=o.w/2&&Math.abs(x*Math.sin(a)+y*Math.cos(a))<=o.h/2;
  });
  pickLayer(hit);if(!hit)return;
  canvasDrag={id:hit.id,px:p.x,py:p.y,x:hit.x,y:hit.y,started:false};board.setPointerCapture(e.pointerId);
};
board.onpointermove=e=>{
  if(refineDrag?.id===e.pointerId){
    drawRefineBoxes(currentRefineShape(refineDrag,photoPoint(e,board)));return;
  }
  if(!canvasDrag)return;
  const p=workspacePoint(e),d=canvasDrag,edit=project.edits.find(e=>e.id===d.id);if(!edit)return;
  if(!d.started&&p.x===d.px&&p.y===d.py)return;
  if(!d.started){saveUndo();d.started=true}
  edit.x=d.x+p.x-d.px;edit.y=Math.round(d.y+p.y-d.py);edit.x=Math.round(edit.x);drawSelection();queueRedraw();
};
function endBoardPointer(e,commit){
  if(refineDrag?.id===e.pointerId){
    const drag=refineDrag;refineDrag=null;
    if(commit){
      const rect=currentRefineShape(drag,photoPoint(e,board));
      if(rect.w>=4&&rect.h>=4&&(!rect.points||rect.points.length>=3))refineRects.push(rect);
    }
    drawRefineBoxes();return;
  }
  if(canvasDrag?.started)changeCanvas();canvasDrag=null;
}
board.onpointerup=e=>endBoardPointer(e,true);
board.onpointercancel=board.onlostpointercapture=e=>endBoardPointer(e,false);
let clipboard=null;
document.addEventListener('keyup',e=>{if(e.code==='Space'){spaceHeld=false;updateHand()}});
window.addEventListener('blur',()=>{spaceHeld=false;panDrag=null;updateHand()});
document.addEventListener('keydown',guard(e=>{
  if(page!=='canvas'||e.target.closest('input,select,textarea,[contenteditable="true"]')||document.querySelector('dialog[open]'))return;
  const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase(),edit=selectedLayer();
  if(e.code==='Space'&&!e.target.closest('button,summary')){e.preventDefault();spaceHeld=true;updateHand();return}
  if(!mod&&key==='v'){setTool('select');return}
  if(!mod&&key==='h'){setTool('pan');return}
  if(base&&!mod&&!e.altKey&&(key==='r'||key==='l')){setTool(key==='r'?'refine-rect':'refine-lasso');return}
  if(mod&&key==='z'&&usingRefineTool()&&!e.shiftKey){e.preventDefault();$('refine-undo').click();return}
  if(mod&&key==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click();return}
  if(key==='escape'){if(usingRefineTool())setTool('select');selectionMode=null;selectionDrag=null;drawSourceMarks();renderSources();pickLayer(null);return}
  if(mod&&key==='c'&&edit){e.preventDefault();clipboard={edit:copy(edit),owner:project.id};return}
  if(mod&&key==='v'&&clipboard?.owner===project.id){e.preventDefault();duplicateLayer(clipboard.edit);return}
  if(mod&&key==='d'&&edit){e.preventDefault();duplicateLayer(edit);return}
  if(!edit)return;
  if(key==='delete'||key==='backspace'){e.preventDefault();$('remove-layer').click();return}
  const d=e.shiftKey?10:1,moves={arrowright:[d,0],arrowleft:[-d,0],arrowup:[0,-d],arrowdown:[0,d]};
  if(moves[key]){e.preventDefault();saveUndo();edit.x+=moves[key][0];edit.y+=moves[key][1];changeCanvas()}
}));

async function previewAsset(file){
  const response=await fetch('/demo/'+file+'.webp');
  if(!response.ok)throw Error('无法载入演示素材');
  return png(await bitmap(await response.blob()));
}
async function demoProject(){
  const sample=fresh();sample.name='休闲小游戏 · 示例项目';
  const [main,paper,jelly,drawn]=await Promise.all(['cream','paper','jelly','drawn'].map(previewAsset));
  const {image:baseImage}=await openRaster(main,'image');
  sample.base={blob:main,preview:main,kind:'image',name:'奶油卡通主图',width:baseImage.width,height:baseImage.height};
  sample.refs=[{id:id(),name:'纸艺参考',blob:paper},{id:id(),name:'软糖参考',blob:jelly}];
  sample.settings.variants=1;
  const cells=[['纸艺范例',paper],['软糖范例',jelly],['手绘范例',drawn]].map(([name,result],column)=>({id:id(),name,result,state:'completed',column,variant:1}));
  sample.runs=[{id:id(),sample:true,created:Date.now(),settings:copy(sample.settings),cols:3,before:main,cells}];
  localStorage.setItem('art-canvas-page:'+sample.id,'canvas');
  localStorage.setItem('art-canvas-source:'+sample.id,'cell:'+cells[0].id);
  return sample;
}

async function workflowAsset(asset){
  const endpoint='/api/workflow/assets/'+encodeURIComponent(asset.id);
  const response=await fetch(endpoint);
  if(!response.ok)throw Error('无法读取清单素材 '+asset.name);
  return response.blob();
}
async function workflowMain(asset){
  const blob=await workflowAsset(asset),{image,doc}=await decoded(blob,asset.kind);
  return {blob,preview:await png(image),kind:asset.kind,name:asset.name,width:image.width,height:image.height,layerCount:leaves(doc?.children).length};
}
async function readWorkflowSession(){
  const response=await fetch('/api/workflow/session');
  if(response.status===404)return null;
  if(!response.ok)throw Error('读取项目清单失败');
  return response.json();
}
function workflowPrompt(settings){
  const scope={materials:'替换背景美术、角色和道具，保留界面控件。',ui:'只重新设计按钮、图标及面板，保留背景、角色和道具。',restyle:'为现有素材和控件换成统一的美术风格。'}[settings.scope]||'';
  const strength={subtle:'只用轻微材质或配色变化。',balanced:'在原有边界内明显更新造型和材质。',bold:'在允许范围内明显重塑造型、材质和光照。'}[settings.strength]||'';
  return [settings.prompt,scope,strength,settings.title?`保留游戏名「${settings.title}」。`:''].filter(Boolean).join('\n');
}
async function createWorkflowProject(data){
  const owner=fresh();owner.id=data.id;owner.name=data.name;
  owner.base=owner.generationMain=owner.manifestMain=await workflowMain(data.main);
  owner.refs=await Promise.all(data.references.map(async ref=>({id:ref.id,name:ref.name,focus:ref.focus||'',blob:await workflowAsset(ref)})));
  const groups=new Map();
  for(const slot of data.slots){
    const key=slot.referenceIds.join(','),group=groups.get(key)||{ids:slot.referenceIds,count:0};
    group.count++;groups.set(key,group);
  }
  const [first,...rest]=groups.values(),prompt=workflowPrompt(data.settings);
  owner.settings.prompt=prompt;owner.settings.count=Math.min(first?.count||1,32);owner.settings.referenceIds=first?.ids||[];
  owner.generationTasks=rest.map(group=>({prompt,count:Math.min(group.count,32),refs:owner.refs.filter(ref=>group.ids.includes(ref.id)).map(ref=>({...ref}))}));
  return owner;
}
async function syncWorkflowResults(data,owner){
  const known=owner.runs.find(run=>run.id===data.id+'-external');
  if(!owner.manifestMain)owner.manifestMain=await workflowMain(data.main);
  const main=owner.manifestMain;
  const run=known||{id:data.id+'-external',external:true,main,before:main.preview,created:now(),settings:copy(owner.settings),cells:[]};
  const ids=new Set(run.cells.map(cell=>cell.stagedId||cell.id));
  const incoming=[];
  for(const asset of data.results){
    const slot=data.slots.find(item=>item.slot===asset.slot);
    if(ids.has(asset.id)||!slot)continue;
    const {image}=await decoded(await workflowAsset(asset)),result=await png(image);
    incoming.push({id:asset.id,stagedId:asset.id,slot:slot.slot,task:slot.column,result,name:`${taskLetter(slot.column)}${slot.variant}`,state:'completed',width:image.width,height:image.height});
  }
  if(incoming.length){
    run.cells.push(...incoming);run.cells.sort((a,b)=>(a.slot||0)-(b.slot||0));
    if(!known)owner.runs.unshift(run);
  }
  if(data.final&&!finals(owner).some(item=>item.id===data.final.id)){
    const result=await workflowAsset(data.final),{image}=await decoded(result);
    owner.finals=[{id:data.final.id,result,name:data.final.name,width:image.width,height:image.height,created:now()},...finals(owner)];
  }
  await persist(owner);return incoming.length;
}
bind('sync-workflow-session',async()=>{
  const data=await readWorkflowSession();if(!data)return;
  const owner=activeProjects().find(item=>item.id===data.id);
  if(!owner)throw Error('先在回收站恢复该清单项目，或重新载入它的备份');
  const count=await syncWorkflowResults(data,owner);
  if(owner!==project)await activate(owner);
  await show('generate');say(count?`已同步 ${count} 张生成结果`:'已同步工作流清单');
});
bind('import-workflow-final',async e=>{
  const owner=project,file=e.target.files[0];e.target.value='';if(!file)return;
  const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer());
  if(bytes.length!==8||bytes.some((byte,index)=>byte!==[137,80,78,71,13,10,26,10][index]))throw Error('请选择 PNG 终版');
  const {image}=await decoded(file),previous=finals(owner);
  owner.finals=[{id:id(),name:file.name.replace(/\.png$/i,''),result:file,width:image.width,height:image.height,created:now()},...previous];
  try{await persist(owner)}catch(error){owner.finals=previous;throw error}
  updateFinishedProject(owner);say('终版已加入成品管理');
},'onchange');
bind('manual-psd-source',async()=>{
  const {cell,owner,run}=viewed||{};
  if(!cell||!run.finalOnly||run.draft)return;
  $('result-dialog').close();
  if(owner!==project)await activate(owner);
  if(owner!==project)return;
  sourceId='final:'+cell.id;await show('canvas');
  say('从来源图圈选需要分层的元素，收录后可导出选区 PSD');
});
bind('export-selection-psd',async()=>{
  if(!source||!sourceId.startsWith('final:'))return;
  const owner=project,key=sourceId,original=source;
  const chosen=owner.assets.filter(asset=>!asset.removed&&asset.sourceId===key&&asset.rect);
  if(!chosen.length)throw Error('先圈选并收录需要分层的元素');
  const children=[];
  for(const asset of chosen){
    const {image}=await decoded(asset.blob);
    children.push({name:asset.name,left:asset.rect.x,top:asset.rect.y,canvas:image});
  }
  if(owner!==project||key!==sourceId)return;
  const out=canvas(original.width,original.height);
  paintNodes(out.getContext('2d'),children,out.width,out.height);
  children.push({name:'终版原图（隐藏参考）',left:0,top:0,hidden:true,canvas:original});
  const bytes=agPsd.writePsdUint8Array({width:out.width,height:out.height,canvas:out,children},{generateThumbnail:false});
  download(new Blob([bytes],{type:'application/octet-stream'}),owner.name+'-选区分层.psd');
  say(`已导出 ${chosen.length} 个选区图层`);
});
await guard(async()=>{
  projects=await loadAll();
  let selected,sessionError;
  try{
    const session=await readWorkflowSession();
    if(session&&!await wasPurged(session.id)){
      selected=projects.find(item=>item.id===session.id);
      if(!selected){selected=await createWorkflowProject(session);await persist(selected);projects.push(selected)}
      $('sync-workflow-session').hidden=false;
      if(!selected.deletedAt)await syncWorkflowResults(session,selected);
    }
  }catch(error){sessionError=error.message}
  if(!activeProjects().length){const next=sharedPreview&&!projects.length?await demoProject():fresh();projects.push(next);await persist(next)}
  const active=selected&&!selected.deletedAt?selected:activeProjects().find(p=>p.id===localStorage.getItem('art-canvas-active')||p.id===localStorage.getItem('mini-game-ui-active'))||activeProjects()[0];
  await activate(active);
  if(sharedPreview){
    document.querySelector('.current-project').append(node('small','内网演示','lan-preview-badge'));
  }
  if(lanAccess){
    document.querySelector('.current-project').append(node('small','内网访问','lan-preview-badge'));
  }
  if(active===project)await show(lastPage(active));
  if(lanAccess)say('内网工作台 · 项目保存在当前浏览器 · 生图和解析使用主机本机入口');
  if(sharedPreview){if(page==='canvas')toggleSource(true);say('内网演示含预置风格范例。项目与编辑保存在当前浏览器。')}
  if(sessionError)say(sessionError);
})();
