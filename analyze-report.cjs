// Usage: node analyze-report.cjs [--compact] report.json [more-report.json ...]
// JSON result to stdout; diagnostics to stderr. No writes, browser or network.
const fs = require("node:fs");
const analysis = require("./analysis.js");
try {
    const args=process.argv.slice(2);
    const includeDetails=!args.includes("--compact");
    const files=args.filter(arg=>arg!=="--compact");
    if (!files.length) throw new Error("Usage: node analyze-report.cjs [--compact] report.json [more-report.json ...]");
    const sessions=files.flatMap(file=>{
        const data=JSON.parse(fs.readFileSync(file,"utf8"));
        return Array.isArray(data)?data:[data];
    });
    const result=analysis.analyze(sessions,{includeDetails});
    process.stdout.write(JSON.stringify(result,null,2)+"\n");
} catch (error) {
    console.error("Free Ear analysis:", error.message);
    process.exitCode=1;
}
