// Requires an isolated preview and playwright-core. See decisions.md for fixture setup.
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const { chromium } = createRequire(import.meta.url)(process.env.FOODLE_PLAYWRIGHT);
const origin = process.env.FOODLE_MEASUREMENT_ORIGIN ?? "http://127.0.0.1:3090";
const revision = process.env.FOODLE_MEASUREMENT_REVISION;
const output = process.argv[2];
if (!revision || !output) throw new Error("Provide the measured revision and output file.");
const labels = {
  ko: {
    success: "랭킹에 등록할까요?",
    failure: "오늘의 셰프 랭킹",
    registered: "랭킹에 등록됐어요",
    errors: ["오늘의 성적을 불러오지 못했어요.", "오늘의 성적과 순위를 불러오지 못했어요."],
  },
  en: {
    success: "Join today’s rankings?",
    failure: "Today’s chef rankings",
    registered: "You joined the rankings",
    errors: ["Couldn’t load today’s stats.", "Couldn’t load today’s stats and rankings."],
  },
};
const scenarios = [
  ["ko",390,"success"], ["ko",1024,"success"], ["en",390,"success"], ["en",1024,"success"],
  ["ko",390,"failure"], ["en",390,"registered"], ["ko",390,"error"], ["en",390,"error"],
];
const browser=await chromium.launch({executablePath:process.env.FOODLE_CHROME,headless:true});
const report={revision,browser:browser.version(),runs:[]};
try {
  for (const [locale,width,state] of scenarios) {
    const context=await browser.newContext({viewport:{width,height:820},locale:locale==="en"?"en-US":"ko-KR"});
    const token=state==="failure"?"foodle-ui-measure-failure":"result-feedback-qa-baseline-token";
    await context.addCookies([{name:"foodle_session",value:token,url:origin}]);
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    const prefix=locale==="en"?"/en":"";
    const recipeLabel=locale==="en"?"Today’s recipe":"오늘의 요리 레시피";
    for(let repeat=1;repeat<=3;repeat++){
      let release;
      const held=new Promise(resolve=>{release=resolve});
      let requestedAt;
      const handler=async route=>{
        requestedAt ??= Date.now();
        const initial=await route.fetch();
        await held;
        await delay(Math.max(0,2000-(Date.now()-requestedAt)));
        if(state==="error"){
          await route.fulfill({status:503,json:{error:{code:"LEADERBOARD_UNAVAILABLE"}}});
        }else if(state==="registered"){
          const body=await initial.json();
          if(initial.status()!==200) throw new Error("Fixture leaderboard status "+initial.status());
          await route.fulfill({response:initial,json:{
            ...body,registeredCount:2,myEntry:{rank:1,nickname:"Chef Sample",attempts:1,stars:3,topIndex:0},
          }});
        }else {
          await route.fulfill({response:initial});
        }
      };
      await page.route("**/api/leaderboard",handler);
      try {
        await page.goto(origin+prefix+"/play/result");
        await page.getByRole("heading",{name:recipeLabel,exact:true}).waitFor({timeout:15000});
        await page.evaluate(async label=>{
          const timer=document.querySelector("[aria-labelledby='foodle-countdown-title']");
          const recipe=[...document.querySelectorAll("main h2")].find(el=>el.textContent.trim()===label).closest("section");
          await document.fonts.ready;
          await new Promise(resolve=>setTimeout(resolve,800));
          const point=()=>[timer,recipe].map(element=>element.getBoundingClientRect().top+scrollY);
          const start=performance.now();
          const frames=[];
          window.foodleMeasurements={before:point(),frames,point,stop:false};
          function capture(){
            if(window.foodleMeasurements.stop)return;
            frames.push([Math.round(performance.now()-start),...point()]);
            requestAnimationFrame(capture);
          }
          requestAnimationFrame(capture);
        },recipeLabel);
        const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/leaderboard",{timeout:15000});
        release();
        const status=(await response).status();
        if(status!==(state==="error"?503:200))throw new Error("Unexpected status "+status);
        const settled=state==="error"
          ? page.getByText(labels[locale].errors[0],{exact:true}).or(page.getByText(labels[locale].errors[1],{exact:true}))
          : page.getByRole("heading",{name:labels[locale][state],exact:true});
        await settled.waitFor({timeout:15000});
        const settledLabel=await settled.innerText();
        await delay(750);
        const measured=await page.evaluate(()=>{
          const run=window.foodleMeasurements;
          run.stop=true;
          return {
            before:run.before,after:run.point(),frames:run.frames,
            maximum:run.before.map((base,i)=>Math.max(...run.frames.map(row=>Math.abs(row[i+1]-base)))),
            outcome:document.querySelector("main[data-result]")?.dataset.result,
          };
        });
        if(measured.outcome!==(state==="failure"?"failure":"success"))throw new Error("Unexpected fixture outcome "+measured.outcome);
        report.runs.push({locale,width,state,repeat,status,settledLabel,...measured});
        console.log(locale,width,state,repeat,measured.maximum);
      }finally{
        release();
        await page.unrouteAll({behavior:"ignoreErrors"});
      }
    }
    await context.close();
  }
}finally{
  await browser.close();
}
await writeFile(output,JSON.stringify(report)+"\n");
console.log(report.runs.map(({locale,width,state,repeat,maximum})=>({locale,width,state,repeat,maximum})));
