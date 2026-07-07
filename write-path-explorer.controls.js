/*
 * write-path-explorer.controls.js — wiring: build/read/write/scan/seek
 * handlers, batch editor, branch/tag/merge controls, integrity lab, packs,
 * the writer race, and GC. Depends on core+state+render.
 */
/* ---------- wiring ---------- */
function freshBuild(){
  idbClear(CHUNKS); idbClear(META);
  badHashes=new Set();
  POOL.clear(); naiveBytes=0; commits=[]; selected=-1; selectedKey=null; pickedChunk=null;
  branches=new Map(); tags=new Map(); currentBranch=null;
  traceLog=[]; const rb=el('readbar'); if(rb){ rb.hidden=true; renderTraceLog(); }
  const n=+el('nkeys').value;
  const entries=Array.from({length:n},(_,i)=>({k:(i+1)*10, v:1}));
  commitOp(n>0? `build n=${n}` : 'genesis: empty', entries, -1, null);
  branches.set('main', 0); currentBranch='main';
  renderStrip(); renderBranchBar();
  el('inspector').textContent='click any chunk — a tree node, a ribbon box, a lens bar, or a store tile — and its identity, provenance, and contents land here.';
}
el('nkeys').oninput=()=>{ el('nval').textContent=el('nkeys').value; };
el('avg').onchange=renderCfgHint;
el('seed').addEventListener('input',renderCfgHint);
el('rebuild').onclick=freshBuild;
el('startempty').onclick=()=>{ el('nkeys').value=0; el('nval').textContent='0'; freshBuild(); };
el('insert').onclick=()=>{ const v=parseInt(el('keyin').value,10);
  if(Number.isFinite(v)) { doInsert(v); el('keyin').value=''; } else hint('type an integer key first'); };
el('keyin').addEventListener('keydown',e=>{ if(e.key==='Enter') el('insert').click(); });
el('update').onclick=()=>{ if(selectedKey!=null) doUpdate(selectedKey); };
el('delete').onclick=()=>{ if(selectedKey!=null) doDelete(selectedKey); };
let rngCounter=1;
el('randop').onclick=()=>randomOp(mulberry(fnv('rop'+(rngCounter++)+el('seed').value)));
el('batchtoggle').onclick=()=>{
  const bp=el('batchpanel'); bp.hidden=!bp.hidden;
  if(!bp.hidden){ el('batchtext').focus(); refreshBatchSummary(); }
};
el('batchclose').onclick=()=>{ el('batchpanel').hidden=true; };

function refreshBatchSummary(){
  const r=parseBatch(el('batchtext').value, cur().entries);
  const sm=el('batchsummary');
  if(!r.ops.length && !r.errors.length){
    sm.innerHTML='one op per line — staged in order (read-your-own-writes), landed as ONE commit. Ctrl+Enter commits.';
    el('batchcommit').disabled=true; return;
  }
  if(r.errors.length){
    sm.innerHTML=`<span class="berr">${r.errors.length} error${r.errors.length===1?'':'s'} — the batch is atomic, nothing lands: ${r.errors[0]}</span>`;
    el('batchcommit').disabled=true; return;
  }
  sm.innerHTML=`<span class="bok">staged: ${r.ops.length} op${r.ops.length===1?'':'s'} — ${r.ins} insert · ${r.upd} update · ${r.del} delete`+
    (r.dups.length? ` · keys ${r.dups.join(', ')} touched twice (last line wins)`:'')+`</span>`;
  el('batchcommit').disabled=false;
}
el('batchtext').addEventListener('input',refreshBatchSummary);
el('batchtext').addEventListener('keydown',e=>{
  if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){ e.preventDefault(); el('batchcommit').click(); }
});

el('batchcommit').onclick=()=>{
  const r=parseBatch(el('batchtext').value, cur().entries);
  if(r.errors.length || !r.ops.length) return;
  const map=new Map(cur().entries.map(e=>[e.k,e.v]));
  const touched=new Set();
  r.ops.forEach(op=>{ touched.add(op.k);
    if(op.op==='del') map.delete(op.k); else map.set(op.k,op.v); });
  const es=[...map.entries()].map(([k,v])=>({k,v})).sort((a,b)=>a.k-b.k);
  commitOp(`batch ×${r.ops.length} (${r.ins}i·${r.upd}u·${r.del}d)`, es, selected, null, {touchedKeys:touched});
  el('batchtext').value=''; refreshBatchSummary();
};

el('batchfill').onclick=()=>{
  const es=baseEntries();
  const rng=mulberry(fnv('batch'+(rngCounter++)+el('seed').value));
  const lines=[];
  for(let t=0;t<5;t++){
    const roll=rng();
    if(roll<0.6 || es.length<6){
      for(let a=0;a<30;a++){
        if(es.length<2){ const k=50+Math.floor(rng()*100);
          if(!es.some(e=>e.k===k)){ es.push({k,v:1}); es.sort((x,y)=>x.k-y.k); lines.push(`${k}`); break; } continue; }
        const i=Math.floor(rng()*(es.length-1));
        const g1=es[i].k, g2=es[i+1].k;
        if(g2-g1>1){ const k=g1+1+Math.floor(rng()*(g2-g1-1));
          if(!es.some(e=>e.k===k)){ es.push({k,v:1}); es.sort((x,y)=>x.k-y.k); lines.push(`${k}`); break; } }
      }
    } else if(roll<0.85){ const e=es[Math.floor(rng()*es.length)]; e.v++; lines.push(`${e.k}=${e.v}`); }
    else if(es.length>6){ const i=Math.floor(rng()*es.length); lines.push(`-${es[i].k}`); es.splice(i,1); }
  }
  el('batchpanel').hidden=false;
  el('batchtext').value=lines.join('\n');
  refreshBatchSummary();
};
el('stress').onclick=()=>{
  animWrites=false;
  try{ for(let i=0;i<10;i++) randomOp(mulberry(fnv('st'+(rngCounter++)+el('seed').value))); }
  finally{ animWrites=true; }
};
el('converge').onclick=()=>{
  const c=cur();
  if(!c.entries.length){
    el('narration').innerHTML='<b>convergence</b>: the empty tree is trivially convergent — insert something first.';
    return;
  }
  const rng=mulberry(fnv('conv|'+(rngCounter++)));
  const order=[...c.entries];
  for(let i=order.length-1;i>0;i--){ const j=Math.floor(rng()*(i+1)); [order[i],order[j]]=[order[j],order[i]]; }
  // scratch replica: build incrementally in the shuffled order, then remove any
  // chunk it minted that the real store didn't already hold (content addressing
  // makes the final chunks collide with the real ones if — and only if — the
  // replica converged).
  const before=new Set(POOL.keys());
  let acc=[], root=null;
  for(const e of order){ acc.push({...e}); acc.sort((a,b)=>a.k-b.k); root=buildTree(acc, c.cfg.avg, c.cfg.seed); }
  for(const h of [...POOL.keys()]) if(!before.has(h)) POOL.delete(h);
  const same = root===c.rootHash;
  el('narration').innerHTML = same
    ? `<b>convergence ✓</b> an independent replica inserted the same ${order.length} keys in a random order, one commit at a time — its final root <b>${root.slice(0,10)}</b> is byte-identical to this commit's. History-independence is why diff, merge, and sync work at all.`
    : `<b>convergence FAILED</b> — replica root ${root? root.slice(0,10):'∅'} ≠ ${c.rootHash.slice(0,10)}. That would be a model bug; please report it.`;
};

