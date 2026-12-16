import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeLaneOrder, orderedLanes, sortIssues, normalizeBoardPreferences } from "../src/shared/issue-view.js";

test("configured lanes first, dynamic and ambiguous lanes retained",()=>{
  assert.deepEqual(normalizeLaneOrder(" Testing, READY, testing, __label_conflict__, , done"),["testing","ready","done"]);
  assert.deepEqual(orderedLanes(["","done","unknown","ready","Testing","__label_conflict__"],["testing","ready","done"]),["Testing","ready","done","unknown","__label_conflict__",""]);
  assert.ok(normalizeLaneOrder(Array.from({length:30},(_,i)=>String(i).padEnd(80,"a"))).join(",").length<=500);
});
test("sort mode is deterministic and does not mutate rows",()=>{
  const rows=[{number:1,title:"Zulu",created:"2026-01-01",updated:"2026-02-01",priority:"low"},{number:2,title:"Alpha",created:"2026-01-02",updated:"2026-01-02",priority:"high"}];
  assert.deepEqual(sortIssues(rows,"updated").map(x=>x.number),[1,2]);
  for(const mode of ["title","created","priority"]) assert.deepEqual(sortIssues(rows,mode,x=>x.priority).map(x=>x.number),[2,1]);
  assert.deepEqual(rows.map(x=>x.number),[1,2]);
});
test("preferences whitelist only presentation keys",()=>{
  const p=normalizeBoardPreferences({issue_board_mode:"table",issue_board_state:"CLOSED",issue_board_order:"done, testing",issue_board_sort:"priority",issue_board_show_labels:false,issue_board_hide_empty:true,repository:"owner/private",search:"secret"});
  assert.deepEqual(p,{issue_board_mode:"table",issue_board_state:"CLOSED",issue_board_sort:"priority",issue_board_order:"done,testing",issue_board_hide_empty:true,issue_board_show_labels:false});
});
