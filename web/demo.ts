/** Local-only demonstration for GitHub Pages. The server build still uses FastAPI. */
type Check = {id: string; title: string; category: string; critical: number; status: string; reference: string}
type Snapshot = {id: string; created: string; digest: string; payload: {title: string; version: number; checks: Check[]}}
type Candidate = {id: string; title: string; version: number; checks: Check[]; snapshots: Snapshot[]}
type Workspace = {id: string; expires: number; candidates: Candidate[]}
const key = 'releasepad-browser-v1'
const uuid = () => crypto.randomUUID()
const fail = (detail: string, status=422) => Response.json({detail}, {status})
const blockers = (c: Candidate) => c.checks.filter(x=>x.critical && x.status!=='pass').map(x=>x.title)
const view = (c: Candidate) => ({...c,blockers:blockers(c),ready:!blockers(c).length})

export async function demo(path:string,method:string,body:any,token:string):Promise<Response>{
  const previous = localStorage.getItem(key)
  const state:Workspace|null = JSON.parse(previous || 'null')
  if (path==='/workspaces' && method==='POST'){
    const workspace = uuid()
    localStorage.setItem(key,JSON.stringify({id:workspace,expires:Date.now()+7*86400000,candidates:[]}))
    return Response.json({workspace})
  }
  if(!state || state.id!==token || state.expires<=Date.now())return fail('This workspace expired',401)
  const [route,query] = path.split('?')
  const [,group,id,resource,child] = route.split('/')
  const items=state.candidates
  function save(data:unknown){
    if(localStorage.getItem(key)!==previous)return fail('Another change was saved. Reload before editing.',409)
    localStorage.setItem(key,JSON.stringify(state))
    return Response.json(data)
  }
  if(group==='compare'){
    const q=new URLSearchParams(query)
    const left=items.find(c=>c.id===q.get('left')),right=items.find(c=>c.id===q.get('right'))
    if(!left||!right)return fail('Select two candidates.')
    const changes=left.checks.flatMap((x,i)=>x.status===right.checks[i].status?[]:[
      {title:x.title,category:x.category,before:x.status,after:right.checks[i].status}
    ])
    return Response.json({left:left.title,right:right.title,changes})
  }
  if(group!=='candidates')return fail('Unknown view',404)
  if(!id && method==='GET')return Response.json({candidates:items.map(view)})
  if(!id && method==='POST'){
    const title=body.title.trim()
    if(title.length<3||title.length>80)return fail('Use a title between 3 and 80 characters.')
    if(items.length>=20)return fail('Demo limit reached.')
    const checks=[['tests','Regression tests pass'],['rollback','Rollback steps documented'],['docs','Release notes reviewed']]
      .map(([category,title])=>({id:uuid(),category,title,status:'pending',reference:'',critical:1}))
    const candidate={id:uuid(),title,checks,version:1,snapshots:[]}
    items.unshift(candidate)
    return save({candidate:view(candidate)})
  }
  const c=items.find(x=>x.id===id)
  if(!c)return fail('Candidate not found',404)
  if(resource==='snapshots' && method==='GET'){
    const snapshot=c.snapshots.find(s=>s.id===child)
    return snapshot?Response.json({snapshot}):fail('Snapshot not found',404)
  }
  if(body?.version!==c.version)return fail('Reload before editing this version.',409)
  if(resource==='checks' && method==='PATCH'){
    const check=c.checks.find(x=>x.id===child)
    if(!check || !['pending','pass','fail'].includes(body.status))return fail('Invalid check.')
    const reference=body.reference.trim()
    if(body.status==='pass' && reference.length<5)return fail('Add at least 5 characters of synthetic evidence.')
    Object.assign(check,{status:body.status,reference})
    c.version++
    return save({candidate:view(c)})
  }
  if(resource==='snapshots' && method==='POST'){
    if(blockers(c).length||c.snapshots.length>=20)return fail('Snapshot unavailable.')
    const payload=structuredClone({title:c.title,version:c.version,checks:c.checks})
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))
    const digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
    const snapshot={id:uuid(),created:new Date().toISOString(),payload,digest}
    c.snapshots.unshift(snapshot)
    c.version++
    return save({snapshot})
  }
  return fail('Unsupported demo action')
}
