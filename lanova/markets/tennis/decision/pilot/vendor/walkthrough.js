// Fictional two-event decision within a six-week window. No dates or real eligibility are implied.
(function (root) {
  "use strict";
  const startingCash = 4100;
  const baseReserve = 1500;
  const tighterReserve = 2000;
  const events = {
    early:{cost:2400,declineCost:200,admission:.75,deep:.4,earlyPrize:1000,deepPrize:4000,deepPoints:30,protected:true},
    local:{cost:900,declineCost:0,admission:1,deep:.4,earlyPrize:400,deepPrize:1600,deepPoints:12,protected:false},
    late:{cost:2200,declineCost:200,admission:.8,deep:.5,earlyPrize:1100,deepPrize:4500,deepPoints:40,protected:true}
  };
  const initial = {prob:1,points:0,prize:0,expense:0,uses:0,steps:[]};
  function play(path,event,ref,reserve) {
    const cash = startingCash + path.prize - path.expense;
    if (cash - event.cost < reserve) return [{...path,steps:[...path.steps,{ref,outcome:"held",cash}]}];
    return [
      ["declined",1-event.admission,event.declineCost,0,0,0],
      ["early exit",event.admission*(1-event.deep),event.cost,event.earlyPrize,0,Number(event.protected)],
      ["deeper run",event.admission*event.deep,event.cost,event.deepPrize,event.deepPoints,Number(event.protected)]
    ].filter(([,prob])=>prob>0).map(([outcome,prob,cost,prize,points,uses])=>({
      prob:path.prob*prob,points:path.points+points,prize:path.prize+prize,expense:path.expense+cost,
      uses:path.uses+uses,steps:[...path.steps,{ref,outcome,cash:cash-cost}]
    }));
  }
  function evaluate(reserve = baseReserve) {
    if (![baseReserve,tighterReserve].includes(reserve)) throw new RangeError("Choose a walkthrough reserve.");
    const early = play(initial,events.early,"early",reserve);
    const preserve = play(initial,events.local,"local",reserve).flatMap(path=>play(path,events.late,"late",reserve));
    const summarize = paths => {
      const mean = f => paths.reduce((sum,p)=>sum+p.prob*f(p),0);
      return {points:mean(p=>p.points),prize:mean(p=>p.prize),expense:mean(p=>p.expense),uses:mean(p=>p.uses),
        cash:mean(p=>startingCash+p.prize-p.expense),
        minimumCash:Math.min(...paths.flatMap(p=>p.steps.map(s=>s.cash))),
        lateAttempt:mean(p=>Number(p.steps.some(s=>s.ref==="late" && s.outcome!=="held"))),paths};
    };
    return {early:summarize(early),preserve:summarize(preserve)};
  }
  const api = {startingCash,baseReserve,tighterReserve,events,evaluate};
  if (typeof module!=="undefined" && module.exports) module.exports=api;
  else root.Walkthrough=api;
})(globalThis);