function cancelReadAnim(){
  if(readAnim){
    if(readAnim.timer) clearInterval(readAnim.timer);
    if(readAnim.group && readAnim.pos<readAnim.steps.length-1){
      readAnim.group.rows.push('— interrupted (a new operation took over)');
      readAnim.group.verdict='interrupted';
    }
  }
  readAnim=null;
  d3.selectAll('circle.cursor-dot').remove();
  const rc=el('readcaption'); if(rc) rc.hidden=true;
  document.querySelectorAll('#ribbon .keycell.scanflash').forEach(e2=>e2.classList.remove('scanflash'));
}

/** Render the accumulated journal: every past trace as a titled group, the live
    trace's newest row highlighted. The log persists across operations so runs
    can be compared side by side; only 'clear' (or Rebuild) empties it. */
function renderTraceLog(){
  const log=el('rlog'); if(!log) return;
  const jc=el('jcount');
  if(jc) jc.textContent= traceLog.length? `${traceLog.length} trace${traceLog.length===1?'':'s'}` : 'empty';
  if(!traceLog.length){
    log.innerHTML='<tr><td class="fhint">no traces yet — every read, write, diff, merge, and seek logs its algorithm here</td></tr>';
    return;
  }
  const parts=[];
  traceLog.forEach(gr=>{
    parts.push(`<tr class="rgroup"><td>${gr.title}${gr.verdict? ' — '+gr.verdict:''}</td></tr>`);
    const live = readAnim && readAnim.group===gr;
    gr.rows.forEach((r,i)=>parts.push(`<tr class="${live&&i===gr.rows.length-1?'rcur':''}"><td>${r}</td></tr>`));
  });
  log.innerHTML=parts.join('');
  const curRow=log.querySelector('tr.rcur')||log.lastElementChild;
  if(curRow) curRow.scrollIntoView({block:'nearest'});
}
function newTraceGroup(title){
  const gr={title, rows:[], verdict:''};
  traceLog.push(gr);
  if(traceLog.length>30) traceLog.shift(); // bound the journal
  return gr;
}

/** Flatten the read into ALGORITHM-GRANULARITY steps: every node fetch, every
    child maxKey comparison (the seek rule, one compare at a time), every leaf
    scan compare, then the verdict. This is what the cursor animation walks. */
function buildReadSteps(res, k){
  const steps=[]; let fetchNo=0;
  const ord=n=>['1st','2nd','3rd'][n-1]||n+'th';
  res.steps.forEach(st=>{
    fetchNo++;
    if(st.corrupt){
      steps.push({type:'fetch', node:st.node,
        txt:`fetch ${st.node.hash.slice(0,10)} — ${ord(fetchNo)} store read…`});
      steps.push({type:'stop', node:st.node,
        txt:`re-hash: the bytes hash to ${st.actual.slice(0,10)}, but the NAME says ${st.node.hash.slice(0,10)} → CORRUPTION DETECTED — the read halts (ProllyCorruptionException); no external truth was needed`});
      return;
    }
    steps.push({type:'fetch', node:st.node,
      txt:`fetch ${st.node.hash.slice(0,10)} — ${st.leaf?'leaf':'L'+st.node.level} node, ${ord(fetchNo)} store read · re-hashed ✓`});
    if(!st.leaf){
      for(let i=0;i<st.node.children.length;i++){
        const kid=POOL.get(st.node.children[i]);
        const mx=kid? kid.span[1] : null;
        const hit=kid && mx>=k;
        steps.push({type:'cmp', node:st.node, childHash:st.node.children[i],
          txt: hit? `compare: k=${k} ≤ maxKey ${mx} of child ${i+1} → descend ↓`
                  : `compare: k=${k} > maxKey ${mx} of child ${i+1} → skip right`});
        if(hit) break;
      }
      if(st.chosen<0) steps.push({type:'stop', node:st.node,
        txt:`k=${k} > every maxKey (${st.node.span[1]}) → STOP: not in this tree, no descent needed`});
    } else {
      for(const e of st.node.entries){
        if(e.k<k){ steps.push({type:'scan', node:st.node, ek:e.k, txt:`leaf scan: ${e.k} < ${k} → next entry`}); continue; }
        if(e.k===k){ steps.push({type:'scan', node:st.node, ek:e.k, txt:`leaf scan: ${e.k} == ${k} ✓ match`}); }
        else { steps.push({type:'scan', node:st.node, ek:e.k, txt:`leaf scan: ${e.k} > ${k} → passed the slot: key absent`}); }
        break;
      }
      steps.push({type:'verdict', node:st.node,
        txt: st.entry? `read the value: v${st.entry.v}` : `NOT FOUND — the sorted scan proved absence`});
    }
  });
  return steps;
}

