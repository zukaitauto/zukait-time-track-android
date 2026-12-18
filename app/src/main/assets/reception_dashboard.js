(function(){
  "use strict";
  // One Reception workspace for existing Manager/Supervisor sessions and
  // the dedicated Receptionist session. All lists come from the same server.
  const definitions=[
    ["new","Create Checklist","New vehicle intake","📝"],
    ["create-job","Create Job Card","Cash / Credit · approved Insurance","🚗"],
    ["estimate","Estimate","New · Find · Saved · Print / PDF","🧾"],
    ["checklists","Checklist List","Number · date · month · search","📋"],
    ["jobs","Job Card List","Number · date · month · search","🗂"],
    ["waiting","Approval Waiting Insurance","Checklist not yet approved","⏳"],
    ["vwc","Vehicle With Customer","Checklists and Job Cards separately","🏠"],
    ["approved","Approved Vehicles","Until Job Card is opened","✅"],
    ["ctl","CTL Vehicles in Garage","Notes · Deliver / Release","🚘"],
    ["not-repaired","Not Repaired Vehicles","Reason and original Checklist","📝"],
    ["insurance","Insurance","Manager Insurance & LPO","📊"],
    ["ready","Ready to Deliver","Shared QC authority","🚙"],
    ["delivered","Delivered Vehicle List","Latest delivered first","📦"],
    ["followup","Delivery Follow-up","Promise date · no promise date","📅"],
    ["vehicle-master","Vehicle Master","Vehicle identity and registration","🚗"],
    ["vehicle-delivery","Vehicle Delivery","Deliver vehicles and confirm saved deliveries","🚚"],
    ["customer-master","Customer Master","Customer and visit records","👥"]
  ];
  // Correct the ampersand/angle/quote escapes without passing input as HTML.
  const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const role=()=>window.me?.role||"";
  const writable=()=>["Manager","Supervisor"].includes(role());
  const canEditRow=row=>role()==='Manager'||(['Supervisor','Receptionist'].includes(role())&&!row.delivered&&String(row.status||'').trim().toUpperCase()!=='DELIVERED'&&!row.delivered_date);
  let screen="home",section="checklists",page=0,filters={search:"",month:"",from:"",to:"",missing_only:false,dated_only:false,checklist_status:"all",company_filter:"all"};
  let companyOptions=[{value:'all',label:'All companies / job types'},{value:'cash',label:'Cash'},{value:'credit',label:'Credit'},{value:'insurance',label:'All insurance'}];
  const companyOptionsHtml=()=>companyOptions.map(x=>'<option value="'+safe(x.value)+'"'+(String(filters.company_filter||'all')===String(x.value)?' selected':'')+'>'+safe(x.label)+'</option>').join('');
  const masterKeys=["vehicle-master","customer-master"];
  const masterRole=()=>["Manager","Supervisor","Receptionist"].includes(role());
  let masterQuery="",masterSource="direct-jobs",masterPage=0,masterMore=false;
  let masterVehicles=[],historyVehicle=null,historyTab="repairs",historyPage=0,historyMore=false;
  const historyTabs=[["repairs","🔧","Repair History"],["checklists","📋","Checklist History"],["registrations","🪪","Registration History"],["ownership","👥","Ownership History"]];
  let backendAvailable=false;
  let counts={},latest=[],total=0,loading=false,sequence=0,pendingTimer=null;
  function css(){
    if(document.getElementById("rdb-css"))return;
    const s=document.createElement("style");s.id="rdb-css";
    s.textContent=`
     #rc-root .rc-topbar h3{color:#fff!important}
     #rc-root .rdb-followup-scroll{overflow-x:auto;max-width:100%;margin-top:10px;border:1px solid #d3e4ee;border-radius:12px;background:#fff}
     #rc-root .rdb-followup-table{width:100%;min-width:1060px;border-collapse:collapse;text-align:left;font-size:13px;color:#1b3850}
     #rc-root .rdb-followup-table th{background:#e8f3fc;color:#153d61;font-size:12px;font-weight:850;white-space:nowrap}
     #rc-root .rdb-followup-table td,#rc-root .rdb-followup-table th{padding:10px 12px;border-bottom:1px solid #dbe6ef;vertical-align:middle}
     #rc-root .rdb-followup-table tbody tr:nth-child(even){background:#f7fbff}
     #rc-root .rdb-followup-table td strong{font-weight:850;color:#103954}
     #rc-root .rdb-followup-vehicle{display:block;color:#355b75;font-weight:650;margin-top:3px}
     #rc-root .rdb-followup-date{display:flex;gap:6px;align-items:center;white-space:nowrap}
     #rc-root .rdb-followup-date input{box-sizing:border-box;width:145px;min-height:36px;padding:6px;border:1px solid #a9c2d6;border-radius:7px;background:#fff;color:#183a52}
     #rc-root .rdb-followup-date button{background:#147568!important;color:#fff!important}
     #rc-root .rdb-followup-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
     #rc-root .rdb-followup-actions button,#rc-root .rdb-followup-date button{font-size:12px!important;padding:7px 10px!important;min-height:36px!important;white-space:nowrap;border-radius:7px!important}
     #rc-root .rdb-followup-actions button[data-rdb="open"]{background:#146295!important;color:white!important}
     #rc-root .rdb-followup-actions button[data-rdb="edit-job"]{background:#fff1c8!important;color:#7a4500!important;border:1px solid #eac15b!important}
     #rc-root .rdb-followup-status{font-weight:750;font-size:12px}
     #rc-root .rdb-followup-table .rdb-location{margin:4px 0 0 6px}
     #rc-root .rdb-followup-table .rdb-followup-index{font-weight:850;color:#176287}
#rc-root .rdb-job-table-scroll{overflow-x:auto;margin-top:10px}
    #rc-root .rdb-job-table{width:100%;border-collapse:collapse;text-align:left;font-size:13px}
    #rc-root .rdb-job-table th,#rc-root .rdb-job-table td{padding:6px 8px;white-space:nowrap;border-bottom:1px solid #d6e3f0}
    #rc-root .rdb-job-table th{background:#eaf3fc;color:#123451}
    #rc-root .rdb-job-table tbody tr:nth-child(even){background:#f7faff}
    #rc-root .rdb-job-table button,#rc-root .rdb-job-table input{margin:0;width:auto;min-height:32px;padding:4px 8px;font-size:12px;vertical-align:middle}
    #rc-root .rdb-job-table button+button,#rc-root .rdb-job-table input+button{margin-left:5px}
    #rc-root .rdb-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0 20px}
    #rc-root .rdb-grid>*{min-width:0;max-width:100%}
    #rc-root .rdb-content{min-width:0;overflow-wrap:anywhere;word-break:normal}
    #rc-root .rdb-filter>label{min-width:0;max-width:100%}
    #rc-root .rdb-filter>label input{min-width:0;max-width:100%}
    #rc-root .rdb-card{display:flex;align-items:center;gap:12px;text-align:left;padding:16px;min-height:94px;width:100%;background:#fff;color:#15374d;border:1px solid #ccdfed;border-radius:15px;box-shadow:0 5px 15px #18324a12;cursor:pointer;touch-action:manipulation;transition:transform .12s ease,box-shadow .12s ease}
    #rc-root .rdb-card:active{transform:translateY(2px);box-shadow:0 2px 8px #18324a12}
    @media(hover:hover){#rc-root .rdb-card:hover{border-color:#5bacaa;box-shadow:0 7px 18px #18324a20}}
    #rc-root .rdb-section-nav{display:flex;align-items:center;gap:12px;margin:8px 0 15px}
    #rc-root .rdb-section-nav button{min-height:44px;background:#e4f6f3!important;color:#125d5c!important;border:1px solid #8bc8c1!important;border-radius:12px!important;font-weight:800!important}
    #rc-root .rdb-card:focus-visible{outline:3px solid #138c91;outline-offset:2px}
    #rc-root .rdb-card[data-active=true]{background:#e6f8f5;border:2px solid #5bacaa}
    #rc-root .rdb-emoji{font-size:27px}#rc-root .rdb-content{display:flex;flex:1;flex-direction:column;gap:4px}
    #rc-root .rdb-content b{font-size:17px}#rc-root .rdb-content small{font-size:12px;color:#547085}
    #rc-root .rdb-count{font-size:21px;color:#0f6671;font-weight:900}
    #rc-root .rdb-filter{display:grid;grid-template-columns:2fr repeat(3,minmax(0,1fr));gap:10px}
    #rc-root .rdb-row{display:grid;grid-template-columns:34px minmax(0,1fr) auto;align-items:start;gap:12px;border:1px solid #d1e0ec;border-radius:12px;background:white;margin:9px 0;padding:13px}
    #rc-root .rdb-no{font-weight:900;color:#1a637e}#rc-root .rdb-row-content{min-width:0;overflow-wrap:anywhere}
    #rc-root .rdb-row-content b{font-size:16px}#rc-root .rdb-row-content small{display:block;margin-top:5px;font-size:13px}
    #rc-root .rdb-promise{display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin-top:8px}
    #rc-root .rdb-promise input{max-width:188px;width:auto;margin:0}#rc-root .rdb-row-actions{display:flex;flex-direction:column;gap:6px}
    #rc-root .rdb-row-actions button{margin:0!important;font-size:13px!important;min-height:37px!important}
    #rc-root .rdb-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:space-between}
    #rc-root .rdb-toolbar h4{margin:0}#rc-root .rdb-status{font-size:14px;color:#42667c}
    @media(max-width:800px){#rc-root .rdb-filter{grid-template-columns:1fr 1fr}}
    @media(max-width:550px){#rc-root .rdb-grid{gap:8px}#rc-root .rdb-card{padding:11px;min-height:112px;gap:5px;flex-direction:column;align-items:flex-start;justify-content:center;min-width:0}
      #rc-root .rdb-emoji{font-size:19px}#rc-root .rdb-content b{font-size:14px}
      #rc-root .rdb-content small{font-size:11px}#rc-root .rdb-count{font-size:17px}
      #rc-root .rdb-filter{grid-template-columns:1fr 1fr}
      #rc-root .rdb-row{grid-template-columns:25px 1fr}
      #rc-root .rdb-row-actions{grid-column:2;flex-direction:row;flex-wrap:wrap}}
    `;
    s.textContent+=`
    #rc-root .rdb-toolbar:first-child{padding:16px;background:linear-gradient(120deg,#102c46,#075985);color:white;border-radius:13px;margin-bottom:14px}#rc-root .rdb-toolbar:first-child h4{color:#fff!important;font-size:18px}#rc-root .rdb-toolbar:first-child button{background:#fff!important;color:#075985!important;border-radius:9px;padding:9px 12px}#rc-root .rdb-filter{padding:14px;background:#eff6ff;border:1px solid #cbdff2;border-radius:13px;margin-bottom:16px;gap:12px}#rc-root .rdb-filter label{font-size:12px;font-weight:800;color:#334155}#rc-root .rdb-filter input{width:100%;box-sizing:border-box;background:white;border:1px solid #aec4d6;border-radius:9px;margin-top:6px;padding:10px;min-height:44px}#rc-root .rdb-row{border-left:4px solid #d97706;box-shadow:0 2px 7px #17304d0a;padding:16px}#rc-root .rdb-no{display:grid;place-items:center;background:#e0f2fe;border-radius:8px;min-height:28px;font-size:12px}#rc-root .rdb-row-content>b{line-height:1.5}#rc-root .rdb-location{display:inline-flex;font-size:10px;font-weight:900;padding:4px 8px;border-radius:20px;margin:0 0 5px 8px;vertical-align:middle;letter-spacing:.3px}#rc-root .rdb-vig{background:#ccfbf1;color:#115e59;border:1px solid #5eead4}#rc-root .rdb-vwc{background:#fef3c7;color:#92400e;border:1px solid #fcd34d}#rc-root .rdb-state{display:inline-block;margin-top:9px;padding:5px 9px;border-radius:7px;font-size:11px;font-weight:800;background:#e2e8f0;color:#334155}#rc-root .rdb-state.waiting{background:#ffedd5;color:#9a3412}#rc-root .rdb-state.approved{background:#dcfce7;color:#166534}#rc-root .rdb-checklist-click{cursor:pointer}#rc-root .rdb-checklist-click:focus-visible{outline:3px solid #0284c7;outline-offset:2px}#rc-root .rdb-row-actions button[data-rdb="open"]{background:#0369a1!important;color:#fff!important;border-radius:9px;padding:8px 12px}#rc-root .rdb-row-content small{color:#526172;line-height:1.5}
`;
    s.textContent+=`
    #rc-root .rdb-toolbar:first-child{padding:11px 13px;margin-bottom:10px;border-radius:10px}#rc-root .rdb-filter{padding:10px;gap:8px;margin-bottom:10px}#rc-root .rdb-filter input{min-height:38px!important;height:38px;margin-top:4px;padding:7px 8px!important;font-size:13px!important}#rc-root .rdb-row{padding:10px!important;margin:7px 0;gap:8px;grid-template-columns:23px minmax(0,1fr) auto;border-radius:10px}#rc-root .rdb-no{min-height:24px;font-size:11px}#rc-root .rdb-row-content>b{font-size:14px!important;line-height:1.35}#rc-root .rdb-row-content small{margin-top:3px;font-size:11px!important;line-height:1.35}#rc-root .rdb-location{padding:2px 6px;font-size:9px;margin-left:5px}#rc-root .rdb-state{margin-top:4px;padding:2px 6px;font-size:10px}#rc-root .rdb-promise{gap:6px;margin-top:7px}#rc-root .rdb-promise label{display:flex;align-items:center;gap:6px;font-size:11px!important;font-weight:600;min-width:0}#rc-root .rdb-promise input{width:138px!important;max-width:100%;height:34px!important;min-height:34px!important;margin:0!important;padding:4px 6px!important;font-size:12px!important;box-sizing:border-box}#rc-root .rdb-promise button{width:auto!important;min-height:34px!important;padding:5px 9px!important;font-size:11px!important;border-radius:7px;background:#0f766e!important;color:white!important}#rc-root .rdb-row-actions{gap:5px;align-self:center}#rc-root .rdb-row-actions button{width:auto!important;min-height:34px!important;padding:6px 9px!important;font-size:11px!important;border-radius:7px!important}#rc-root .rdb-row-actions button[data-rdb="edit-job"]{background:#fef3c7!important;color:#92400e!important;border:1px solid #fcd34d!important}@media(max-width:550px){#rc-root .rdb-row{grid-template-columns:21px minmax(0,1fr)}#rc-root .rdb-row-actions{grid-column:2;flex-direction:row;gap:7px;margin-top:0}#rc-root .rdb-promise{flex-wrap:nowrap}#rc-root .rdb-promise label{flex:1;justify-content:space-between}#rc-root .rdb-promise input{width:132px!important;flex:0 1 132px;min-width:0}#rc-root .rdb-filter{gap:8px}#rc-root .rdb-filter>label{font-size:11px}}@media(max-width:360px){#rc-root .rdb-promise label{flex-wrap:wrap;gap:3px}#rc-root .rdb-promise input{flex-basis:100%;width:100%!important}}
`;
    s.textContent+=`#rc-root .rdb-row-content>button[data-rdb="open-job"]{background:#dbeafe!important;color:#1e40af!important;border:1px solid #93c5fd!important;border-radius:7px;min-height:30px!important;padding:4px 8px!important;font-size:10px!important;margin:5px 0 0!important;width:auto!important}#rc-root .rdb-row-actions button[data-rdb="edit-job"]{background:#fef3c7!important;color:#92400e!important;border-color:#fcd34d!important}#rc-root .rdb-row-content>b{display:inline;letter-spacing:0}#rc-root .rdb-section-nav{margin:5px 0 10px}#rc-root .rdb-section-nav button{min-height:34px!important;font-size:11px!important;padding:6px 10px!important}`;
    s.textContent+=`#rc-root .rdb-row-content .rdb-insurer{display:inline-block;max-width:100%;box-sizing:border-box;padding:2px 7px;margin:2px 0;border-radius:6px;background:#e0f2fe;color:#075985;font-weight:700;line-height:1.5;white-space:normal;overflow-wrap:anywhere;vertical-align:baseline}`;
    s.textContent+=`#rc-root .rdb-company-filter{grid-column:1/-1}#rc-root .rdb-company-filter select{width:100%;box-sizing:border-box;min-height:40px;font-size:13px}#rc-root .rdb-open-days{display:inline-block;margin-top:5px;padding:3px 7px;border-radius:6px;background:#eff6ff;color:#1e40af;font-size:11px;font-weight:700}`;
    s.textContent+=`
    .rdb-link-overlay{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;overflow:auto;padding:18px;background:rgba(11,28,45,.70);backdrop-filter:blur(5px)}
    .rdb-link-dialog{width:min(590px,100%);max-height:min(92vh,880px);overflow-y:auto;background:#fff;color:#1c344b;border:1px solid #b9d5df;border-radius:22px;box-shadow:0 28px 80px #071b2f70;font:inherit}
    .rdb-link-top{background:linear-gradient(125deg,#123a53,#127984);color:#fff;padding:23px 25px}
    .rdb-link-top small{font-weight:800;letter-spacing:.13em;color:#c9eff1;text-transform:uppercase}
    .rdb-link-top h3{margin:8px 0 5px;color:#fff;font-size:24px;line-height:1.2}
    .rdb-link-top p{margin:0;color:#e8f7fa;font-size:14px;line-height:1.5}
    .rdb-link-inner{padding:22px 25px 25px}
    .rdb-link-vehicle{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-bottom:16px}
    .rdb-link-vehicle>div{background:#eef6fa;padding:13px;border:1px solid #d1e3eb;border-radius:13px;min-width:0}
    .rdb-link-vehicle small{display:block;color:#5b7085;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.07em}
    .rdb-link-vehicle strong{display:block;color:#16374f;margin-top:6px;font-size:18px;overflow-wrap:anywhere}
    .rdb-link-vehicle span{display:block;color:#486678;font-size:13px;margin-top:4px;overflow-wrap:anywhere}
    .rdb-link-inner label{display:block;font-weight:800;font-size:13px;margin:13px 0 5px;color:#264153}
    .rdb-link-inner input,.rdb-link-inner textarea{display:block;box-sizing:border-box;width:100%;padding:12px 13px;min-height:44px;background:#fff;color:#182f45;border:1px solid #9cb7c8;border-radius:10px;font:inherit;font-size:15px}
    .rdb-link-inner textarea{min-height:82px;resize:vertical}
    .rdb-link-inner input:focus-visible,.rdb-link-inner textarea:focus-visible{outline:3px solid #8de3da;outline-offset:1px}
    .rdb-link-preview{margin-top:13px;border-radius:10px;padding:10px 12px;background:#eff6ff;color:#254e71;font-size:13px;line-height:1.5}
    .rdb-link-preview[data-mismatch=true]{background:#fff0e1;color:#8b3d0b}
    .rdb-link-note{font-size:12px;color:#4f6174;line-height:1.5;margin:13px 0 0}
    .rdb-link-validation{font-size:13px;color:#9b2424;min-height:18px;margin:6px 0}
    .rdb-link-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;margin-top:16px}
    .rdb-link-actions button{min-height:44px!important;padding:11px 18px!important;border-radius:10px!important;font-size:14px!important;font-weight:800!important}
    .rdb-link-actions .rdb-link-cancel{background:#ecf2f6!important;color:#244051!important;border:1px solid #bacdd9!important}
    .rdb-link-actions .rdb-link-confirm{background:#11777d!important;color:#fff!important;border:1px solid #08717b!important}
    @media(max-width:500px){.rdb-link-overlay{padding:8px}.rdb-link-dialog{border-radius:15px;max-height:95vh}.rdb-link-top,.rdb-link-inner{padding:16px}.rdb-link-top h3{font-size:20px}.rdb-link-vehicle{grid-template-columns:1fr}.rdb-link-actions button{flex:1}}
    `;
    s.textContent+=`
    #rc-root .rdb-job-table button[data-rdb="vehicle-location"]{background:#ccfbf1!important;color:#115e59!important;border:1px solid #5eead4!important;border-radius:8px!important;font-weight:800!important;min-height:34px!important}
    #rc-root .rdb-job-table button[data-rdb="vehicle-location"]:hover{background:#99f6e4!important}
    .rdb-movement-overlay{position:fixed;inset:0;z-index:2147480000;background:#12253d91;display:flex;justify-content:center;align-items:center;padding:18px;box-sizing:border-box}
    .rdb-movement-dialog{width:min(100%,570px);max-height:92vh;overflow:auto;background:#fff;border:1px solid #c6dced;border-radius:20px;box-shadow:0 20px 60px #10223850;color:#17324e;font-family:inherit}
    .rdb-movement-header{display:flex;justify-content:space-between;gap:14px;align-items:flex-start;padding:22px 24px;background:linear-gradient(120deg,#eaf4ff,#e6faf6);border-bottom:1px solid #cde2ee}
    .rdb-movement-header small{color:#155e8c;font-weight:800;letter-spacing:.08em}
    .rdb-movement-header h3{margin:5px 0 4px;color:#113b62;font-size:23px}.rdb-movement-header p{margin:0;color:#42627c;font-weight:600}
    .rdb-move-close{border:1px solid #aac4d9;border-radius:10px;background:white;color:#153b5d;padding:8px 12px;cursor:pointer}
    #rdb-movement{padding:20px 24px}.rdb-move-caption{background:#f0f7ff;border-radius:10px;padding:12px;margin:0 0 16px}
    .rdb-move-options{border:0;padding:0;margin:0 0 17px;display:grid;gap:10px}.rdb-move-options legend{font-weight:800;margin-bottom:10px}
    .rdb-move-option{display:flex;align-items:center;gap:12px;background:#effcf8;border:1px solid #b9e8db;border-radius:12px;padding:14px;cursor:pointer}
    .rdb-move-option:nth-of-type(2){background:#eef5ff;border-color:#bfd8fa}
    .rdb-move-option:has(input:checked){outline:2px solid #0d9488;outline-offset:1px}
    .rdb-move-option input{width:18px;height:18px;accent-color:#0f766e}.rdb-move-option span{display:grid;gap:4px}.rdb-move-option small{font-size:12px;color:#536f83}
    .rdb-move-fields{display:grid;gap:13px}.rdb-move-fields label{display:grid;gap:6px;font-weight:750}.rdb-move-fields input,.rdb-move-fields textarea{width:100%;box-sizing:border-box;border:1px solid #aac4da;border-radius:10px;padding:11px;font:inherit;color:#17324e;background:white}
    #rdb-move-status{color:#9a3412;font-weight:650}.rdb-move-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:15px}.rdb-move-actions button{border-radius:9px;padding:11px 18px;font-weight:800;cursor:pointer}.rdb-move-cancel{background:#f0f5fb;border:1px solid #b5ccdd;color:#244660}.rdb-move-save{background:#0f766e;color:#fff;border:1px solid #0c655e}.rdb-move-save:disabled{opacity:.55}
    .rdb-move-history{margin-top:15px;padding:12px;border-radius:10px;background:#f5f8fc;max-height:145px;overflow:auto;font-size:12px}.rdb-move-history h4{margin:0 0 8px}
    @media(max-width:580px){.rdb-movement-overlay{padding:8px}.rdb-movement-header,#rdb-movement{padding:16px}.rdb-movement-header h3{font-size:19px}}
`;
    s.textContent+=`
    #rc-root .rdb-card[data-section="vehicle-master"]{background:#edf4fd;border-color:#c0d7ef}
    #rc-root .rdb-card[data-section="customer-master"]{background:#edf7f2;border-color:#c2e2d2}
    #rc-root .rdb-master{display:grid;gap:12px;padding:16px;border:1px solid #cbdde9;border-radius:14px;background:#f8fbfd;color:#183b52}
    #rc-root .rdb-master form{display:flex;flex-wrap:wrap;align-items:end;gap:10px}
    #rc-root .rdb-master label{flex:1 1 180px;display:grid;gap:5px;font-weight:750;min-width:0}
    #rc-root .rdb-master input,#rc-root .rdb-master select{box-sizing:border-box;width:100%;min-height:42px;border:1px solid #b2c8db;border-radius:9px;padding:8px;background:white;color:#183b52}
    #rc-root .rdb-master button{min-height:40px;border-radius:9px;background:#14647d;color:white;width:auto}
    #rc-root .rdb-master article{margin-top:8px;padding:13px;border:1px solid #d0e1ec;border-left:4px solid #478b9e;border-radius:10px;background:white;overflow-wrap:anywhere}
    #rc-root .rdb-master article small{display:block;line-height:1.6;color:#4c6477}
    #rc-root .rdb-master nav{display:flex;align-items:center;justify-content:space-between;gap:8px}
    #rc-root .rdb-master nav[hidden]{display:none}
    #rc-root .rdb-history-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
    #rc-root .rdb-history-tabs button{background:#e3effa;color:#234d79;border:1px solid #bed5eb;text-align:left;padding:12px;white-space:normal}
    #rc-root .rdb-history-tabs button[data-tab="ownership"]{background:#e5f4eb;color:#256347;border-color:#c0dfcc}
    #rc-root .rdb-history-tabs button[data-tab="registrations"]{background:#fff1df;color:#875b23;border-color:#ead4b3}
    #rc-root .rdb-history-tabs button[data-tab="checklists"]{background:#f0eafa;color:#674591;border-color:#d9c9ec}
    #rc-root .rdb-history-tabs button[aria-pressed="true"]{outline:2px solid #246c92;outline-offset:1px;font-weight:800}
    #rc-root #rdb-history-summary{display:grid;gap:5px;padding:12px;border-radius:10px;background:#e8f0fa;overflow-wrap:anywhere}
    #rc-root .rdb-history-note{font-size:12px;color:#4c6477}
    `;
    s.textContent+=`#rc-root .rdb-ready-whatsapp{grid-template-columns:23px minmax(0,1fr) minmax(155px,auto) minmax(0,1fr);align-items:center}
#rc-root .rdb-ready-whatsapp .rdb-row-content{align-self:start}
#rc-root .rdb-ready-whatsapp .rdb-row-actions{justify-self:end}
#rc-root .rdb-wa-centre{display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;min-width:0}
#rc-root .rdb-wa-centre small{font-size:11px;color:#356753}
#rc-root .rdb-wa-centre button,.rdb-wa-dialog [data-wa="open"]{display:inline-flex!important;align-items:center;justify-content:center;gap:7px;background:#128455!important;color:white!important;border:0;border-radius:8px;padding:10px 13px!important;font-weight:800;font-size:13px;width:auto!important;min-height:40px;white-space:nowrap}
#rc-root .rdb-wa-sent{color:#126840;font-size:13px}#rc-root .rdb-wa-pending{color:#9a5a09;font-size:12px;font-weight:700}
.rdb-wa-overlay{position:fixed;inset:0;z-index:9999;background:#15273b99;display:grid;place-items:center;padding:12px}
.rdb-wa-dialog{width:min(100%,650px);max-height:94vh;overflow:auto;border-radius:14px;background:white;color:#18354a;box-shadow:0 15px 60px #0004}
.rdb-wa-dialog header,.rdb-wa-dialog footer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 18px;background:#f7fafc}
.rdb-wa-dialog header h3{font-size:19px;margin:0;display:flex;align-items:center;gap:8px}
.rdb-wa-dialog header h3 svg{color:#128455}
.rdb-wa-dialog header button,.rdb-wa-dialog footer button{width:auto!important;margin:0!important;min-height:40px;border-radius:8px}
.rdb-wa-dialog footer{flex-wrap:wrap;position:sticky;bottom:0;justify-content:flex-end;border-top:1px solid #dae6ea}
.rdb-wa-form{display:grid;gap:9px;padding:16px 18px}
.rdb-wa-form label{display:grid;gap:6px;font-weight:800;font-size:14px}
.rdb-wa-form input,.rdb-wa-form textarea{width:100%;box-sizing:border-box;border:1px solid #b5cbd0;border-radius:8px;padding:10px;color:#173548;background:#f3fbf5;font-size:14px;line-height:1.5}
.rdb-wa-form small,.rdb-wa-form p{font-size:12px;color:#405b6c;line-height:1.5;margin:0}
 .rdb-wa-dialog [data-wa="web"][hidden]{display:none!important}
.rdb-wa-dialog button:disabled{opacity:.5;cursor:not-allowed}
@media(max-width:850px){#rc-root .rdb-ready-whatsapp{grid-template-columns:23px minmax(0,1fr) auto}#rc-root .rdb-wa-centre{grid-column:2;align-items:center}#rc-root .rdb-ready-whatsapp .rdb-row-actions{grid-column:3;grid-row:1/3}}
@media(max-width:550px){#rc-root .rdb-ready-whatsapp{grid-template-columns:21px minmax(0,1fr)}#rc-root .rdb-ready-whatsapp .rdb-row-actions{grid-column:2;grid-row:auto;justify-self:start}.rdb-wa-dialog header h3{font-size:16px}.rdb-wa-dialog footer button{flex:1}}`;
    document.head.appendChild(s);
  }
  const countFor=key=>(["new","create-job","estimate","vehicle-delivery"].includes(key)||masterKeys.includes(key))?"":key==="vwc"?counts.vwc??"":counts[key]??"";
  function tiles(){
    return definitions.filter(d=>(d[0]!=="insurance"||role()==="Manager")&&(d[0]!=="vehicle-delivery"||["Receptionist","Supervisor"].includes(role()))&&(!masterKeys.includes(d[0])||masterRole())).map(([key,title,sub,icon])=>
      '<button type="button" class="rdb-card" data-rdb="tile" data-section="'+key+'" data-active="false" aria-label="Open '+safe(title)+'">'+
      '<span class="rdb-emoji" aria-hidden="true">'+icon+'</span><span class="rdb-content"><b>'+safe(title)+
      '</b><small>'+safe(!backendAvailable&&!['new','checklists','estimate','vehicle-delivery'].includes(key)?'Server update required':sub)+'</small></span><span class="rdb-count">'+safe(backendAvailable?countFor(key):'')+'</span></button>').join("");
  }
  const label=key=>definitions.find(x=>x[0]===key)?.[1]||"Reception";
  function filterHtml(){
    return window.zukaitJobTypeFilter.html('rdbJobType',filters.company_filter)+(section==='checklists'?'<label>Checklist Status<select data-rdb-filter="checklist_status"><option value="all">All</option><option value="pending"'+(filters.checklist_status==='pending'?' selected':'')+'>Pending</option><option value="opened"'+(filters.checklist_status==='opened'?' selected':'')+'>JC Opened</option><option value="not_opened"'+(filters.checklist_status==='not_opened'?' selected':'')+'>Job Card Not Open</option></select></label>':'')+'<div class="rdb-filter">'+
      '<label class="rdb-company-filter">Company / Job Type<select data-rdb-filter="company_filter">'+companyOptionsHtml()+'</select></label>'+
      '<label>Search<input data-rdb-filter="search" placeholder="RC / JC / registration / vehicle" value="'+safe(filters.search)+'"></label>'+
      '<label>Month<input type="month" data-rdb-filter="month" value="'+safe(filters.month)+'"></label>'+
      '<label>From<input type="date" data-rdb-filter="from" value="'+safe(filters.from)+'"></label>'+
      '<label>To<input type="date" data-rdb-filter="to" value="'+safe(filters.to)+'"></label></div>'+
      (section==="followup"?'<label>Promise Date Filter<select data-rdb-filter="promise-mode"><option value="all">All undelivered vehicles</option>'+
      '<option value="missing"'+(filters.missing_only?' selected':'')+'>No promise date'+(filters.company_filter==='all'?' ('+safe(counts.no_promise_date??0)+')':'')+'</option>'+
      '<option value="dated"'+(filters.dated_only?' selected':'')+'>With promise date</option></select></label>':'');
  }
  function locationBadge(location){const code=String(location||'').toUpperCase();return code==='DELIVERED'?'<span class="rdb-location" style="background:#dcfce7;color:#166534;font-weight:800">Delivered</span>':code==='VIW'||code==='VIG'?'<span class="rdb-location rdb-vig" title="Vehicle in Garage">VIG</span>':code==='VWC'?'<span class="rdb-location rdb-vwc" title="Vehicle With Customer">VWC</span>':'';}
  function ctlReleased(row){return (String(row.repair_status||'').toUpperCase()==='CTL'||String(row.outcome||'').toUpperCase()==='CTL')&&!!(row.released_date||row.delivered);}

  // Ready notification is deliberately separate from delivery and job edits.
  const whatsappIcon='<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="currentColor"><path d="M12.04 2a9.84 9.84 0 0 0-8.51 14.78L2 22l5.38-1.41A9.95 9.95 0 1 0 12.04 2zm0 17.92a8 8 0 0 1-4.06-1.11l-.29-.17-3.19.84.85-3.11-.19-.32a7.94 7.94 0 1 1 6.88 3.87zm4.36-5.97c-.24-.12-1.42-.7-1.64-.78-.22-.08-.38-.12-.54.12-.16.24-.62.78-.76.94-.14.16-.28.18-.52.06-.24-.12-1.01-.37-1.93-1.19-.71-.64-1.19-1.43-1.33-1.67-.14-.24-.01-.37.1-.49.11-.1.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.3-.74-1.78-.19-.47-.39-.41-.54-.42h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2s.86 2.32.98 2.48c.12.16 1.69 2.59 4.1 3.63.57.25 1.01.39 1.36.5.57.18 1.1.16 1.51.1.46-.07 1.42-.58 1.62-1.14.2-.56.2-1.04.14-1.14-.06-.1-.22-.16-.46-.28z"/></svg>';
  const canNotify=row=>section==='ready'&&['Manager','Supervisor','Receptionist'].includes(role())&&row.whatsapp_available===true&&!row.delivered;
  const notificationDate=value=>new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Muscat',dateStyle:'short',timeStyle:'short'});
  function readyWhatsappHtml(row){
    const receipt=row.whatsapp_receipt;
    return '<div class="rdb-wa-centre">'+(receipt?'<strong class="rdb-wa-sent">✓ WhatsApp Sent</strong><small>'+safe(notificationDate(receipt.confirmed_at))+' · '+safe(receipt.actor_name)+'</small>':'<span class="rdb-wa-pending">Not Notified</span>')+
      '<button type="button" data-rdb="ready-whatsapp" data-job="'+safe(row.job_card)+'">'+whatsappIcon+(receipt?'Resend WhatsApp':'Send WhatsApp')+'</button></div>';
  }
  // Local Oman numbers are expanded to +968; international numbers must be
  // explicitly entered with + or 00 to avoid accidentally addressing another country.
  function whatsappNumber(value){
    let v=String(value||'').trim().replace(/[\s()-]/g,'');
    if(/^\d{8}$/.test(v))v='968'+v;
    else if(/^968\d{8}$/.test(v)){} 
    else if(v.startsWith('+'))v=v.slice(1);
    else if(v.startsWith('00'))v=v.slice(2);
    else return '';
    return /^[1-9]\d{7,14}$/.test(v)&&(!v.startsWith('968')||/^968\d{8}$/.test(v))?v:'';
  }
  function whatsappMessage(row){
    const vehicle=String(row.vehicle),reg=String(row.registration);
    // Preserve unknown model names verbatim rather than guessing a translation.
    const arabic=vehicle.replace(/Toyota Camry/ig,'تويوتا كامري').replace(/Lexus/ig,'لكزس').replace(/Nissan/ig,'نيسان').replace(/Toyota/ig,'تويوتا').replace(/Hyundai/ig,'هيونداي').replace(/Honda/ig,'هوندا').replace(/Kia/ig,'كيا');
    return 'عميلنا العزيز،\n\nسيارتكم '+arabic+' (رقم اللوحة: '+reg+') جاهزة للاستلام.\n\nيرجى التواصل مع شركة زكيت الدولية، بركاء، على الرقم 72440918 لاستلام السيارة.\n\nشكراً لدعمكم وثقتكم بنا.\n\nمع أطيب التحيات،\nشركة زكيت الدولية\n\nــــــــــــــــــــــــــــــــــــــــ\n\nDear Customer,\n\nYour '+vehicle+' (Reg. No. '+reg+') is ready for delivery.\n\nFor collection, please contact Zukait International, Barka, on 72440918.\n\nThank you for your support.\n\nBest regards,\nZukait International L.L.C.';
  }
  async function readyWhatsappDialog(row){
    if(!canNotify(row))return;
    const actor=String(window.me?.id||''), actorRole=role(), generation=window.zukaitSessionPrivacy?.generation, root=document.getElementById('rc-root');
    const current=()=>actor===String(window.me?.id||'')&&actorRole===role()&&generation===window.zukaitSessionPrivacy?.generation&&!window.zukaitSessionPrivacy?.locked&&root?.isConnected&&section==='ready';
    const target={job_card:String(row.job_card),job_id:String(row.whatsapp_job_key),qc_revision:row.qc_revision,registration:String(row.registration),vehicle:String(row.vehicle)};
    const check=await window.zukaitReception.action({action:'reception_ready_whatsapp_read',...target});
    if(!current())return;
    if(check.receipt&&!confirm('This customer was already notified on '+notificationDate(check.receipt.confirmed_at)+'. Prepare another message?')){await load();return;}
    if(root.querySelector('.rdb-wa-overlay'))return;
    const overlay=document.createElement('div');overlay.className='rdb-wa-overlay';
    overlay.innerHTML='<section class="rdb-wa-dialog" role="dialog" aria-modal="true" aria-labelledby="rdb-wa-title"><header><h3 id="rdb-wa-title">'+whatsappIcon+' Vehicle Ready – WhatsApp Notification</h3><button type="button" data-wa="close" aria-label="Close">×</button></header><div class="rdb-wa-form"><b>JC '+safe(row.job_card)+' · '+safe(row.vehicle)+' · '+safe(row.registration)+'</b><label>Customer WhatsApp number (editable)<input data-wa="phone" type="tel" autocomplete="off" maxlength="30" placeholder="+968 9XXXXXXX"></label><small>Changes apply only to this message, not the Job Card. For other countries use +country code.</small><label>Message (English &amp; Arabic)<textarea data-wa="message" dir="auto" maxlength="4000" rows="15"></textarea></label><p role="status" data-wa="status">Not confirmed. After sending the message in WhatsApp, return here and select Confirm Sent.</p></div><footer><button type="button" data-wa="cancel">Cancel</button><button type="button" data-wa="open">'+whatsappIcon+' Open WhatsApp</button><button type="button" data-wa="web" hidden>Open WhatsApp Web</button><button type="button" data-wa="confirm" disabled>✓ Confirm Sent</button></footer></section>';
    root.appendChild(overlay);
    const el=k=>overlay.querySelector('[data-wa="'+k+'"]'),phone=el('phone'),message=el('message'),status=el('status'),open=el('open'),web=el('web'),save=el('confirm');
    phone.value=check.mobile||row.mobile||'';message.value=whatsappMessage(row);
    let pending=null,saving=false;
    const valid=()=>current()&&overlay.isConnected;
    const close=()=>{if(saving)return;if(pending&&!confirm('The message may have been sent but is not confirmed in ERP. Close without confirmation?'))return;overlay.remove();};
    el('close').onclick=close;el('cancel').onclick=close;
    open.onclick=()=>{
      if(!valid()||pending)return;
      const recipient=whatsappNumber(phone.value),text=message.value.trim();
      if(!recipient){status.textContent='Enter an 8-digit Oman number or a valid international number with country code.';phone.focus();return;}
      if(!text){status.textContent='Enter the message.';message.focus();return;}
      const encoded=encodeURIComponent(text),url='https://wa.me/'+recipient+'?text='+encoded;
      const nativeAndroid=typeof window.AndroidBridge?.openExternalUrl==='function';
      let desktopError=false;
      try{
        if(nativeAndroid)window.AndroidBridge.openExternalUrl(url);
        else window.location.href='whatsapp://send?phone='+recipient+'&text='+encoded;
      }catch(_){if(nativeAndroid){status.textContent='Could not open WhatsApp. Please retry.';return;}desktopError=true;}
      pending={action:'reception_ready_whatsapp_confirm',...target,recipient,message:text,request_id:crypto.randomUUID(),confirmed:true};
      phone.readOnly=true;message.readOnly=true;open.disabled=true;save.disabled=false;
      web.hidden=nativeAndroid;
      status.textContent=nativeAndroid?'Send the prepared message in WhatsApp. Return and click Confirm Sent only after you have sent it.':desktopError?'Could not open WhatsApp Desktop. Use Open WhatsApp Web if needed. Confirm Sent only after actually sending.':'If prompted, allow WhatsApp Desktop to open. If it does not open, use Open WhatsApp Web. Confirm Sent only after actually sending.';
    };
    web.onclick=()=>{
      if(!valid()||!pending||saving)return;
      if(!confirm('Use WhatsApp Web instead? Only continue if the message was not already sent.'))return;
      try{window.open('https://wa.me/'+pending.recipient+'?text='+encodeURIComponent(pending.message),'_blank','noopener,noreferrer');status.textContent='Send the prepared message in WhatsApp Web, then return and click Confirm Sent.';}
      catch(_){status.textContent='Could not open WhatsApp Web. Please retry.';}
    };
    save.onclick=async()=>{
      if(!valid()||!pending||saving)return;
      if(!confirm('Confirm that you manually sent this WhatsApp message to +'+pending.recipient+'?'))return;
      saving=true;save.disabled=true;status.textContent='Recording your confirmation…';
      try{
        const result=await window.zukaitReception.action(pending);
        if(!valid())return;
        if(!result.ok||result.receipt?.request_id!==pending.request_id)throw Error('confirmation_unverified');
        pending=null;overlay.remove();await load();
      }catch(error){if(valid()){status.textContent='Confirmation not saved or not verified. Do not send again. Retry Confirm Sent. ('+String(error.code||error.message||'connection')+')';save.disabled=false;}}
      finally{saving=false;}
    };
    phone.focus();
  }

  function rowHtml(row,index){
    const isJob=!!row.job_card,live=!row.delivered&&isJob,canEdit=live&&writable();
    const title=section==="checklists"?safe(row.rc_no):isJob?"JC "+safe(row.job_card):safe(row.rc_no);
    const date=row.delivered||section==="delivered"?"Delivered: "+(row.delivered_date||"Not recorded"):
      section==="followup"?"Promise: "+(row.promise_date||"No promise date"):
      section==="jobs"?"Created: "+(row.created_at?new Date(row.created_at).toLocaleString('en-GB',{timeZone:'Asia/Muscat'}):'Not recorded'):"Received: "+(row.received_date||row.created_date||"Not recorded");
    const age=isJob?'<span class="rdb-open-days">'+(row.delivered?'Days to delivery: ':'Days open: ')+(Number.isInteger(row.days_open)?safe(row.days_open):'Not recorded')+'</span>':'';
    const promise=canEdit?
      '<div class="rdb-promise"><label>Promise Date (optional)<input type="date" data-rdb-promise="'+safe(row.job_card)+
      '" value="'+safe(row.promise_date)+'"></label><button type="button" data-rdb="promise" data-job="'+safe(row.job_card)+
      '" data-original="'+safe(row.promise_date)+'">Save</button></div>':
      isJob?'<small>Promise: '+safe(row.promise_date||"No promise date")+'</small>':'';
    const open='<button type="button" data-rdb="open" data-rc="'+safe(isJob&&section!=='checklists'?'':row.rc_no)+'" data-job="'+safe(row.job_card)+'">'+
      (isJob&&section!=='checklists'?'View Job Card':'Open Checklist')+'</button>';
    const deliver=section==="ready"?
      '<button type="button" data-rdb="delivery" data-job="'+safe(row.job_card)+'">'+
      (role()==="Manager"?"Open Ready List":"Vehicle Delivery")+'</button>':"";
    return '<div class="rdb-row'+(canNotify(row)?' rdb-ready-whatsapp':'')+(!isJob?' rdb-checklist-click':'')+'"'+(!isJob?' role="button" tabindex="0" data-rdb="open" data-rc="'+safe(row.rc_no)+'" data-job=""':'')+'><span class="rdb-no">'+(index+1+page*50)+'.</span>'+
      '<div class="rdb-row-content"><b>'+title+' · '+safe(row.vehicle||"Vehicle not recorded")+
      '</b>'+(ctlReleased(row)?'':locationBadge(row.location))+'<small>'+safe(row.registration||"Registration not recorded")+' · '+(row.insurance_company?'<span class="rdb-insurer">'+safe(row.insurance_company)+'</span>':safe(row.job_type||''))+
      (row.rc_no&&isJob?' · '+safe(row.rc_no):'')+'</small><small>'+safe(date.replace(/(\d{4})-(\d{2})-(\d{2})/g,'$3-$2-$1'))+'</small><span class="rdb-state '+(String(row.status).toUpperCase()==='WAITING'?'waiting':String(row.status).toUpperCase()==='APPROVED'?'approved':'neutral')+'">'+safe(ctlReleased(row)?'CTL · Delivered':row.delivered?'Delivered':row.status==='WAITING'?'Approval Waiting':row.status||'Status not recorded')+'</span>'+(section==='checklists'&&isJob?'<button type="button" data-rdb="open-job" data-job="'+safe(row.job_card)+'">'+(row.delivered?'Delivered · JC ':'JC Opened · ')+safe(row.job_card)+'</button>':'')+age+promise+'</div>'+
      (canNotify(row)?readyWhatsappHtml(row):'')+'<div class="rdb-row-actions">'+open+(section==='checklists'&&!isJob?'<button type="button" data-rdb="link-existing" data-rc="'+safe(row.rc_no)+'">Link Existing Job Card</button>':'')+(section==='checklists'&&row.manually_linked&&role()==='Manager'?'<button type="button" data-rdb="correct-existing" data-rc="'+safe(row.rc_no)+'" data-job="'+safe(row.job_card)+'">Correct Link</button>':'')+deliver+(isJob&&canEditRow(row)?'<button type="button" data-rdb="edit-job" data-job="'+safe(row.job_card)+'">Full Edit</button>':'')+'</div></div>';
  }
  // Each Delivery Follow-up vehicle occupies one compact row; no changes to saved records.
  function followupTableHtml(){
    const headers=['No.','Job Card / Vehicle','Registration','Company / Type','Promise Date','Days Open','Status / Location','Actions'];
    const rows=latest.map((row,index)=>{
      const jc=safe(row.job_card),date=safe(row.promise_date||''),isJob=!!row.job_card;
      const canEdit=isJob&&!row.delivered&&writable();
      const promise=canEdit?'<div class="rdb-followup-date"><input type="date" aria-label="Promise date for JC '+jc+'" data-rdb-promise="'+jc+'" value="'+date+'"><button type="button" data-rdb="promise" data-job="'+jc+'" data-original="'+date+'">Save</button></div>':safe(row.promise_date||'No date');
      const actions='<div class="rdb-followup-actions"><button type="button" data-rdb="open" data-rc="" data-job="'+jc+'">View Job Card</button>'+
       (isJob&&canEditRow(row)?'<button type="button" data-rdb="edit-job" data-job="'+jc+'">Full Edit</button>':'')+'</div>';
      return '<tr><td class="rdb-followup-index">'+safe(index+1+page*50)+'</td>'+
       '<td><strong>JC '+jc+'</strong><span class="rdb-followup-vehicle">'+safe(row.vehicle||'Vehicle not recorded')+'</span></td>'+
       '<td>'+safe(row.registration||'—')+'</td><td>'+safe(row.insurance_company||row.job_type||'—')+'</td>'+
       '<td>'+promise+'</td><td><strong>'+safe(Number.isInteger(row.days_open)?row.days_open:'—')+'</strong></td>'+
       '<td><span class="rdb-followup-status">'+safe(row.status||'Open')+'</span>'+locationBadge(row.location)+'</td><td>'+actions+'</td></tr>';
    });
    return '<div class="rdb-followup-scroll" role="region" aria-label="Delivery Follow-up table" tabindex="0"><table class="rdb-followup-table">'+
     '<thead><tr>'+headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
  }
  function jobTableHtml(){
    const headers=['S/N','Created','JC No.','Vehicle','Year','Reg. No.','Insurance / Type','Status','Days Open','Promise Date','Actions'];
    const rows=latest.map((row,index)=>{
      const jc=safe(row.job_card), raw=String(row.vehicle||'').trim();
      // Reception currently supplies the model year as the final token of the vehicle label.
      const yearMatch=raw.match(/\s+((?:19|20)\d{2})$/);
      const model=yearMatch?raw.slice(0,yearMatch.index):raw;
      const vehicle=window.formatVehicleName?.(model)||model;
      const date=value=>String(value||'—').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
      const cells=[index+1+page*50,date(row.created_date),'JC '+row.job_card,vehicle||'—',yearMatch?.[1]||'—',row.registration||'—',row.insurance_company||row.job_type||'—'];
      const status=safe(row.delivered?'Delivered':row.status||'—')+locationBadge(row.location);
      const promise=!row.delivered&&writable()
        ?'<input type="date" aria-label="Promise date for JC '+jc+'" data-rdb-promise="'+jc+'" value="'+safe(row.promise_date)+'"><button type="button" data-rdb="promise" data-job="'+jc+'" data-original="'+safe(row.promise_date)+'">Save</button>'
        :safe(date(row.promise_date));
      const actions='<button type="button" data-rdb="open" data-rc="" data-job="'+jc+'">View</button>'+
        (canEditRow(row)?'<button type="button" data-rdb="edit-job" data-job="'+jc+'">Full Edit</button>':'');
      return '<tr>'+cells.map(cell=>'<td>'+safe(cell)+'</td>').join('')+'<td>'+status+'</td><td>'+
        (Number.isInteger(row.days_open)?row.days_open:'—')+'</td><td>'+promise+'</td><td>'+actions+'</td></tr>';
    });
    return '<div class="rdb-job-table-scroll" role="region" aria-label="Job Card List" tabindex="0"><table class="rdb-job-table"><thead><tr>'+
      headers.map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
  }
  function listHtml(){
    const vwc=section==="vwc";
    const requested=section==="vwc"?"vwc-checklists":section;
    return '<section class="rc-box"><div class="rdb-toolbar"><h4>'+safe(label(section))+'</h4>'+
      '<button type="button" data-rdb="refresh">↻ Refresh</button></div>'+
      (vwc?'<div class="rc-actions"><button type="button" data-rdb="vwc" data-section="vwc-checklists">'+
      'Checklists with Customer ('+safe(counts["vwc-checklists"]??0)+')</button>'+
      '<button type="button" data-rdb="vwc" data-section="vwc-jobs">Job Cards with Customer ('+
      safe(counts["vwc-jobs"]??0)+')</button></div>':'')+
      filterHtml()+'<div id="rdb-results" aria-live="polite"></div>'+
      '<div class="rdb-toolbar"><span id="rdb-page"></span><div>'+
      '<button type="button" data-rdb="previous">Previous</button> '+
      '<button type="button" data-rdb="next">Next</button></div></div></section>';
  }
  function masterHtml(){
    const vehicle=section==="vehicle-master";
    return '<section class="rdb-master"><h4>'+safe(label(section))+'</h4>'+(vehicle?'<button type="button" data-rdb="model-index">Search by Make / Model / Year</button>':'')+'<p>'+
      (vehicle?'Search by numbers only or the full registration. Select the correct vehicle; confirm VIN during intake.':'Search recorded visit contacts by name or phone. Older Job Cards without linked identity records may not be included. Each result is a visit, not a verified unique customer.')+
      '</p><form id="rdb-master-search"><label>'+(vehicle?'Registration number':'Customer name or mobile')+'<input name="query" required maxlength="80" autocomplete="off" placeholder="'+(vehicle?'32621 or 32621-M':'Name or mobile number')+'" value="'+safe(masterQuery)+'"></label>'+
      (vehicle?'':'<label>Search records<select name="source"><option value="direct-jobs"'+(masterSource==="direct-jobs"?' selected':'')+'>Direct Job Cards</option><option value="checklists"'+(masterSource==="checklists"?' selected':'')+'>Reception Checklists</option></select></label>')+
      '<button type="submit">Search</button></form><div id="rdb-master-results" aria-live="polite">Enter a search to view server-confirmed records.</div><nav id="rdb-master-nav" hidden><button type="button" data-rdb="master-prev">Previous</button><span id="rdb-master-page"></span><button type="button" data-rdb="master-next">Next</button></nav></section>';
  }
  async function loadMaster(){
    if(screen!=="master"||!backendAvailable||!masterRole())return;
    const host=document.getElementById("rdb-master-results"),nav=document.getElementById("rdb-master-nav");
    if(!host||!nav)return;
    const actor=String(window.me?.id||""),actorRole=role(),token=window.zukaitAuth?.getToken?.(),generation=window.zukaitSessionPrivacy?.generation,kind=section,request=++sequence,q=masterQuery,source=masterSource,p=masterPage;
    const current=()=>request===sequence&&screen==="master"&&section===kind&&actor===String(window.me?.id||"")&&actorRole===role()&&token===window.zukaitAuth?.getToken?.()&&generation===window.zukaitSessionPrivacy?.generation&&!window.zukaitSessionPrivacy?.locked&&host.isConnected;
    host.textContent="Searching server…";nav.hidden=true;masterMore=false;masterVehicles=[];
    try{
      if(kind==="vehicle-master"){
        const r=await window.zukaitReception.action({action:"vehicle_master_search",registration:q,page:p});
        if(!current())return;
        if(r.available!==true){host.textContent="Vehicle Master is not available on this server.";return;}
        const rows=Array.isArray(r.candidates)?r.candidates:[];masterVehicles=rows;masterMore=r.has_more===true&&p<100;
        nav.hidden=!(p>0||masterMore);nav.querySelector('[data-rdb="master-prev"]').disabled=p===0;nav.querySelector('[data-rdb="master-next"]').disabled=!masterMore;nav.querySelector("#rdb-master-page").textContent="Page "+(p+1);
        host.innerHTML=rows.length?rows.map(c=>'<article><strong>'+safe([c.make,c.model,c.year].filter(Boolean).join(" ")||"Vehicle details not recorded")+'</strong><small>Registration: '+safe(c.registration_display||"Registration not recorded")+' · '+safe(c.identity_status==="VIN_VERIFIED"?"VIN verified":"Identity not verified")+'</small><small>VIN ending: '+safe(c.vin_last4||"Not recorded")+' · Recorded visits: '+safe(c.visits??0)+'</small><small>Vehicle ID: '+safe(c.vehicle_id)+'</small><button type="button" data-rdb="vehicle-history" data-id="'+safe(c.vehicle_id)+'" data-reg="'+safe(c.registration_key)+'">Select Vehicle →</button></article>').join(""):"No matching vehicle candidates. Use the existing intake workflow for a new vehicle.";
      }else{
        const r=await window.zukaitReception.action({action:"customer_master_search",source,query:q,page:p});
        if(!current())return;
        if(r.available!==true){host.textContent="Customer Master is not available on this server.";return;}
        const rows=Array.isArray(r.rows)?r.rows:[];
        masterMore=r.has_more===true&&p<100;
        host.innerHTML=rows.length?rows.map(x=>'<article><strong>'+safe(x.customer)+'</strong><small>'+safe(x.mobile||"Mobile not recorded")+' · '+safe(x.vehicle||"Vehicle not recorded")+' · '+safe(x.registration||"Registration not recorded")+'</small><small>'+safe(x.job_card||x.rc_no||"Reference unavailable")+'</small></article>').join(""):"No matching customer names on this page.";
        nav.hidden=!(p>0||masterMore);nav.querySelector('[data-rdb="master-prev"]').disabled=p===0;nav.querySelector('[data-rdb="master-next"]').disabled=!masterMore;nav.querySelector("#rdb-master-page").textContent="Source results · page "+(p+1);
      }
    }catch(e){if(current())host.textContent="Search could not be confirmed. Please retry.";}
  }
  function vehicleSummary(v){
    const vehicle=[v?.make,v?.model,v?.year].filter(Boolean).join(" ")||"Vehicle details not recorded";
    return '<h4>'+safe(v?.registration_display||"Registration not recorded")+'</h4><strong>'+safe(vehicle)+'</strong>'+
      '<small>VIN: '+safe(v?.vin||"Not recorded")+'</small><small>Customer (latest recorded visit): '+safe(v?.customer||"Not recorded")+'</small>'+
      '<small>Contact number: '+safe(v?.contact||"Not recorded")+'</small>'+
      '<small>'+safe(v?.identity_status==="VIN_VERIFIED"?"VIN verified":"Identity not verified")+'</small>';
  }
  function historyHtml(){
    const profile=historyTab==="profile";
    return '<section class="rdb-master rdb-history"><button type="button" data-rdb="history-back">'+(profile?'← Vehicle search':'← Vehicle profile')+'</button>'+
      '<div id="rdb-history-summary">'+vehicleSummary(historyVehicle)+'</div>'+
      (profile?'<button type="button" data-rdb="history-tab" data-tab="repairs" id="rdb-history-open" disabled>History</button>':
        '<div class="rdb-history-tabs">'+historyTabs.filter(t=>t[0]!=="ownership"||role()==="Manager").map(([id,icon,label])=>'<button type="button" data-rdb="history-tab" data-tab="'+id+'" aria-pressed="'+(id===historyTab)+'">'+icon+' '+label+'</button>').join("")+'</div>'+
        '<p class="rdb-history-note">History shows recorded identity links only. Older or unlinked repairs may not appear. A registration observation is not proof of ownership.</p>')+
      '<div id="rdb-history-results" aria-live="polite"></div><nav id="rdb-history-nav" hidden><button type="button" data-rdb="history-prev">Previous</button><span id="rdb-history-page"></span><button type="button" data-rdb="history-next">Next</button></nav></section>';
  }
  async function loadHistory(){
    if(screen!=="history"||!backendAvailable||!masterRole()||window.zukaitSessionPrivacy?.locked||!historyVehicle)return;
    const id=String(historyVehicle.vehicle_id),tab=historyTab,p=historyPage,request=++sequence,actor=String(window.me?.id||""),actorRole=role(),token=window.zukaitAuth?.getToken?.(),generation=window.zukaitSessionPrivacy?.generation;
    if(tab==="ownership"&&actorRole!=="Manager")return;
    const host=document.getElementById("rdb-history-results"),nav=document.getElementById("rdb-history-nav");
    if(!host||!nav)return;
    const current=()=>request===sequence&&screen==="history"&&historyVehicle?.vehicle_id===id&&historyTab===tab&&actor===String(window.me?.id||"")&&actorRole===role()&&token===window.zukaitAuth?.getToken?.()&&generation===window.zukaitSessionPrivacy?.generation&&!window.zukaitSessionPrivacy?.locked&&host.isConnected;
    historyMore=false;nav.hidden=true;host.textContent="Loading verified vehicle history…";
    try{
      if(tab==="profile"){
        const r=await window.zukaitReception.action({action:"vehicle_master_profile",vehicle_id:id,registration:historyVehicle.registration_key});
        if(!current())return;
        if(r.available!==true||r.vehicle?.vehicle_id!==id||r.vehicle?.registration_key!==historyVehicle.registration_key){host.textContent="Vehicle profile could not be confirmed.";return;}
        // Full VIN and contact are rendered only in the confirmed profile; never cache them in search/history state.
        document.getElementById("rdb-history-summary").innerHTML=vehicleSummary(r.vehicle);
        document.getElementById("rdb-history-open").disabled=false;host.textContent="";return;
      }
      const r=await window.zukaitReception.action({action:"vehicle_master_history",vehicle_id:id,section:tab,page:p});
      if(!current())return;
      if(r.available!==true){host.textContent="Vehicle history is not available on this server.";return;}
      if(r.vehicle?.vehicle_id!==id){host.textContent="Vehicle identity could not be confirmed.";return;}
      const v=r.vehicle;
      document.getElementById("rdb-history-summary").innerHTML='<h4>'+safe(historyVehicle.registration_display||"Registration not recorded")+'</h4><strong>'+safe([v.make,v.model,v.year].filter(Boolean).join(" "))+"</strong>";
      const rows=Array.isArray(r.rows)?r.rows:[];historyMore=r.has_more===true&&p<100;
      host.innerHTML=rows.length?rows.map(x=>{
        if(tab==="ownership")return '<article><strong>'+safe(x.customer_name||"Customer profile not linked")+'</strong><small>'+safe(x.valid_from)+' → '+safe(x.valid_until||"Current owner (recorded)")+'</small><small>Customer ID: '+safe(x.customer_id||"Not recorded")+'</small></article>';
        if(tab==="registrations")return '<article><strong>'+safe(x.registration_display||"Registration not recorded")+'</strong><small>Observed '+safe(historyDate(x.recorded_at))+' · '+safe(x.source_id)+'</small></article>';
        return '<article><strong>'+safe(x.source_id)+' · '+safe(x.job_type||"Job type not recorded")+'</strong><small>'+safe(x.registration_display||"Registration not recorded")+' · '+safe(historyDate(x.recorded_at))+'</small>'+
          (x.source_kind==="RECEPTION"&&x.job_card?'<small>Linked Job Card reference: '+safe(x.job_card)+'</small>':'')+
          (actorRole==="Manager"&&x.visit_contact?'<small>Visit contact: '+safe(x.visit_contact)+'</small>':'')+
          (tab==="repairs"&&x.job_card?'<button type="button" data-rdb="history-job" data-job="'+safe(x.job_card)+'">Open Job Card '+safe(x.job_card)+'</button>':'')+'</article>';
      }).join(""):"No recorded entries in this section.";
      nav.hidden=!(p>0||historyMore);nav.querySelector('[data-rdb="history-prev"]').disabled=p===0;nav.querySelector('[data-rdb="history-next"]').disabled=!historyMore;nav.querySelector("#rdb-history-page").textContent="Page "+(p+1);
    }catch(e){if(current())host.textContent="History could not be confirmed. Please retry.";}
  }
  function historyDate(value){
    const d=new Date(value);return value&&!Number.isNaN(d.valueOf())?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Muscat",day:"2-digit",month:"short",year:"numeric"}).format(d):"Date not recorded";
  }
  let modelOrigin=false,modelState={make:"",model:"",from:2016,to:2016,range:false,makes:[],models:[],kind:"",page:0,list:"",more:false};
  const modelOptions=(rows,value)=>'<option value="">Select</option>'+rows.map(x=>'<option value="'+safe(x.key)+'" '+(x.key===value?'selected':'')+'>'+safe(x.label)+'</option>').join("");
  function modelIndexHtml(){
    const m=modelState;
    return '<section class="rdb-master"><button type="button" data-rdb="model-back">← Registration Search</button><h4>Vehicle Index</h4>'+
      '<label>Make<select id="rdb-model-make">'+modelOptions(m.makes,m.make)+'</select></label>'+
      '<label>Model<select id="rdb-model-model">'+modelOptions(m.models,m.model)+'</select></label>'+
      '<label>Year selection<select id="rdb-model-mode"><option value="single" '+(!m.range?'selected':'')+'>Single year</option><option value="range" '+(m.range?'selected':'')+'>Year range</option></select></label>'+
      '<label>'+ (m.range?'From year':'Model year')+'<input id="rdb-model-from" type="number" min="1900" max="2100" value="'+m.from+'"></label>'+
      (m.range?'<label>To year<input id="rdb-model-to" type="number" min="1900" max="2100" value="'+m.to+'"></label>':'')+
      '<div class="rdb-toolbar"><button type="button" data-rdb="model-vehicles">Vehicle List</button><button type="button" data-rdb="model-parts">Parts Index</button></div>'+
      '<div id="rdb-model-results" aria-live="polite"></div><nav id="rdb-model-nav" hidden><button type="button" data-rdb="model-prev">Previous</button><button type="button" data-rdb="model-next">Next</button></nav></section>';
  }
  function readModelFilters(){
    const m=modelState;
    m.make=document.getElementById("rdb-model-make")?.value||"";
    m.model=document.getElementById("rdb-model-model")?.value||"";
    m.from=Number(document.getElementById("rdb-model-from")?.value||0);
    m.to=m.range?Number(document.getElementById("rdb-model-to")?.value||0):m.from;
    return m.make&&m.model&&Number.isInteger(m.from)&&Number.isInteger(m.to)&&m.from>=1900&&m.to<=2100&&m.from<=m.to;
  }
  async function loadModelIndex(kind){
    if(screen!=="model-index"||!masterRole()||window.zukaitSessionPrivacy?.locked)return;
    const m=modelState,root=document.getElementById("rdb-model-results"),request=++sequence,actor=String(window.me?.id||""),token=window.zukaitAuth?.getToken?.(),generation=window.zukaitSessionPrivacy?.generation,actorRole=role();
    if(!root)return;
    const current=()=>request===sequence&&screen==="model-index"&&root.isConnected&&actor===String(window.me?.id||"")&&actorRole===role()&&token===window.zukaitAuth?.getToken?.()&&generation===window.zukaitSessionPrivacy?.generation&&!window.zukaitSessionPrivacy?.locked;
    root.textContent="Loading from server…";
    const nav=document.getElementById("rdb-model-nav");nav.hidden=true;
    try{
      const r=await window.zukaitReception.action({action:"vehicle_model_index",kind,make:m.make,model:m.model,from:m.from,to:m.to,list:m.list,page:m.page});
      if(!current())return;
      if(!r.available){root.textContent="Model index is not available on this server.";return;}
      const rows=Array.isArray(r.rows)?r.rows:[];
      if(kind==="makes"||kind==="models"){
        m[kind]=rows;render();return;
      }
      m.kind=kind;m.more=r.has_more===true&&m.page<100;
      if(kind==="vehicles"){
        masterVehicles=rows;
        root.innerHTML=rows.length?rows.map(v=>'<article><strong>'+safe(v.registration_display)+'</strong><small>'+safe([v.make,v.model,v.year].join(" "))+'</small><button type="button" data-rdb="model-vehicle" data-id="'+safe(v.vehicle_id)+'" data-reg="'+safe(v.registration_key)+'">Select Vehicle</button></article>').join(""):"No indexed vehicles match these filters.";
      }else if(kind==="parts"){
        root.innerHTML=rows.length?rows.map(x=>'<article><strong>'+safe(x.list_no)+'</strong><small>'+safe(x.year)+' · '+safe(x.registration_display||"")+'</small><button type="button" data-rdb="model-part" data-list="'+safe(x.list_no)+'">Open Parts List</button></article>').join(""):"No completed purchase lists match these filters.";
      }else{
        root.innerHTML='<button type="button" data-rdb="model-parts">← Parts Index</button><h4>'+safe(m.list)+'</h4>'+
         (rows.length?'<table style="width:100%;border-collapse:collapse"><thead><tr><th>Sl. No.</th><th>Parts Name</th><th>Price (OMR)</th></tr></thead><tbody>'+rows.map((x,i)=>'<tr><td>'+(m.page*25+i+1)+'</td><td>'+safe(x.name)+'</td><td>'+safe(Number(x.price).toFixed(3))+'</td></tr>').join("")+'</tbody></table>':"No completed purchase lines.");
      }
      nav.hidden=!(m.page>0||m.more);nav.querySelector('[data-rdb="model-prev"]').disabled=m.page===0;nav.querySelector('[data-rdb="model-next"]').disabled=!m.more;
    }catch(e){if(current())root.textContent="Index search could not be confirmed. Please retry.";}
  }
  function onModelChange(event){
    if(screen!=="model-index")return;
    const id=event.target.id,m=modelState;
    if(id==="rdb-model-make"){
      readModelFilters();m.model="";m.models=[];m.kind="";m.page=0;render();if(m.make)void loadModelIndex("models");
    }else if(id==="rdb-model-mode"){
      readModelFilters();m.range=event.target.value==="range";m.kind="";++sequence;render();
    }else if(["rdb-model-model","rdb-model-from","rdb-model-to"].includes(id)){
      readModelFilters();m.kind="";++sequence;document.getElementById("rdb-model-results").replaceChildren();document.getElementById("rdb-model-nav").hidden=true;
    }
  }
  function onMasterSubmit(event){
    if(event.target.id!=="rdb-master-search")return;
    event.preventDefault();if(!masterRole()||window.zukaitSessionPrivacy?.locked)return;
    const form=event.target,q=String(form.elements.query.value||"").trim();
    if(q.length<(section==="vehicle-master"?2:3)||q.length>80){++sequence;masterMore=false;document.getElementById("rdb-master-nav").hidden=true;document.getElementById("rdb-master-results").textContent="Enter a valid search.";return;}
    masterQuery=q;masterSource=form.elements.source?.value==="checklists"?"checklists":"direct-jobs";masterPage=0;void loadMaster();
  }
  let vwcSection="vwc-checklists";
  function render(){
    css();
    const home=screen==="home";
    window.zukaitReception.dashboardShell(home?"Reception Dashboard":"Reception · "+label(section),
      home?'<p class="rdb-status">'+(backendAvailable?'Reception operations · Data confirmed by the server · Oman dates':'Checklist intake and list are available. The other dashboard functions need a server update.')+'</p>'+
        '<div class="rdb-grid">'+tiles()+'</div>'+
        (backendAvailable?'':'<section class="rc-box" id="rdb-unavailable" aria-live="polite"><h4>Your Reception dashboard</h4><p>Choose Create Checklist or Checklist List to use the current workshop service. Other sections are not yet available on this server; no counts or empty lists are assumed.</p></section>'):
        '<div class="rdb-section-nav"><button type="button" data-rdb="back-dashboard">← Reception Dashboard</button></div>'+(screen==="history"?historyHtml():screen==="master"?masterHtml():screen==="model-index"?modelIndexHtml():listHtml()));
    const root=document.getElementById("rc-root");if(!root)return;
    root.addEventListener("click",onClick);
    root.addEventListener("submit",onMasterSubmit);
    root.addEventListener('keydown',event=>{if(event.target.matches('.rdb-checklist-click')&&['Enter',' '].includes(event.key)){event.preventDefault();event.target.click()}});
    root.addEventListener("input",onFilter);
    root.addEventListener("change",onFilter);
    root.addEventListener("change",onModelChange);
    window.zukaitJobTypeFilter.bind("rdbJobType",value=>{if(filters.company_filter===value)return;const select=root.querySelector('[data-rdb-filter="company_filter"]');if(select){select.value=value;select.dispatchEvent(new Event("change",{bubbles:true}));}});
    showRows();
  }
  function showRows(){
    const host=document.getElementById("rdb-results"),foot=document.getElementById("rdb-page");
    if(!host||!foot)return;
    const markup=loading?'<p>Loading from Reception server…</p>':
      latest.length?(section==="jobs"?jobTableHtml():section==="followup"?followupTableHtml():latest.map(rowHtml).join("")):'<p>No matching records found.</p>';
    if(host.innerHTML!==markup)host.innerHTML=markup;
    foot.textContent=(total?("Showing "+(page*50+1)+"–"+Math.min((page+1)*50,total)+" of "+total):"0 records");
    const next=document.querySelector('#rc-root [data-rdb="next"]');
    const prev=document.querySelector('#rc-root [data-rdb="previous"]');
    if(next)next.disabled=(page+1)*50>=total;
    if(prev)prev.disabled=page===0;
  }
  async function load(background=false){
    if(!backendAvailable||screen==="master"||screen==="history"||screen==="model-index")return;
    const request=++sequence;
    loading=true;if(!background)showRows();
    const requestedSection=screen==="home"?"checklists":section==="vwc"?vwcSection:section;
    try{
      const r=await window.zukaitReception.action({action:"reception_dashboard",section:requestedSection,
        ...filters,page});
      if(request!==sequence)return;
      counts=r.counts||{};latest=r.rows||[];total=Number(r.total||0);
      if(Array.isArray(r.company_options)){companyOptions=r.company_options;const select=document.querySelector('#rc-root [data-rdb-filter="company_filter"]');if(select&&select!==document.activeElement)select.innerHTML=companyOptionsHtml();}
      const grid=document.querySelector("#rc-root .rdb-grid");
      if(grid)grid.innerHTML=tiles();
      const foot=document.getElementById("rdb-page");
      if(foot&&section==="followup") {
        const mode=document.querySelector('#rc-root [data-rdb-filter="promise-mode"] option[value="missing"]');
        if(mode)mode.textContent="No promise date"+(filters.company_filter==='all'?" ("+(counts.no_promise_date||0)+")":"");
      }
    }catch(e){if(request===sequence){if(!background){latest=[];total=0;}const err=document.getElementById("rc-error");if(err)err.textContent=e.message||String(e);}}
    finally{if(request===sequence){loading=false;showRows();}}
  }
  async function open(options={}){backendAvailable=options.backendAvailable===true;++sequence;clearTimeout(pendingTimer);loading=false;screen="home";section="checklists";vwcSection="vwc-checklists";page=0;
    filters={search:"",month:"",from:"",to:"",missing_only:false,dated_only:false,checklist_status:"all",company_filter:"all"};
    latest=[];counts={};total=0;render();await load();}
  // Preserve the selected list and filters when returning from a checklist.
  async function resume(){render();if(screen==="history")await loadHistory();else if(screen==="master"&&masterQuery)await loadMaster();else await load();}
  async function showDashboard(){
    screen="home";section="checklists";page=0;
    filters={search:"",month:"",from:"",to:"",missing_only:false,dated_only:false,checklist_status:"all",company_filter:"all"};
    latest=[];total=0;render();await load();
  }
  async function choose(next){
    if(next==="vehicle-delivery"){
      if(role()==="Receptionist")return window.zukaitReceptionist?.deliveries?.();
      if(role()==="Supervisor")return typeof window.v143OpenReadyForDelivery==="function"?window.v143OpenReadyForDelivery():window.v74Ready?.();
    }
    if(!backendAvailable){
      if(next==='estimate'){
        if(typeof window.zukaitEstimate?.openHome!=='function')throw Error('Estimate module is unavailable. Reload and try again.');
        return window.zukaitEstimate.openHome();
      }
      if(next==="new")return window.zukaitReception.newChecklist();
      if(next==="checklists")return window.zukaitReception.checklistList();
      const notice=document.getElementById("rdb-unavailable");
      if(notice)notice.innerHTML="<h4>"+safe(label(next))+"</h4><p>This function needs the Reception server update. No records were loaded or changed. Use the existing workshop workflow until activation is verified.</p>";
      return;
    }
    if(next==='estimate'){
      if(typeof window.zukaitEstimate?.openHome!=='function')throw Error('Estimate module is unavailable. Reload and try again.');
      return window.zukaitEstimate.openHome();
    }
    if(masterKeys.includes(next)){if(!masterRole())throw Error("Reception access required.");++sequence;clearTimeout(pendingTimer);screen="master";section=next;masterQuery="";masterSource="direct-jobs";masterPage=0;masterMore=false;render();return;}
    if(next==='insurance')return window.zukaitInsuranceManagement?.open();
    if(next==="new")return window.zukaitReception.newChecklist();
    if(next==="create-job")return window.zukaitReception.directJob();
    screen="list";section=next;page=0;filters={search:"",month:"",from:"",to:"",missing_only:false,dated_only:false,checklist_status:"all",company_filter:"all"};
    latest=[];total=0;render();await load();
  }
  function onFilter(event){
    const k=event.target?.dataset?.rdbFilter;if(!k)return;
    if(k==="promise-mode"){
      filters.missing_only=event.target.value==="missing";
      filters.dated_only=event.target.value==="dated";
    }else filters[k]=event.target.value;
    if(k==="company_filter")window.zukaitJobTypeFilter.sync("rdbJobType",filters.company_filter);
    if(event.type==="input"&&k!=="search")return;
    clearTimeout(pendingTimer);page=0;
    if(k==="search")pendingTimer=setTimeout(()=>load(),280);
    else void load();
  }
  function vehicleLocationForm(row){
    const actor=String(window.me?.id||''),actorRole=role(),key='zukait_vehicle_movement:'+window.zukaitReception.endpoint+':'+actor+':'+row.job_card;
    const existing=localStorage.getItem(key);let pending=existing?JSON.parse(existing):null;
    document.querySelector('.rdb-movement-overlay')?.remove();
    const overlay=document.createElement('div');
    overlay.className='rdb-movement-overlay';
    overlay.innerHTML='<section class="rdb-movement-dialog" role="dialog" aria-modal="true" aria-labelledby="rdb-move-title">'+
      '<header class="rdb-movement-header"><div><small>JOB CARD · '+safe(row.job_card)+'</small><h3 id="rdb-move-title">Vehicle Location Status</h3><p>'+safe(row.vehicle||'Vehicle')+' · '+safe(row.registration||'Registration not recorded')+'</p></div><button type="button" class="rdb-move-close" aria-label="Close vehicle location">✕</button></header>'+
      '<form id="rdb-movement"><p class="rdb-move-caption">Current location: <b>'+safe(row.location==='VWC'?'Vehicle With Customer (VWC)':'Vehicle in Garage (VIG)')+'</b></p>'+
      '<fieldset class="rdb-move-options"><legend>Select vehicle location</legend><label class="rdb-move-option"><input type="radio" name="location" value="VIW" required><span>🏠 <b>Vehicle in Garage (VIG)</b><small>Vehicle is currently at the workshop</small></span></label>'+
      '<label class="rdb-move-option"><input type="radio" name="location" value="VWC" required><span>🚗 <b>Vehicle With Customer (VWC)</b><small>Vehicle is currently with the customer</small></span></label></fieldset>'+
      '<div class="rdb-move-fields"><label>Movement date (Oman)<input type="date" name="movement_date" required></label><label>Reason for change<textarea name="reason" required maxlength="2000" rows="2" placeholder="Enter reason for vehicle movement"></textarea></label></div>'+
      '<p role="status" id="rdb-move-status"></p><footer class="rdb-move-actions"><button type="button" class="rdb-move-cancel">Cancel</button><button type="submit" class="rdb-move-save">'+(pending?'Retry saved movement':'Save Status')+'</button></footer></form></section>';
    document.body.appendChild(overlay);
    const form=overlay.querySelector('#rdb-movement'),close=()=>overlay.remove();
    overlay.querySelector('.rdb-move-close').addEventListener('click',close);
    overlay.querySelector('.rdb-move-cancel').addEventListener('click',close);
    form.elements.location.value=pending?.location||row.location||'VIW';
    form.elements.movement_date.value=pending?.movement_date||new Date(Date.now()+14400000).toISOString().slice(0,10);
    form.elements.reason.value=pending?.reason||'';
    if(pending)for(const input of form.querySelectorAll('input,select,textarea'))input.disabled=true;
    if(row.movement_history?.length){const history=document.createElement('section');history.className='rdb-move-history';history.innerHTML='<h4>Movement history</h4>'+row.movement_history.map(a=>'<p>'+safe(a.date)+' · '+safe(a.from==='VWC'?'VWC':'VIG')+' → '+safe(a.to==='VWC'?'VWC':'VIG')+' · '+safe(a.reason)+' · '+safe(a.by)+'</p>').join('');form.insertBefore(history,form.querySelector('.rdb-move-actions'));}
    form.onsubmit=async e=>{e.preventDefault();if(String(window.me?.id||'')!==actor||role()!==actorRole)return;const button=form.querySelector('[type=submit]');button.disabled=true;
      try{if(!navigator.onLine)throw Error('Reconnect before saving.');const command=pending||{action:'reception_vehicle_movement',request_id:crypto.randomUUID(),job_card:row.job_card,location:form.elements.location.value,expected_location:row.location||'VIW',movement_date:form.elements.movement_date.value,reason:form.elements.reason.value.trim()};
        localStorage.setItem(key,JSON.stringify(command));pending=command;for(const input of form.querySelectorAll('input,select,textarea'))input.disabled=true;const result=await window.zukaitReception.action(command);if(String(window.me?.id||'')!==actor||role()!==actorRole)return;
        if(!result?.ok)throw Error(result?.code||'Movement was not confirmed. Retry the saved movement.');localStorage.removeItem(key);close();await load();
      }catch(error){overlay.querySelector('#rdb-move-status').textContent=error.message+' Saved requests are retained for safe retry.';}finally{button.disabled=false;}
    };
  }
  async function savePromise(jobCard,date,original){
    if(!backendAvailable)throw Error("Promise Date needs the Reception server update.");
    if(!writable())throw Error("Only Manager or Supervisor can enter Promise Date.");
    if(date&&!/^\d{4}-\d\d-\d\d$/.test(date))throw Error("Choose a valid Promise Date.");
    const key="zukait_reception_promise_pending:"+window.zukaitReception.endpoint+":"+role()+":"+String(window.me?.id||'')+":"+jobCard;
    let pending;
    const saved=localStorage.getItem(key);
    if(saved){pending=JSON.parse(saved);
      if(pending.promise_date!==date||pending.expected_promise_date!==original)
        throw Error("A previous Promise Date change is unconfirmed. Retry that entry first.");
    }else{
      pending={action:"reception_promise_date",job_card:jobCard,promise_date:date,
        expected_promise_date:original,request_id:crypto.randomUUID()};
      localStorage.setItem(key,JSON.stringify(pending));
      if(localStorage.getItem(key)!==JSON.stringify(pending))throw Error("Cannot safely save pending Promise Date.");
    }
    try{
      const r=await window.zukaitReception.action(pending);
      if(!r.ok)throw Error(r.code||"Promise Date not saved");
      localStorage.removeItem(key);
      try{await window.zukaitCloud?.pull?.(true);}catch(_){}
      return r;
    }catch(e){if(["reception_promise_conflict","reception_job_not_open","reception_promise_invalid_date"].includes(e.message))
      localStorage.removeItem(key);
      throw e;}
  }

  // Accessible, in-app alternative to browser prompt/confirm. Server remains
  // authoritative for vehicle matching, revision and duplicate-link checks.
  function existingJobLinkDialog(record){
    css();
    return new Promise(resolve=>{
      const rc=String(record.rc_no||'');
      const d=record.details||{};
      const vehicle=[d.make,d.model,d.year].filter(Boolean).join(' ')||'Vehicle details unavailable';
      const reg=String(d.registration||'Not recorded');
      const overlay=document.createElement('div');
      overlay.className='rdb-link-overlay';
      overlay.innerHTML='<section class="rdb-link-dialog" role="dialog" aria-modal="true" aria-labelledby="rdb-link-title">'+
       '<header class="rdb-link-top"><small>Reception · Record linking</small><h3 id="rdb-link-title">Link existing Job Card</h3>'+
       '<p>Connect the selected Checklist to a Job Card already in the system. No new Job Card will be created.</p></header>'+
       '<div class="rdb-link-inner"><div class="rdb-link-vehicle">'+
       '<div><small>Selected Checklist</small><strong>'+safe(rc)+'</strong><span>'+safe(vehicle)+'</span><span>Reg: '+safe(reg)+'</span></div>'+
       '<div><small>Existing Job Card</small><strong>Enter JC number</strong><span>Vehicle identity will be checked before linking.</span></div></div>'+
       '<form id="rdb-link-form"><label for="rdb-link-jc">Existing Job Card number</label>'+
       '<input id="rdb-link-jc" name="job_card" autocomplete="off" maxlength="40" required placeholder="e.g. 12102" inputmode="text">'+
       '<div class="rdb-link-preview" data-link-preview aria-live="polite">Enter a Job Card number to preview available details.</div>'+
       '<label for="rdb-link-reason">Reason for linking</label>'+
       '<textarea id="rdb-link-reason" name="reason" maxlength="2000" required>Checklist was created before the Job Card was opened directly</textarea>'+
       '<p class="rdb-link-note">The server checks the vehicle, duplicate links, permissions and checklist revision. Existing invoices and work records stay unchanged.</p>'+
       '<div class="rdb-link-validation" role="alert"></div>'+
       '<div class="rdb-link-actions"><button type="button" class="rdb-link-cancel">Cancel</button>'+
       '<button type="submit" class="rdb-link-confirm">Confirm Link</button></div></form></div></section>';
      document.body.appendChild(overlay);
      const input=overlay.querySelector('#rdb-link-jc'),form=overlay.querySelector('#rdb-link-form');
      const preview=overlay.querySelector('[data-link-preview]'),validation=overlay.querySelector('.rdb-link-validation');
      const norm=x=>String(x??'').trim().toUpperCase().replace(/\s+/g,'');
      let settled=false;
      function finish(value){
        if(settled)return;settled=true;
        document.removeEventListener('keydown',onKey);
        overlay.remove();resolve(value);
      }
      function onKey(e){if(e.key==='Escape'){e.preventDefault();finish(null);}}
      function updatePreview(){
        validation.textContent='';
        const no=String(input.value||'').trim().toUpperCase();
        if(!no){preview.dataset.mismatch='false';preview.textContent='Enter a Job Card number to preview available details.';return;}
        const jc=(window.state?.jobs||[]).find(j=>norm(j?.no)===norm(no));
        if(!jc){preview.dataset.mismatch='false';preview.textContent='Job Card '+no+' is not in the current local view. The server will validate it when you confirm.';return;}
        const checks=[[d.make,jc.make||jc.brand],[d.model,jc.model],[d.year,jc.year||jc.vehicleYear],[d.registration,jc.reg||jc.registration],[d.vin,jc.vin]];
        const mismatch=checks.some(([a,b])=>norm(a)&&norm(b)&&norm(a)!==norm(b));
        preview.dataset.mismatch=String(mismatch);
        preview.textContent='JC '+no+' · '+[jc.make||jc.brand,jc.model,jc.year||jc.vehicleYear].filter(Boolean).join(' ')+
          ' · '+String(jc.reg||jc.registration||'Registration not recorded')+
          (mismatch?'. Vehicle information appears different; the server will reject an invalid link.':'. Vehicle details appear consistent. The server will verify the link.');
      }
      document.addEventListener('keydown',onKey);
      overlay.querySelector('.rdb-link-cancel').addEventListener('click',()=>finish(null));
      overlay.addEventListener('click',e=>{if(e.target===overlay)finish(null);});
      input.addEventListener('input',updatePreview);
      form.addEventListener('submit',e=>{
        e.preventDefault();
        const number=String(input.value||'').trim().toUpperCase();
        const reason=String(form.elements.namedItem('reason')?.value||'').trim();
        if(!/^[A-Z0-9][A-Z0-9/-]{0,39}$/.test(number)){validation.textContent='Enter a valid existing Job Card number.';input.focus();return;}
        if(!reason){validation.textContent='A reason is required.';form.elements.namedItem('reason').focus();return;}
        finish({number,reason});
      });
      input.focus();
    });
  }

  async function onClick(event){
    const button=event.target.closest("[data-rdb]");if(!button)return;
    event.preventDefault();
    try{
      const what=button.dataset.rdb;
      if(what==="ready-whatsapp"){const row=latest.find(x=>String(x.job_card)===button.dataset.job);if(!row||!canNotify(row))return;button.disabled=true;try{await readyWhatsappDialog(row);}finally{button.disabled=false;}return;}
      if(what==='open-job'){
        return window.zukaitJobEdit.view(button.dataset.job,{onBack:resume});
      }
      if(what==="correct-existing"){
        if(role()!=="Manager")throw Error("Only the Manager can correct an existing link.");
        const rc=button.dataset.rc,previous=button.dataset.job;
        const details=await window.zukaitReception.action({action:"reception",command:{operation:"GET",rc_no:rc}});
        if(!details?.record||String(details.record.job_card)!==previous)throw Error("The link changed. Refresh before correcting.");
        const replacement=window.prompt("Correct linked Job Card "+previous+" for Checklist "+rc+". Enter replacement JC, or leave blank to unlink:",previous);
        if(replacement===null)return;
        const next=String(replacement).trim().toUpperCase();
        if(next===previous)return;
        if(next&&!/^[A-Z0-9][A-Z0-9/-]{0,39}$/.test(next))throw Error("Enter a valid Job Card number.");
        const reason=String(window.prompt("Manager correction reason (required):","")||"").trim();
        if(!reason)return;
        if(!window.confirm((next?"Replace "+previous+" with "+next:"Unlink "+previous)+" on Checklist "+rc+"? The original Job Cards and work records will not be modified."))return;
        button.disabled=true;
        try{
          const result=await window.zukaitReception.action({action:"reception",command:{
            operation:next?"CORRECT_EXISTING_JOB_LINK":"UNLINK_EXISTING_JOB",rc_no:rc,previous_job_card:previous,
            job_card:next,expected_revision:details.record.revision,request_id:crypto.randomUUID(),reason,confirmed:true
          }});
          if(!result?.ok)throw Error(result?.code||"Correction was not confirmed.");
          await load();
        }finally{button.disabled=false;}
        return;
      }
      if(what==="link-existing"){
        const rc=button.dataset.rc;
        if(!rc||!window.zukaitReception?.action)throw Error("Reception link is unavailable.");
        const details=await window.zukaitReception.action({action:"reception",command:{operation:"GET",rc_no:rc}});
        const record=details.record;
        if(!record||record.job_card)throw Error("This checklist is already linked or no longer available. Refresh.");
        const choice=await existingJobLinkDialog(record);
        if(!choice)return;
        const {number,reason}=choice;
        button.disabled=true;
        try{
          const result=await window.zukaitReception.action({action:"reception",command:{operation:"LINK_EXISTING_JOB",rc_no:rc,job_card:number,expected_revision:record.revision,request_id:crypto.randomUUID(),reason,confirmed:true}});
          if(!result?.ok)throw Error(result?.code||"Link was not confirmed.");
          await load();window.alert("Checklist "+rc+" linked to JC "+number+".");
        }finally{button.disabled=false;}
        return;
      }
      if(what==="edit-job"){const row=latest.find(x=>String(x.job_card)===button.dataset.job);const movement=row&&!row.delivered&&['Supervisor','Receptionist'].includes(role())?()=>{if(row.rc_no)return window.zukaitReception.openRecord(row.rc_no);return vehicleLocationForm(row);}:null;return window.zukaitJobEdit.open(button.dataset.job,{movement});}
      if(what==="tile"){await choose(button.dataset.section);return;}
      if(what==="back-dashboard"){await showDashboard();return;}
      if(what==="model-index"&&screen==="master"&&section==="vehicle-master"&&masterRole()){
        ++sequence;modelOrigin=false;modelState={make:"",model:"",from:2016,to:2016,range:false,makes:[],models:[],kind:"",page:0,list:"",more:false};screen="model-index";render();return loadModelIndex("makes");
      }
      if(what==="model-back"&&screen==="model-index"){++sequence;screen="master";render();if(masterQuery)return loadMaster();return;}
      if(screen==="model-index"&&masterRole()&&!window.zukaitSessionPrivacy?.locked){
        if(what==="model-vehicles"||what==="model-parts"){
          if(!readModelFilters()){document.getElementById("rdb-model-results").textContent="Select make, model and valid year(s).";return;}
          modelState.page=0;modelState.list="";return loadModelIndex(what==="model-vehicles"?"vehicles":"parts");
        }
        if(what==="model-part"){modelState.list=button.dataset.list;modelState.page=0;return loadModelIndex("detail");}
        if(what==="model-prev"&&modelState.page>0){modelState.page--;return loadModelIndex(modelState.kind);}
        if(what==="model-next"&&modelState.more){modelState.page++;return loadModelIndex(modelState.kind);}
        if(what==="model-vehicle"){
          const v=masterVehicles.find(x=>x.vehicle_id===button.dataset.id&&x.registration_key===button.dataset.reg);if(!v)return;
          modelOrigin=true;historyVehicle=v;historyTab="profile";historyPage=0;screen="history";render();return loadHistory();
        }
      }
      if(what==="vehicle-history"&&screen==="master"&&section==="vehicle-master"&&masterRole()){
        const v=masterVehicles.find(x=>String(x.vehicle_id)===button.dataset.id&&x.registration_key===button.dataset.reg);if(!v)return;
        modelOrigin=false;historyVehicle=v;historyTab="profile";historyPage=0;screen="history";render();return loadHistory();
      }
      if(what==="history-job"&&screen==="history"&&historyTab==="repairs"&&masterRole()&&!window.zukaitSessionPrivacy?.locked){
        if(!button.dataset.job||!window.zukaitJobEdit?.view)throw Error("Job Card detail is unavailable.");
        return window.zukaitJobEdit.view(button.dataset.job,{onBack:()=>{if(screen==="history"&&masterRole())return loadHistory();}});
      }
      if(what==="history-back"&&screen==="history"){++sequence;if(historyTab!=="profile"){historyTab="profile";historyPage=0;render();return loadHistory();}historyVehicle=null;if(modelOrigin){modelOrigin=false;screen="model-index";render();return loadModelIndex("vehicles");}screen="master";render();return loadMaster();}
      if(what==="history-tab"&&screen==="history"&&historyTabs.some(t=>t[0]===button.dataset.tab)&&(button.dataset.tab!=="ownership"||role()==="Manager")){historyTab=button.dataset.tab;historyPage=0;render();return loadHistory();}
      if(what==="history-prev"&&screen==="history"&&historyPage>0){historyPage--;return loadHistory();}
      if(what==="history-next"&&screen==="history"&&historyMore){historyPage++;return loadHistory();}
      if(what==="master-prev"&&screen==="master"&&masterPage>0){masterPage--;return loadMaster();}
      if(what==="master-next"&&screen==="master"&&masterMore){masterPage++;return loadMaster();}
      if(what==="vwc"){vwcSection=button.dataset.section;page=0;latest=[];total=0;return load();}
      if(what==="refresh"){page=0;return load();}
      if(what==="previous"&&page>0){page--;return load();}
      if(what==="next"&&(page+1)*50<total){page++;return load();}
      if(what==='vehicle-location'){const row=latest.find(x=>String(x.job_card)===button.dataset.job);if(row?.rc_no)return window.zukaitReception.openRecord(row.rc_no);if(row)return vehicleLocationForm(row);return;}
      if(what==="promise"){
        const jc=button.dataset.job;const inp=[...document.querySelectorAll("#rc-root [data-rdb-promise]")].find(x=>x.dataset.rdbPromise===jc);
        if(!inp)return;
        button.disabled=true;
        try{await savePromise(jc,inp.value,button.dataset.original);await load();}
        finally{button.disabled=false;}
        return;
      }
      if(what==="open"){
        if(button.dataset.rc)return window.zukaitReception.openRecord(button.dataset.rc);
        return window.zukaitJobEdit.view(button.dataset.job,{onBack:resume});
      }
      if(what==="back"){render();await load();return;}
      if(what==="delivery"){
        if(role()==="Receptionist")return window.zukaitReceptionist?.deliveries?.();
        if(typeof window.v143OpenReadyForDelivery==="function")return window.v143OpenReadyForDelivery();
        return window.v74Ready?.();
      }
    }catch(e){const el=document.getElementById("rc-error");if(el)el.textContent=e.message||String(e);}
  }
  // Refresh only an open job list; preserve filters, pagination and typed forms.
  setInterval(()=>{
    const active=document.activeElement;
    if(backendAvailable&&screen==='list'&&section==='jobs'&&!loading&&!document.hidden&&document.getElementById('rdb-results')&&
       !active?.matches?.('#rc-root [data-rdb-promise]'))void load(true);
  },10000);
  async function showJobs(){if(!backendAvailable)return false;await choose('jobs');return true;}
  window.zukaitReceptionDashboard={open,resume,home:showDashboard,showJobs,savePromise,choose};
})();
