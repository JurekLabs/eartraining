// Optional developer test: node test-reporting.cjs (from the project directory).
// Uses actual engine/service/reporting code with synthetic tuning and library fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = process.argv[2] || __dirname;
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const clone = x => JSON.parse(JSON.stringify(x));
const tuning = { id:'test', type:'equal', divisions:12, frequencyMultiplier:2,
    pitches:Array.from({length:12},(_,step)=>({step,names:[`P${step}`]})),
    reference:{step:9,octave:4,frequency:440}, registers:{name:'Octave',min:0,max:8,defaultMin:3,defaultMax:5} };
const lib = {id:'test-library',name:'Test library',tuning:'test',categories:[
    {id:'monads',name:'Monads',structures:[{id:'one',name:'One',intervals:[0]}]},
    {id:'triads',name:'Triads',structures:[{id:'aug',name:'Augmented',intervals:[0,4,8]}]}
]};
const fixtures = {'tunings/index.json':[{id:'test',name:'Test',file:'test.json'}],
    'structures/index.json':[{id:'test-library',name:'Test library',file:'test.json',tuning:'test'}],
    'tunings/test.json':tuning,'structures/test.json':lib};
function setup(reportingSource = read('reporting.js')) {
    let state=123;
    const math=Object.create(Math); math.random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32);
    const warnings=[];
    const ctx=vm.createContext({Math:math,console:{warn:(...args)=>warnings.push(args)},fetch:async name=>({ok:!!fixtures[name],json:async()=>clone(fixtures[name])})});
    vm.runInContext(read('engine.js')+'\n'+reportingSource+'\n'+read('service.js')+'\nthis.api=service;',ctx);
    return {api:ctx.api,warnings};
}
const request={tuningId:'test',libraryId:'test-library',selection:{roots:[0,4,8],structureIds:['one'],inversionsByCategory:{monads:[0],triads:[0,1,2]},endpoints:{minStep:0,minRegister:3,maxStep:11,maxRegister:5}},events:4,distribution:'candidate',relationships:{},movement:{},voicing:{mode:'defined',maxSpan:null},playback:{bpm:80,tone:'triangle',toneLength:1}};
async function load(s){await s.getCatalogs();await s.loadTuning('test');await s.loadLibrary('test','test-library');}
async function run(){
    const {api:s}=setup(); await load(s);
    const first=await s.generateExercise(request);
    assert.equal(await s.getReportingSnapshot(),null);
    const control=setup().api; await load(control); await control.startReportingSession();
    assert.deepEqual(clone(first),clone(await control.generateExercise(request)),'reporting must not change generated response');
    await s.startReportingSession();
    s.reportActivity('sequence_played',{exerciseId:first.id,playback:request.playback});
    assert.equal((await s.getReportingSnapshot()).exercises.length,0,'old exercise not retroactively collected');
    const ex=await s.generateExercise(request);
    let report=await s.getReportingSnapshot();
    assert.equal(report.exercises.length,1); const record=report.exercises[0];
    assert.equal(record.events.length,4); assert.equal(record.relationships.length,3);
    assert.deepEqual(clone(record.events.map(e=>e.frequencies)),clone(ex.sequence.map(e=>e.frequencies)));
    for(let i=1;i<4;i++) assert.equal(record.relationships[i-1].rootMovementSteps,record.events[i].soundingRootStep-record.events[i-1].soundingRootStep);
    const correct=clone(record.events[1].expectedAnswer), wrong={...correct,register:correct.register+1};
    const play=(type,eventIndex)=>s.reportActivity(type,{exerciseId:ex.id,eventIndex,playback:request.playback});
    play('sequence_played'); play('event_played',0); play('event_played',1);
    assert.equal(await s.checkAnswer(ex.id,1,wrong),false);
    assert.equal(await s.checkAnswer(ex.id,1,wrong),false);
    // The renderer normally blocks incomplete submissions before the service.
    assert.equal(await s.checkAnswer(ex.id,1,{...wrong,structure:''}),false);
    play('event_arpeggiated',1);
    assert.equal(await s.checkAnswer(ex.id,1,correct),true);
    play('event_played',1); play('sequence_played');
    assert.equal(await s.checkAnswer(ex.id,1,correct),true);
    for(let i=2;i<4;i++) assert.equal(await s.checkAnswer(ex.id,i,record.events[i].expectedAnswer),true);
    report=await s.getReportingSnapshot(); const e=report.exercises[0]; const stats=e.summary.events[1];
    assert.equal(stats.attempts,4); assert.equal(stats.incorrectBeforeFirstCorrect,2);
    assert.equal(stats.changedIncorrectBeforeFirstCorrect,1); assert.equal(stats.playsBeforeFirstCorrect,1);
    assert.equal(stats.totalPlays,2); assert.equal(stats.arpeggiationsBeforeFirstCorrect,1);
    assert.equal(stats.sequencePlaysBeforeFirstCorrect,1); assert.equal(stats.referencePlaysBeforeFirstCorrect,1);
    assert.equal(e.summary.completed,true); assert.equal(e.summary.resolvedEvents,3);
    assert.deepEqual(clone(e.actions.find(a=>a.type==='answer_checked').canonicalDifferences),['register']);
    assert.equal(e.actions.filter(a=>a.type==='exercise_completed').length,1);
    // Snapshot mutation cannot change internal state.
    e.events[0].absoluteSteps[0]=-999; assert.notEqual((await s.getReportingSnapshot()).exercises[0].events[0].absoluteSteps[0],-999);
    const unfinished=await s.generateExercise(request);
    s.reportActivity('exercise_closed',{exerciseId:unfinished.id,reason:'new_exercise_requested'});
    assert.equal((await s.getReportingSnapshot()).exercises[1].summary.status,'unfinished');
    await assert.rejects(s.checkAnswer(unfinished.id,1,correct),/no longer available/);
    await s.generateExercise({...request,events:1});
    report=await s.endReportingSession(); assert.equal(report.active,false);
    assert.equal(report.exercises[2].summary.status,'listening_only');
    assert.equal(report.summary.exercisesCompleted,1); assert.equal(report.summary.exercisesGenerated,3);
    await s.generateExercise(request); assert.equal((await s.getReportingSnapshot()).exercises.length,3);
    await s.clearReportingSession(); assert.equal(await s.getReportingSnapshot(),null);
    // Equivalent accepted interpretations are never diagnosed as errors.
    await s.startReportingSession();
    const aug=await s.generateExercise({...request,events:2,selection:{...request.selection,structureIds:['aug']},voicing:{mode:'expanded',maxSpan:null}});
    const a=(await s.getReportingSnapshot()).exercises[0].events[1];
    const possible=a.absoluteSteps.map(step=>((step%12)+12)%12).filter(step=>step!==a.rootStep);
    let accepted=false;
    for(const rootStep of possible){
        const register=Math.floor(a.absoluteSteps.find(x=>((x%12)+12)%12===rootStep)/12);
        for(let inversion=0;inversion<3;inversion++){
            const answer={...a.expectedAnswer,rootStep,register,inversion};
            if(await s.checkAnswer(aug.id,1,answer)){accepted=true;break;}
        } if(accepted)break;
    }
    assert.equal(accepted,true); const last=(await s.getReportingSnapshot()).exercises[0].actions.filter(x=>x.type==='answer_checked').at(-1);
    assert.equal(last.correct,true);assert.equal(last.canonicalDifferences.length,0);
    // Failure isolation, even if collector throws.
    const broken=setup('const reporting={isActive:()=>true,record(){throw new Error("test failure")}};');
    await load(broken.api); const b=await broken.api.generateExercise(request); assert.equal(b.sequence.length,4);
    assert.equal(typeof await broken.api.checkAnswer(b.id,1,wrong),'boolean'); assert.ok(broken.warnings.length>=2);
    console.log('PASS: opt-in/no-op, identical seeded response, complete snapshots, transitions, playback cutoff, attempts/incomplete/repeats, equivalent answers, completion, abandonment, listening-only, stop/clear, stale ID, failure isolation.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