function applyStepsUpTo(pos){
  const A=readAnim; if(!A) return;
  A.pos=Math.max(0, Math.min(pos, A.steps.length-1));
  const visited=new Set();
  A.group.rows=[];
  for(let i=0;i<=A.pos;i++){
    const s1=A.steps[i];
    if(s1.type==='fetch') visited.add(s1.node.hash);
    A.group.rows.push(s1.txt);
  }
  const svg=d3.select('#aftersvg');
  svg.selectAll('g.nd').classed('cmping',false).classed('cursorat',false);
  const st=A.steps[A.pos];
  if(A.mode==='read' || A.mode==='seek' || A.mode==='scan'){
    readPath={commit:A.commit, set:visited};
    svg.selectAll('g.nd')
      .classed('onread',function(){ return visited.has(this.getAttribute('data-hash')); });
  } else if(A.mode==='write'){
    // write mode: progressive reveal — a written chunk stays veiled until its
    // wbuild step emits it
    const built=new Set();
    for(let i=0;i<=A.pos;i++){ const s2=A.steps[i];
      if((s2.type==='wbuild'||s2.type==='wroot') && s2.node) built.add(s2.node.hash); }
    svg.selectAll('g.nd').classed('notyet',function(){
      const h=this.getAttribute('data-hash');
      return A.written.has(h) && !built.has(h);
    });
  }
  if(st.hashes){
    const hs=new Set(st.hashes);
    svg.selectAll('g.nd').classed('cmping',function(){ return hs.has(this.getAttribute('data-hash')); });
  }
  if(st.node) svg.selectAll('g.nd').filter(function(){ return this.getAttribute('data-hash')===st.node.hash; })
    .classed('cursorat',true);
  if(st.type==='cmp'){
    svg.selectAll('g.nd').filter(function(){ return this.getAttribute('data-hash')===st.childHash; })
      .classed('cmping',true);
  }
  const at=st.node? afterNodePos.get(st.node.hash) : null;
  if(at){
    const holder=svg.select('g').select('g');
    let dot=holder.select('circle.cursor-dot');
    if(dot.empty()) dot=holder.append('circle').attr('class','cursor-dot').attr('r',5)
      .attr('cx',at.x+NW/2).attr('cy',at.y+NH/2);
    (reduced? dot : dot.transition().duration(300)).attr('cx',at.x+NW/2).attr('cy',at.y+NH/2);
  }
  document.querySelectorAll('#ribbon .keycell.scanflash').forEach(e2=>e2.classList.remove('scanflash'));
  if(st.ek!=null){
    const kc=document.querySelector(`#ribbon .keycell[data-k="${st.ek}"]`);
    if(kc) kc.classList.add('scanflash');
  }
  if(st.type==='wbuild' && st.node && st.node.level===0){
    const cb=document.querySelector(`#ribbon .chunkbox[data-hash="${st.node.hash}"]`);
    if(cb){ cb.classList.remove('flashit'); void cb.offsetWidth; cb.classList.add('flashit'); }
  }
  el('rstatus').textContent=`step ${A.pos+1}/${A.steps.length}`;
  const capEl=el('readcaption');
  capEl.hidden=false;
  capEl.textContent=`step ${A.pos+1}: ${st.txt}`;
  if(A.pos===A.steps.length-1){
    stopReadPlay();
    if(A.mode==='read'){
      A.group.verdict=A.res.corrupt? 'CORRUPTION DETECTED' : A.res.found? `FOUND v${A.res.entry.v}`:'NOT FOUND';
      el('rverdict').innerHTML=A.res.corrupt
        ? `<span class="iorph">CORRUPTION DETECTED</span>`
        : A.res.found
        ? `<span class="inew">FOUND v${A.res.entry.v}</span>` : `<span class="iorph">NOT FOUND</span>`;
      el('narration').innerHTML=`<b>read k=${A.k}</b> at ${cshort(A.commit)}: ${A.res.found?'FOUND v'+A.res.entry.v:'NOT FOUND'} `+
        `in ${A.res.steps.length} fetch${A.res.steps.length===1?'':'es'} — the cyan path is everything the lookup touched; `+
        `every other chunk stayed cold.`;
    } else if(A.mode==='write'){
      A.group.verdict=`+${A.written.size} chunks`;
      el('rverdict').innerHTML=`<span class="inew">+${A.written.size} chunks</span>`;
    } else if(A.mode==='cas'){
      A.group.verdict='linear ✓';
      el('rverdict').innerHTML=`<span class="inew">linear ✓ no fork</span>`;
    } else if(A.mode==='scan'){
      const r=A.scanRes;
      A.group.verdict= r.corrupt? 'CORRUPTION DETECTED' : `${r.results.length} keys`;
      el('rverdict').innerHTML= r.corrupt
        ? `<span class="iorph">CORRUPTION DETECTED</span>`
        : `<span class="inew">${r.results.length} key${r.results.length===1?'':'s'} · ${r.fetched.size} fetches</span>`;
    } else if(A.mode==='seek'){
      A.group.verdict=A.seekVerdict;
      el('rverdict').innerHTML=A.seekVerdict==='out of range'
        ? `<span class="iorph">out of range</span>` : `<span class="inew">${A.seekVerdict}</span>`;
    } else if(A.mode==='merge'){
      A.group.verdict=A.conflicts? `${A.conflicts} conflict${A.conflicts===1?'':'s'} resolved` : 'clean merge';
      el('rverdict').innerHTML=A.conflicts
        ? `<span class="iorph">${A.conflicts} conflict${A.conflicts===1?'':'s'} resolved</span>`
        : `<span class="inew">clean merge</span>`;
    } else {
      A.group.verdict=`Δ ${A.delta} keys`;
      el('rverdict').innerHTML=`<span class="ishared">Δ ${A.delta} keys</span>`;
    }
  } else {
    A.group.verdict='';
    el('rverdict').textContent='…';
  }
  renderTraceLog();
}

function stopReadPlay(){
  const A=readAnim; if(!A) return;
  if(A.timer){ clearInterval(A.timer); A.timer=null; }
  const b=el('rplay'); if(b) b.textContent='▶';
}
function startReadPlay(){
  const A=readAnim; if(!A || A.timer) return;
  if(A.pos>=A.steps.length-1) A.pos=-1; // replay from the top
  A.timer=setInterval(()=>{
    if(A.pos<A.steps.length-1) applyStepsUpTo(A.pos+1); else stopReadPlay();
  }, 450);
  const b=el('rplay'); if(b) b.textContent='⏸';
}

/** Per-level three-zone decomposition of a write, computed from the REAL trees:
    hash-equal prefix (skipped by reference), the rebuilt middle, hash-equal
    suffix (the resync). Content addressing makes hash equality exactly "zone". */
function buildWriteSteps(parent, c){
  const steps=[];
  steps.push({type:'wop', txt:`${c.label} — merge the edit into the sorted stream (base: ${cshort(parent.id)})`});
  if(!c.rootHash){
    steps.push({type:'wempty', txt:'last key removed — the tree is ∅; every old chunk is now orphaned'});
  } else {
    const rootLevel=POOL.get(c.rootHash).level;
    const oldRootLevel=parent.rootHash&&POOL.has(parent.rootHash)? POOL.get(parent.rootHash).level : -1;
    // L0: the REAL mechanism — replay the fast-forward walk (differential-pinned
    // to the build) when this is a plain tree write with a readable base
    const canFF = c.parent2==null && !parent.pruned;
    let Lstart=0;
    if(canFF){
      Lstart=1;
      const A=new Map(parent.entries.map(e=>[e.k,e.v]));
      const B=new Map(c.entries.map(e=>[e.k,e.v]));
      const edits=[];
      B.forEach((v,k)=>{ if(!A.has(k)||A.get(k)!==v) edits.push({k,v}); });
      A.forEach((v,k)=>{ if(!B.has(k)) edits.push({k,v:null}); });
      edits.sort((x,y)=>x.k-y.k);
      const ff=ffApply(parent.rootHash, edits, c.cfg.avg, c.cfg.seed);
      let run=[];
      const flush=()=>{
        if(!run.length) return;
        const keys=run.reduce((a,n)=>a+n.count,0);
        steps.push({type:'wskip', hashes:run.map(n=>n.hash),
          txt:`L0: fast-forward — skip ${run.length} leaf${run.length===1?'':'s'} (${keys} keys) by reference; the cursor never opens them`});
        run=[];
      };
      ff.steps.forEach(st=>{
        if(st.t==='skip'){ run.push(st.node); return; }
        flush();
        if(st.t==='open') steps.push({type:'wlevel',
          txt:`L0: open leaf ${st.node.hash.slice(0,10)} [${st.node.span[0]}‥${st.node.span[1]}] — merge the due edits, re-chunk through the splitter`});
        else if(st.t==='emit') steps.push({type:'wbuild', node:st.node,
          txt:`L0: emit ${st.node.hash.slice(0,10)} [${st.node.span[0]}‥${st.node.span[1]}] · ${st.node.count} keys`});
        else if(st.t==='resync') steps.push({type:'wlevel',
          txt:`L0: boundary aligned after ${st.k} — back in sync with the old run`});
      });
      flush();
    }
    for(let L=Lstart;L<=rootLevel;L++){
      const neu=lensLevelNodes(c.rootHash,L);
      if(L>oldRootLevel && oldRootLevel>=0){
        steps.push({type:'wlevel', txt:`L${L}: the tree grew a level — a new grouping is born above the old root`});
      }
      // run-based decomposition: consecutive written/shared runs — honest for
      // scattered batch edits, identical to prefix/suffix zones for one edit
      const runs=[]; let run=null;
      neu.forEach(n=>{ const w=c.written.has(n.hash);
        if(!run||run.w!==w){ run={w,nodes:[n]}; runs.push(run); } else run.nodes.push(n); });
      runs.forEach((r,ri)=>{
        if(!r.w){
          const tail=ri===runs.length-1 && ri>0;
          steps.push({type:'wskip', hashes:r.nodes.map(n=>n.hash),
            txt:`L${L}: ${r.nodes.length} chunk${r.nodes.length===1?'':'s'} `+
                (tail? 'after the last edit — boundary realigned, shared by reference'
                     : 'unchanged — identical hashes, skipped by reference')});
        } else {
          r.nodes.forEach(n=>steps.push({type:'wbuild', node:n,
            txt:`L${L}: ${L===0?'re-chunk':'child hash changed → rebuild'} → ${n.hash.slice(0,10)} [${n.span[0]}‥${n.span[1]}]`+
                (L<rootLevel?' · emit to parent':'')}));
        }
      });
    }
    if(oldRootLevel>rootLevel) steps.push({type:'wlevel', txt:`the tree SHRANK ${oldRootLevel-rootLevel} level(s) — fewer chunks need fewer groupings`});
    steps.push({type:'wroot', node:POOL.get(c.rootHash),
      txt:`new root ${c.rootHash.slice(0,10)} — the tree's identity; nothing has mutated yet`});
  }
  const orphaned=parent.rootHash? [...reach(parent.rootHash)].filter(h=>!reach(c.rootHash).has(h)).length : 0;
  steps.push({type:'wcommit', txt:`commit ${cshort(c.id)} minted (parent ${cshort(parent.id)}) — ${c.written.size} chunks written, ${orphaned} orphaned to the sweeper`});
  steps.push({type:'wmanifest', txt: c.ref
    ? `manifest: '${c.ref}' re-points → ${cshort(c.id)} — THE pointer swap, the only mutation in the whole system`
    : `no ref advanced — this commit is detached; use 'Branch here' to name it`});
  return steps;
}

