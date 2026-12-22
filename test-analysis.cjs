// Run in project directory: node test-analysis.cjs
// Exercises the real reporting contract with synthetic sessions (no browser).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const engine = require("./engine.js");
const analysis = require("./analysis.js");
const reportingSource = fs.readFileSync(path.join(__dirname,"reporting.js"),"utf8");
const clone = value => JSON.parse(JSON.stringify(value));

function makeTuning(id, n, multiplier = 2, explicitCents) {
    return {id, name:id, type:explicitCents?"explicit":"equal", divisions:n,
        frequencyMultiplier:multiplier,
        pitches:Array.from({length:n},(_,step)=>({step,names:[`P${step}`],
            ...(explicitCents ? {cents:explicitCents[step]}:{})})),
        reference:{step:0,octave:4,frequency:261.6255653},
        registers:{name:"Register",min:0,max:8,defaultMin:3,defaultMax:5}};
}
const equal=makeTuning("12-edo",12);
const dyads=Array.from({length:12},(_,i)=>({id:["m2","M2","m3","M3","P4","d5","P5","m6","M6","m7","M7","P8"][i],
    name:`Dyad ${i+1}`,intervals:[0,i+1]}));
const lib={id:"traditional",name:"Traditional",tuning:equal.id,categories:[{id:"dyads",name:"Dyads",structures:dyads}]};
function createRecorder() {
    let tick = 0;
    const base = Date.parse("2026-01-01T00:00:00Z");
    class TestDate extends Date {
        constructor(...args) { super(...(args.length?args:[base+1000*tick++])); }
        static now() { return base+1000*tick++; }
    }
    const context = vm.createContext({Date:TestDate});
    vm.runInContext(reportingSource+"\nthis.recorder=reporting;",context);
    const api=context.recorder;
    api.startSession();
    return api;
}
function makeEvent(tuning, library, index, root, categoryId, structureId, inversion, mode="defined", expandedSteps) {
    const structure=library.categories.find(c=>c.id===categoryId).structures.find(s=>s.id===structureId);
    const absoluteSteps=expandedSteps??engine.getInvertedIntervals(structure,inversion,tuning).map(v=>root+v);
    const rootStep=((root%tuning.divisions)+tuning.divisions)%tuning.divisions;
    const soundingRootStep=engine.getSoundedRootStep(absoluteSteps,rootStep,tuning);
    const frequencies=absoluteSteps.map(s=>engine.getAbsoluteFrequency(s,tuning));
    return {index,isReference:index===0,categoryId,structure,root,rootStep,inversion,voicingMode:mode,absoluteSteps,frequencies,
        soundingRootStep,soundingRootFrequency:engine.getAbsoluteFrequency(soundingRootStep,tuning),bassStep:absoluteSteps[0],
        voicingSpanSteps:absoluteSteps.at(-1)-absoluteSteps[0],expectedAnswer:{rootStep,
            register:Math.floor(soundingRootStep/tuning.divisions),category:categoryId,structure:structureId,inversion}};
}
function startExercise(recorder,id,tuning,library,events,options={}) {
    const system={tuning,categories:library.categories};
    const selection={roots:options.roots??tuning.pitches.map(p=>p.step),
        structureIds:library.categories.flatMap(c=>c.structures.map(s=>s.id)),
        inversionsByCategory:Object.fromEntries(library.categories.map(c=>[c.id,
            options.inversions??Array.from({length:Math.max(...c.structures.map(s=>s.intervals.length))},(_,i)=>i)])),
        endpoints:{minStep:0,minRegister:3,maxStep:tuning.divisions-1,maxRegister:5}};
    const range=engine.getPitchRange(tuning,selection.endpoints);
    const playback={bpm:80,tone:"triangle",toneLength:1};
    const configuration={tuningId:tuning.id,libraryId:library.id,selection,
        events:events.length,distribution:"candidate",relationships:{},movement:{},
        voicing:{mode:events[0]?.voicingMode??"defined",maxSpan:null},playback};
    recorder.record("exercise_generated",{exerciseId:id,configuration,range,tuning,library,engineVersion:null,
        answerOptions:engine.getAnswerOptions(system,{...selection,range}),events});
    function check(i,answer) {
        const correct=engine.checkEventAnswer(system,events[i],answer);
        recorder.record("answer_checked",{exerciseId:id,eventIndex:i,answer,correct});
        return correct;
    }
    function play(type,eventIndex) {recorder.record(type,{exerciseId:id,eventIndex,playback});}
    return {check,play,close:()=>recorder.record("exercise_closed",{exerciseId:id,reason:"test_finished"})};
}
function target(output,exercise,event) {return output.exercises[exercise].targets.find(e=>e.eventIndex===event);}

