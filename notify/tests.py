import json,sys,importlib
M=sys.argv[1] if len(sys.argv)>1 else "model"
mod=importlib.import_module(M); EV=mod.EV; POL=getattr(mod,"POLICY",{})
man=json.load(open("C:/Users/abhis_7g2yeqw/AppData/Local/Temp/manifest.json"))
codes={r:{f"{n}{v}" for n,v,*_ in man[r]} for r in man}
ev={e[0]:e for e in EV}
F=[];P,O,C="pilot","operator","crew"
def fail(t,msg):F.append((t,msg))
for id,step,name,src,fol,rec,esc in EV:
    for r,(pri,act,tgt,ack,exp) in rec.items():
        if tgt not in codes[r]: fail("T1 target",f"{id} {r}: no screen {tgt}")
        if src==r and id!="E22": fail("T9 self-alert",f"{id}: source {r} also a recipient")
        if pri<=2 and ack and exp is None and not POL.get("open_ack_ok",0) and pri==1: fail("T2 P1 expiry",f"{id} {r}: P1 ack without expiry")
        if pri==1 and not ack: fail("T2 P1 ack",f"{id} {r}: P1 without ack")
        if pri==1 and not esc: fail("T2 P1 escalation",f"{id}: P1 with no escalation chain")
        if ack and exp and not POL.get("onexpiry",{}).get(id): fail("T7 expiry outcome",f"{id}: expiry {exp}s with no stated default outcome")
        if pri<=2 and ack and r==C and not POL.get("fallback",{}).get(id): fail("T6 offline",f"{id}: crew {r} P{pri} has no offline fallback")
    for after,to,np in esc:
        if any(t==src for t in to) and src: fail("T7 escalation",f"{id}: escalates to its own source")
        if not any(r in rec for r in to) and not POL.get("lead_escalation"): pass
# T3 cycles
g={e[0]:e[4] for e in EV}
def cyc(n,seen):
    if n in seen:return True
    return any(cyc(m,seen|{n}) for m in g.get(n,[]))
for n in g:
    if cyc(n,frozenset()): fail("T3 loop",f"{n} feeds back into itself")
# T5 storm: all P1/P2 at t=0, one P1 slot policy needs rank
storm=["E10","E14","E28","E33","E30","E31","E24","E13"]
for r in (P,O,C):
    p1=[i for i in storm if r in ev[i][5] and ev[i][5][r][0]==1]
    if len(p1)>1 and not all(POL.get("rank",{}).get(i) for i in p1): fail("T5 storm",f"{r}: {len(p1)} simultaneous P1 {p1} with no rank/queue rule")
    p2=[i for i in storm if r in ev[i][5] and ev[i][5][r][0]==2]
    if len(p2)>3 and not POL.get("p2_collapse"): fail("T5 storm",f"{r}: {len(p2)} simultaneous P2, no collapse rule")
# T8 volume per step per role
from collections import Counter
c=Counter()
for id,step,name,src,fol,rec,esc in EV:
    for r,(pri,*_) in rec.items():
        if pri<=2:c[(step,r)]+=1
for k,v in sorted(c.items()):
    if v>4 and not POL.get("coalesce"): fail("T8 volume",f"step {k[0]} {k[1]}: {v} interruptive events")
# T10 dedupe
if not POL.get("dedupe"): fail("T10 dedupe","no dedupe/coalesce rule for repeated events (e.g. retry 1 of 3, battery ticks)")
# T11 pilot P1 channels (cockpit noise)
if not POL.get("p1_channels"): fail("T11 channels","P1 needs 3 redundant channels incl. voice for pilot")
# T12 stale delivery
if not POL.get("stale"): fail("T12 stale","no rule for alerts delivered after expiry (offline reconnect)")
# T13 conflict
if not POL.get("first_wins"): fail("T13 conflict","no first-actor-wins rule for simultaneous operator/pilot action")
# T14 reachability: every escalation chain must end at a human who can act incl. lead
if not POL.get("lead_escalation"): fail("T14 terminal","escalation chains end at operator/pilot; no mission-lead or voice terminal")
# T15 quiet: step change clears
if not POL.get("step_clear"): fail("T15 clear","no rule for resolving alerts when step changes")
print(f"{len(EV)} events, {len(F)} failures")
for t,m in F:print(" ",t,"|",m)