/** The DiffEngine walk, honestly staged: descend the selected tree; any subtree
    whose hash exists in the base is skipped UNREAD (content addressing makes
    hash-equality subtree-equality). Cost is O(changed), never O(n). */
function buildDiffSteps(base, sel){
  const steps=[]; const rBase=reach(base.rootHash);
  let skippedKeys=0, skips=0;
  steps.push({type:'dsum', txt:`diff ${cshort(base.id)} → ${cshort(sel.id)}: walk the selected tree, skipping every subtree whose hash the base already has`});
  if(sel.rootHash){
    (function walk(h){
      const n=POOL.get(h); if(!n) return;
      if(rBase.has(h)){
        skippedKeys+=n.count; skips++;
        steps.push({type:'dskip', node:n, hashes:[h],
          txt:`${n.level===0?'leaf':'L'+n.level} ${h.slice(0,8)} [${n.span[0]}‥${n.span[1]}]: hash in base → skip ${n.count} key${n.count===1?'':'s'} UNREAD`});
        return;
      }
      if(n.children){
        steps.push({type:'ddesc', node:n, txt:`L${n.level} ${h.slice(0,8)}: hash differs → descend`});
        n.children.forEach(walk);
      } else {
        steps.push({type:'ddesc', node:n, txt:`leaf ${h.slice(0,8)} [${n.span[0]}‥${n.span[1]}]: changed — compare its entries`});
      }
    })(sel.rootHash);
  }
  const A=new Map(base.entries.map(e=>[e.k,e.v])), B=new Map(sel.entries.map(e=>[e.k,e.v]));
  const adds=[], dels=[], mods=[];
  B.forEach((v,k)=>{ if(!A.has(k)) adds.push(k); else if(A.get(k)!==v) mods.push([k,A.get(k),v]); });
  A.forEach((v,k)=>{ if(!B.has(k)) dels.push(k); });
  adds.sort((a,b)=>a-b).forEach(k=>steps.push({type:'dkey', ek:k, txt:`+ k=${k} added (v${B.get(k)})`}));
  dels.sort((a,b)=>a-b).forEach(k=>steps.push({type:'dkey', txt:`− k=${k} removed`}));
  mods.sort((a,b)=>a[0]-b[0]).forEach(([k,a,b2])=>steps.push({type:'dkey', ek:k, txt:`~ k=${k} changed v${a} → v${b2}`}));
  const delta=adds.length+dels.length+mods.length;
  steps.push({type:'dsum',
    txt:`Δ ${delta} key${delta===1?'':'s'} (${adds.length}+ ${dels.length}− ${mods.length}~) · ${skippedKeys} keys in ${skips} subtree${skips===1?'':'s'} skipped UNREAD — O(changed), not O(n)`});
  return {steps, delta};
}

function startDiffTrace(base, sel){
  cancelReadAnim();
  const d=buildDiffSteps(base, sel);
  readAnim={mode:'diff', steps:d.steps, pos:-1, res:null, k:null, commit:sel.id, written:null, timer:null,
            delta:d.delta, group:newTraceGroup(`DIFF ${cshort(base.id)} → ${cshort(sel.id)}`)};
  el('readbar').hidden=false;
  el('rtitle').textContent='diff walk';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `${cshort(base.id)} vs ${cshort(sel.id)} · dashed-cyan flashes are subtrees skipped UNREAD by hash equality — the diff never opens them`;
  el('narration').innerHTML=`<b>diff ${cshort(base.id)} → ${cshort(sel.id)}</b> — the panes now color vs the pinned base; shift-click the base node again to unpin.`;
  if(reduced){ applyStepsUpTo(d.steps.length-1); }
  else { applyStepsUpTo(0); startReadPlay(); }
}

function startWriteTrace(c){
  cancelReadAnim();
  const parent=commits[c.parent];
  const steps=buildWriteSteps(parent, c);
  readAnim={mode:'write', steps, pos:-1, res:null, k:null, commit:c.id, written:c.written, timer:null,
            group:newTraceGroup(`WRITE ${c.label} → ${cshort(c.id)}`)};
  el('readbar').hidden=false;
  el('rtitle').textContent='write path';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `${c.label} at ${cshort(c.id)} · wrote ${c.written.size} of ${c.total} chunks · watch the spine build bottom-up — veiled chunks haven't been emitted yet`;
  if(reduced){ applyStepsUpTo(steps.length-1); }
  else { applyStepsUpTo(0); startReadPlay(); }
}