// Mirrors the pitch and submitted-answer patterns of the earlier four-event
// example, but uses synthetic timestamps and playback counts.
const recorder=createRecorder();
const ev=[
    makeEvent(equal,lib,0,52,"dyads","m3",0),
    makeEvent(equal,lib,1,45,"dyads","m2",0),
    makeEvent(equal,lib,2,42,"dyads","d5",0),
    makeEvent(equal,lib,3,49,"dyads","M3",1)
];
const ex=startExercise(recorder,"1",equal,lib,ev);
const expected=i=>({...ev[i].expectedAnswer});
ex.play("event_played",0);
ex.play("event_played",1);
assert.equal(ex.check(1,{...expected(1),rootStep:6}),false);
assert.equal(ex.check(1,{...expected(1),rootStep:5}),false);
assert.equal(ex.check(1,expected(1)),true);
ex.play("event_played",1);
ex.play("event_arpeggiated",2);
assert.equal(ex.check(2,expected(2)),true);
ex.play("event_played",3);
for(const [rootStep,register] of [[7,4],[8,4],[8,5],[7,5]]) {
    assert.equal(ex.check(3,{category:"dyads",structure:"m6",inversion:0,rootStep,register}),false);
}
assert.equal(ex.check(3,{category:"dyads",structure:"m6",inversion:0,rootStep:5,register:4}),true);
const original=clone(recorder.getSnapshot());
const snapshotBefore=JSON.stringify(original);
const results=analysis.analyze(original);
assert.equal(JSON.stringify(original),snapshotBefore,"Analyzer must be pure");
assert.deepEqual(results,analysis.analyze(original),"Deterministic output");
assert.equal(results.summary.exercisesCompleted,1);
assert.equal(results.summary.targetEvents,3);
assert.equal(results.summary.firstAttemptCorrectEvents,1);
assert.equal(results.summary.totalAttempts,9);
assert.equal(results.summary.incorrectAttempts,6);
assert.equal(results.summary.firstAttemptDimensions.definedStepShape.correct,3);
assert.equal(results.summary.firstAttemptDimensions.bassPlacement.correct,1);
assert.equal(results.summary.changedIncorrectDimensions.definedStepShape.matches,6);
assert.equal(target(results,0,1).playback.playsBeforeFirstCorrect,1);
assert.equal(target(results,0,1).playback.totalPlays,2);
assert.equal(target(results,0,2).context.lastOtherPlaybackRequestBeforeResolution.alreadyKnownAtRequest,true);
assert.equal(target(results,0,3).attempts.at(-1).alternateInterpretation,true);
assert.ok(Object.values(target(results,0,3).attempts.at(-1).dimensions).every(v=>v===true));
assert.equal(target(results,0,3).attempts[0].dimensions.definedStepShape,true);
assert.equal(target(results,0,3).attempts[0].dimensions.bassPlacement,false);
assert.equal(target(results,0,3).context.fromPreviousEvent.bassMovementSteps,11);
assert.equal(target(results,0,3).context.fromReference.bassMovementSteps,1);
assert.equal(results.conditions[0].byStructure.length,3);
assert.equal(results.conditions[0].byStructureTransition.length,3);
assert.equal(analysis.analyze(original,{includeDetails:false}).exercises,undefined);
assert.throws(()=>analysis.analyze([original,original]),/Duplicate session/);
assert.throws(()=>analysis.analyze({...original,schemaVersion:99}),/schema-v1/);
assert.equal(analysis.analyze([]).summary.firstAttemptAccuracy,null);

