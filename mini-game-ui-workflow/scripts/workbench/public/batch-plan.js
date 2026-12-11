(function publish(root){
  const modes=['auto','directions','together'];
  function planBatch(settings,references,{offset=0,lockedMode}={}){
    const refs=references.map(({id})=>id);
    const requested=settings.referenceMode||'auto';
    if(!modes.includes(requested))throw Error('参考方式无效');
    const count=Number(settings.count)||0;
    const variants=Number(settings.variants);
    if(!Number.isInteger(count)||count<0||count>32)throw Error('总张数须为 0–32 的整数');
    if(!count&&(!Number.isInteger(variants)||variants<1||variants>4))throw Error('变种数须为 1–4 的整数');
    const mode=lockedMode||(requested==='auto'?(count>0&&count<refs.length?'together':'directions'):requested);
    if(!offset&&mode==='directions'&&count>0&&count<refs.length)throw Error('总张数少于参考图数。请选择共同参考，或减少参考图。');
    const columns=mode==='together'?1:Math.max(1,refs.length);
    const total=count||columns*variants;
    const slots=Array.from({length:total},(_,index)=>{
      const seq=offset+index,column=seq%columns;
      return {slot:seq+1,column,variant:Math.floor(seq/columns)+1,referenceIds:mode==='together'?refs:refs[column]?[refs[column]]:[]};
    });
    return {mode,columns,slots};
  }
  const api={planBatch};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.UIBatchPlan=api;
})(globalThis);