function doRead(k){
  const c=cur();
  if(!c.rootHash){
    el('narration').innerHTML='<b>read</b>: the tree is empty — nothing to find, zero fetches.';
    return;
  }
  cancelReadAnim();
  const res=readTrace(c.rootHash, k);
  const steps=buildReadSteps(res, k);
  readAnim={mode:'read', steps, pos:-1, res, k, commit:c.id, written:null, timer:null,
            group:newTraceGroup(`READ k=${k} @ ${cshort(c.id)}`)};
  const total=reach(c.rootHash).size;
  const height=POOL.get(c.rootHash).level+1;
  el('readbar').hidden=false;
  el('rtitle').textContent='read path';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `k=${k} at ${cshort(c.id)} · ${res.steps.length} node fetch${res.steps.length===1?'':'es'} · tree height ${height} · `+
    `${total-res.steps.length} of ${total} chunks never touched · every fetch is content-addressed — the root hash alone pins the snapshot`;
  el('narration').innerHTML=`<b>read k=${k}</b> at ${cshort(c.id)} — watch the cursor descend; pause and scrub with the step controls under the tree.`;
  if(reduced){ applyStepsUpTo(steps.length-1); }   // no motion: show the full algorithm log at once
  else { applyStepsUpTo(0); startReadPlay(); }
}
// stepper controls are static DOM — wired once, guarded on an active read
el('rprev').onclick=()=>{ if(!readAnim) return; stopReadPlay(); applyStepsUpTo(readAnim.pos-1); };
el('rnext').onclick=()=>{ if(!readAnim) return; stopReadPlay(); applyStepsUpTo(readAnim.pos+1); };
el('rend').onclick =()=>{ if(!readAnim) return; stopReadPlay(); applyStepsUpTo(readAnim.steps.length-1); };
el('rplay').onclick=()=>{ if(!readAnim) return; readAnim.timer? stopReadPlay() : startReadPlay(); };
el('rclose').onclick=()=>{ cancelReadAnim(); readPath=null; renderTrees(); el('readbar').hidden=true; };
el('rclear').onclick=()=>{
  cancelReadAnim(); traceLog=[]; renderTraceLog();
  el('rstatus').textContent=''; el('rverdict').textContent=''; el('rsummary').textContent='journal cleared';
};
/** Seek the Nth key using the subtree-count vector: each internal node knows how
    many keys live under every child, so the descent subtracts counts instead of
    reading data — ordinal queries in O(height), size queries in O(1). */
function doSeek(idx){
  const c=cur();
  if(!c.rootHash){ el('narration').innerHTML='<b>seek</b>: the tree is empty.'; return; }
  cancelReadAnim();
  const root=POOL.get(c.rootHash);
  const steps=[]; const ordTxt=i=>['1st','2nd','3rd'][i-1]||i+'th';
  let verdict='', entry=null;
  if(idx<1 || idx>root.count){
    steps.push({type:'fetch', node:root,
      txt:`fetch root ${c.rootHash.slice(0,10)} — it KNOWS the tree holds ${root.count} keys (the count vector)`});
    steps.push({type:'cmp', node:root,
      txt:`index ${idx} is out of range [1‥${root.count}] → answered in ONE fetch — size queries are O(1)`});
    verdict='out of range';
  } else {
    let h=c.rootHash, rem=idx, fetchNo=0;
    for(;;){
      const n=POOL.get(h); fetchNo++;
      steps.push({type:'fetch', node:n,
        txt:`fetch ${h.slice(0,10)} — ${n.level===0?'leaf':'L'+n.level}, ${ordTxt(fetchNo)} store read (holds ${n.count} keys)`});
      if(n.level===0){
        entry=n.entries[rem-1];
        steps.push({type:'scan', node:n, ek:entry.k,
          txt:`the ${ordTxt(rem)} entry of this leaf → k=${entry.k} = v${entry.v} ✓`});
        break;
      }
      // The routing reads ONLY this node's own counts vector — the children are
      // never fetched until the descent commits to one. (An earlier version of
      // this trace peeked at each child's count while CLAIMING O(height) — the
      // count vector is exactly what makes that claim true.)
      let picked=false;
      for(let i=0;i<n.counts.length;i++){
        if(rem>n.counts[i]){
          steps.push({type:'cmp', node:n, childHash:n.children[i],
            txt:`count vector[${i+1}] says child ${i+1} holds ${n.counts[i]} keys < remainder ${rem} → skip it whole (no fetch), remainder −${n.counts[i]} = ${rem-n.counts[i]}`});
          rem-=n.counts[i];
        } else {
          steps.push({type:'cmp', node:n, childHash:n.children[i],
            txt:`remainder ${rem} falls inside child ${i+1} (count vector says ${n.counts[i]} keys) → descend ↓`});
          h=n.children[i]; picked=true; break;
        }
      }
      if(!picked) break;
    }
    verdict=`k=${entry.k}`;
  }
  readAnim={mode:'seek', steps, pos:-1, res:null, k:null, commit:c.id, written:null, timer:null,
            seekVerdict:verdict, group:newTraceGroup(`SEEK ${ordTxt(idx)} key @ ${cshort(c.id)}`)};
  el('readbar').hidden=false;
  el('rtitle').textContent='ordinal seek';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `seek the ${ordTxt(idx)} key at ${cshort(c.id)} · the count vector answers "how many keys below?" without reading a single entry`;
  el('narration').innerHTML=`<b>seek #${idx}</b> — the descent subtracts subtree counts; no data is read until the leaf.`;
  if(reduced){ applyStepsUpTo(steps.length-1); }
  else { applyStepsUpTo(0); startReadPlay(); }
}
el('idxbtn').onclick=()=>{
  const v=parseInt(el('idxin').value,10);
  if(Number.isFinite(v)) doSeek(v); else hint('type an index (1-based) to seek');
};
el('idxin').addEventListener('keydown',e=>{ if(e.key==='Enter') el('idxbtn').click(); });

function doScan(from, to){
  const c=cur();
  cancelReadAnim();
  const res=scanTrace(c.rootHash, from, to);
  const total=c.rootHash? reach(c.rootHash).size : 0;
  readAnim={mode:'scan', steps:res.steps, pos:-1, res:null, k:null, commit:c.id, written:null, timer:null,
            scanRes:res, group:newTraceGroup(`SCAN ${from}‥${to} @ ${cshort(c.id)}`)};
  el('readbar').hidden=false;
  el('rtitle').textContent='range scan';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `scan [${from}‥${to}] at ${cshort(c.id)} · one descent + leaf hops · `+
    `${total? total-res.fetched.size:0} of ${total} chunks never touched — a prefix over ordered keys IS this range`;
  el('narration').innerHTML=`<b>scan ${from}‥${to}</b> — descend once, walk right, stop at the first key past the end; the stop predicate needs no foreknowledge of the last key.`;
  if(reduced){ applyStepsUpTo(res.steps.length-1); }
  else { applyStepsUpTo(0); startReadPlay(); }
}
el('scanbtn').onclick=()=>{
  const a=parseInt(el('scanfrom').value,10), b=parseInt(el('scanto').value,10);
  if(!Number.isFinite(a)||!Number.isFinite(b)){ hint('type both range ends'); return; }
  if(a>b){ hint('from must be ≤ to'); return; }
  doScan(a,b);
};
el('scanto').addEventListener('keydown',e=>{ if(e.key==='Enter') el('scanbtn').click(); });

el('readbtn').onclick=()=>{
  const v=parseInt(el('readkey').value,10);
  if(Number.isFinite(v)) doRead(v); else hint('type an integer key to read');
};
el('readkey').addEventListener('keydown',e=>{ if(e.key==='Enter') el('readbtn').click(); });

/** Ancestor closure over the commit DAG (both parents of a merge commit). */
function ancestorsOf(id){
  const seen=new Set(); const st=[id];
  while(st.length){ const i=st.pop();
    if(i==null || i<0 || seen.has(i)) continue;
    seen.add(i); const cm=commits[i];
    st.push(cm.parent); if(cm.parent2!=null) st.push(cm.parent2); }
  return seen;
}
/** Merge base: the common ancestor with the highest id — exact for the simple
    histories this instrument produces (a criss-cross would need a real
    lowest-common-ancestor pass; the engine's own findLCA caveat applies). */
