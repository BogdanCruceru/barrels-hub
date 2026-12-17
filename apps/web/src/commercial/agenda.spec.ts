import { expect,it } from "vitest";
import { agenda,personal,type Row } from "./agenda";
const now = new Date(2026,11,17,14,40).getTime();
function task(id:string,status:Row["task"]["status"],minutes:number,reasons:Row["reasons"]=[]):Row {
  return {task:{id,status,assigneeId:"self",dueAt:new Date(now+minutes*60000).toISOString()} as Row["task"],reasons};
}
it("keeps overlapping workload reasons, distinguishes review, deduplicates and ranks deterministically",()=>{
  const rows=[task("Z","ASSIGNED",-5,["overdue"]),task("A","BLOCKED",5,["blocked"]),
    task("B","RESOLVED",30,["review"]),task("C","RESOLVED",1,["verification"]),task("A","BLOCKED",5,["resume"])];
  const result=agenda(rows,true,now);
  expect(result.priority?.task.id).toBe("A");
  expect(result.verification.map(r=>r.task.id)).toEqual(["C"]);
  expect(result.blocked).toEqual(result.upcoming);
  expect(result.rows).toHaveLength(4);
  expect(agenda(rows.reverse(),true,now).priority?.task.id).toBe("A");
});
it("restricts personal work, excludes blocked overdue and future days, preserves late acknowledgements",()=>{
  const tasks=[task("X","ACKNOWLEDGED",-4),task("Y","BLOCKED",-5),task("Z","IN_PROGRESS",1440),
    task("C","RESOLVED",8),task("B","ADMIN_CLOSED",1),task("F","ASSIGNED",20)].map(r=>r.task);
  const own=personal([...tasks,{...tasks[0]!,id:"other",assigneeId:"else"}],"self");
  const view=agenda(own,false,now);
  expect(view.rows).toHaveLength(4);
  expect(view.overdue.map(r=>r.task.id)).toEqual(["X"]);
  expect(view.upcoming.map(r=>r.task.id)).toEqual(["F"]);
  expect(view.working).toHaveLength(1);
  expect(agenda([],false,now).priority).toBeUndefined();
});
