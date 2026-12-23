# Notification model v2: corrections from stress test of v1
from model import EV as V1
P,O,C="pilot","operator","crew"
fix_esc={ # id -> escalation list [(after_s, targets, new priority)]
 "E08":[], "E16":[],                       # source never escalated to itself; pending chip instead
 "E10":[(10,["lead"],1)], "E14":[(30,["lead"],1)], "E29":[(15,["lead"],1)],
}
fix_rec={
 "E14":{P:(1,"Open","3e",1,30),O:(1,"Open","7d",1,30),C:(3,"Open","7b",0,None)},
 "E29":{O:(2,"Open","6a",0,None),C:(2,"Open","6g",0,None)},
}
EV=[]
for id,step,name,src,fol,rec,esc in V1:
    EV.append((id,step,name,src,fol,fix_rec.get(id,rec),fix_esc.get(id,esc)))
EV=[(i,s,n,sr,f,r,e) for i,s,n,sr,f,r,e in EV]
POLICY={
 "onexpiry":{ # what happens when the timer runs out
  "E07":"Hold continues; after 300 s pilot re-asked at P1",
  "E08":"Proposal lapses; operator sees 'not answered', plan unchanged",
  "E10":"At 10 s SCOUT-1 flies home on its own; lead told by voice",
  "E11":"Search ends at planned window; operator told",
  "E14":"Forced return continues; lead told",
  "E24":"Treated as 'not clear'; LZ Alpha held",
  "E28":"Go-around is automatic; pilot and operator see it done",
  "E30":"Treated as 'not clear'; helicopter holds",
  "E33":"Operator and lead voice-call the pilot; approvals stay paused",
 },
 "fallback":{"E24":"Queued on phone; operator told 'crew not reached' (E26); LZ treated not clear",
             "E27":"Queued on phone; operator told 'crew not reached'"},
 "rank":{ "E33":1,"E28":2,"E10":3,"E14":4,"E30":5 },   # emergency of life > collision > link > battery > reply
 "p2_collapse":"4th and later P2 fold into one 'N cautions' band; open list shows all",
 "coalesce":"Same source + same screen within 10 s becomes one alert with a count",
 "dedupe":"Repeats of the same id update the live alert; no new banner or sound",
 "p1_channels":"Visual master-warning + steady tone + haptic; voice callout once on pilot headset",
 "stale":"Alert past expiry on reconnect shows as 'Missed' in the list, never as a live banner",
 "first_wins":"First actor locks the item; the second sees 'Already handled by <role> hh:mm' (E20)",
 "lead_escalation":"Terminal: mission lead by voice, shown as a 'Call lead' row, not an app alert",
 "step_clear":"On step change P3/P4 clear; P1/P2 stay and carry an 'open from step n' tag",
}