function mergeBase(a,b){
  const A=ancestorsOf(a), B=ancestorsOf(b);
  let best=-1; A.forEach(i=>{ if(B.has(i) && i>best) best=i; });
  return best;
}

el('mergebtn').onclick=()=>{
  const other=el('mergesel').value;
  if(!currentBranch || !branches.has(other)) return;
  const oursId=branches.get(currentBranch), theirsId=branches.get(other);
  if(oursId===theirsId){ el('narration').innerHTML=`<b>merge</b>: '${other}' and '${currentBranch}' point at the same commit — nothing to do.`; return; }
  const baseId=mergeBase(oursId, theirsId);
  if(baseId===theirsId){ el('narration').innerHTML=`<b>merge</b>: '${other}' (${cshort(theirsId)}) is already an ancestor of '${currentBranch}' — already up to date.`; return; }
  if(baseId===oursId){
    // fast-forward: ours never diverged — the ref just moves, no commit minted
    branches.set(currentBranch, theirsId);
    selected=theirsId; renderAll();
    el('narration').innerHTML=`<b>fast-forward</b>: '${currentBranch}' had no commits of its own since the base, so the ref simply moved → ${cshort(theirsId)}. No merge commit, no new chunks.`;
    return;
  }
  const A=new Map(commits[baseId].entries.map(e=>[e.k,e.v]));
  const O=new Map(commits[oursId].entries.map(e=>[e.k,e.v]));
  const T=new Map(commits[theirsId].entries.map(e=>[e.k,e.v]));
  const keys=[...new Set([...A.keys(),...O.keys(),...T.keys()])].sort((x,y)=>x-y);
  const merged=[]; const decisions=[]; let same=0, conflicts=0;
  for(const k of keys){
    const av=A.get(k), ov=O.get(k), tv=T.get(k);
    if(ov===tv){ if(ov!==undefined) merged.push({k,v:ov}); same++; }
    else if(ov===av){
      if(tv!==undefined) merged.push({k,v:tv});
      decisions.push({k, txt:`k=${k}: only theirs changed (${av===undefined?'added':tv===undefined?'deleted':'v'+av+'→v'+tv}) → take theirs`});
    } else if(tv===av){
      if(ov!==undefined) merged.push({k,v:ov});
      decisions.push({k, txt:`k=${k}: only ours changed → keep ours (${ov===undefined?'deleted':'v'+ov})`});
    } else {
      conflicts++;
      const v=Math.max(ov??-1, tv??-1);
      if(v>=0) merged.push({k,v});
      decisions.push({k, conflict:true,
        txt:`k=${k}: CONFLICT — both sides changed (ours ${ov===undefined?'deleted':'v'+ov} vs theirs ${tv===undefined?'deleted':'v'+tv}) → policy: take the larger value (${v>=0?'v'+v:'delete'})`});
    }
  }
  animWrites=false;
  let mc;
  try{ mc=commitOp(`merge ${other}→${currentBranch}`, merged, oursId, null, {parent2:theirsId}); }
  finally{ animWrites=true; }
  startMergeTrace(mc, {baseId, other, decisions, same, conflicts, oursId, theirsId});
};

function startMergeTrace(mc, m){
  cancelReadAnim();
  const steps=[];
  steps.push({type:'msum', txt:`three-way merge: ours ${cshort(m.oursId)} ('${currentBranch}') + theirs ${cshort(m.theirsId)} ('${m.other}') against base ${cshort(m.baseId)} (their common ancestor)`});
  steps.push({type:'msum', txt:`${m.same} keys identical on both sides — never compared individually (the engine skips them wholesale by subtree hash)`});
  m.decisions.forEach(d=>steps.push({type:'mkey', ek:d.k, txt:d.txt}));
  steps.push({type:'wroot', node:mc.rootHash? POOL.get(mc.rootHash):null,
    txt:`merged tree built → root ${mc.rootHash? mc.rootHash.slice(0,10):'∅'} · ${mc.written.size} chunks written`});
  steps.push({type:'wcommit', txt:`merge commit ${cshort(mc.id)} minted with TWO parents (${cshort(m.oursId)}, ${cshort(m.theirsId)}) — the dashed edge in the graph`});
  steps.push({type:'wmanifest', txt:`manifest: '${currentBranch}' re-points → ${cshort(mc.id)} — '${m.other}' still points where it was`});
  readAnim={mode:'merge', steps, pos:-1, res:null, k:null, commit:mc.id, written:mc.written, timer:null,
            conflicts:m.conflicts, group:newTraceGroup(`MERGE ${m.other} → ${currentBranch} = ${cshort(mc.id)}`)};
  el('readbar').hidden=false;
  el('rtitle').textContent='merge';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `merge ${m.other} into ${currentBranch} · ${m.decisions.length} keys decided · ${m.conflicts} conflict${m.conflicts===1?'':'s'} · ${m.same} untouched`;
  if(reduced){ applyStepsUpTo(steps.length-1); }
  else { applyStepsUpTo(0); startReadPlay(); }
}

el('mktag').onclick=()=>{
  const name=(el('branchname').value||'').trim();
  if(!/^[a-z0-9][a-z0-9._-]{0,19}$/i.test(name)){
    el('narration').innerHTML='<b>tag name</b>: 1–20 characters — letters, digits, dot, dash, underscore.';
    return;
  }
  if(tags.has(name) || branches.has(name)){
    el('narration').innerHTML=`<b>'${name}'</b> is already a ${tags.has(name)?'tag':'branch'}.`;
    return;
  }
  const th=mintTag(name, cur().chash);
  const tobj=POOL.get(th); if(tobj.bornAt==null) tobj.bornAt=selected;
  tags.set(name, th);
  if(persistOK) idbPut(CHUNKS, th, tobj);
  el('branchname').value='';
  renderAll();
  el('narration').innerHTML=`<b>tag '${name}'</b> minted → ⊙${th.slice(0,10)} at ${cshort(selected)} — an immutable, content-addressed pin: `+
    `it cannot move, only be deleted, and it retains its commit through every sweep policy.`;
};

el('mkbranch').onclick=()=>{
  const name=(el('branchname').value||'').trim();
  if(!/^[a-z0-9][a-z0-9._-]{0,19}$/i.test(name)){
    el('narration').innerHTML='<b>branch name</b>: 1–20 characters — letters, digits, dot, dash, underscore.';
    return;
  }
  if(branches.has(name)){
    el('narration').innerHTML=`<b>branch '${name}'</b> already exists (→ ${cshort(branches.get(name))}).`;
    return;
  }
  branches.set(name, selected); currentBranch=name; el('branchname').value='';
  renderAll();
  el('narration').innerHTML=`<b>branch '${name}'</b> created at ${cshort(selected)} — a ref is just a name→commit pointer in the manifest; creating it wrote zero chunks.`;
};
el('branchname').addEventListener('keydown',e=>{ if(e.key==='Enter') el('mkbranch').click(); });