// Incomplete checks excluded by reporting; repeated incorrect and after-first-correct
// attempts counted separately, reference and listening-only not graded.
const second=startExercise(recorder,"2",equal,lib,ev.slice(0,2));
const wrong={...expected(1),rootStep:6};
second.play("sequence_played");
second.check(1,{...wrong,structure:""});
second.check(1,wrong);
second.check(1,wrong);
second.play("event_arpeggiated",1);
second.check(1,expected(1));
second.play("event_played",1);
second.check(1,wrong);
second.close();
const listening=startExercise(recorder,"3",equal,lib,ev.slice(0,1));
listening.play("event_played",0);
listening.close();
const unfinished=startExercise(recorder,"4",equal,lib,ev.slice(0,2));
unfinished.play("sequence_played");
unfinished.close();
const combined=analysis.analyze(recorder.endSession());
const t=target(combined,1,1);
assert.equal(t.totalAttempts,4);
assert.equal(t.incorrectAttempts,3);
assert.equal(t.changedIncorrectBeforeFirstCorrect,1);
assert.equal(t.attemptsAfterFirstCorrect,1);
assert.equal(t.latestCheckedCorrect,false);
assert.equal(t.resolved,true);
assert.equal(t.playback.sequencePlaysBeforeFirstCorrect,1);
assert.equal(combined.summary.listeningOnlyExercises,1);
assert.equal(combined.summary.unfinishedExercises,1);
assert.equal(combined.summary.playbackRequests.sequence_played,2);
assert.equal(combined.summary.targetEvents,5);
assert.equal(combined.summary.resolvedEvents,4);

// Unequal tuning: equal step shape does not necessarily mean equal acoustic shape.
const explicit=makeTuning("unequal",5,2,[0,170,405,702,905]);
const simple={id:"example",name:"Example",tuning:explicit.id,categories:[{id:"pairs",name:"Pairs",
    structures:[{id:"pair",name:"Pair",intervals:[0,2]}]}]};
const r3=createRecorder();
const ue=[makeEvent(explicit,simple,0,20,"pairs","pair",0),makeEvent(explicit,simple,1,20,"pairs","pair",0)];
const u=startExercise(r3,"1",explicit,simple,ue,{inversions:[0]});
u.check(1,{...ue[1].expectedAnswer,rootStep:1});
u.check(1,ue[1].expectedAnswer);
const uneven=clone(r3.endSession()); uneven.sessionId="unequal-session";
const ua=analysis.analyze(uneven);
assert.equal(target(ua,0,1).firstAttempt.dimensions.definedStepShape,true);
assert.equal(target(ua,0,1).firstAttempt.dimensions.definedAcousticShape,false);
assert.equal(target(ua,0,1).choiceVariety.definedStepShape,false);
assert.equal(target(ua,0,1).choiceVariety.definedAcousticShape,true);
assert.equal(ua.summary.firstAttemptDimensions.definedStepShape.variedChoicesMeasured,0);
assert.equal(ua.summary.firstAttemptDimensions.pitchCount.variedChoicesMeasured,0);

// Non-octave periodic tuning and expanded voicing: exact audible spacing not implied.
const tritave=makeTuning("13-edt",13,3);
const chords={id:"triads",name:"Triads",tuning:tritave.id,categories:[{id:"triads",name:"Triads",structures:[{id:"x",name:"X",intervals:[0,4,8]}]}]};
const r4=createRecorder();
const xe=[makeEvent(tritave,chords,0,52,"triads","x",0,"expanded"),
    makeEvent(tritave,chords,1,52,"triads","x",0,"expanded",[52,56,73])];
const x=startExercise(r4,"1",tritave,chords,xe);
assert.equal(x.check(1,xe[1].expectedAnswer),true);
const expanded=clone(r4.endSession());expanded.sessionId="expanded-session";
const xa=analysis.analyze(expanded);
const guess=target(xa,0,1).firstAttempt;
assert.equal(guess.correct,true);
assert.equal(guess.dimensions.relativePitchClassShape,true);
assert.equal(guess.dimensions.definedStepShape,null);
assert.equal(guess.dimensions.definedAcousticShape,null);
assert.equal(guess.dimensions.bassPlacement,null);
assert.equal(guess.dimensions.exactSound,null);
assert.equal(guess.bassDisplacementSteps,null);
const all=analysis.analyze([original,uneven,expanded]);
assert.equal(all.conditions.length,3);
assert.equal(all.summary.targetEvents,5);
assert.doesNotThrow(()=>JSON.parse(JSON.stringify(all)));
console.log("PASS: real report schema; 9-check dyad example; alternate answer; shape versus placement; forced choices; unequal tuning; non-octave/expanded; unresolved and listening-only; repeated and post-correct checks; multi-session grouping, no duplicate snapshots, compact output, deterministic purity.");
