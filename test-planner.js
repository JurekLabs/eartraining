// Optional developer test page. This uses only vanilla JS and the existing
// engine/analysis modules; no Node installation is required.
(() => {
    "use strict";
    const log=[];
    const assert=(condition,message)=>{if(!condition)throw new Error(message);};
    const equal=(a,b,message)=>assert(JSON.stringify(a)===JSON.stringify(b),message);
    const clone=v=>JSON.parse(JSON.stringify(v));
    const throws=(fn,message)=>{let did=false;try{fn();}catch{did=true;}assert(did,message);};
    const pass=s=>log.push("PASS: "+s);
    const tuning={id:"test-tuning",name:"Test 12-EDO",type:"equal",divisions:12,frequencyMultiplier:2,
        pitches:Array.from({length:12},(_,step)=>({step,names:[String(step)]})),reference:{step:9,octave:4,frequency:440},
        registers:{name:"Register",min:0,max:8,defaultMin:3,defaultMax:5}};
    // Intentionally shuffled to test stage, rather than JSON appearance.
    const library={id:"test-library",name:"Test structures",tuning:tuning.id,categories:[
        {id:"pairs",name:"Pairs",stage:2,structures:[
            {id:"fourth",name:"Fourth",intervals:[0,5],stage:2},
            {id:"third",name:"Third",intervals:[0,4],stage:3},
            {id:"fifth",name:"Fifth",intervals:[0,7],stage:1}
        ]},
        {id:"single",name:"Single",stage:1,structures:[{id:"one",name:"One",intervals:[0],stage:1}]}
    ]};
    const defaultBase=planner.defaultConfiguration(tuning,library);
    const base=clone(defaultBase);base.distribution="candidate";
    let chronology=Date.parse("2026-01-01T00:00:00Z"), serial=0;
    const date=()=>new Date(chronology+=1000).toISOString();
    function stageConfig(ids, override={}) {
        const b=clone(base);
        b.selection.structureIds=ids;
        b.selection.inversionsByCategory={single:ids.includes("one")?[0]:[],pairs:ids.some(x=>x!=="one")?[0]:[]};
        return {...b,...override};
    }
    function event(i,t,l,s) {
        const category=l.categories.find(c=>c.structures.some(x=>x.id===s.id));
        const structure=category.structures.find(x=>x.id===s.id);
        const n=t.divisions,rootStep=((s.root%n)+n)%n;
        const inversion=s.inversion??0;
        const absoluteSteps=engine.getInvertedIntervals(structure,inversion,t).map(x=>s.root+x);
        const frequencies=absoluteSteps.map(x=>engine.getAbsoluteFrequency(x,t));
        const soundingRootStep=engine.getSoundedRootStep(absoluteSteps,rootStep,t);
        return {index:i,isReference:i===0,root:s.root,rootStep,categoryId:category.id,
            structure,inversion,absoluteSteps,frequencies,voicingMode:"defined",
            soundingRootStep,soundingRootFrequency:engine.getAbsoluteFrequency(soundingRootStep,t),
            expectedAnswer:{rootStep,register:Math.floor(soundingRootStep/n),category:category.id,
                structure:structure.id,inversion}};
    }
    function report(config,specs,t=tuning,l=library,{wrongAt=null,actualPlayback=null}={}) {
        const sessionId="synthetic-"+(++serial);
        const range=engine.getPitchRange(t,config.selection.endpoints);
        const system={tuning:t,categories:l.categories};
        const answerOptions=engine.getAnswerOptions(system,{...config.selection,range});
        const filtered={...l,categories:l.categories.map(c=>({...c,structures:c.structures.filter(s=>config.selection.structureIds.includes(s.id))})).filter(c=>c.structures.length)};
        let order=0;
        const exercises=specs.map((spec,index)=>{
            const generatedAt=date(),events=spec.map((s,i)=>event(i,t,l,s));
            const actions=[];
            for(let i=1;i<events.length;i++){
                actions.push({type:"event_played",eventIndex:i,playback:actualPlayback??config.playback,order:++order,at:date()});
                const expected=events[i].expectedAnswer;
                if(wrongAt?.(i,index)){
                    const bad={...expected,register:expected.register+1};
                    assert(!engine.checkEventAnswer(system,events[i],bad),"synthetic incorrect answer must be wrong");
                    actions.push({type:"answer_checked",eventIndex:i,answer:bad,correct:false,unchanged:false,order:++order,at:date()});
                }
                assert(engine.checkEventAnswer(system,events[i],expected),"synthetic correct answer must be valid");
                actions.push({type:"answer_checked",eventIndex:i,answer:expected,correct:true,unchanged:false,order:++order,at:date()});
            }
            return {exerciseId:String(index+1),generatedAt,completedAt:date(),closedAt:date(),configuration:config,
                tuning:t,library:filtered,range,answerOptions,engineVersion:null,events,actions};
        });
        return analysis.analyze({sessionId,schemaVersion:1,exercises},{includeDetails:false});
    }
    const monads=[[{id:"one",root:67},{id:"one",root:59},{id:"one",root:48},{id:"one",root:36}]];
    const repeat=(v,n)=>Array.from({length:n},()=>clone(v));
    const assess=(profile,extra={})=>planner.plan({profile,tuning,library,baseConfiguration:base,...extra});
    try {
        let profile=proficiency.create();
        const empty=assess(profile);
        equal(empty.focus.structureId,"one","stage 1 should come first despite shuffled arrays");
        equal(empty.entries[0].configuration.selection.structureIds,["one"],"monad selection");
        pass("Stage order and initial assessment");
        const a=report(stageConfig(["one"]),monads,tuning,library,{wrongAt:i=>i===2});
        const before=JSON.stringify(profile), oldProfile=profile;
        profile=proficiency.update(profile,a);
        equal(JSON.stringify(oldProfile),before,"initial profile unchanged");
        const p1=assess(profile);
        equal(p1.focus.status,"insufficient_evidence","3 observations not mastery");
        equal(p1.focus.structureId,"one","remain at monads");
        equal(p1.entries.map(e=>e.repetitions),[2,1],"exercise budget");
        equal(p1.entries[1].configuration.movement.bass,{direction:"descending",min:11,max:11},"diagnostic exact movement");
        equal(p1.entries[1].configuration.events,2,"one diagnostic transition");
        throws(()=>proficiency.update(profile,a),"reject duplicated batch");
        pass("One register error produces reassessment; duplicate batch is rejected");
        // Complete the diagnostic. Do not treat its restricted context as baseline qualification,
        // and do not schedule the same probe again without fresh evidence.
        const diagnostic=p1.entries[1].configuration;
        const probe=report(diagnostic,[[{id:"one",root:59},{id:"one",root:48}]]);
        profile=proficiency.update(profile,probe);
        const afterProbe=assess(profile);
        equal(afterProbe.focus.inversions[0].placementSamples,3,"different context excluded");
        equal(afterProbe.entries.length,1,"do not repeat already reassessed movement");
        pass("Diagnostic context stays separate and old probe is not repeated");
        // A full new batch of correctly identified monads is accumulated with prior evidence.
        const good=report(stageConfig(["one"]),repeat(monads[0],4));
        profile=proficiency.update(profile,good);
        const p2=assess(profile);
        equal(p2.focus.structureId,"fifth","advance to first dyad only after adequate evidence");
        equal(p2.entries[0].configuration.selection.structureIds,["fifth","fourth"],"introduce next stage as contrast");
        pass("Recent aggregate evidence advances to stage 1 of next category");
        // A single selected dyad cannot establish ability to distinguish dyad structures.
        const fifthSpec=[{id:"fifth",root:48},{id:"fifth",root:49},{id:"fifth",root:50},{id:"fifth",root:51}];
        const forced=report(stageConfig(["fifth"]),repeat(fifthSpec,4));
        profile=proficiency.update(profile,forced);
        equal(assess(profile).focus.structureId,"fifth","forced-shape observations are not sufficient");
        pass("Forced structure does not demonstrate shape discrimination");
        const both=stageConfig(["fifth","fourth"]);
        const fourthSpec=[{id:"fifth",root:48},{id:"fourth",root:49},{id:"fourth",root:50},{id:"fourth",root:51}];
        const contrasted=report(both,[...repeat(fifthSpec,4),...repeat(fourthSpec,4)]);
        profile=proficiency.update(profile,contrasted);
        equal(assess(profile).focus.structureId,"third","adequate contrasted evidence advances stages");
        pass("Contrast evidence advances through structures");
        const inversionGoal=assess(profile,{goal:{categoryIds:["pairs"],inversionsByCategory:{pairs:[0,1]}}});
        equal(inversionGoal.focus.structureId,"fifth","unassessed inversions require evidence");
        equal(inversionGoal.entries[0].configuration.selection.inversionsByCategory.pairs,[0,1],"inversion goal respected");
        pass("Inversion goal does not borrow evidence from root-position-only menus");
        const mixed=report(stageConfig(["one"]),repeat(monads[0],4),tuning,library,{actualPlayback:{...base.playback,bpm:90}});
        profile=proficiency.update(profile,mixed);
        const afterMixed=assess(profile);
        equal(afterMixed.focus.structureId,"third","changed playback context not pooled");
        pass("Playback conditions remain separated");
        const narrow=clone(base);narrow.selection.endpoints={minStep:0,minRegister:4,maxStep:0,maxRegister:4};
        const blocked=assess(null,{baseConfiguration:narrow,goal:{categoryIds:["pairs"]}});
        equal(blocked.entries.length,0,"impossible range must not emit configuration");
        assert(blocked.warnings.length>0,"blocked explanation");
        pass("Infeasible configurations blocked without silently changing user range");
        let limited=proficiency.create({batchesPerCondition:2,conditionsPerScope:2,scopes:2});
        for(let i=0;i<3;i++)limited=proficiency.update(limited,report(stageConfig(["one"]),monads));
        equal(limited.scopes[0].conditions[0].batches.length,2,"retention cap");
        limited=proficiency.update(limited,report(stageConfig(["fifth"]),[fifthSpec]));
        limited=proficiency.update(limited,report(stageConfig(["fourth"]),[fourthSpec.map(x=>({...x,id:"fourth"}))]));
        equal(limited.scopes[0].conditions.length,2,"condition cap");
        equal(limited.evictedConditions,1,"eviction counter");
        pass("Bounded aggregate profile");
        let high=proficiency.update(null,report(stageConfig(["one"]),repeat(monads[0],20)));
        equal(assess(high).focus.structureId,"fifth","large positive batch qualifies first stage");
        high=proficiency.update(high,report(stageConfig(["one"]),repeat(monads[0],4),tuning,library,{wrongAt:()=>true}));
        equal(assess(high).focus.structureId,"one","substantial fresh weakness cannot be hidden by old success");
        equal(assess(high).focus.status,"needs_practice","fresh weak batch should trigger practice");
        pass("Recent sufficient weak evidence prevents advancement");
        // Different tuning with same pitch-class count, unequal positions: no transfer.
        const unequal={...tuning,id:"unequal",type:"explicit",
            pitches:tuning.pitches.map(p=>({...p,cents:p.step*100+(p.step===2?5:0)}))};
        const ul={...library,tuning:unequal.id};
        const ub=planner.defaultConfiguration(unequal,ul);
        const independent=planner.plan({profile,tuning:unequal,library:ul,baseConfiguration:ub});
        equal(independent.compatibleConditions,0,"no cross-tuning inference");
        equal(independent.focus.structureId,"one","fresh scope");
        pass("Unequal tuning independent scope");
        const tritave={...tuning,id:"tritave",divisions:13,frequencyMultiplier:3,
            pitches:Array.from({length:13},(_,step)=>({step,names:[String(step)]}))};
        const tl={...library,tuning:tritave.id};
        const tr=planner.plan({profile,tuning:tritave,library:tl});
        equal(tr.entries[0].configuration.selection.roots.length,13,"non-octave tuning");
        pass("Non-octave planning");
        document.getElementById("test-result").textContent=log.join("\n")+"\n\nAll tests passed.";
    } catch(error) {
        document.getElementById("test-result").textContent=log.join("\n")+"\n\nFAIL: "+error.message;
        throw error;
    }
})();