let badHashes=new Set();
el('corruptbtn').onclick=()=>{
  const c=cur();
  if(!c.rootHash){ el('narration').innerHTML='<b>corrupt</b>: the tree is empty — nothing to damage.'; return; }
  const live=[...reach(c.rootHash)].map(h=>POOL.get(h)).filter(n=>n && !n.children && n.entries && n.entries.length);
  let target= selectedKey!=null? live.find(n=>n.entries.some(e=>e.k===selectedKey)) : null;
  if(!target) target=live[Math.floor(mulberry(fnv('cor'+(rngCounter++)))()*live.length)];
  if(!target) return;
  target.entries[0].v+=1000;               // the bytes changed…
  if(persistOK) idbPut(CHUNKS,target.hash,target); // …and the lie is durable
  badHashes.add(target.hash);
  renderStore(); renderRibbon();
  el('narration').innerHTML=`<b>corrupted</b> leaf ${target.hash.slice(0,10)} — its bytes changed but its NAME did not. `+
    `The ribbon already shows the wrong value; any read through it halts on the re-hash, and Verify store finds it cold.`;
};
let resetArmed=null;
el('resetdb').onclick=async()=>{
  const b=el('resetdb');
  if(!resetArmed){
    // arm-then-confirm: destructive, so the first click only warns
    resetArmed=setTimeout(()=>{ resetArmed=null; b.classList.remove('armed'); b.textContent='Reset storage'; },3000);
    b.classList.add('armed'); b.textContent='Click again to erase';
    el('narration').innerHTML='<b>reset storage</b>: this DELETES the IndexedDB database and the current session — click again within 3 seconds to confirm.';
    return;
  }
  clearTimeout(resetArmed); resetArmed=null;
  b.classList.remove('armed'); b.textContent='Reset storage';
  persistOK=false;               // stop the write-behind while the disk is gone
  await idbDelete();             // remove the database FILE, not just its rows
  idb=await idbOpen(); persistOK=!!idb;
  const note=el('persistnote');
  if(note) note.textContent= persistOK? '· persisted to IndexedDB — reloads keep your history'
                                      : '· memory-only (browser storage unavailable here)';
  freshBuild();
  el('narration').innerHTML='<b>storage reset</b> — the IndexedDB database was deleted and recreated; '+
    'a fresh genesis world is live (and already persisted). The disk and the working set agree again.';
};

el('verifybtn').onclick=()=>{
  badHashes=new Set(); let ok=0, skip=0;
  for(const h of POOL.keys()){
    const r=verifyChunk(h);
    if(r.ok===false) badHashes.add(h);
    else if(r.skip) skip++;
    else ok++;
  }
  renderStore();
  el('narration').innerHTML=`<b>store verification</b>: ${ok} ok · `+
    (badHashes.size? `<span style="color:var(--orph)">${badHashes.size} CORRUPT</span>`:'0 corrupt')+
    (skip? ` · ${skip} unverifiable (children swept)`:'')+
    ` — no external truth needed: every name is its own checksum.`;
};

el('gckeep').addEventListener('change',()=>{ if(commits.length) renderStats(); });

/* ---------- file-based backup: packs (classic File API — works on file://) ----------
   Export builds the pack ONCE and opens a modal showing its JSON (highlighted);
   Download and Copy both emit exactly the displayed text — what you see IS the
   pack, one source of truth for eyes, clipboard, and disk. */
let packText=null, packName='pack.json';
el('exportbtn').onclick=()=>{
  if(!commits.length) return;
  const pack={
    format:'wp-pack-v2', // v2: internal preimages carry the subtree-count vector
    cfg:cur().cfg,
    refs:{ branches:[...branches].map(([n,id])=>[n, commits[id]? commits[id].chash : null]),
           tags:[...tags], currentBranch },
    selectedChash:cur().chash,
    log:commits.map(c=>c.chash),
    chunks:[...POOL.entries()].map(([h,n])=>[h, {...n, bornAt:undefined}]), // birth is view-local
  };
  packText=JSON.stringify(pack,null,2);
  packName=`prolly-world-${cur().chash.slice(0,8)}.json`;
  const bytes=new Blob([packText]).size;
  el('packmeta').textContent=`${pack.chunks.length} objects · ${pack.log.length} commits · ${fmtBytes(bytes)}`;
  // very large packs skip highlighting (pathological worlds only) — still escaped
  el('packjson').innerHTML = packText.length>500000 ? escHtml(packText) : highlightJson(packText);
  el('packmodal').hidden=false;
  el('packjson').scrollTop=0;
  el('narration').innerHTML=`<b>pack built</b> — ${pack.chunks.length} objects, ${fmtBytes(bytes)}: `+
    `refs + reflog + every chunk, shown as the JSON that travels. A pack is just a container of `+
    `content-addressed objects; the names travel with the bytes.`;
};
el('packdownload').onclick=()=>{
  if(packText==null) return;
  const blob=new Blob([packText],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=packName;
  a.click();
  URL.revokeObjectURL(a.href);
  el('narration').innerHTML=`<b>pack exported</b> — ${packName} (${fmtBytes(blob.size)}), byte-identical to the modal's JSON.`;
};
el('packcopy').onclick=async()=>{
  if(packText==null) return;
  const b=el('packcopy');
  try{
    await navigator.clipboard.writeText(packText);
    b.textContent='Copied ✓';
  }catch(e){
    b.textContent='Copy failed';
  }
  setTimeout(()=>{ b.textContent='Copy'; },1200);
};
function closePackModal(){ el('packmodal').hidden=true; }
el('packclose').onclick=closePackModal;
el('packbackdrop').onclick=closePackModal;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !el('packmodal').hidden) closePackModal();
});
el('importbtn').onclick=()=>el('importfile').click();
el('importfile').addEventListener('change', async ev=>{
  const f=ev.target.files && ev.target.files[0];
  ev.target.value='';
  if(!f) return;
  let pack;
  try{ pack=JSON.parse(await f.text()); }
  catch(e){ el('narration').innerHTML='<b>import failed</b> — not parseable JSON.'; return; }
  if(pack.format!=='wp-pack-v2' || !Array.isArray(pack.log) || !Array.isArray(pack.chunks)){
    el('narration').innerHTML='<b>import failed</b> — not a wp-pack-v2 file'+
      (pack.format==='wp-pack-v1'? ' (a v1 pack: its internal nodes predate the subtree-count vector, so their bytes can no longer hash to their names — the pre-1.0 rule: readers require the new shape, no defensive parsing)':'')+'.';
    return;
  }
  cancelReadAnim(); diffBase=null; selectedKey=null; pickedChunk=null; badHashes=new Set();
  // the receiving store DEDUPS BY NAME and RE-HASHES every incoming object —
  // a pack is untrusted bytes; the boundary verifies, never trusts
  let fresh=0, dup=0, refused=0;
  for(const [h,obj] of pack.chunks){
    if(POOL.has(h)){ dup++; continue; }
    const pre=preimageOf(obj);
    if(!pre || hid(pre)!==h){ refused++; continue; }
    POOL.set(h,obj); fresh++;
  }
  const cfg=pack.cfg||{avg:5,seed:7};
  const {idx, ghosts}=rebuildViewFromLog(pack.log, cfg);
  branches=new Map(((pack.refs&&pack.refs.branches)||[]).map(([n,ch])=>[n, idx.get(ch) ?? 0]));
  tags=new Map((pack.refs&&pack.refs.tags)||[]);
  currentBranch=(pack.refs&&pack.refs.currentBranch)??null;
  selected= idx.get(pack.selectedChash) ?? commits.length-1;
  if(commits[selected] && commits[selected].pruned){
    const i2=commits.findIndex(c=>!c.pruned); if(i2>=0) selected=i2;
  }
  el('avg').value=String(cfg.avg); el('seed').value=cfg.seed;
  naiveBytes=commits.reduce((a,c)=>a+c.total,0);
  traceLog=[];
  persistFullStore();
  renderAll();
  el('narration').innerHTML=`<b>pack imported</b>: ${fresh} new object${fresh===1?'':'s'}, ${dup} already present (dedup by name)`+
    (refused? `, <span style="color:var(--orph)">${refused} REFUSED</span> (failed the re-hash — a pack is untrusted bytes)`:'')+
    (ghosts? `, ${ghosts} ghost${ghosts===1?'':'s'}`:'')+
    ` — world switched to ${cshort(selected)}. The previous world's chunks remain in the store until a sweep.`;
});

