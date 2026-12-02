(function(root){'use strict';
const options=[['insurance','INSURANCE'],['cash','CASH'],['all','ALL JOBS']];
const normalize=v=>String(v??'').trim().toLowerCase();
const valid=v=>options.some(x=>x[0]===v);
const matches=(job,filter)=>filter==='all'||(valid(filter)&&normalize(job?.jobType||job?.job_type||job?.type)===filter);
const select=(list,filter,resolve=x=>x)=>list.filter(x=>matches(resolve(x),filter));
const active=value=>valid(value)?value:normalize(value).startsWith('insurance')?'insurance':'';
function html(id,value){return '<div class="zjt-filter" id="'+id+'" role="group" aria-label="Job type filter">'+options.map(([key,label])=>'<button type="button" data-zjt="'+key+'" aria-pressed="'+(key===active(value))+'">'+label+'</button>').join('')+'</div>'}
function sync(id,value){root.document?.getElementById(id)?.querySelectorAll('[data-zjt]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.zjt===active(value))))}
function bind(id,callback){const el=root.document?.getElementById(id);if(!el)return;el.onclick=e=>{const b=e.target.closest?.('[data-zjt]');if(b&&el.contains(b)&&valid(b.dataset.zjt))callback(b.dataset.zjt)}}
function style(){if(!root.document||root.document.getElementById('zjtStyle'))return;const s=root.document.createElement('style');s.id='zjtStyle';s.textContent='.zjt-filter{display:flex;gap:8px;margin:12px 0;flex-wrap:wrap}.zjt-filter button{flex:1;min-width:90px;min-height:44px;border-radius:8px!important;font-size:12px!important;font-weight:800!important;background:#eef2f7!important;color:#23445f!important;border:1px solid #b8c8d9!important}.zjt-filter button[aria-pressed=true]{background:#174d78!important;color:white!important;border-color:#174d78!important}.zjt-filter button:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}';root.document.head.appendChild(s)}
function renderList(id,rows,resolve,render,selection='all'){const visible=select(rows,selection,resolve);return html(id,selection)+'<div id="'+id+'Rows"><p>'+visible.length+' matching records · '+new Set(visible.map(x=>String(resolve(x)?.no||resolve(x)?.jobCard||x.job||'')).filter(Boolean)).size+' job cards</p>'+render(visible)+'</div>'}
function bindList(id,rows,resolve,render){bind(id,value=>{const host=root.document.getElementById(id+'Rows');if(!host)return;const visible=select(rows(),value,resolve);sync(id,value);host.innerHTML='<p>'+visible.length+' matching records · '+new Set(visible.map(x=>String(resolve(x)?.no||resolve(x)?.jobCard||x.job||'')).filter(Boolean)).size+' job cards</p>'+render(visible)})}
const api={matches,select,html,sync,bind,style,renderList,bindList};if(typeof module!=='undefined'&&module.exports)module.exports=api;else{root.zukaitJobTypeFilter=api;style()}
})(typeof window!=='undefined'?window:globalThis);
