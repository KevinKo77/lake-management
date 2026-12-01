/* Offline scenario engine. Real planning is intentionally held pending trusted review. */
(function (root) {
  "use strict";
  const policies = {
    immediate: {label:"Use early", permit:() => true},
    preserve: {label:"Preserve", permit:(week) => week >= 4},
    hybrid: {label:"Hybrid", permit:(week, used, total) => week >= 4 || used < Math.min(1, Math.max(0, total - 1))}
  };
  const scenarios = {
    base:{admission:1,cost:1,upside:1,lag:1},
    stress:{admission:.75,cost:1.25,upside:.65,lag:2},
    favorable:{admission:1.1,cost:.9,upside:1.2,lag:0}
  };
  const demo = {
    start:"2027-01-04", ranking:245, protectedRank:95, uses:3, expiry:"2027-02-14",
    budget:8500, reserve:2400, matches:4, streak:2, travel:8,
    surface:"any", region:"any", tier:"any", rests:[3], roundWin:.35
  };
  const templates = [
    ["Regional Challenger A","challenger","hard","North",315,960,2500,15,2],
    ["Indoor Tour Event A","tour","hard","North",125,2900,7500,30,4],
    ["Regional Challenger B","challenger","hard","North",285,1050,2750,18,3],
    ["Indoor Tour Event B","tour","hard","North",145,2700,6900,30,5],
    ["Regional Challenger C","challenger","clay","South",330,1230,2850,16,5],
    ["Clay Tour Event A","tour","clay","South",135,3050,7900,34,7],
    ["Regional Challenger D","challenger","clay","South",275,1100,2650,17,5],
    ["Clay Tour Event B","tour","clay","South",118,3450,9000,38,7],
    ["Regional Challenger E","challenger","hard","North",325,970,2580,20,4],
    ["Hard-court Major","major","hard","North",110,4600,14000,50,8],
    ["Regional Challenger F","challenger","hard","North",290,1050,2700,16,3],
    ["Indoor Tour Event C","tour","hard","North",130,2750,7200,32,5]
  ];
  const day = 86400000;
  const iso = n => new Date(n).toISOString().slice(0,10);
  const offset = (date, n) => iso(Date.parse(date + "T00:00:00Z") + n * day);
  const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && Number.isFinite(Date.parse(s)) && iso(Date.parse(s))===s;
  function fixture() {
    return templates.map(([name,tier,surface,region,cutoff,cost,prize,points,travel],i) =>
      ({id:"demo-"+(i+1),week:1+Math.floor(i/2),name,tier,surface,region,cutoff,cost,prize,points,travel,
        maxMatches:3, status:"assumed", debitRule:"assumed-single-use"}));
  }
  function validate(p) {
    const bad = [];
    for (const [k,min,max] of [["ranking",1,5000],["protectedRank",1,5000],["uses",0,12],
      ["budget",0,1e8],["reserve",0,1e8],["matches",0,7],["streak",1,6],["travel",0,48]]) {
      if ((!Number.isInteger(p[k]) && !["budget","reserve","travel"].includes(k)) ||
          !Number.isFinite(p[k]) || p[k]<min || p[k]>max) bad.push(k);
    }
    if (p.reserve > p.budget) bad.push("reserve exceeds starting cash");
    if (!validDate(p.start)) bad.push("six-week start");
    if (!validDate(p.expiry)) bad.push("protected expiry");
    if (!Number.isFinite(p.roundWin) || p.roundWin<0 || p.roundWin>1) bad.push("deeper-run probability");
    if (!Array.isArray(p.rests) || p.rests.some(v => !Number.isInteger(v) || v<1 || v>6)) bad.push("unavailable weeks");
    return bad;
  }
  function prospects(e,p,week) {
    const restrictions = [];
    if (p.rests.includes(week)) restrictions.push("unavailable week");
    if (p.surface!=="any" && p.surface!==e.surface) restrictions.push("surface filtered");
    if (p.region!=="any" && p.region!==e.region) restrictions.push("region filtered");
    if (p.tier!=="any" && p.tier!==e.tier) restrictions.push("category filtered");
    if (e.travel>p.travel) restrictions.push("travel cap");
    if (e.maxMatches>p.matches) restrictions.push("match cap");
    const start = offset(p.start, 7*(week-1));
    const end = offset(start,6);
    const ordinary = p.ranking <= e.cutoff;
    const protectedEntry = p.uses>0 && p.protectedRank<=e.cutoff && end<=p.expiry;
    if (!ordinary && !protectedEntry) restrictions.push(end>p.expiry ? "outside assumed protection window" : "no modelled rank route");
    return {...e,start,end,ordinary,protectedEntry,restrictions};
  }
  const clamp = x => Math.max(0,Math.min(1,x));
  function outcomes(event, route, p, scenario) {
    const rank = route==="ordinary" ? p.ranking : p.protectedRank;
    const admission = clamp((.57+.32*(event.cutoff-rank)/event.cutoff)*scenario.admission);
    const deep = clamp(p.roundWin*scenario.upside);
    const use = Number(route==="protected");
    return [
      {prob:1-admission,cost:Math.round(event.cost*.1*scenario.cost),prize:0,points:0,use:0,played:false},
      {prob:admission*(1-deep),cost:Math.round(event.cost*scenario.cost),
        prize:Math.round(event.prize*.41),points:0,use,played:true},
      {prob:admission*deep,cost:Math.round(event.cost*1.25*scenario.cost),
        prize:event.prize,points:event.points,use,played:true}
    ].filter(x=>x.prob>0);
  }
  function quantile(paths, field, target) {
    let mass=0;
    const ordered=paths.slice().sort((a,b)=>a[field]-b[field]);
    for (const x of ordered) {
      mass+=x.prob;
      if (mass+1e-10>=target) return x[field];
    }
    return ordered.at(-1)[field];
  }
  const mean = (paths,fn) => paths.reduce((total,x)=>total+x.prob*fn(x),0);
  function run(p, options, policy, scenario, guardScenario) {
    let paths=[{prob:1,cash:p.budget,points:0,prize:0,expense:0,used:0,streak:0,
      minimum:p.budget,receivables:[],selected:[]}];
    const calendar=[];
    for (let week=1;week<=6;week++) {
      const current=options.filter(e=>e.week===week);
      const next=[];
      for (const old of paths) {
        const paid = old.receivables.filter(x=>x.week===week).reduce((a,b)=>a+b.amount,0);
        const state={...old,cash:old.cash+paid,receivables:old.receivables.filter(x=>x.week>week)};
        const eligible = current.filter(e=>!e.restrictions.length);
        const routes = eligible.flatMap(e => {
          if (e.ordinary) return [{e,route:"ordinary"}];
          if (e.protectedEntry && state.used<p.uses && policy.permit(week,state.used,p.uses)) {
            return [{e,route:"protected"}];
          }
          return [];
        });
        routes.sort((a,b)=>Number(b.route==="protected")-Number(a.route==="protected") || b.e.points-a.e.points || a.e.cost-b.e.cost);
        const choice = state.streak >= p.streak ? null : routes.find(x=>
          outcomes(x.e,x.route,p,guardScenario).every(o=>state.cash-o.cost>=p.reserve));
        if (!choice) {
          next.push({...state,streak:0,selected:[...state.selected,{label:"Hold / rest",route:"hold",prize:0,expense:0,points:0,use:0}]});
          continue;
        }
        for (const o of outcomes(choice.e, choice.route, p, scenario)) {
          const remaining=state.cash-o.cost;
          const receivables=[...state.receivables];
          if (scenario.lag && o.prize) receivables.push({week:week+scenario.lag,amount:o.prize});
          next.push({...state,prob:state.prob*o.prob,cash:remaining+(scenario.lag ? 0:o.prize),
            points:state.points+o.points,expense:state.expense+o.cost,prize:state.prize+o.prize,
            used:state.used+o.use,streak:o.played ? state.streak+1 : 0,
            minimum:Math.min(state.minimum,remaining),receivables,
            selected:[...state.selected,{label:choice.e.name,route:choice.route,prize:o.prize,expense:o.cost,points:o.points,use:o.use}]});
        }
      }
      paths=next;
      const totals = {};
      for (const pth of paths) {
        const selected=pth.selected[week-1];
        const key=selected.label+" · "+selected.route;
        totals[key]=(totals[key]||0)+pth.prob;
      }
      const m = key => mean(paths,x=>x.selected[week-1][key]);
      calendar.push({week, options:current.map(e=>({id:e.id,name:e.name,route:e.restrictions.length?"filtered":e.ordinary?"ordinary":e.protectedEntry?"protected":"none",restrictions:e.restrictions})),
        choices:Object.entries(totals).sort((a,b)=>b[1]-a[1]),points:m("points"),prize:m("prize"),expense:m("expense"),
        cash:mean(paths,x=>x.cash),cashP10:quantile(paths,"cash",.1),cashP90:quantile(paths,"cash",.9),
        use:m("use"), remaining:p.uses-mean(paths,x=>x.used)});
    }
    const pnl = paths.map(x=>({...x,net:x.prize-x.expense}));
    return {calendar, summary:{points:mean(paths,x=>x.points),prize:mean(paths,x=>x.prize),expense:mean(paths,x=>x.expense),
      cash:mean(paths,x=>x.cash),net:mean(pnl,x=>x.net),cashP10:quantile(paths,"cash",.1),cashP90:quantile(paths,"cash",.9),
      netP10:quantile(pnl,"net",.1),netP90:quantile(pnl,"net",.9),uses:mean(paths,x=>x.used),
      pending:mean(paths,x=>x.receivables.reduce((a,b)=>a+b.amount,0)),
      reserveBreach:mean(paths,x=>Number(x.minimum<p.reserve)),worstCash:Math.min(...paths.map(x=>x.minimum)),
      totalMass:mean(paths,()=>1),minRemaining:Math.min(...paths.map(x=>p.uses-x.used))}};
  }
  function evaluate(p,mode="demo") {
    const bad=validate(p);
    const gate={actionable:false,reasons:mode==="demo"
      ? ["Fictional player and events", "2027 regulations and event conditions unverified"]
      : ["Authoritative ranking and protected-entry records unavailable to this prototype",
         "Applicable 2027 rules, event deadlines and entry-list evidence unverified"]};
    if (mode!=="demo") return {gate,bad,calendar:Array.from({length:6},(_,i)=>({
      week:i+1,start:validDate(p.start) ? offset(p.start,i*7) : null,status:"Held",alternatives:null,metrics:null
    }))};
    if (bad.length) return {gate,bad};
    const options=fixture().map(e=>prospects(e,p,e.week));
    const result={};
    for (const [id,policy] of Object.entries(policies)) {
      result[id]={label:policy.label};
      for (const [scenario,settings] of Object.entries(scenarios)) {
        result[id][scenario]=run(p,options,policy,settings,scenarios.base);
      }
    }
    return {gate,bad,options,result};
  }
  const api={policies,scenarios,demo,fixture,offset,evaluate};
  if (typeof module!=="undefined" && module.exports) module.exports=api;
  else root.Pilot=api;
})(globalThis);