/* ---------- the writer race: optimistic concurrency via compare-and-set ---------- */
el('racebtn').onclick=()=>{
  if(!currentBranch){
    el('narration').innerHTML='<b>race</b>: check out a branch first — the race targets a ref.';
    return;
  }
  const baseId=branches.get(currentBranch);
  const base=commits[baseId];
  if(!base.entries.length){ el('narration').innerHTML='<b>race</b>: give the writers a tree to fight over first.'; return; }
  const rng=mulberry(fnv('race'+(rngCounter++)+el('seed').value));
  const pick=(es,not)=>{
    for(let t=0;t<60;t++){
      if(es.length<2){ const k=50+Math.floor(rng()*90); if(k!==not && !es.some(e=>e.k===k)) return k; continue; }
      const i=Math.floor(rng()*(es.length-1));
      const a=es[i].k, b=es[i+1].k;
      if(b-a>1){ const k=a+1+Math.floor(rng()*(b-a-1)); if(k!==not && !es.some(e=>e.k===k)) return k; }
    }
    return es[es.length-1].k+11;
  };
  const esBase=base.entries.map(e=>({...e}));
  const kA=pick(esBase,null), kB=pick(esBase,kA);
  const baseHash=base.chash;
  // WRITER B builds first — concurrently, against the same snapshot. Nothing is
  // mutated by building: it only mints chunks.
  const before=new Set(POOL.keys());
  const esB1=[...esBase,{k:kB,v:1}].sort((x,y)=>x.k-y.k);
  const rB1=buildTree(esB1, base.cfg.avg, base.cfg.seed);
  const abandoned=[...POOL.keys()].filter(h=>!before.has(h));
  abandoned.forEach(h=>{ POOL.get(h).bornAt=-1; }); // the abandoned-work band
  // WRITER A lands: its compare-and-set on the ref succeeds
  animWrites=false;
  let cA, cB;
  try{
    const esA=[...esBase,{k:kA,v:1}].sort((x,y)=>x.k-y.k);
    cA=commitOp(`insert ${kA} (writer A)`, esA, baseId, kA);
    // WRITER B's CAS fails (the ref moved) → re-read, REPLAY the edit, retry
    const esB2=[...cA.entries.map(e=>({...e})),{k:kB,v:1}].sort((x,y)=>x.k-y.k);
    cB=commitOp(`insert ${kB} (writer B, retried)`, esB2, cA.id, kB);
  } finally { animWrites=true; }
  const stillAbandoned=abandoned.filter(h=>POOL.get(h) && POOL.get(h).bornAt===-1);
  const steps=[
    {type:'msum', txt:`writer A and writer B both read '${currentBranch}' → ${cshort(baseId)} — the same immutable snapshot; neither needs a lock to BUILD`},
    {type:'msum', txt:`A builds: insert ${kA} → root ${cA.rootHash.slice(0,10)} · B builds CONCURRENTLY: insert ${kB} → root ${rB1.slice(0,10)} — building only mints chunks, mutates nothing`},
    {type:'msum', txt:`A: compare-and-set('${currentBranch}': expected ⋄${baseHash.slice(0,8)} → ${cshort(cA.id)}) → SUCCESS — the ref advances`},
    {type:'stop', txt:`B: compare-and-set('${currentBranch}': expected ⋄${baseHash.slice(0,8)} → its root) → FAILED — the ref is now ${cshort(cA.id)}, not what B read`},
    {type:'msum', txt:`B retries: re-read '${currentBranch}' (${cshort(cA.id)}), REPLAY the edit on the new base — its first tree (${stillAbandoned.length} chunks) is abandoned work, already sweepable`},
    {type:'msum', txt:`B: compare-and-set('${currentBranch}': expected ${cshort(cA.id)} → ${cshort(cB.id)}) → SUCCESS`},
    {type:'msum', txt:`linear history, no fork: ${cshort(baseId)} → ${cshort(cA.id)} → ${cshort(cB.id)}. Optimistic concurrency: build freely, swap atomically, retry on conflict — this is why real histories are lines, not accidental forests`},
  ];
  readAnim={mode:'cas', steps, pos:-1, res:null, k:null, commit:cB.id, written:null, timer:null,
            group:newTraceGroup(`RACE A(${kA}) vs B(${kB}) on '${currentBranch}'`)};
  el('readbar').hidden=false;
  el('rtitle').textContent='writer race';
  el('rstatus').textContent=''; el('rverdict').textContent='…';
  el('rplay').textContent='▶';
  el('rsummary').textContent=
    `two writers, one ref · loser retries by replaying on the new base · B's discarded attempt sits in the store as sweepable garbage`;
  el('narration').innerHTML=`<b>writer race</b> on '${currentBranch}' — watch the compare-and-set arbitrate; the history stays linear.`;
  if(reduced){ applyStepsUpTo(steps.length-1); }
  else { applyStepsUpTo(0); startReadPlay(); }
};

el('rungc').onclick=()=>{
  const {keepIdx, keep}=computeKeepSet();
  let swept=0;
  for(const h of [...POOL.keys()]) if(!keep.has(h)){ POOL.delete(h); swept++; }
  commits.forEach(c=>{ c.pruned = c.rootHash!=null && !keep.has(c.rootHash); });
  if(pickedChunk && !POOL.has(pickedChunk)) pickedChunk=null;
  persistFullStore();
  renderAll();
  el('narration').innerHTML=`<b>reachability sweep</b> deleted ${swept} unreachable chunks; ${keep.size} kept `+
    `(retained roots: ${[...keepIdx].sort((a,b)=>a-b).map(cshort).join(', ')}). `+
    `Pruned commits are gone for good — the ReachabilityWalker's walk IS the definition of alive.`;
};
document.querySelectorAll('.pane .zctl button').forEach(b=>{
  b.onclick=()=>{
    const ctl=paneCtl[b.closest('.pane').querySelector('svg').id];
    if(!ctl) return;
    if(b.dataset.z==='fit') ctl.svg.call(ctl.zoom.transform, ctl.fit);
    else ctl.svg.call(ctl.zoom.scaleBy, b.dataset.z==='in'? 1.35 : 1/1.35);
  };
});
addEventListener('resize',()=>{ if(commits.length) { renderTrees(); renderStats(); } });

