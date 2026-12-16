// Presentation preferences only. No repository names, search terms or issue data.
export const DEFAULT_STATUS_ORDER = ["backlog","analysis","ready","in-progress","testing","blocked","done"];
export const ISSUE_SORTS = ["updated","created","priority","title"];
export function normalizeLaneOrder(value, fallback = []) {
  const raw = value == null ? fallback : Array.isArray(value) ? value : String(value).split(",");
  const values = [...new Set(raw.map(v=>String(v).trim().toLowerCase()).filter(v=>v && v.length<=80 && !/[\x00-\x1f\x7f,]/.test(v) && !v.startsWith("__")))].slice(0,30);
  const result=[];
  for(const value of values) { if([...result,value].join(",").length>500) break; result.push(value); }
  return result;
}
export function orderedLanes(values, order=[]) {
  const ranks=new Map(normalizeLaneOrder(order).map((v,i)=>[v,i]));
  const rank=v=>ranks.get(String(v).toLowerCase())??Infinity;
  return [...new Set(values)].sort((a,b)=>{
    if(a===b)return 0;
    if(!a)return 1;if(!b)return -1;
    if(a==="__label_conflict__")return 1;if(b==="__label_conflict__")return -1;
    return rank(a)===rank(b)?String(a).localeCompare(String(b)):rank(a)-rank(b);
  });
}
export function sortIssues(rows, mode="updated", priority=()=> "") {
  const text=(v)=>String(v??"");
  const date=v=>Number.isFinite(Date.parse(v))?Date.parse(v):0;
  const ranks=new Map(["critical","high","normal","medium","low"].map((v,i)=>[v,i]));
  const pr=row=>ranks.get(text(priority(row)).toLowerCase())??99;
  return [...rows].sort((a,b)=>{
    let diff=mode==="title"?text(a.title).localeCompare(text(b.title),undefined,{sensitivity:"base"}):
      mode==="created"?date(b.created)-date(a.created):mode==="priority"?pr(a)-pr(b):date(b.updated)-date(a.updated);
    return diff || date(b.updated)-date(a.updated) || text(a.repo).localeCompare(text(b.repo)) || Number(a.number)-Number(b.number);
  });
}
export function normalizeBoardPreferences(value={}) {
  return {
    issue_board_mode:["board","table","list"].includes(value.issue_board_mode)?value.issue_board_mode:"board",
    issue_board_state:["ALL","OPEN","CLOSED"].includes(value.issue_board_state)?value.issue_board_state:"ALL",
    issue_board_sort:ISSUE_SORTS.includes(value.issue_board_sort)?value.issue_board_sort:"updated",
    issue_board_order:normalizeLaneOrder(value.issue_board_order).join(","),
    issue_board_hide_empty:value.issue_board_hide_empty===true,
    issue_board_show_labels:value.issue_board_show_labels!==false,
    issue_board_density:["compact","comfortable","wide"].includes(value.issue_board_density)?value.issue_board_density:"comfortable",
    issue_board_refresh:[0,5,10,15].includes(value.issue_board_refresh)?value.issue_board_refresh:0,
  };
}

export function friendlyLane(value) {
  const name=String(value??"").replace(/[-_]+/g," ").trim();
  return name ? name[0].toLocaleUpperCase()+name.slice(1) : "";
}
export function safeLabelColor(value) {
  return typeof value==="string" && /^[0-9a-f]{6}$/i.test(value) ? "#"+value.toLowerCase() : "";
}
export function moveLane(values, source, target) {
  const order=normalizeLaneOrder(values);
  const from=order.indexOf(String(source).toLowerCase()), to=order.indexOf(String(target).toLowerCase());
  if(from<0 || to<0 || from===to)return order;
  order.splice(from,1);order.splice(to,0,String(source).toLowerCase());
  return order;
}
export function uniqueLaneColor(labels,prefix,value) {
  const name=(prefix+":"+value).toLowerCase();
  const colors=[...new Set(labels.filter(l=>String(l?.name||"").toLowerCase()===name).map(l=>safeLabelColor(l.color)).filter(Boolean))];
  return colors.length===1?colors[0]:"";
}
