// Free Ear: policy-driven exercise configuration planning (not a generator).
// Accepts plain JSON data. No DOM, storage, network, accounts or scheduling.
const planner = ((musicalEngine, profiles) => {
    "use strict";
    const DEFAULT_POLICY=Object.freeze({
        minimumAttempts:12, minimumShapeAttempts:8, minimumAccuracy:0.8,
        // A short, strong result is enough to explore the next stage, not to
        // certify proficiency. These policies are shared across both views.
        fastTrackEnabled:true, fastTrackAttempts:3, fastTrackShapeAttempts:3, fastTrackAccuracy:1,
        recentWeakAttempts:3, recentWeakAccuracy:0.5,
        contrastStructures:3, exerciseCount:3, includeMovementProbe:true
    });
    const copy=v=>JSON.parse(JSON.stringify(v));
    const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==="object"&&!Array.isArray(x)
        ? Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
    const eq=(a,b)=>stable(a)===stable(b);
    const unique=a=>[...new Set(a)];
    const sortedNumbers=a=>unique(a).sort((x,y)=>x-y);
    const ratio=(n,d)=>d?n/d:null;
    const anyMovement=()=>({direction:"any",min:0,max:null});
    const anyRelationships=()=>({sound:"any",root:"any",register:"any",category:"any",structure:"any",inversion:"any"});
    const wireMovement=r=>({direction:r?.direction??"any",min:r?.min??0,max:r?.max??null});

    function normalizePolicy(overrides={}) {
        const p={...DEFAULT_POLICY,...overrides};
        for(const k of ["minimumAttempts","minimumShapeAttempts","fastTrackAttempts","fastTrackShapeAttempts",
            "recentWeakAttempts","contrastStructures","exerciseCount"])
            if(!Number.isSafeInteger(p[k])||p[k]<1)throw new Error("Invalid planner policy: "+k);
        if(p.fastTrackAccuracy<p.minimumAccuracy || p.recentWeakAccuracy>p.minimumAccuracy)
            throw new Error("Fast-track accuracy must be at least the usual threshold; recent-weak accuracy must not exceed it.");
        if(p.contrastStructures<2||p.contrastStructures>16||p.exerciseCount>100)
            throw new Error("Use 2–16 contrast structures and 1–100 exercises.");
        if(![p.minimumAccuracy,p.fastTrackAccuracy,p.recentWeakAccuracy].every(n=>typeof n==="number"&&n>0&&n<=1) ||
            typeof p.fastTrackEnabled!=="boolean" || typeof p.includeMovementProbe!=="boolean")
            throw new Error("Invalid planner policy.");
        return Object.fromEntries(Object.keys(DEFAULT_POLICY).map(k=>[k,p[k]]));
    }

    function defaultConfiguration(tuning,library) {
        return {
            tuningId:tuning.id,libraryId:library.id,
            selection:{roots:tuning.pitches.map(p=>p.step),structureIds:[],
                inversionsByCategory:{},endpoints:{minStep:0,minRegister:tuning.registers.defaultMin,
                    maxStep:tuning.divisions-1,maxRegister:tuning.registers.defaultMax}},
            events:4,distribution:"structure",relationships:anyRelationships(),
            movement:{root:anyMovement(),bass:anyMovement()},
            voicing:{mode:"defined",maxSpan:null},
            playback:{bpm:80,tone:"triangle",toneLength:1}
        };
    }

    function normalizeBase(tuning,library,source) {
        const d=defaultConfiguration(tuning,library), b=source??d;
        if(b.tuningId!==tuning.id||b.libraryId!==library.id)
            throw new Error("Base configuration does not match the tuning and library.");
        if(!b.selection?.endpoints || !Array.isArray(b.selection.roots))
            throw new Error("Base configuration requires roots and pitch-range endpoints.");
        const result={
            tuningId:tuning.id,libraryId:library.id,
            selection:{roots:sortedNumbers(b.selection.roots),structureIds:[],
                inversionsByCategory:{},endpoints:copy(b.selection.endpoints)},
            events:b.events??d.events,distribution:b.distribution??d.distribution,
            relationships:{...d.relationships,...b.relationships},
            movement:{root:wireMovement(b.movement?.root),bass:wireMovement(b.movement?.bass)},
            voicing:{mode:b.voicing?.mode??"defined",maxSpan:b.voicing?.maxSpan??null},
            playback:copy(b.playback??d.playback)
        };
        if(!result.selection.roots.length||result.selection.roots.some(r=>!Number.isInteger(r)||r<0||r>=tuning.divisions))
            throw new Error("Invalid or empty base root selection.");
        if(!Number.isInteger(result.events)||result.events<2||result.events>16)
            throw new Error("Guided exercises require 2–16 events, including a reference.");
        if(!["candidate","structure","category"].includes(result.distribution))throw new Error("Invalid distribution.");
        if(Object.keys(result.relationships).some(k=>!Object.hasOwn(d.relationships,k))||
            Object.values(result.relationships).some(v=>!["any","same","different"].includes(v)))
            throw new Error("Invalid relationship settings.");
        musicalEngine.getPitchRange(tuning,result.selection.endpoints);
        for(const rule of Object.values(result.movement))
            musicalEngine.normalizeMovement({...rule,max:rule.max??Infinity});
        musicalEngine.normalizeVoicing({...result.voicing,maxSpan:result.voicing.maxSpan??Infinity});
        const playback=result.playback;
        if(!Number.isFinite(playback.bpm)||playback.bpm<30||playback.bpm>220||
            !Number.isFinite(playback.toneLength)||playback.toneLength<0.1||playback.toneLength>1||
            !["triangle","sine","sawtooth","square","piano"].includes(playback.tone))
            throw new Error("Invalid playback settings.");
        return result;
    }

    // Explicit order only; never array-order fallback or cross-library stage ranks.
    function orderedStages(items,label) {
        const ordered=[...items].sort((a,b)=>a.stage-b.stage);
        if(ordered.some((item,i)=>item.stage!==i+1))
            throw new Error(label+" requires unique consecutive stage values starting at 1.");
        return ordered;
    }

    function goalItems(tuning,library,goal) {
        if(!Array.isArray(library.categories)||library.tuning!==tuning.id)
            throw new Error("Full compatible staged library required.");
        const categories=orderedStages(library.categories,"Categories");
        const allIds=categories.flatMap(c=>c.structures.map(s=>s.id));
        if(unique(allIds).length!==allIds.length)throw new Error("Structure IDs must be unique within the library.");
        for(const [key,values] of [["categoryIds",categories.map(c=>c.id)],["structureIds",allIds]]) {
            if(goal[key]!==undefined && (!Array.isArray(goal[key])||!goal[key].length||goal[key].some(id=>!values.includes(id))))
                throw new Error("Invalid or empty goal "+key+".");
        }
        const tasks=[];
        for(const c of categories) {
            const items=orderedStages(c.structures,"Structures in "+c.id);
            if(goal.categoryIds && !goal.categoryIds.includes(c.id))continue;
            const allowed=goal.inversionsByCategory?.[c.id]??[0];
            if(!Array.isArray(allowed)||!allowed.length||allowed.some(n=>!Number.isInteger(n)||n<0))
                throw new Error("Invalid goal inversions for "+c.id+".");
            for(const s of items) {
                if(goal.structureIds&&!goal.structureIds.includes(s.id))continue;
                const valid=musicalEngine.getInversionBassIntervals(s,tuning).length;
                tasks.push({category:c,structure:s,inversions:sortedNumbers(allowed.filter(n=>n<valid))});
            }
        }
        if(!tasks.length)throw new Error("Goal contains no structures.");
        if(goal.inversionsByCategory && Object.keys(goal.inversionsByCategory).some(k=>!categories.some(c=>c.id===k)))
            throw new Error("Goal references an unknown inversion category.");
        return tasks;
    }

    function contextCompatible(record,tuning,library,base) {
        const ctx=record.context;
        let normalized;
        try {normalized=normalizeBase(tuning,library,ctx.configuration);} catch {return false;}
        // normalizeBase deliberately removes selected structures and inversion choices.
        // Everything else, including roots, range, constraints, playback and event count,
        // must match. Mixed/unknown actual playback is not used to qualify a stage.
        if(!eq(normalized,base) || !eq(ctx.range,musicalEngine.getPitchRange(tuning,base.selection.endpoints)) ||
            ctx.observedPlaybackSettings.length!==1||!eq(ctx.observedPlaybackSettings[0],base.playback))return false;
        // Reject changed definitions even when library versions are not populated.
        return ctx.definitions.every(c=>c.structures.every(s=>{
            const current=library.categories.find(v=>v.id===c.id)?.structures.find(v=>v.id===s.id);
            return current&&eq(current.intervals,s.intervals);
        }));
    }

    function rowsFor(records,task,inversion,requireContrast) {
        const rows=[];
        for(const rec of records) {
            const c=task.category.id, s=task.structure.id;
            const selected=rec.context.definitions.find(x=>x.id===c)?.structures??[];
            if(requireContrast&&selected.length<2)continue;
            const selectedInversions=rec.context.configuration.selection.inversionsByCategory?.[c]??[];
            // Inversion difficulty is preserved, not pooled across different inversion menus.
            const validCount=task.inversions.length;
            if(!selected.some(x=>x.id===s)||!selectedInversions.includes(inversion)||!validCount) continue;
            // For each task, compare its actual applicable inversion set to the goal.
            // Extra category-level positions that this structure cannot realize are ignored.
            if(!eq(sortedNumbers(selectedInversions.filter(x=>x<task.maxInversions)),task.inversions))continue;
            for(const batch of rec.batches) {
                const row=batch.byInversion.find(r=>r.categoryId===c&&r.structureId===s&&r.inversion===inversion&&
                    eq(r.intervals,task.structure.intervals));
                if(row)rows.push({row,at:batch.observedAt});
            }
        }
        return rows;
    }

    function assess(task,records,base,categorySize,policy) {
        const expanded=base.voicing.mode==="expanded";
        const placementMetric=expanded?"pitchClassContent":"exactSound";
        const shapeMetric=expanded?"relativePitchClassShape":"definedStepShape";
        const needsContrast=categorySize>1;
        const details=task.inversions.map(inversion=>{
            const rows=rowsFor(records,task,inversion,false);
            const shapeRows=needsContrast?rowsFor(records,task,inversion,true):[];
            const totals=profiles.combine(rows.map(x=>x.row));
            const shapes=profiles.combine(shapeRows.map(x=>x.row));
            const placement=totals.dimensions[placementMetric]??{};
            const shape=shapes.dimensions[shapeMetric]??{};
            const samples=placement.variedChoicesMeasured??0, correct=placement.variedChoicesCorrect??0;
            const shapeSamples=shape.variedChoicesMeasured??0, shapeCorrect=shape.variedChoicesCorrect??0;
            const overall=ratio(totals.firstAttemptCorrectEvents,totals.attemptedEvents);
            const accuracy=ratio(correct,samples), shapeAccuracy=ratio(shapeCorrect,shapeSamples);
            const enough=samples>=policy.minimumAttempts&&(!needsContrast||shapeSamples>=policy.minimumShapeAttempts);
            // A sufficiently large recent weak batch cannot be masked by older success.
            const dates=unique(rows.map(x=>x.at)).sort();
            const recent=profiles.combine(rows.filter(x=>x.at===dates.at(-1)).map(x=>x.row));
            const recentPlacement=recent.dimensions[placementMetric]??{};
            const rp=recentPlacement.variedChoicesMeasured??0;
            const recentPlacementAccuracy=ratio(recentPlacement.variedChoicesCorrect,rp);
            const recentOverall=ratio(recent.firstAttemptCorrectEvents,recent.attemptedEvents);
            const recentWeak=(rp>=policy.minimumAttempts &&
                (recentPlacementAccuracy<policy.minimumAccuracy || recentOverall<policy.minimumAccuracy)) ||
                (rp>=policy.recentWeakAttempts &&
                (recentPlacementAccuracy<policy.recentWeakAccuracy || recentOverall<policy.recentWeakAccuracy));
            const recentShapeDates=unique(shapeRows.map(x=>x.at)).sort();
            const recentShape=profiles.combine(shapeRows.filter(x=>x.at===recentShapeDates.at(-1)).map(x=>x.row)).dimensions[shapeMetric]??{};
            const rs=recentShape.variedChoicesMeasured??0;
            const recentShapeAccuracy=ratio(recentShape.variedChoicesCorrect,rs);
            const recentShapeWeak=needsContrast&&(
                (rs>=policy.minimumShapeAttempts && recentShapeAccuracy<policy.minimumAccuracy) ||
                (rs>=policy.recentWeakAttempts && recentShapeAccuracy<policy.recentWeakAccuracy));
            const qualified=enough && overall>=policy.minimumAccuracy && accuracy>=policy.minimumAccuracy &&
                (!needsContrast||shapeAccuracy>=policy.minimumAccuracy) && !recentWeak && !recentShapeWeak;
            const provisional=policy.fastTrackEnabled && samples>=policy.fastTrackAttempts &&
                overall>=policy.fastTrackAccuracy && accuracy>=policy.fastTrackAccuracy &&
                (!needsContrast||(shapeSamples>=policy.fastTrackShapeAttempts && shapeAccuracy>=policy.fastTrackAccuracy)) &&
                !recentWeak && !recentShapeWeak;
            // A failure in a short batch is not necessarily evidence of weakness.
            // Strong recent weakness, or enough evidence below the normal bar, is.
            const weak=recentWeak||recentShapeWeak||enough;
            return {inversion,attemptedEvents:totals.attemptedEvents,firstAttemptAccuracy:overall,
                placementMetric,placementSamples:samples,placementAccuracy:accuracy,
                shapeMetric,shapeRequired:needsContrast,shapeSamples,shapeAccuracy,
                lastObservedAt:dates.at(-1)??null,status:qualified?"qualified":provisional?"provisional":weak?"needs_practice":"insufficient_evidence"};
        });
        return {categoryId:task.category.id,categoryStage:task.category.stage,structureId:task.structure.id,
            structureStage:task.structure.stage,inversions:details,
            status:!details.length?"blocked":details.every(d=>d.status==="qualified")?"qualified":
                details.every(d=>["qualified","provisional"].includes(d.status))?"provisional":
                details.some(d=>d.status==="needs_practice")?"needs_practice":"insufficient_evidence"};
    }

    function configFor(base,library,tasks) {
        const b=copy(base);
        b.selection.structureIds=tasks.map(t=>t.structure.id);
        b.selection.inversionsByCategory=Object.fromEntries(library.categories.map(c=>[c.id,
            sortedNumbers(tasks.filter(t=>t.category.id===c.id).flatMap(t=>t.inversions))]));
        return b;
    }

    // Ask the existing engine to validate the configuration. The generated
    // preflight sample is discarded immediately; it is never the planned exercise.
    function preflight(tuning,library,configuration,tasks) {
        try {
            const range=musicalEngine.getPitchRange(tuning,configuration.selection.endpoints);
            const selection={...configuration.selection,range};
            const system={tuning,categories:library.categories};
            const voicing={...configuration.voicing,maxSpan:configuration.voicing.maxSpan??Infinity};
            const candidates=musicalEngine.generateCandidates(system,selection,voicing);
            if(!candidates.length)return "No candidates fit the selected range and voicing.";
            for(const task of tasks)for(const inv of task.inversions)
                if(!candidates.some(c=>c.categoryId===task.category.id&&c.structure.id===task.structure.id&&c.inversion===inv))
                    return "No candidate fits "+task.structure.name+" at inversion "+inv+".";
            const movement=Object.fromEntries(Object.entries(configuration.movement).map(([k,v])=>[k,{...v,max:v.max??Infinity}]));
            musicalEngine.generateSequence(system,selection,configuration.events,configuration.distribution,
                configuration.relationships,movement,voicing);
            return null;
        } catch(error){return error.message;}
    }

    function movementProbe(records,selected,base) {
        const ids=selected.map(t=>t.structure.id);
        const relevant=records.filter(rec=>rec.context.configuration.selection.structureIds.every(id=>ids.includes(id)));
        const recentDate=relevant.map(r=>r.lastObservedAt).sort().at(-1);
        const options=[];
        for(const rec of relevant) {
            for(const batch of rec.batches.filter(b=>b.observedAt===recentDate)) {
                for(const row of batch.byBassMovement) {
                    const d=row.dimensions.bassPlacement;
                    if(!d||d.variedChoicesMeasured<=d.variedChoicesCorrect)continue;
                    const steps=row.steps, rule=base.movement.bass;
                    const distance=Math.abs(steps);
                    if(steps===0?rule.direction!=="any":rule.direction!=="any"&&rule.direction!==(steps>0?"ascending":"descending"))continue;
                    if(distance<rule.min || (rule.max!==null&&distance>rule.max))continue;
                    if(rule.min===distance&&rule.max===distance&&(steps===0||rule.direction!=="any"))continue;
                    options.push({steps,observations:d.variedChoicesMeasured,wrong:d.variedChoicesMeasured-d.variedChoicesCorrect,
                        observedAt:batch.observedAt});
                }
            }
        }
        options.sort((a,b)=>b.wrong-a.wrong||b.observations-a.observations||Math.abs(b.steps)-Math.abs(a.steps)||a.steps-b.steps);
        return options[0]??null;
    }

    function legacyPlan({profile=null,tuning,library,goal={},baseConfiguration=null,policy:overrides={}}) {
        musicalEngine.validateTuning(tuning);
        if(profile!==null&&(profile.schemaVersion!==1||!Array.isArray(profile.scopes)))throw new Error("Invalid profile.");
        const policy=normalizePolicy(overrides);
        const mode=goal.mode??"development";
        if(!["development","assessment"].includes(mode))throw new Error("Unknown goal mode.");
        const base=normalizeBase(tuning,library,baseConfiguration);
        const tasks=goalItems(tuning,library,goal).map(t=>({...t,maxInversions:
            musicalEngine.getInversionBassIntervals(t.structure,tuning).length}));
        const identity=profiles.scope(tuning,library,musicalEngine.version??null);
        const scopeRecords=profile?.scopes.find(s=>eq(s.identity,identity))?.conditions??[];
        const records=scopeRecords.filter(rec=>contextCompatible(rec,tuning,library,base));
        const status=tasks.map(task=>assess(task,records,base,
            tasks.filter(t=>t.category.id===task.category.id).length,policy));
        // Move past a provisional stage to explore new material. Revisit
        // provisional stages when the frontier is surveyed; never mark them
        // qualified merely because the learner attempted a later stage.
        let index=status.findIndex(s=>!["qualified","provisional"].includes(s.status));
        const allSurveyed=index<0;
        const allQualified=status.every(s=>s.status==="qualified");
        if(allSurveyed&&!allQualified) index=status.findIndex(s=>s.status==="provisional");
        if(allQualified) {
            // Review the least recently assessed structure after meeting the goal.
            index=status.map((s,i)=>({i,date:s.inversions.map(d=>d.lastObservedAt??"").sort().at(-1)}))
                .sort((a,b)=>a.date.localeCompare(b.date)||a.i-b.i)[0].i;
        }
        const task=tasks[index], current=status[index];
        const result={schemaVersion:1,plannerVersion:"1.1.0",mode,policy,goal:copy(goal),
            goalQualified:allQualified,goalSurveyed:allSurveyed,compatibleConditions:records.length,
            focus:current,progress:status,entries:[],warnings:[]};
        if(!task.inversions.length) {
            result.warnings.push("Requested inversion selection is unavailable for the next stage; adjust the goal.");
            return result;
        }
        const peers=tasks.filter(t=>t.category.id===task.category.id&&t.inversions.length);
        // Start with the current frontier. Use previous stages as contrast; if
        // there are none, introduce the next stage as a comparison opportunity.
        const earlier=peers.filter(t=>t.structure.stage<task.structure.stage).reverse();
        const later=peers.filter(t=>t.structure.stage>task.structure.stage);
        const contrasts=earlier.length?earlier:later.slice(0,1);
        const selected=[task,...contrasts.slice(0,policy.contrastStructures-1)].sort((a,b)=>a.structure.stage-b.structure.stage);
        const config=configFor(base,library,selected);
        const invalid=preflight(tuning,library,config,selected);
        if(invalid) {
            result.warnings.push("Next stage is not feasible with the requested settings: "+invalid);
            return result;
        }
        let count=policy.exerciseCount;
        const probe=policy.includeMovementProbe ? movementProbe(records,selected,base):null;
        let probeEntry=null;
        if(probe) {
            const diagnostic=copy(config);
            diagnostic.events=2; // precisely one reference-to-target transition
            diagnostic.movement.bass={direction:probe.steps>0?"ascending":probe.steps<0?"descending":"any",
                min:Math.abs(probe.steps),max:Math.abs(probe.steps)};
            const probeBase=normalizeBase(tuning,library,diagnostic);
            const alreadyReassessed=scopeRecords.some(r=>r.lastObservedAt>probe.observedAt&&
                contextCompatible(r,tuning,library,probeBase)&&
                eq([...r.context.configuration.selection.structureIds].sort(),[...diagnostic.selection.structureIds].sort())&&
                eq(r.context.configuration.selection.inversionsByCategory,diagnostic.selection.inversionsByCategory));
            if(!alreadyReassessed) {
                const error=preflight(tuning,library,diagnostic,selected);
                if(!error){
                    count--;
                    probeEntry={purpose:"movement_reassessment",repetitions:1,
                        reason:"Reassess a previously missed bass-placement movement, not an established weakness.",
                        evidence:probe,configuration:diagnostic};
                }else result.warnings.push("Movement probe not feasible: "+error);
            }
        }
        if(count>0) result.entries.push({
            purpose:allQualified?"review":mode==="assessment"||current.status==="insufficient_evidence"?"assessment":"development",
            repetitions:count,
            reason:allQualified?"Review the least recently assessed goal structure.":
                current.status==="provisional"?"Confirm a previously fast-tracked stage with additional evidence.":
                current.status==="insufficient_evidence"?"Collect more varied first-attempt observations at the earliest unmapped stage.":
                    "Practice the earliest stage below the configured evidence threshold.",
            configuration:config
        });
        if(probeEntry)result.entries.push(probeEntry);
        return result;
    }

    // A placement survey and daily development share these same configuration
    // builders. Library stages order exploration; they do not gate all skills.
    const TRACK_STRATEGY = "independent-tracks";
    const passed = e => e.status === "supported" || e.status === "promising";
    function metricEvidence(rows, metric, policy, minimum = policy.minimumShapeAttempts) {
        const d = profiles.combine(rows).dimensions[metric] ?? {};
        const measured = d.variedChoicesMeasured ?? 0, correct = d.variedChoicesCorrect ?? 0;
        const accuracy = ratio(correct, measured);
        // These are context-specific signals; a promising sample is not mastery.
        const recentDate=rows.map(r=>r.observedAt??"").sort().at(-1);
        const recent=profiles.combine(rows.filter(r=>(r.observedAt??"")===recentDate)).dimensions[metric]??{};
        const recentWeak=(recent.variedChoicesMeasured??0)>=policy.recentWeakAttempts &&
            ratio(recent.variedChoicesCorrect,recent.variedChoicesMeasured)<policy.recentWeakAccuracy;
        const status = !measured ? "unassessed" : recentWeak ? "practice" :
            measured >= minimum && accuracy >= policy.minimumAccuracy ? "supported" :
            policy.fastTrackEnabled && measured >= policy.fastTrackShapeAttempts &&
                accuracy >= policy.fastTrackAccuracy ? "promising" :
            measured >= policy.fastTrackShapeAttempts && accuracy < policy.minimumAccuracy ? "practice" : "limited";
        return {metric, measured, correct, accuracy, status};
    }

    function independentPlan({profile=null,tuning,library,goal={},baseConfiguration=null,policy:overrides={},probe=null}) {
        musicalEngine.validateTuning(tuning);
        if(profile!==null&&(profile.schemaVersion!==1||!Array.isArray(profile.scopes)))throw new Error("Invalid profile.");
        const policy=normalizePolicy(overrides), base=normalizeBase(tuning,library,baseConfiguration);
        const mode=goal.mode??"development";
        if(!["development","assessment"].includes(mode))throw new Error("Unknown goal mode.");
        const tasks=goalItems(tuning,library,goal).map(t=>({...t,maxInversions:
            musicalEngine.getInversionBassIntervals(t.structure,tuning).length}));
        const categoryOrder=unique(tasks.map(t=>t.category.id));
        const identity=profiles.scope(tuning,library,musicalEngine.version??null);
        const scopeRecords=profile?.scopes.find(s=>eq(s.identity,identity))?.conditions??[];
        // Match sound-defining context, including actual playback; only relax
        // relationships to recognize the controlled probes defined below.
        const compatible=scopeRecords.filter(record=>{
            try {
                const normalized=normalizeBase(tuning,library,record.context.configuration);
                return contextCompatible(record,tuning,library,{...base,relationships:normalized.relationships});
            } catch {return false;}
        });
        const records=compatible.filter(r=>eq(r.context.configuration.relationships,base.relationships));
        const progress=tasks.map(task=>assess(task,records,base,
            tasks.filter(t=>t.category.id===task.category.id).length,policy));
        const rootOnly=t=>({...t,inversions:t.inversions.includes(0)?[0]:[]});
        const roots=tasks.map(rootOnly).filter(t=>t.inversions.length);
        const byCategory=id=>roots.filter(t=>t.category.id===id);
        const shapeMetric=base.voicing.mode==="expanded"?"relativePitchClassShape":"definedStepShape";
        const selection=r=>r.context.configuration.selection;
        const inversionMenu=r=>unique(Object.values(selection(r).inversionsByCategory).flat());
        const rel=r=>r.context.configuration.relationships;
        const hasRootPositionOnly=r=>eq(inversionMenu(r),[0]);
        // Only shape comparisons with competing structures at root position
        // inform harmonic advancement. A one-option answer cannot qualify it.
        const shapeRecords=compatible.filter(r=>hasRootPositionOnly(r)&&selection(r).structureIds.length>1&&
            ["any","same"].includes(rel(r).root)&&["any","same"].includes(rel(r).register));
        const shapeRowsFor=t=>shapeRecords.flatMap(r=>r.batches.flatMap(b=>b.byStructure.filter(x=>
            x.categoryId===t.category.id&&x.structureId===t.structure.id&&eq(x.intervals,t.structure.intervals))
            .map(x=>({...x,observedAt:b.observedAt}))));
        const summaries=rs=>rs.flatMap(r=>r.batches.map(b=>({...b.summary,observedAt:b.observedAt})));
        const structureEvidence=roots.map(t=>({
            categoryId:t.category.id, structureId:t.structure.id, stage:t.structure.stage,
            ...metricEvidence(shapeRowsFor(t),shapeMetric,policy)
        }));
        const categoryEvidence=categoryOrder.map(id=>({
            categoryId:id, ...metricEvidence(byCategory(id).flatMap(shapeRowsFor),shapeMetric,policy)
        }));
        // A single structure with one inversion and moving roots makes bass
        // placement a valid proxy for root placement, not for general root
        // perception under changing inversions or ambiguous chord labels.
        const isRootRecord=r=>hasRootPositionOnly(r)&&selection(r).structureIds.length===1&&
            (rel(r).root==="different" || rel(r).root==="any")&&
            selection(r).roots.length>1;
        const rootRecords=base.voicing.mode==="defined"?compatible.filter(isRootRecord):[];
        const heldRegister=rootRecords.filter(r=>rel(r).register==="same");
        const mobileRegister=rootRecords.filter(r=>rel(r).register==="any");
        const rootEvidence={
            sameRegister:metricEvidence(summaries(heldRegister),"bassPitchClass",policy,policy.minimumAttempts),
            pitchClassAcrossRegisters:metricEvidence(summaries(mobileRegister),"bassPitchClass",policy,policy.minimumAttempts),
            variedRegister:metricEvidence(summaries(mobileRegister),"bassPlacement",policy,policy.minimumAttempts)
        };
        const inversionRecords=compatible.filter(r=>selection(r).structureIds.length===1&&inversionMenu(r).length>1&&
            rel(r).root==="same"&&rel(r).register==="same");
        const inversionEvidence=metricEvidence(summaries(inversionRecords),
            shapeMetric,policy,policy.minimumShapeAttempts);
        const result={schemaVersion:1,plannerVersion:"1.2.0",mode,policy,goal:copy(goal),
            goalQualified:progress.every(s=>s.status==="qualified"),goalSurveyed:progress.every(s=>["qualified","provisional"].includes(s.status)),
            compatibleConditions:compatible.length,focus:progress[0],progress,
            tracks:{harmonic:{categories:categoryEvidence,structures:structureEvidence},
                rootMovement:rootEvidence,inversion:inversionEvidence},
            entries:[],warnings:[]};

        function entry(purpose,selected,settings,reason,categoryId) {
            if(!selected.length||selected.some(t=>!t.inversions.length))return null;
            const configuration=configFor(base,library,selected);
            configuration.relationships={...configuration.relationships,...settings};
            // Never override explicit non-'any' base constraints.
            if(Object.keys(settings).some(k=>base.relationships[k]!=="any"&&base.relationships[k]!==settings[k]))return null;
            const invalid=preflight(tuning,library,configuration,selected);
            if(invalid)return null;
            return {purpose,repetitions:1,reason,categoryId,configuration};
        }
        // If a category has just one available structure, contrast it with a
        // neighboring category. Different category forces representative targets.
        function contrast(id,{focus=null,survey=false,heldRoot=false}={}) {
            const peers=byCategory(id);
            if(!peers.length)return null;
            const target=peers.find(t=>t.structure.id===focus)??peers[0];
            const stageIndex=categoryOrder.indexOf(id);
            const settings=heldRoot?{root:"same",register:"same"}:{};
            const purpose=survey?"category_survey":"harmonic_recognition";
            const reason=survey?"Sample this category without requiring earlier categories to be mastered.":
                heldRoot?"Practice structural differences while the sounded root remains fixed.":
                "Practice structural differences with changing pitches.";
            // Pick a spread of stages in the survey; focus plus nearby
            // comparison structures for development.
            let ordered=survey?[target,peers[Math.floor(peers.length/2)],peers.at(-1),...peers]:
                [target,...peers.filter(t=>t!==target).sort((a,b)=>
                    Math.abs(a.structure.stage-target.structure.stage)-Math.abs(b.structure.stage-target.structure.stage))];
            ordered=unique(ordered);
            const feasible=ordered.filter(t=>entry(purpose,[t],settings,reason,id));
            if(feasible.length>1){
                for(let n=Math.min(policy.contrastStructures,feasible.length);n>=2;n--){
                    const e=entry(purpose,feasible.slice(0,n),{...settings,structure:"different"},reason,id);
                    if(e)return e;
                }
            }
            if(feasible.length){
                // First singleton (often a monad) is a pitch-placement probe.
                if(stageIndex===0&&survey&&peers.length===1)
                    return entry(purpose,feasible.slice(0,1),{root:"different"}, "Sample pitch movement with the first available structure.",id)
                        ?? entry(purpose,feasible.slice(0,1),{}, "Sample pitch placement with the first available structure.",id);
                const neighbors=categoryOrder.filter(c=>c!==id).sort((a,b)=>
                    Math.abs(categoryOrder.indexOf(a)-stageIndex)-Math.abs(categoryOrder.indexOf(b)-stageIndex));
                for(const neighbor of neighbors)for(const other of byCategory(neighbor)){
                    const e=entry(purpose,[feasible[0],other],{...settings,category:"different"},reason,id);
                    if(e)return e;
                }
                // Honest single-structure survey if no contrast fits. Do not
                // label a single-option development exercise harmonic practice.
                if(survey)return entry(purpose,feasible.slice(0,1),{}, "Only a single feasible structure could be sampled.",id);
            }
            return null;
        }
        // Independent harmonic starting point: later demonstrated shape skill
        // is never blocked by low exact-pitch scores in earlier categories.
        const highest=categoryEvidence.reduce((n,e,i)=>passed(e)?i:n,-1);
        const firstContrast=categoryOrder.findIndex(id=>byCategory(id).length>1);
        let preferred=Math.max(0,highest,firstContrast<0?0:Math.min(firstContrast,Math.max(0,highest+1)));
        if(highest>=0){
            const id=categoryOrder[highest], candidates=structureEvidence.filter(e=>e.categoryId===id);
            if(candidates.every(passed)&&highest<categoryOrder.length-1)preferred=highest+1;
        }
        if(highest<0&&firstContrast>=0)preferred=firstContrast;
        const harmonicOrder=unique([categoryOrder[preferred],...categoryOrder.slice(preferred+1),
            ...categoryOrder.slice(0,preferred).reverse()]).filter(Boolean);
        function harmonic(explicitId=null) {
            for(const id of explicitId?[explicitId]:harmonicOrder){
                const evidence=structureEvidence.filter(e=>e.categoryId===id);
                const focus=evidence.find(e=>e.status==="practice")??evidence.find(e=>!passed(e))??evidence[0];
                const e=contrast(id,{focus:focus?.structureId,heldRoot:true});
                if(e)return e;
            }
            return null;
        }
        function movement() {
            if(!policy.includeMovementProbe||base.selection.roots.length<2||base.voicing.mode!=="defined")return null;
            const same= !passed(rootEvidence.sameRegister) && !passed(rootEvidence.pitchClassAcrossRegisters);
            // Advance register range only after evidence of pitch placement;
            // use a stable, familiar structure, independent of harmonic frontier.
            const familiar=[...roots].sort((a,b)=>{
                const score=t=>structureEvidence.find(e=>e.structureId===t.structure.id)?.accuracy??-1;
                return Number(b.structure.intervals.length===1)-Number(a.structure.intervals.length===1)||
                    score(b)-score(a)||a.category.stage-b.category.stage||a.structure.stage-b.structure.stage;
            });
            for(const t of familiar){
                const e=entry("root_movement",[t],{root:"different",register:same?"same":"any",structure:"same",inversion:"same"},
                    "Track changing roots with one fixed structure and inversion"+(same?" in one register.":" across registers."),t.category.id);
                if(e)return e;
            }
            return null;
        }
        function inversion({assessmentProbe=false}={}) {
            if(base.voicing.mode!=="defined")return null;
            const candidates=unique([...harmonicOrder.flatMap(byCategory),...roots]);
            // Use distinct inversion shapes only; symmetric or acoustically
            // equivalent answers cannot supply independent inversion evidence.
            for(const t of candidates){
                const shapes=new Set(), allowed=[];
                const requested=goal.inversionsByCategory?.[t.category.id];
                for(let n=0;n<t.maxInversions;n++){
                    if(requested&&!requested.includes(n))continue;
                    const v=musicalEngine.getInvertedIntervals(t.structure,n,tuning);
                    const sig=JSON.stringify(v.map(x=>x-v[0]));
                    if(!shapes.has(sig)){shapes.add(sig);allowed.push(n);}
                }
                if(allowed.length<2)continue;
                const previous=inversionRecords.filter(r=>selection(r).structureIds.includes(t.structure.id));
                // Grow the inversion menu of this structure when the previous
                // menu is promising, without claiming all inversions mastered.
                const seenCount=Math.max(2,...previous.map(r=>inversionMenu(r).length));
                const menuRecords=previous.filter(r=>eq(inversionMenu(r),allowed.slice(0,seenCount)));
                const evidence=metricEvidence(summaries(menuRecords),shapeMetric,policy);
                const count=Math.min(allowed.length,seenCount+(passed(evidence)?1:0));
                if(!assessmentProbe&&passed(evidence)&&seenCount>=allowed.length&&candidates.length>1)continue;
                const e=entry("inversion_recognition",[{...t,inversions:allowed.slice(0,count)}],
                    {root:"same",register:"same",inversion:"different"},
                    "Identify distinct inversion shapes with a fixed sounded root.",t.category.id);
                if(e)return e;
            }
            return null;
        }

        if(probe){
            const e=probe.type==="category_survey"?contrast(probe.categoryId,{survey:true}):
                probe.type==="root_movement"?movement({assessmentProbe:true}):
                probe.type==="inversion_recognition"?inversion({assessmentProbe:true}):
                probe.type==="harmonic_recognition"?harmonic(probe.categoryId??null):null;
            if(e)result.entries.push(e);
            else result.warnings.push("No feasible "+probe.type+" exercise"+(probe.categoryId?" for "+probe.categoryId:"")+".");
            return result;
        }

        const harmony=harmonic(), pitch=movement(), voicing=inversion();
        if(harmony){
            const focusId=harmony.configuration.selection.structureIds[0];
            result.focus=progress.find(p=>p.structureId===focusId)??result.focus;
        }
        // Once isolated movement and inversion samples are encouraging,
        // also combine these skills in an ordinary progression. Continue
        // the separate harmonic and pitch tracks rather than merging their scores.
        const integrated=passed(rootEvidence.variedRegister)&&passed(inversionEvidence)&&harmony
            ? contrast(harmony.categoryId,{focus:harmony.configuration.selection.structureIds[0]}) : null;
        const combined=integrated?{...integrated,purpose:"integrated_recognition",
            reason:"Apply structural and root recognition together in a changing progression."}:null;
        const lastInversion=inversionRecords.map(r=>r.lastObservedAt).sort().at(-1)??"";
        const lastMixed=shapeRecords.filter(r=>rel(r).root==="any"&&rel(r).register==="any")
            .map(r=>r.lastObservedAt).sort().at(-1)??"";
        const useCombined=combined&&(!voicing||lastInversion>lastMixed);
        const third=useCombined?combined:voicing??combined;
        const available=[harmony,pitch,third].filter(Boolean);
        if(combined&&voicing)available.push(useCombined?voicing:combined);
        // Review earlier shape weaknesses separately when there is room. This
        // never demotes the main harmony track on account of root errors.
        const earlierWeak=categoryEvidence.find((e,i)=>i<preferred&&e.status==="practice");
        const review=earlierWeak?harmonic(earlierWeak.categoryId):null;
        if(review)available.push({...review,purpose:"harmonic_review",reason:"Review a sampled earlier structural weakness separately."});
        if(!available.length){
            // A goal with no contrast/inversion or restricted roots can still
            // use the original planner's feasible ordinary training.
            return {...legacyPlan({profile,tuning,library,goal,baseConfiguration,policy:overrides}),tracks:result.tracks};
        }
        // The default assignment has one exercise per independent track.
        // Larger assignments can add combined recognition and earlier review.
        for(let i=0;i<policy.exerciseCount;i++){
            const e=available[i%available.length];
            const existing=result.entries.find(x=>x.purpose===e.purpose&&eq(x.configuration,e.configuration));
            if(existing)existing.repetitions++;
            else result.entries.push(copy(e));
        }
        return result;
    }

    function plan(args){
        return args.goal?.strategy===TRACK_STRATEGY?independentPlan(args):legacyPlan(args);
    }

    return Object.freeze({plan,defaultConfiguration,normalizePolicy});
})(typeof module!=="undefined"&&module.exports?require("./engine.js"):engine,
    typeof module!=="undefined"&&module.exports?require("./proficiency.js"):proficiency);
if(typeof module!=="undefined"&&module.exports)module.exports=planner;
